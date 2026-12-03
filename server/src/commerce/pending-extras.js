import { randomUUID } from 'node:crypto';
import { commerceError, checkedMoney } from './errors.js';
import { Product } from '../models/Product.js';
import { compatiblePendingExtraProduct, signatureProductStockFilter } from './signature-add-ons.js';
import { consumeInventory, restockInventory } from './inventory.js';

export const PENDING_EXTRAS_VERSION = 'pending-signature-extras-v1';
export const pendingExtras = lines => lines.flatMap(line => (line.addOnItems || [])
  .filter(extra => extra.priceState === 'pending').map(extra => ({ ...extra, hostId: line.productId, hostLineId: line.id, hostName: line.name })));

export const isPendingMerchandise = charge => charge?.kind === 'pending_merchandise';
export const unresolvedCharge = charge => ['pending', 'offered', 'declined', 'expired'].includes(charge.state);

export function makePendingCharges(extras, now) {
  if (extras.length > 20) throw commerceError(409, 'PENDING_EXTRAS_LIMIT', 'Choose at most 20 items requiring separate price confirmation per order.');
  return extras.map(extra => ({
    id: randomUUID(), kind: 'pending_merchandise', label: [extra.name, extra.variantLabel].filter(Boolean).join(' / ').slice(0, 120),
    state: 'pending', amountPiastres: null, collectionMethod: null, createdAt: now,
    merchandise: {
      productId: extra.id, variantKey: extra.variantKey || null, variantLabel: extra.variantLabel || null,
      hostId: extra.hostId, hostLineId: extra.hostLineId, hostName: extra.hostName, name: extra.name, imageUrl: extra.imageUrl,
      quantity: extra.quantity, quantityPerBox: extra.quantityPerBox, categoryIds: extra.categoryIds,
      inventoryMode: extra.inventoryMode, holdMinutes: extra.holdMinutes,
    },
    reservation: { state: 'held', expiresAt: new Date(now.getTime() + extra.holdMinutes * 60_000) },
  }));
}

export function presentPendingCharge(charge, admin = false) {
  if (!isPendingMerchandise(charge)) return {};
  const { hostName, name, variantLabel, imageUrl, quantity, quantityPerBox } = charge.merchandise;
  return { merchandise: { hostName, name, variantLabel, imageUrl, quantity, quantityPerBox },
    unitPricePiastres: charge.unitPricePiastres ?? null,
    ...(admin ? { hostLineId: charge.merchandise.hostLineId, reservation: charge.reservation, acceptedBy: charge.acceptedBy } : {}) };
}

function claimFor(charge) {
  const item = charge.merchandise;
  return { kind: 'product', id: item.productId, variantKey: item.variantKey, quantity: item.quantity,
    mode: item.inventoryMode, categoryIds: item.categoryIds, pendingPrice: true,
    consumedQuantity: item.inventoryMode === 'tracked' ? item.quantity : 0 };
}

export function remainingInventoryClaims(order) {
  if (order.pendingExtrasVersion !== PENDING_EXTRAS_VERSION) return order.inventoryClaims || [];
  const key = claim => JSON.stringify([claim.kind, String(claim.id), claim.variantKey || null]);
  const returned = new Map();
  for (const charge of order.charges) {
    if (!isPendingMerchandise(charge) || charge.reservation.state !== 'released') continue;
    const claim = claimFor(charge);
    returned.set(key(claim), (returned.get(key(claim)) || 0) + claim.quantity);
  }
  return order.inventoryClaims.map(claim => {
    const amount = returned.get(key(claim)) || 0;
    if (!amount) return claim;
    if (amount > claim.quantity) throw commerceError(409, 'PENDING_INVENTORY_REVIEW', 'The pending inventory history requires review.');
    return { ...claim, quantity: claim.quantity - amount,
      consumedQuantity: claim.mode === 'tracked' ? claim.consumedQuantity - amount : 0 };
  });
}

export async function updatePendingCharge(charge, input, actor, now, session) {
  const fail = message => { throw commerceError(409, 'PENDING_ITEM_REVIEW', message); };
  const expired = now >= new Date(charge.reservation.expiresAt);
  const held = charge.reservation.state === 'held';
  if (input.action === 'pending_offer') {
    if (!held || expired || !['pending', 'offered'].includes(charge.state)) fail('Reacquire the item’s hold before quoting a price.');
    Object.assign(charge, { state: 'offered', pricing: 'quoted', unitPricePiastres: input.unitPricePiastres,
      amountPiastres: checkedMoney(input.unitPricePiastres * charge.merchandise.quantity),
      collectionMethod: input.collectionMethod, allowedPaymentMethods: [input.collectionMethod],
      quotationVersion: (charge.quotationVersion || 0) + 1, quotedAt: now });
  } else if (input.action === 'pending_accept') {
    if (!held || expired || charge.state !== 'offered' || input.quotationVersion !== charge.quotationVersion) fail('Confirm the current offered price and active inventory hold.');
    Object.assign(charge, { state: 'accepted', acceptedAt: now, acceptanceChannel: 'whatsapp', acceptedBy: String(actor._id),
      reservation: { ...charge.reservation, state: 'committed', committedAt: now } });
  } else if (input.action === 'pending_reacquire') {
    if (charge.state !== 'expired' || charge.reservation.state !== 'released') fail('Only expired, released items can reacquire stock.');
    const claim = claimFor(charge);
    const product = await Product.findOne({ ...signatureProductStockFilter(), _id: claim.id }).session(session).lean().maxTimeMS(3000);
    const actualCategories = [product?.categoryId, product?.subcategoryId].filter(Boolean).map(String);
    if (!product || !compatiblePendingExtraProduct(product) || actualCategories.length !== claim.categoryIds.length
      || actualCategories.some((id, index) => id !== claim.categoryIds[index])) fail('The item or its eligibility changed. Resolve it with the customer.');
    await consumeInventory([{ inventoryClaims: [claim] }], [], session);
    Object.assign(charge, { state: 'pending', unitPricePiastres: null, amountPiastres: null, collectionMethod: null,
      allowedPaymentMethods: [], reservation: { state: 'held', expiresAt: new Date(now.getTime() + charge.merchandise.holdMinutes * 60_000) } });
  } else {
    if (charge.state === 'accepted' || charge.state === 'removed' || (input.action === 'pending_expire' && (!held || !expired))) fail('Only an unresolved eligible hold can be released.');
    if (held) await restockInventory({ inventoryClaims: [claimFor(charge)] }, session);
    Object.assign(charge, { state: input.action === 'pending_expire' ? 'expired' : 'removed',
      amountPiastres: null, unitPricePiastres: null, collectionMethod: null, allowedPaymentMethods: [],
      reservation: { ...charge.reservation, state: 'released', releasedAt: charge.reservation.releasedAt || now } });
  }
}
