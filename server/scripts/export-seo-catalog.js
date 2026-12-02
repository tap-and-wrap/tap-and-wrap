import { productRoutingVersion } from '../../shared/product-seo.mjs';
import { fixedPages, contentPublicationApproved } from '../../shared/storefront-content.mjs';
import { categoryPublicPaths } from '../../shared/category-paths.mjs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { realpath, mkdir, writeFile, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { validateDatabaseUri, assertConnectedDatabase, databaseDiagnostic } from '../src/config/database-safety.js';
import { displayProductFilter } from '../src/catalog/product-policy.js';
import { mediaUrlForKey, publicProductDetail } from '../src/catalog/public-presentation.js';
import { verifiedMediaEntries, MEDIA_VERIFICATION_SOURCE } from '../../client/src/seo/media-verification.js';

export const SEO_PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SEO_PAGE_SIZE = 20;
export const SEO_MAX_PAGES = 200;
export const SEO_PRODUCTION_HOST = 'taw-production.oialf4z.mongodb.net';
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PRODUCT_FIELDS = { commercialCollection: 1, externalCatalogId: 1, catalogSource: 1, __v: 1, purchaseSetup: 1, personalization: 1, visibility: 1, _id: 1, name: 1, slug: 1, description: 1, shortDescription: 1, contents: 1, occasionSlugs: 1, categoryId: 1, subcategoryId: 1, mainImageKey: 1, pricePiastres: 1, compareAtPiastres: 1, priceApproved: 1, status: 1, published: 1, reviewRequired: 1, inventory: 1, variants: 1, updatedAt: 1 };
const CATEGORY_FIELDS = { __v: 1, _id: 1, name: 1, slug: 1, parentId: 1, imageKey: 1, active: 1, updatedAt: 1 };

export function parseSeoExportArguments(argv) {
  const options = { confirmRead: false, dryRun: false, target: null, output: null, contentOutput: null };
  const seen = new Set();
  const values = new Map([['--target', 'target'], ['--output', 'output'], ['--content-output', 'contentOutput'], ['--media-verification', 'mediaVerification']]);
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (seen.has(flag)) throw new Error('Duplicate SEO export argument');
    seen.add(flag);
    if (flag === '--confirm-read') options.confirmRead = true;
    else if (flag === '--confirm-production-read') options.confirmProductionRead = true;
    else if (flag === '--dry-run') options.dryRun = true;
    else if (flag === '--help') options.help = true;
    else if (values.has(flag)) {
      const value = argv[++index];
      if (!value || value.startsWith('--')) throw new Error('SEO export argument requires a value');
      options[values.get(flag)] = value;
    } else throw new Error('Unknown SEO export argument');
  }
  if (options.target && !['local', 'staging', 'production'].includes(options.target)) throw new Error('Unknown SEO export target');
  if (options.target === 'production' && !options.confirmProductionRead) throw new Error('Production SEO reads require --confirm-production-read and exact production authorization');
  if (options.confirmProductionRead && options.target !== 'production') throw new Error('Production read confirmation requires the production target');
  if (options.confirmRead && (options.dryRun || !options.target || !options.output)) throw new Error('Reading requires --target local|staging|production --confirm-read --output local-data/file.json without --dry-run');
  if (options.contentOutput && !options.output) throw new Error('Content output requires a catalog output');
  return options;
}

