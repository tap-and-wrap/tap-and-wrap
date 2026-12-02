import { createHash } from 'node:crypto';
import { isSafeImageReference } from './fields.js';

export const responsiveVersion = 'catalog-responsive-v1';
export const responsivePrefix = 'catalog-responsive/v1/';
export const responsiveWidths = [400, 800, 1200];
const hashPattern = /^[a-f0-9]{64}$/;
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const derivativeKey = (source, sourceDigest, width) =>
  responsivePrefix + sha256(JSON.stringify([responsiveVersion, source, sourceDigest, width])) + '-' + width + '.webp';
export const manifestKey = digest => responsivePrefix + 'manifests/' + digest + '.json';

export function readResponsiveManifest(manifest, { published = false } = {}) {
  if (manifest?.version !== responsiveVersion || (published && manifest.verified !== true)
    || !manifest.entries || typeof manifest.entries !== 'object' || Array.isArray(manifest.entries) || Object.keys(manifest.entries).length > 10000)
    throw Error('Invalid responsive media manifest.');
  const entries = new Map();
  const derivativeKeys = new Set();
  for (const [source, entry] of Object.entries(manifest.entries)) {
    if (!isSafeImageReference(source) || source.startsWith(responsivePrefix) || !hashPattern.test(entry.sourceDigest)
      || ![entry.width, entry.height].every(value => Number.isInteger(value) && value > 0 && value <= 12000)
      || !Array.isArray(entry.variants) || entry.variants.length > responsiveWidths.length)
      throw Error('Invalid responsive source.');
    let previousWidth = 0;
    for (const variant of entry.variants) {
      if (!responsiveWidths.includes(variant.width) || variant.width <= previousWidth || variant.width >= entry.width
        || variant.key !== derivativeKey(source, entry.sourceDigest, variant.width) || derivativeKeys.has(variant.key)
        || !hashPattern.test(variant.digest) || !Number.isInteger(variant.bytes) || variant.bytes < 12 || variant.bytes > 8 * 1024 * 1024)
        throw Error('Invalid responsive derivative.');
      derivativeKeys.add(variant.key);
      previousWidth = variant.width;
    }
    entries.set(source, entry);
  }
  return entries;
}

let verifiedEntries = new Map();
export function responsiveImageForKey(key, makeUrl) {
  const row = verifiedEntries.get(key);
  if (!row) return null;
  const original = makeUrl(key);
  if (!original) return null;
  const sources = row.variants.map(variant => ({ url: makeUrl(variant.key), width: variant.width })).filter(variant => variant.url);
  if (sources.length) sources.push({ url: original, width: row.width });
  return { width: row.width, height: row.height, sources };
}

export async function loadResponsiveMedia(makeUrl, { manifestDigest = process.env.CATALOG_RESPONSIVE_MANIFEST_SHA256, fetcher = fetch } = {}) {
  if (!manifestDigest) return 0;
  if (!hashPattern.test(manifestDigest)) throw Error('Invalid responsive manifest digest.');
  const originExample = makeUrl(responsivePrefix + 'origin.webp');
  if (!originExample) throw Error('Invalid catalogue media origin.');
  const url = new URL('manifests/' + manifestDigest + '.json', originExample);
  const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!response.ok || !response.body) throw Error('Responsive manifest unavailable.');
  const limit = 12 * 1024 * 1024;
  let bytes = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > limit) throw Error('Responsive manifest is too large.');
    chunks.push(chunk);
  }
  const buffer = Buffer.concat(chunks);
  if (sha256(buffer) !== manifestDigest) throw Error('Responsive manifest digest mismatch.');
  const manifest = JSON.parse(buffer.toString('utf8'));
  if (manifest.origin !== new URL('../../', originExample).href) throw Error('Responsive manifest origin mismatch.');
  verifiedEntries = readResponsiveManifest(manifest, { published: true });
  return verifiedEntries.size;
}
