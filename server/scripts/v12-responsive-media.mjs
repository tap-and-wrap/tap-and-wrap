import { parseArgs } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { S3Client, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { isSafeImageReference } from '../src/catalog/fields.js';
import { readCatalogWorkbook, IMAGE_SHEET } from '../src/catalog/import-workbook.js';
import { derivativeKey, manifestKey, readResponsiveManifest, responsiveVersion, responsiveWidths, sha256 } from '../src/catalog/responsive-media.js';

const localData = fileURLToPath(new URL('../../local-data/', import.meta.url));
const maxOriginalBytes = 20 * 1024 * 1024;
const bucket = 'tapandwrap-catalog';
const switches = {
  workbook: { type: 'string' }, photos: { type: 'string' }, work: { type: 'string' }, manifest: { type: 'string' },
  output: { type: 'string' }, sample: { type: 'string' }, 'confirm-upload': { type: 'boolean' }, 'confirm-read': { type: 'boolean' },
  'expect-digest': { type: 'string' },
};
const within = (base, candidate) => {
  const relative = path.relative(base, candidate);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
};
class MediaError extends Error {}
const fail = message => { throw new MediaError(message); };
function publicBase() {
  let url;
  try { url = new URL(process.env.CATALOG_MEDIA_BASE_URL || ''); } catch { fail('Configure the HTTPS catalogue media base URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) fail('Configure the HTTPS catalogue media base URL.');
  url.pathname = url.pathname.replace(/\/+$/, '') + '/';
  return url;
}
async function operationalPath(value, output = false) {
  if (!value) fail('Supply an explicit local-data file or directory.');
  const candidate = path.resolve(value);
  if (!within(path.resolve(localData), candidate)) fail('Operational output must remain beneath local-data.');
  const base = await realpath(localData);
  if (base !== path.resolve(localData)) fail('The local-data directory must resolve inside the project.');
  const existing = await realpath(output ? path.dirname(candidate) : candidate);
  if (existing !== base && !within(base, existing)) fail('Operational path resolves outside local-data.');
  return candidate;
}
async function writeOnce(filename, bytes) {
  try { await writeFile(filename, bytes, { flag: 'wx' }); }
  catch (error) {
    if (error.code !== 'EEXIST' || !within(path.dirname(filename), await realpath(filename)) || !Buffer.from(await readFile(filename)).equals(Buffer.from(bytes)))
      fail('Existing output differs. Choose a new output path and retain the previous material.');
  }
}

async function originals(values) {
  if (!values.workbook || !values.photos) fail('Supply --workbook and --photos.');
  const sheets = await readCatalogWorkbook(values.workbook);
  const rows = sheets.find(sheet => sheet.name === IMAGE_SHEET)?.rows;
  const column = rows?.[0]?.indexOf('Clean Relative Path') ?? -1;
  if (column < 0) fail('The Image Index has no clean relative path column.');
  const keys = rows.slice(1).map(row => row[column]).filter(Boolean);
  if (!keys.length || keys.length > 10000 || new Set(keys.map(key => String(key).toLowerCase())).size !== keys.length
    || keys.some(key => !isSafeImageReference(key) || key.startsWith('catalog-responsive/'))) fail('Unexpected or unsafe Image Index references.');
  let count = keys.length;
  if (values.sample !== undefined) {
    count = Number(values.sample);
    if (!Number.isSafeInteger(count) || count < 1 || count > 40) fail('A sample is between 1 and 40 originals.');
  }
  const base = await realpath(values.photos);
  const selected = count >= keys.length ? keys : Array.from({ length: count }, (_, index) => keys[Math.floor(index * keys.length / count)]);
  return { base, selected, total: keys.length };
}

async function originalFile(base, key) {
  const file = await realpath(path.join(base, ...key.split('/')));
  if (!within(base, file)) fail('An original resolved outside the photo directory.');
  const info = await stat(file);
  if (!info.isFile() || info.size < 12 || info.size > maxOriginalBytes) fail('An original is outside the allowed file-size range.');
  return file;
}

async function generate(values, source) {
  const work = await operationalPath(values.work);
  const output = await operationalPath(values.output, true);
  const entries = {};
  let count = 0;
  sharp.concurrency(2);
  for (const key of source.selected) {
    const file = await originalFile(source.base, key);
    const bytes = await readFile(file);
    const original = sharp(bytes, { limitInputPixels: 40_000_000, failOn: 'error' });
    const metadata = await original.metadata();
    const { width, height } = metadata.autoOrient || metadata;
    if (!width || !height || width > 12000 || height > 12000 || (metadata.pages || 1) !== 1) fail('An original has unsupported dimensions or animation.');
    const sourceDigest = sha256(bytes);
    const variants = [];
    for (const widthTarget of responsiveWidths.filter(value => value < width)) {
      const objectKey = derivativeKey(key, sourceDigest, widthTarget);
      const outputBytes = await original.clone().autoOrient().resize({ width: widthTarget, withoutEnlargement: true })
        .webp({ quality: 80, alphaQuality: 92, effort: 4 }).toBuffer();
      await writeOnce(path.join(work, path.basename(objectKey)), outputBytes);
      variants.push({ key: objectKey, width: widthTarget, bytes: outputBytes.length, digest: sha256(outputBytes) });
      count++;
    }
    entries[key] = { width, height, sourceDigest, variants };
  }
  const manifest = { version: responsiveVersion, verified: false, entries };
  readResponsiveManifest(manifest);
  await writeOnce(output, JSON.stringify(manifest) + '\n');
  console.log(JSON.stringify({ originals: source.selected.length, derivatives: count, connected: false }));
}

function storageClient() {
  const settings = process.env;
  if (settings.CATALOG_R2_BUCKET !== bucket || !/^[a-f0-9]{32}$/i.test(settings.CATALOG_R2_ACCOUNT_ID || '')
    || !settings.CATALOG_R2_ACCESS_KEY_ID || !settings.CATALOG_R2_SECRET_ACCESS_KEY) fail('Configure the existing catalogue bucket credentials.');
  return new S3Client({ region: 'auto', maxAttempts: 3, endpoint: 'https://' + settings.CATALOG_R2_ACCOUNT_ID + '.r2.cloudflarestorage.com',
    credentials: { accessKeyId: settings.CATALOG_R2_ACCESS_KEY_ID, secretAccessKey: settings.CATALOG_R2_SECRET_ACCESS_KEY } });
}

async function head(client, key) {
  try { return await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }), { abortSignal: AbortSignal.timeout(15000) }); }
  catch (error) {
    if (error.$metadata?.httpStatusCode === 404) return null;
    throw error;
  }
}
function matches(remote, bytes, digest, type) {
  return remote?.ContentLength === bytes && remote.ContentType === type && remote.Metadata?.sha256 === digest;
}
async function verifyOriginal(base, key, expectedDigest) {
  const url = new URL(key.split('/').map(encodeURIComponent).join('/'), base);
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok || !response.body) fail('An original is unavailable at its public URL.');
  const hash = createHash('sha256');
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.byteLength;
    if (length > maxOriginalBytes) fail('An original exceeded the public verification size limit.');
    hash.update(chunk);
  }
  if (hash.digest('hex') !== expectedDigest) fail('A public original differs from its local photo.');
}
async function uploadMissing(client, key, bytes, digest, type) {
  const existing = await head(client, key);
  if (matches(existing, bytes.length, digest, type)) return;
  if (existing) fail('A derivative object already exists with different metadata.');
  try {
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: type,
      Metadata: { sha256: digest }, CacheControl: 'public, max-age=31536000, immutable', IfNoneMatch: '*' }), { abortSignal: AbortSignal.timeout(20000) });
  } catch (error) {
    if (![409, 412].includes(error.$metadata?.httpStatusCode) || !matches(await head(client, key), bytes.length, digest, type)) throw error;
  }
}