function inside(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export function resolveSeoExportOutput(output, projectRoot = SEO_PROJECT_ROOT) {
  if (typeof output !== 'string' || !output || path.extname(output).toLowerCase() !== '.json') throw new Error('SEO export output must be a JSON file in local-data');
  const localData = path.resolve(projectRoot, 'local-data');
  const destination = path.resolve(projectRoot, output);
  if (!inside(localData, destination)) throw new Error('SEO export output must remain inside local-data');
  return destination;
}

async function assertRealExportPath(destination, projectRoot = SEO_PROJECT_ROOT) {
  const realProject = await realpath(projectRoot);
  const localData = path.resolve(projectRoot, 'local-data');
  let current = destination;
  for (;;) {
    try {
      const resolved = await realpath(current);
      const relative = path.relative(realProject, resolved);
      if (relative !== 'local-data' && !relative.startsWith(`local-data${path.sep}`)) throw new Error('SEO export output resolves outside local-data');
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (current === localData) return; // Its parent is the known real project, and creation is explicit after read authorization.
      const parent = path.dirname(current);
      if (parent === current || !inside(projectRoot, parent)) throw new Error('SEO export output has no safe directory');
      current = parent;
    }
  }
}

function plain(value, maximum) {
  return typeof value === 'string' ? [...value.trim()].slice(0, maximum).join('') : '';
}

function dateString(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date.toISOString();
}

export function approvedMediaOrigin(baseUrl) {
  if (!baseUrl) return null;
  try {
    const url = new URL(baseUrl);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash ? url.origin : null;
  } catch { return null; }
}

export function exportCategoryDto(category, mediaBaseUrl = '') {
  if (category?.active !== true || !category._id || !SLUG.test(category.slug || '') || !plain(category.name, 160)) return null;
  return { routingRevision: Number.isSafeInteger(category.__v) ? category.__v : 0, _id: String(category._id), name: plain(category.name, 160), slug: category.slug, parentId: category.parentId ? String(category.parentId) : null, active: true, imageUrl: mediaUrlForKey(category.imageKey, mediaBaseUrl), productCount: 0, updatedAt: dateString(category.updatedAt) };
}

export function exportProductDto(product, categories, mediaBaseUrl = '') {
  if (!product?._id || product.visibility !== 'public' || !SLUG.test(product.slug || '') || !plain(product.name, 240)) return null;
  const variants = product.variants || [];
  if (!Array.isArray(variants)) return null;
  const main = categories.get(String(product.categoryId));
  const child = product.subcategoryId ? categories.get(String(product.subcategoryId)) : null;
  if (!main?.active || main.parentId || product.subcategoryId && (!child?.active || child.parentId !== main._id)) return null;
  const presentation = (category) => category ? { _id: category._id, name: category.name, slug: category.slug } : null;
  const detail = publicProductDetail(product);
  return {
    routingVersion: productRoutingVersion({ ...product, categoryId: { _id: main._id, __v: main.routingRevision }, subcategoryId: child ? { _id: child._id, __v: child.routingRevision } : null }),
    _id: String(product._id), name: plain(product.name, 240), slug: product.slug, description: plain(product.description, 10_000), category: presentation(main), subcategory: presentation(child),
    commercialCollection: detail.commercialCollection, shortDescription: detail.shortDescription, contents: detail.contents, occasionSlugs: detail.occasionSlugs, visibility: 'public', businessState: detail.businessState,
    mainImageUrl: mediaUrlForKey(product.mainImageKey, mediaBaseUrl), pricePiastres: detail.pricePiastres, compareAtPiastres: detail.compareAtPiastres,
    priceApproved: detail.priceApproved, orderingAvailable: detail.orderingAvailable, inventoryMode: product.inventory.mode,
    variants: detail.variants.map(variant => ({ key: plain(variant.key,120), attributes: variant.attributes, pricePiastres: variant.pricePiastres, orderingAvailable: variant.orderingAvailable, stockConfirmed:variant.stockConfirmed, inventoryMode: variant.inventory.mode })),
    updatedAt: dateString(product.updatedAt), seoEligibility: { visibility: 'public', published: true, categoriesActive: true },
  };
}

export function exportApprovedContent() {
  // Legacy SiteContent approvals cannot authorize publication of fixed code-managed pages.
  return { routes: contentPublicationApproved ? Object.fromEntries(Object.entries(fixedPages).map(([slug, page]) => [`/${slug}`, { approved: true, title: page.title, description: page.description, heading: page.title, paragraphs: [page.intro, ...page.sections.flatMap(section => [section.heading, ...section.paragraphs])] }])) : {} };
}

async function pages(readPage, onBatch, maximumPages = SEO_MAX_PAGES) {
  let after = null;
  for (let page = 1; page <= maximumPages; page += 1) {
    const rows = await readPage({ after, limit: SEO_PAGE_SIZE });
    if (!Array.isArray(rows) || rows.length > SEO_PAGE_SIZE) throw new Error('SEO source exceeded the 20-record page limit');
    if (!rows.length) return;
    await onBatch(rows);
    const next = rows.at(-1)?._id;
    if (!next || String(next) === String(after)) throw new Error('SEO source pagination failed to advance');
    after = next;
    if (rows.length < SEO_PAGE_SIZE) return;
  }
  throw new Error('SEO export exceeded the bounded page limit; no output was written');
}

export async function buildApprovedSeoExport(source, configuration = {}, { maximumPages = SEO_MAX_PAGES, now = new Date(), mediaVerification } = {}) {
  const mediaBaseUrl = approvedMediaOrigin(configuration.CATALOG_MEDIA_BASE_URL) ? configuration.CATALOG_MEDIA_BASE_URL : '';
  const categoryMap = new Map();
  const report = { sourceProducts: 0, sourceCategories: 0, excludedProducts: 0, excludedCategories: 0 };
  const registerCategories = (rows, child = false) => {
    for (const row of rows) {
      report.sourceCategories += 1;
      const dto = exportCategoryDto(row, mediaBaseUrl);
      if (!dto || (child ? !dto.parentId || !categoryMap.has(dto.parentId) || categoryMap.get(dto.parentId).parentId : dto.parentId !== null)) { report.excludedCategories += 1; continue; }
      if (categoryMap.has(dto._id) || [...categoryMap.values()].some((category) => category.slug === dto.slug)) throw new Error('SEO category identifiers or slugs are duplicated');
      categoryMap.set(dto._id, dto);
    }
  };
  await pages(source.readMainCategoryPage, (rows) => registerCategories(rows), maximumPages);
  const mainIds = [...categoryMap.keys()];
  await pages((params) => source.readSubcategoryPage({ ...params, mainIds }), (rows) => registerCategories(rows, true), maximumPages);
  // Include inactive identities for collision stability, but never export them.
  const identities = [];
  if (source.readCategoryIdentityPage) await pages(source.readCategoryIdentityPage, rows => identities.push(...rows), maximumPages);
  const paths = categoryPublicPaths(identities.length ? identities : [...categoryMap.values()]);
  for (const category of categoryMap.values()) category.publicPath = paths.get(category._id);
  const products = [];
  const slugs = new Set();
  const ids = new Set();
  await pages((params) => source.readProductPage({ ...params, categories: categoryMap }), (rows) => {
    for (const row of rows) {
      report.sourceProducts += 1;
      const dto = exportProductDto(row, categoryMap, mediaBaseUrl);
      if (!dto) { report.excludedProducts += 1; continue; }
      if (ids.has(dto._id) || slugs.has(dto.slug)) throw new Error('SEO product identifiers or slugs are duplicated');
      ids.add(dto._id); slugs.add(dto.slug); products.push(dto);
      categoryMap.get(dto.category._id).productCount += 1;
      if (dto.subcategory) categoryMap.get(dto.subcategory._id).productCount += 1;
    }
  }, maximumPages);
  if (configuration.PRODUCT_ALIASES_ENABLED === 'true') {
    if (!source.readProductAddressPage) throw new Error('Alias-enabled SEO export requires the authoritative registry');
    for (let offset = 0; offset < products.length; offset += 20) {
      const batch = products.slice(offset, offset + 20);
      const addresses = [];
      await pages(params => source.readProductAddressPage({ ...params, productIds: batch.map(product => product._id) }), rows => {
        addresses.push(...rows);
        if (addresses.length > 2000) throw new Error('Product alias export bound exceeded');
      }, maximumPages);
      for (const product of batch) {
        const owned = addresses.filter(address => String(address.productId) === product._id);
        const canonical = owned.filter(address => address.canonical === true);
        if (canonical.length !== 1 || !owned.some(address => address.slug === product.slug) || owned.some(address => !SLUG.test(address.slug || ''))) throw new Error('Product aliases are incomplete or invalid');
        product.publicPath = `/products/${canonical[0].slug}`;
        product.publicAliases = owned.filter(address => address.slug !== canonical[0].slug).map(address => address.slug);
      }
    }
  }
  const mediaOrigins = mediaBaseUrl ? [approvedMediaOrigin(mediaBaseUrl)] : [];
  const verified = verifiedMediaEntries(mediaVerification, mediaOrigins, now);
  const objects = [...new Set(products.map((item) => item.mainImageUrl))].map((url) => verified.get(url)).filter(Boolean);
  const catalog = { version: 1, source: 'approved-public-catalog', generatedAt: dateString(now), checkoutEnabled: configuration.CHECKOUT_ENABLED === 'true' && configuration.COMMERCE_LAUNCH_AUTHORIZED === 'true', mediaOrigins, mediaVerification: { version: 1, source: MEDIA_VERIFICATION_SOURCE, objects }, products, categories: [...categoryMap.values()] };
  const content = exportApprovedContent();
  return { catalog, content, report: { ...report, exportedProducts: products.length, exportedCategories: categoryMap.size, verifiedProductImages: products.filter((item) => verified.get(item.mainImageUrl)).length, unverifiedProductImages: products.filter((item) => !verified.get(item.mainImageUrl)).length, approvedContentPages: Object.keys(content.routes).length } };
}

export async function openReadOnlySeoSource(uri, settings) {
  // No dotenv import, global application connection, model initialization or index creation.
  const { default: mongoose } = await import('mongoose');
  const connection = mongoose.createConnection(uri, { dbName: settings.dbName, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000, socketTimeoutMS: 10000, maxPoolSize: 2 });
  const validate = () => assertConnectedDatabase(connection, settings);
  try { await connection.asPromise(); validate(); } catch (error) { await connection.close(); throw error; }
  const categoryIds = new Map();
  const page = async (collection, filter, projection, { after, limit }) => {
    validate();
    const cursor = connection.db.collection(collection).find(after ? { $and: [filter, { _id: { $gt: after } }] } : filter, { projection, maxTimeMS: 3000 }).sort({ _id: 1 }).limit(Math.min(limit, SEO_PAGE_SIZE));
    const result = await cursor.toArray();
    if (collection === 'categories') result.forEach((record) => categoryIds.set(String(record._id), record._id));
    return result;
  };
  return {
    readCategoryIdentityPage: (params) => page('categories', {}, { _id: 1, name: 1, slug: 1, parentId: 1 }, params),
    readMainCategoryPage: (params) => page('categories', { active: true, parentId: null }, CATEGORY_FIELDS, params),
    readSubcategoryPage: (params) => page('categories', { active: true, parentId: { $in: params.mainIds.map((id) => categoryIds.get(id)).filter(Boolean) } }, CATEGORY_FIELDS, params),
    readProductPage: (params) => {
      const mainIds = [...params.categories.values()].filter((category) => !category.parentId).map((category) => categoryIds.get(category._id)).filter(Boolean);
      const childIds = [...params.categories.values()].filter((category) => category.parentId).map((category) => categoryIds.get(category._id)).filter(Boolean);
      return page('products', { $and: [displayProductFilter(), { categoryId: { $in: mainIds } }, { $or: [{ subcategoryId: null }, { subcategoryId: { $in: childIds } }] }] }, PRODUCT_FIELDS, params);
    },
    readProductAddressPage: params => page('productaddresses', { productId: { $in: params.productIds.map(id => new mongoose.Types.ObjectId(id)) } }, { slug: 1, productId: 1, canonical: 1 }, params),
    close: () => connection.close(),
  };
}

async function writeExportFile(destination, value) {
  await assertRealExportPath(destination);
  await mkdir(path.dirname(destination), { recursive: true });
  await assertRealExportPath(destination);
  const temporary = path.join(path.dirname(destination), `.seo-export-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
    await assertRealExportPath(destination);
    await rename(temporary, destination);
  } finally { await unlink(temporary).catch((error) => { if (error.code !== 'ENOENT') throw error; }); }
}

export async function runSeoCatalogExport(argv, { environment = process.env, log = console.log, openSource = openReadOnlySeoSource, writeOutput = writeExportFile } = {}) {
  const options = parseSeoExportArguments(argv);
  if (options.help) { log('Offline default: npm run seo:export. Authorized read only: --target local|staging|production --confirm-read --output local-data/approved-seo-export.json [--content-output local-data/approved-site-content.json]. Production additionally requires --confirm-production-read and the exact guarded production target. Uses explicit terminal MONGODB_URI; never loads .env, writes a database or creates indexes. Automated renewal uses the bounded public API instead.'); return null; }
  const output = options.output ? resolveSeoExportOutput(options.output) : null;
  const contentOutput = options.contentOutput ? resolveSeoExportOutput(options.contentOutput) : null;
  if (output && contentOutput === output) throw new Error('Catalog and content outputs must be different files');
  if (!options.confirmRead) {
    const report = { mode: 'dry-run', databaseConnected: false, databaseWrites: false, filesWritten: false, target: options.target, pageSize: SEO_PAGE_SIZE, maximumPages: SEO_MAX_PAGES, dotenvLoaded: false };
    log(JSON.stringify(report)); return report;
  }
  if (environment.NODE_ENV === 'production' && options.target !== 'production') throw new Error('Production SEO reads require the exact production target');
  const context = { target: options.target, nodeEnv: environment.NODE_ENV || 'development' };
  if (options.target === 'production') {
    if (environment.PRODUCTION_DATABASE_HOST !== SEO_PRODUCTION_HOST || environment.PRODUCTION_DATABASE_AUTHORIZED !== 'true' || environment.NODE_ENV !== 'production') throw new Error('Production SEO read context rejected');
    Object.assign(context, { productionDatabaseAuthorized: true, productionDatabaseHost: SEO_PRODUCTION_HOST });
  }
  const settings = { ...context, ...validateDatabaseUri(environment.MONGODB_URI, context) };
  await assertRealExportPath(output);
  if (contentOutput) await assertRealExportPath(contentOutput);
  const source = await openSource(environment.MONGODB_URI, settings);
  try {
    let mediaVerification;
    if (options.mediaVerification) {
      // Explicit ignored local artifact only; never read .env or contact media storage.
      const destination = resolveSeoExportOutput(options.mediaVerification);
      await assertRealExportPath(destination);
      const { readFile, stat } = await import('node:fs/promises');
      if (!(await stat(destination)).isFile() || (await stat(destination)).size > 10 * 1024 * 1024) throw new Error('Media verification artifact exceeds the allowed size');
      mediaVerification = JSON.parse(await readFile(destination, 'utf8'));
    }
    const result = await buildApprovedSeoExport(source, environment, { mediaVerification });
    await writeOutput(output, result.catalog);
    if (contentOutput) await writeOutput(contentOutput, result.content);
    const report = { mode: 'authorized-read-only-export', target: settings.target, dbName: settings.dbName, databaseWrites: false, indexesCreated: false, dotenvLoaded: false, pageSize: SEO_PAGE_SIZE, ...result.report, output: path.relative(SEO_PROJECT_ROOT, output).split(path.sep).join('/'), contentOutput: contentOutput ? path.relative(SEO_PROJECT_ROOT, contentOutput).split(path.sep).join('/') : null };
    log(JSON.stringify(report)); return report;
  } finally { await source.close(); }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runSeoCatalogExport(process.argv.slice(2)).catch((error) => {
    // Arbitrary driver, URI and file content errors are never printed.
    process.stderr.write(`${JSON.stringify({ ok: false, error: databaseDiagnostic(error), message: 'SEO export failed; check explicit local/staging target, authorized read flags and local-data output paths.' })}\n`);
    process.exitCode = 1;
  });
}
