import { supportsCatalogueAddOn } from '../commerce/signature-add-ons.js';
import { z } from 'zod';
import { Occasion } from '../models/Occasion.js';
import { Product } from '../models/Product.js';
import { GiftBoxComponentSetting } from '../models/GiftBoxComponentSetting.js';
import { getFixedComponent } from '../../../shared/gift-box/definitions.mjs';
import { initialOccasions } from '../../../shared/gifting.mjs';
import { mediaUrlForKey } from './public-presentation.js';
import { responsiveImageForKey } from './responsive-media.js';
import { validateMediaReferences } from './media.js';
import { assertDatabaseWriteAllowed } from '../config/database-safety.js';
import { env } from '../config/env.js';
import { prepareAdminRevision, revisionOf } from '../utils/admin-revision.js';
import { recordAdminAudit } from '../commerce/audit.js';

const error = (status, code, message) => Object.assign(new Error(message), { status, code });
const seed = slug => initialOccasions.find(item => item.slug === slug);
const slug = z.string().min(1).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const managedImage = z.string().regex(/^catalog-media\/v1\/[a-f0-9]{64}\.(?:webp|jpg|png)$/).nullable();
export function managedImageUrl(key) {
  return typeof key === 'string' && managedImage.safeParse(key).success ? mediaUrlForKey(key) : null;
}
const fields = { name: z.string().trim().min(1).max(100), active: z.boolean(), order: z.number().int().min(0).max(1000000), imageKey: managedImage };
export const occasionCreate = z.object({ slug, ...fields }).strict();
export const occasionPatch = z.object(fields).partial().extend({ expectedRevision: z.number().int().nonnegative() }).strict();
export const revisionInput = occasionPatch.pick({ expectedRevision: true });
function dto(row, admin) {
  const { slug, name, order, active, imageKey } = row;
  return { slug, name, order, active, imageUrl: managedImageUrl(imageKey), ...(admin ? { revision: row._id ? revisionOf(row) + 1 : 0, imageKey: imageKey ?? null } : {}) };
}
export async function listOccasions(admin = false) {
  const rows = new Map(initialOccasions.map(item => [item.slug, item]));
  for (const item of await Occasion.find({}).select('-membershipFence').lean().maxTimeMS(3000)) rows.set(item.slug, item);
  const ordered = [...rows.values()].filter(item => !item.retired && (admin || item.active))
    .sort((a,b) => a.order - b.order || a.slug.localeCompare(b.slug));
  if (admin || !ordered.length) return ordered.map(item => dto(item, admin));
  const { visibleProductFilter } = await import('./service.js');
  const slugs = ordered.map(item => item.slug);
  const products = await Product.aggregate([
    { $match: { ...await visibleProductFilter(), occasionSlugs: { $in: slugs } } },
    { $project: { occasionSlugs: { $setIntersection: [{ $cond: [{ $isArray: '$occasionSlugs' }, '$occasionSlugs', []] }, slugs] },
      mainImageKey: 1, hasImage: { $ne: [{ $ifNull: ['$mainImageKey', ''] }, ''] }, featured: 1, featuredOrder: 1, pricePiastres: 1 } },
    { $sort: { hasImage: -1, featured: -1, featuredOrder: 1, pricePiastres: -1, _id: 1 } },
    { $unwind: '$occasionSlugs' },
    { $group: { _id: '$occasionSlugs', count: { $sum: 1 }, imageKey: { $first: '$mainImageKey' } } },
  ]).option({ maxTimeMS: 3000 });
  const populated = new Map(products.map(row => [row._id, row]));
  return ordered.filter(item => populated.has(item.slug)).map(item => {
    const { count, imageKey } = populated.get(item.slug);
    const presentation = dto(item, false);
    const imageResponsive = !presentation.imageUrl && responsiveImageForKey(imageKey, mediaUrlForKey);
    return { ...presentation, productCount: count, imageUrl: presentation.imageUrl || mediaUrlForKey(imageKey), ...(imageResponsive && { imageResponsive }) };
  });
}
export async function visibleOccasion(slug) {
  const row = await Occasion.findOne({ slug }).select('retired active').lean().maxTimeMS(3000) || seed(slug);
  return Boolean(row?.active && !row.retired);
}
export async function saveOccasion(slug, input, actor, action) {
  assertDatabaseWriteAllowed(Occasion.db, env);
  try {
    return await Occasion.db.transaction(async session => {
      const stored = await Occasion.findOne({ slug }).session(session);
      const original = stored || seed(slug);
      if (action === 'created' && original) throw error(409, 'SLUG_TAKEN', 'That occasion slug is already reserved.');
      if (action !== 'created' && (!original || original.retired)) throw error(404, 'OCCASION_NOT_FOUND', 'Occasion unavailable.');
      const row = stored || new Occasion(original || {slug});
      if (stored && input.expectedRevision === 0) throw error(409, 'EDIT_CONFLICT', 'This occasion changed. Reload before saving.');
      if (action !== 'created') await prepareAdminRevision(row, stored ? input.expectedRevision - 1 : input.expectedRevision, { session });
      const { expectedRevision: _revision, ...changes } = input;
      if (action === 'deleted') {
        if (await Product.exists({ occasionSlugs: slug }).session(session)) throw error(409, 'OCCASION_IN_USE', 'Remove product assignments before deleting this occasion.');
        row.retired = true;
        row.active = false;
      } else {
        row.set(changes);
        await validateMediaReferences([row.imageKey], {session});
      }
      await row.save({ session });
      await recordAdminAudit(actor, { action: 'catalog.occasion.' + action, resourceType: 'occasion', resourceId: row._id, details: { slug } }, { session });
      return dto(row, true);
    });
  } catch (cause) {
    if (cause.code === 11000) throw error(409, 'EDIT_CONFLICT', 'This occasion changed. Reload before saving.');
    throw cause;
  }
}
export async function validateGiftingReferences(input, self, session) {
  for (const slug of input.occasionSlugs || []) {
    const initial = seed(slug);
    if (initial) await Occasion.updateOne({slug}, { $setOnInsert: initial }, {upsert: true, session});
    const result = await Occasion.updateOne({slug, retired: {$ne:true}}, {$inc:{membershipFence:1}}, {session, timestamps:false});
    if (!result.matchedCount) throw error(400, 'INVALID_OCCASION', 'Select an existing occasion.');
  }
  const ids = input.addOnProductIds || [];
  if (ids.length && (ids.includes(String(self)) || (await Product.find({_id:{$in:ids}, addOnEligible:true}).session(session).lean().maxTimeMS(3000)).filter(supportsCatalogueAddOn).length !== ids.length))
    throw error(400, 'INVALID_ADD_ON', 'Choose other catalog products eligible for add-ons.');
  const components = input.addOnComponentIds || [];
  if (components.length && (components.some(id => !eligibleComponent(id)) || await GiftBoxComponentSetting.countDocuments({componentId:{$in:components}}).session(session) !== components.length))
    throw error(400, 'INVALID_ADD_ON', 'Choose configured flowers, plush toys or chocolates.');
}
const eligibleComponent = id => ['flower','plush','chocolate'].includes(getFixedComponent(id)?.category);
export async function componentChoices() {
  const rows = await GiftBoxComponentSetting.find({}).select('componentId displayName').lean().maxTimeMS(3000);
  return rows.filter(row => eligibleComponent(row.componentId)).map(({componentId,displayName}) => ({id:componentId,name:displayName || componentId}));
}
