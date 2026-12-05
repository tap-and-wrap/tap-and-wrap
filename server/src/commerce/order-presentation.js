import { productEngravingSummary } from '../product-engraving/service.js';
import { isEngravingKind } from '../../../shared/engraving/definitions.mjs';
import { groupedOrder, groupedAccountingSummary } from './payment-groups.js';
import { engravingCollectionAllowed } from '../engraving/payment-policy.js';
import { validEngravingLine } from '../engraving/contracts.js';
import { orderItemTypes, orderActionLabel } from './order-list.js';
import { isFreePresentation } from '../../../shared/gift-box/presentation.mjs';
// Order snapshots contain Mixed fields for immutable historical records. Customer
// responses must explicitly select their public contract, never spread a record.
function pick(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(keys.filter(key => value[key] !== undefined).map(key => [key, value[key]]));
}
function configuredValues(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([key, entry]) => /^[a-z][a-z0-9_-]{0,79}$/i.test(key)
    && (typeof entry === 'string' || (Array.isArray(entry) && entry.every(id => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id))))));
}
function customization(value) {
  if (!value || typeof value !== 'object') return null;
  const result = pick(value, ['templateId', 'templateKey', 'templateName', 'kind', 'version', 'pricingMode', 'adjustmentPiastres']);
  result.fields = configuredValues(value.fields);
  result.selections = (value.selections || []).map(selection => pick(selection, ['groupKey', 'groupLabel', 'optionKey', 'label', 'componentId', 'componentName', 'quantity', 'unitAdjustmentPiastres']));
  if (value.engraving) {
    result.engraving = pick(value.engraving, ['type', 'otherDetails', 'text', 'adjustmentPiastres']);
    for (const key of ['engraving_material', 'engraving_font', 'engraving_placement']) {
      if (value.engraving[key]) result.engraving[key] = pick(value.engraving[key], ['key', 'label', 'adjustmentPiastres']);
    }
  }
  return result;
}
function state(value) { return pick(value, ['fulfillmentState', 'paymentState']); }
function personalizationDefinitions(value) {
  return (Array.isArray(value) ? value : []).slice(0, 32).filter(field => field && typeof field.key === 'string' && /^[a-z][a-z0-9_-]{0,49}$/.test(field.key)
    && typeof field.label === 'string' && field.label.length <= 160 && ['image', 'short_text', 'long_text', 'select'].includes(field.type)).map(field => pick(field, ['key', 'label', 'type', 'photoSlot', 'instructions']));
}
function giftBox(value, { admin }) {
  if (!value || !['gift-box-order-v1','gift-box-order-v2'].includes(value.snapshotVersion) || !Array.isArray(value.components)
    || value.components.length < 1 || value.components.length > 103
    || !value.components.every(component => component && typeof component === 'object' && typeof component.componentId === 'string'
      && typeof component.displayName === 'string' && ['box', 'flower', 'plush', 'chocolate', 'ribbon', 'gift_card'].includes(component.category)
      && ['quantityPerBox', 'quantityForLine'].every(key => Number.isSafeInteger(component[key]) && component[key] > 0)
      && ['unitPricePiastres', 'perBoxSubtotalPiastres', 'lineSubtotalPiastres'].every(key => Number.isSafeInteger(component[key]) && component[key] >= 0)
      && component.inventory?.owner === 'GiftBoxComponentSetting' && ['tracked', 'made_to_order', 'status_only'].includes(component.inventory.mode)
      && ['requiredQuantity', 'trackedDemand'].every(key => Number.isSafeInteger(component.inventory[key]) && component.inventory[key] >= 0))
    || value.components.filter(component => component.category === 'box').length !== 1
    || value.components.filter(component => component.category === 'ribbon').length > 1
    || !value.configuration || typeof value.configuration !== 'object' || !value.configuration.selection
    || !Array.isArray(value.configuration.selection.items) || !Array.isArray(value.configuration.placements)
    || !value.configuration.placements.every(item => item && typeof item.componentId === 'string' && typeof item.instanceId === 'string'
      && ['inside', 'beside'].includes(item.zone) && typeof item.regionId === 'string' && ['x', 'y'].every(key => Number.isFinite(item[key]) && item[key] >= 0 && item[key] <= 1)
      && Number.isSafeInteger(item.layer))
    || !Array.isArray(value.inventoryClaims)) return null;
  const components = (Array.isArray(value.components) ? value.components : []).slice(0, 103);
  const selected = component => pick(component, ['componentId', 'category', 'displayName', 'quantityPerBox', 'quantityForLine']);
  const configuration = value.configuration || {}, selection = configuration.selection || {};
  const ribbon = components.find(component => component.category === 'ribbon');
  if (Boolean(selection.ribbonId) !== Boolean(ribbon) || (ribbon && ribbon.componentId !== selection.ribbonId)) return null;
  const result = { snapshotVersion: value.snapshotVersion,
    box: selected(components.find(component => component.category === 'box')),
    items: components.filter(component => ['flower', 'plush', 'chocolate'].includes(component.category)).map(selected),
    ribbon: ribbon ? { ...selected(ribbon), ...pick(ribbon, ['colorHex']) } : null,
    giftCard: { selected: Boolean(selection.giftCard), ...(selection.giftCard ? pick(selection.giftCard, ['message']) : {}) },
    components: components.map(component => ({ ...pick(component, ['componentId', 'category', 'displayName', 'unit', 'quantityPerBox', 'quantityForLine', 'unitPricePiastres', 'perBoxSubtotalPiastres', 'lineSubtotalPiastres']),
      ...(admin ? { ...pick(component, ['priceApproval', 'priceApprovedBy', 'priceApprovedAt', 'settingsRevision']),
        inventory: pick(component.inventory, ['owner', 'componentId', 'mode', 'requiredQuantity', 'trackedDemand']) } : {}) })),
    artwork: { status: 'unavailable' },
    ...(value.snapshotVersion === 'gift-box-order-v2' && value.personalization && Array.isArray(value.personalization.photoPrints)
      && Array.isArray(value.personalization.engravings) ? { personalization: {
        version: value.personalization.version,
        photoCount: value.personalization.photoPrints.length,
        ...(value.personalization.sticker ? { sticker: pick(value.personalization.sticker, ['text','styleId','colorId','optionId','application','placement','pricePiastres']) } : {}),
        unitAdjustmentPiastres: value.personalization.unitAdjustmentPiastres,
        engravings: value.personalization.engravings.map(item => pick(item, ['text','styleId','colorId','surfaceOptionId','pricePiastres'])),
        ...(admin ? { photoPrints: value.personalization.photoPrints.map(item => pick(item, ['uploadId','printOptionId','zone','x','y','aspectRatio','pricePiastres'])) } : {}),
      } } : {}),
  };
  if (admin) {
    result.configurationId = value.configurationId;
    result.configuration = { ...pick(configuration, ['kind', 'contractVersion', 'catalogVersion', 'assetVersion', 'geometryVersion', 'draftGeometryVersion', 'coordinateSystem']),
      ...(isFreePresentation(configuration.presentationVersion) ? {presentationVersion:configuration.presentationVersion} : {}),
      ...(configuration.contractVersion === 'gift-box-commerce-v2' ? { ribbonPlacement: configuration.ribbonPlacement ? pick(configuration.ribbonPlacement, ['x','y','width','height','zone','layer']) : null } : {}),
      selection: { ...pick(selection, ['boxId', 'ribbonId']), items: (selection.items || []).map(item => pick(item, ['componentId', 'quantity'])),
        giftCard: selection.giftCard ? pick(selection.giftCard, ['componentId', 'message']) : null },
      placements: configuration.placements.map(item => pick(item, ['instanceId', 'componentId', 'x', 'y', 'zone', 'regionId', 'layer', 'width', 'height'])) };
    result.fulfillment = { physicalFitCertifiedByGeometry: false,
      policyReference: pick(value.fulfillment?.policyReference, ['contractVersion', 'policyId', 'policyVersion', 'boxId', 'approvedBy', 'approvedAt', 'catalogVersion', 'assetVersion', 'geometryVersion', 'draftGeometryVersion']) };
    result.inventoryClaims = (value.inventoryClaims || []).map(claim => pick(claim, ['kind', 'id', 'mode', 'quantity', 'consumedQuantity', 'settingsRevision']));
  }
  return result;
}
function orderLine(line, { admin, charges }) {
  if (isEngravingKind(line.kind)) {
    if (!validEngravingLine(line)) return { kind: 'unsupported', name: 'Engraving details unavailable' };
    const saved = line.engraving, spec = saved.specification;
    if (line.kind === 'engraving_service_v2') return { ...pick(line, ['kind','name','quantity','unitPricePiastres','lineTotalPiastres']), engraving: {
      snapshotVersion: saved.snapshotVersion, contractVersion: spec.contractVersion, itemKey: spec.itemKey, typeName: saved.configuration.name, description: spec.description, placement: spec.placement,
      placementLabel: spec.placement.kind === 'help' ? 'Help me choose the best placement' : saved.configuration.placements.find(value => value.id === spec.placement.placementId)?.label,
      layers: spec.design.layers.map(({ assetId, ...layer }) => { void assetId; return layer; }), fonts: saved.fonts, specialRequests: spec.specialRequests,
      fileRoles: ['surfacePhotoUploadId', ...spec.itemPhotoUploadIds.map((_, index) => `itemPhoto-${index}`), ...spec.design.layers.filter(layer => layer.type === 'image').map((_, index) => `artwork-${index}`)],
      ...(admin ? { placements: saved.configuration.placements } : {}), customerOwnedItem: true,
    } };
    return { ...pick(line, ['kind','name','quantity','unitPricePiastres','lineTotalPiastres']), engraving: { snapshotVersion: saved.snapshotVersion, typeName: saved.configuration.name, fileRoles: ['itemPhotoUploadId', ...(spec.surfacePhotoUploadId ? ['surfacePhotoUploadId'] : []), ...(spec.content.mode === 'personal' ? ['artworkUploadId'] : [])], itemKey: spec.itemKey, description: spec.description, placement: spec.placement, placementLabel: spec.placement.kind === 'help' ? 'Help me choose the best placement' : saved.configuration.placements.find(value => value.id === spec.placement.placementId)?.label, content: pick(spec.content, ['mode','text','fontId','iconId','subtype']), requestedAppearance: spec.requestedAppearance, specialRequests: spec.specialRequests, font: saved.font, icon: saved.icon, ...(admin ? { placements: saved.configuration.placements } : {}), customerOwnedItem: true } };
  }
  if (line.kind === 'gift_box_v2') return { ...pick(line, ['kind', 'name', 'quantity', 'unitPricePiastres', 'lineTotalPiastres']), giftBox: giftBox(line.giftBox, { admin }) };
  if (line.kind !== undefined && line.kind !== 'product') return { kind: 'unsupported', name: 'Order item details unavailable' };
  return { kind: 'product', ...pick(line, ['productId', 'name', 'slug', 'variantKey', 'variantLabel', 'sku', 'description', 'categoryId', 'subcategoryId', 'mainImageUrl', 'quantity', 'unitPricePiastres', 'lineTotalPiastres']),
    ...(admin && line.purchaseLineId ? { purchaseLineId: line.purchaseLineId } : {}),
    ...(Array.isArray(line.addOnItems) ? { baseUnitPricePiastres: line.baseUnitPricePiastres, addOnItems: line.addOnItems.map(extra =>
      {
        const snapshot = pick(extra, ['kind', 'id', 'name', 'variantKey', 'variantLabel', 'quantityPerBox', 'quantity', 'unitPricePiastres', 'priceState', 'imageUrl']);
        if (extra.priceState !== 'pending' || !line.purchaseLineId) return snapshot;
        const charge = charges.find(charge => charge.kind === 'pending_merchandise'
          && charge.merchandise?.hostLineId === line.purchaseLineId
          && String(charge.merchandise.productId) === String(extra.id)
          && (charge.merchandise.variantKey ?? null) === (extra.variantKey ?? null));
        return charge ? { ...snapshot, resolution: { state: charge.state,
          ...(charge.state === 'accepted' ? { unitPricePiastres: charge.unitPricePiastres } : {}) } } : snapshot;
      }) } : {}),
    ...(line.photoPurchase ? { photoPurchase: pick(line.photoPurchase, ['contractVersion','mode','configurationVersion','collectionKey','slots']) } : {}), personalization: configuredValues(line.personalization), personalizationDefinitions: personalizationDefinitions(line.personalizationDefinitions), customization: customization(line.customization), ...(line.productEngraving ? { productEngraving: productEngravingSummary(line.productEngraving) } : {}) };
}
export function presentOrderHistory(history = [], { admin = false } = {}) {
  return history.map(entry => ({ ...pick(entry, ['at', 'event']),
    actor: admin ? entry.actor : String(entry.actor || '').startsWith('admin:') ? 'admin' : ['customer', 'guest'].includes(entry.actor) ? entry.actor : undefined,
    ...(entry.from ? { from: state(entry.from) } : {}), ...(entry.to ? { to: state(entry.to) } : {}),
    // Legacy reason was ambiguously labelled "audit note". Never infer it is public.
    ...(typeof entry.publicReason === 'string' && entry.publicReason ? { reason: entry.publicReason, publicReason: entry.publicReason } : {}),
    ...(admin && entry.actionDetails ? { actionDetails: pick(entry.actionDetails, ['action', 'chargeId', 'amountPiastres', 'quantities', 'quotationVersion', 'collectionMethod', 'allowedPaymentMethods', 'pricing', 'accepted', 'acceptanceChannel', 'codAuthorized', 'reducePayable', 'exceptionConfirmed']) } : {}),
    ...(admin && (entry.internalNote || entry.reason) ? { internalNote: entry.internalNote || entry.reason } : {}),
  }));
}
export const approvedInstaPayDestination = '01060673073';
export function presentOrder(order, { admin = false } = {}) {
  const financial = groupedOrder(order) ? order.financialSummary || groupedAccountingSummary(order, []) : null;
  const merchandiseDue = order.financialSummary ? Math.max(0, order.financialSummary.merchandisePayablePiastres - order.financialSummary.merchandiseCollectedPiastres) : null;
  const rejected = order.paymentMethod === 'instapay' && order.paymentState === 'rejected';
  const publicRejection = rejected ? [...(order.history || [])].reverse().find(entry => (entry.to?.paymentState === 'rejected' || entry.event === 'payment_rejected') && typeof entry.publicReason === 'string' && entry.publicReason.trim())?.publicReason : null;
  const totals = { ...pick(order.totals, ['subtotalPiastres', 'discountPiastres', 'shippingPiastres', 'totalPiastres']),
    applied: (order.totals?.applied || []).map(value => pick(value, ['kind', 'id', 'name', 'code', 'applications', 'discountPiastres'])) };
  return { id: String(order._id), _id: String(order._id), orderNumber: order.orderNumber,
    ...(order.checkoutPayment ? { checkoutPayment: { reference: order.checkoutPayment.reference, destination: order.checkoutPayment.destination, amountPiastres: order.checkoutPayment.amountPiastres, ...(admin ? { senderName: order.checkoutPayment.senderName } : {}) } } : {}),
    customer: pick(order.customer, ['name', 'email', 'phone', 'governorate', 'address', 'addressVersion', 'city', 'street', 'building', 'floor', 'apartment', 'notes']),
    ...(order.delivery ? { delivery: { ...pick(order.delivery, ['method', 'date']), state: order.deliveryConfirmedAt ? 'confirmed' : 'requested' } } : {}),
    lines: (order.lines || []).map(line => orderLine(line, { admin, charges: order.charges || [] })),
    ...(order.paymentPolicyVersion ? { paymentPolicyVersion: order.paymentPolicyVersion } : {}),
    ...(order.engravingPaymentPolicy ? { engravingPaymentPolicy: order.engravingPaymentPolicy } : {}),
    collectionAuthorized: financial ? financial.collectionAuthorized : engravingCollectionAllowed(order),
    ...(financial ? {paymentObligations:financial.groups, merchandiseFulfillment:order.merchandiseFulfillment, paymentInstructionsByGroup:[...(order.checkoutPayment && financial.groups.every(group => order.checkoutPayment.allocations.some(part => part.scope === group.id && part.amountPiastres === group.outstandingPiastres) && group.authorized && group.method === 'instapay') ? [{id:'checkout',label:'Combined checkout transfer',amountPiastres:order.checkoutPayment.amountPiastres,outstandingPiastres:order.checkoutPayment.amountPiastres,authorized:true,method:'instapay'}] : financial.groups), ...financial.charges.filter(charge => charge.state === 'accepted')].filter(group => group.authorized && (group.method || group.collectionMethod) === 'instapay' && group.outstandingPiastres > 0 && !['cancelled','returned','delivery_failed'].includes(order.fulfillmentState)).map(group => ({scope:group.id,label:group.label,destination:order.checkoutPayment?.destination || approvedInstaPayDestination,amountPiastres:group.outstandingPiastres,orderReference:order.orderNumber,proofStatus:[...(order.proofHistory || [])].reverse().find(proof => (proof.scope === group.id || proof.scope === 'checkout' && order.checkoutPayment?.allocations.some(part => part.scope === group.id)))?.state || null}))} : {}),
    engravingWorkflow: order.engraving ? { ...(groupedOrder(order) ? {collectionMethod:order.engraving.collectionMethod, codCommitment:order.engraving.codCommitment ? pick(order.engraving.codCommitment, ['ownerAuthorizedAt','offeredAt','customerAccepted','acceptedAt','channel']) : null} : {}), collectionAuthorized: order.engraving.collectionAuthorized === true, items: (order.engraving.items || []).map(item => ({ ...pick(item, ['itemKey','stage','inCustody','receivedAt','returnedAt','returnArrangement']), ...(admin ? pick(item, ['condition','accessories','inspectionApproved']) : {}), proposal: item.proposal ? { ...pick(item.proposal, ['version','placementLabel','publicDetails','acceptedAt']), ...(admin ? pick(item.proposal, ['privateEvidence']) : {}) } : null, history: (item.history || []).map(entry => ({ ...pick(entry, ['action','at','publicReason']), ...(admin ? pick(entry, ['internalNote']) : {}) })) })) } : null,
    proofStatus: order.proofHistory?.at(-1)?.state || null,
    ...(order.pendingExtrasVersion ? { pendingExtrasVersion: order.pendingExtrasVersion } : {}),
    orderChannel: order.orderChannel || 'website', ...(admin && order.serviceRequestId ? { serviceRequestId: String(order.serviceRequestId) } : {}), allowedPaymentMethods: order.allowedPaymentMethods || [], accountingVersion: order.accountingVersion || 0, followUpDueAt: order.followUpDueAt, cancellationRequestedAt: order.cancellationRequestedAt,
    shipping: Number.isSafeInteger(order.totals?.shippingPiastres)
      ? { id: 'shipping', state: 'included_in_checkout', amountPiastres: order.totals.shippingPiastres, collectionMethod: order.paymentMethod }
      : [1, 2].includes(order.accountingVersion) ? (order.charges || []).filter(charge => charge.kind === 'shipping').map(charge => pick(charge, ['id', 'state', 'amountPiastres', 'collectionMethod', 'acceptedAt']))[0] : null,
    paymentInstructions: !groupedOrder(order) && engravingCollectionAllowed(order) && [1, 2].includes(order.accountingVersion) && order.orderChannel !== 'owner_quotation' && order.paymentMethod === 'instapay' && merchandiseDue > 0 && !['cancelled','returned','delivery_failed'].includes(order.fulfillmentState) ? { destination: order.checkoutPayment?.destination || approvedInstaPayDestination, amountPiastres: merchandiseDue, orderReference: order.orderNumber } : null,
    totals, paymentMethod: order.paymentMethod, paymentState: order.paymentState, fulfillmentState: order.fulfillmentState,
    history: presentOrderHistory(order.history, { admin }), createdAt: order.createdAt, updatedAt: order.updatedAt, revision: order.revision,
    canCancel: false, // Compatibility with storefronts cached before cancellation was retired.
    ...(rejected ? { paymentAttention: { code: 'PAYMENT_PROOF_REJECTED', message: 'Payment proof requires attention. Contact the store with your order reference before making another transfer.', publicReason: publicRejection || null, receiptReplacementEnabled: [1, 2].includes(order.accountingVersion) } } : {}),
    ...(admin ? { proofAvailable: Boolean(order.paymentProofId), ...(groupedOrder(order) ? {proofs:[...new Map((order.proofHistory || []).map(proof => [String(proof.uploadId),proof])).values()].map(proof => ({id:String(proof.uploadId),scope:proof.scope,state:proof.state}))} : {}), uploadIds: (order.uploadIds || []).map(String) } : {}),
  };
}
export function presentOrderSummary(order, { admin = false } = {}) {
  return { ...(order.delivery ? { delivery: { ...pick(order.delivery, ['method', 'date']), state: order.deliveryConfirmedAt ? 'confirmed' : 'requested' } } : {}), ...pick(order, ['orderNumber', 'paymentMethod', 'paymentState', 'fulfillmentState', 'createdAt', 'updatedAt', 'revision']),
    accountingVersion: order.accountingVersion || 0, financialSummary: pick(order.financialSummary, ['collectedPiastres', 'refundedPiastres', 'outstandingPiastres', 'unresolvedCharges', 'refundReviewRequired']), followUpDueAt: order.followUpDueAt,
    id: String(order._id), _id: String(order._id), totals: pick(order.totals, ['subtotalPiastres', 'discountPiastres', 'shippingPiastres', 'totalPiastres']),
    ...(admin ? { customer: pick(order.customer, ['name', 'governorate']), itemTypes: orderItemTypes(order), serviceStages: [...new Set((order.engraving?.items || []).map(item => item.stage))], actionRequired: orderActionLabel(order) } : {}) };
}
