import { addOnSettingsInput, getAddOnSettings, saveAddOnSettings } from '../commerce/signature-add-ons.js';
import { Router } from 'express';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { csrfProtection } from '../middleware/csrf.js';
import { requireCatalogDatabase } from './catalog.routes.js';
import {
  listProducts, getAdminProduct, getAdminProductPreview, createProduct, updateProduct, updateProductInventory,
  listCategories, getAdminCategory, createCategory, updateCategory,
} from '../catalog/service.js';
import {
  parseInput, parseObjectId, adminProductQuerySchema, adminCategoryQuerySchema,
  createProductSchema, updateProductSchema, inventoryUpdateSchema, publicationSchema,
  createCategorySchema, updateCategorySchema,
} from '../catalog/validation.js';
import { requireAdminPreview } from '../catalog/staging-preview.js';

import { componentChoices, listOccasions, saveOccasion, occasionCreate, occasionPatch, revisionInput } from '../catalog/gifting.js';
import { parseSlug } from '../catalog/validation.js';
const router = Router();
router.use(requireCatalogDatabase, requireAuth, requireAdmin);

router.get('/signature-add-ons', async (_req,res) => res.json({ ok: true, data: await getAddOnSettings() }));
router.patch('/signature-add-ons', csrfProtection, async (req,res) =>
  res.json({ ok: true, data: await saveAddOnSettings(parseInput(addOnSettingsInput,req.body), req.user) }));

router.get('/occasions', async (_req,res) => res.json({ok:true,data:{occasions:await listOccasions(true)}}));
router.get('/add-on-components', async (_req,res) => res.json({ok:true,data:{components:await componentChoices()}}));
router.post('/occasions', csrfProtection, async (req,res) => {
  const input = parseInput(occasionCreate, req.body);
  res.status(201).json({ok:true,data:{occasion:await saveOccasion(input.slug,input,req.user,'created')}});
});
router.patch('/occasions/:slug', csrfProtection, async (req,res) => res.json({ok:true,data:{occasion:await saveOccasion(parseSlug(req.params.slug),parseInput(occasionPatch,req.body),req.user,'updated')}}));
router.post('/occasions/:slug/retire', csrfProtection, async (req,res) => res.json({ok:true,data:{occasion:await saveOccasion(parseSlug(req.params.slug),parseInput(revisionInput,req.body),req.user,'deleted')}}));

router.get('/products', async (req, res) => {
  res.json({ ok: true, data: await listProducts(parseInput(adminProductQuerySchema, req.query), { admin: true }) });
});

router.get('/products/:id', async (req, res) => {
  res.json({ ok: true, data: { product: await getAdminProduct(parseObjectId(req.params.id)) } });
});

router.get('/products/:id/preview', requireAdminPreview, async (req, res) => {
  res.set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Vary': 'Cookie' });
  res.json({ ok: true, data: { product: await getAdminProductPreview(parseObjectId(req.params.id)) } });
});

router.post('/products', csrfProtection, async (req, res) => {
  const product = await createProduct(parseInput(createProductSchema, req.body), { actor: req.user });
  res.status(201).json({ ok: true, data: { product } });
});

router.patch('/products/:id', csrfProtection, async (req, res) => {
  const product = await updateProduct(parseObjectId(req.params.id), parseInput(updateProductSchema, req.body), { actor: req.user });
  res.json({ ok: true, data: { product } });
});

router.patch('/products/:id/inventory', csrfProtection, async (req, res) => {
  const { expectedRevision, ...inventory } = parseInput(inventoryUpdateSchema, req.body);
  res.json({ ok: true, data: { product: await updateProductInventory(parseObjectId(req.params.id), { inventory, expectedRevision }, { actor: req.user }) } });
});

router.patch('/products/:id/publication', csrfProtection, async (req, res) => {
  res.json({ ok: true, data: { product: await updateProduct(parseObjectId(req.params.id), parseInput(publicationSchema, req.body), { actor: req.user }) } });
});

router.get('/categories', async (req, res) => {
  res.json({ ok: true, data: await listCategories(parseInput(adminCategoryQuerySchema, req.query), { admin: true }) });
});

router.get('/categories/:id', async (req, res) => {
  res.json({ ok: true, data: { category: await getAdminCategory(parseObjectId(req.params.id)) } });
});

router.post('/categories', csrfProtection, async (req, res) => {
  res.status(201).json({ ok: true, data: { category: await createCategory(parseInput(createCategorySchema, req.body), { actor: req.user }) } });
});

router.patch('/categories/:id', csrfProtection, async (req, res) => {
  res.json({ ok: true, data: { category: await updateCategory(parseObjectId(req.params.id), parseInput(updateCategorySchema, req.body), { actor: req.user }) } });
});

export default router;