async function main() {
  const { values, positionals } = parseArgs({ options: switches, allowPositionals: true });
  const [mode] = positionals;
  if (positionals.length !== 1 || !['dry-run', 'generate', 'upload', 'verify', 'publish'].includes(mode)) fail('Choose dry-run, generate, upload, verify or publish.');
  if (mode === 'dry-run' || mode === 'generate') {
    const source = await originals(values);
    if (mode === 'generate') return generate(values, source);
    for (const key of source.selected) await originalFile(source.base, key);
    console.log(JSON.stringify({ originals: source.total, checkedLocalFiles: source.selected.length, maximumDerivatives: source.selected.length * 3, connected: false }));
    return;
  }
  if (mode === 'verify' ? !values['confirm-read'] : !values['confirm-upload']) fail('Supply explicit media operation confirmation.');
  const manifestFile = await operationalPath(values.manifest);
  if ((await stat(manifestFile)).size > 12 * 1024 * 1024) fail('Manifest is too large.');
  const bytes = await readFile(manifestFile);
  const manifest = JSON.parse(bytes.toString('utf8'));
  const entries = readResponsiveManifest(manifest, { published: mode === 'publish' });
  const base = mode !== 'upload' ? publicBase() : null;
  if (mode === 'publish' && (values['expect-digest'] !== sha256(bytes) || manifest.origin !== base.href)) fail('Manifest digest or media base has changed.');
  const client = storageClient();
  try {
    if (mode === 'publish') {
      const digest = sha256(bytes);
      await uploadMissing(client, manifestKey(digest), bytes, digest, 'application/json');
      console.log(JSON.stringify({ manifestDigest: digest, entries: entries.size }));
      return;
    }
    const work = mode === 'upload' ? await operationalPath(values.work) : null;
    let derivatives = 0;
    for (const [original, entry] of entries) {
      if (mode === 'verify') await verifyOriginal(base, original, entry.sourceDigest);
      for (const variant of entry.variants) {
        if (mode === 'upload') {
          const file = await realpath(path.join(work, path.basename(variant.key)));
          if (!within(work, file) || (await stat(file)).size !== variant.bytes) fail('Local derivative mismatch.');
          const body = await readFile(file);
          if (sha256(body) !== variant.digest) fail('Local derivative digest mismatch.');
          await uploadMissing(client, variant.key, body, variant.digest, 'image/webp');
        } else {
          if (!matches(await head(client, variant.key), variant.bytes, variant.digest, 'image/webp')) fail('The derivative is missing or differs in storage.');
          const response = await fetch(new URL(variant.key, base), { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(12000) });
          if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/webp'
            || Number(response.headers.get('content-length')) !== variant.bytes) fail('The derivative could not be verified at the public media URL.');
        }
        derivatives++;
      }
    }
    const verified = JSON.stringify({ ...manifest, origin: base?.href, verified: true }) + '\n';
    if (mode === 'verify') await writeOnce(await operationalPath(values.output, true), verified);
    console.log(JSON.stringify({ derivatives, ...(mode === 'verify' ? { manifestDigest: sha256(verified) } : {}) }));
  } finally { client.destroy(); }
}

try { await main(); }
catch (error) {
  console.error(error instanceof MediaError ? error.message : 'Media operation failed. Check local inputs or the selected catalogue service.');
  process.exitCode = 1;
}
