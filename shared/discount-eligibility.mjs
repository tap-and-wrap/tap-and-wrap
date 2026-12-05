export const discountFamilies = Object.freeze({
  signature: 'Signature Boxes',
  other: 'Other Gifts and products',
  gift_box_v2: 'Gift Box Builder',
  engraving: 'Standalone engraving',
  extras: 'Priced Signature extras',
});

export function discountEligibility(discount) {
  return discount.eligibilityMode ?? (discount.productIds?.length || discount.categoryIds?.length || discount.itemFamilies?.length ? 'restricted' : 'all');
}
