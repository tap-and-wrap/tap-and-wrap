import source from './signature-source.json' with { type: 'json' };

export const withdrawnIdentity = 'B6-BOX-050';
export const sourceDepartment = 'Gifts & Occasions';
export const packagingCategory = 'Boxes Gifts / Gift Packaging';
export const sourceCategories = new Map(Object.entries(source).flatMap(([category, ids]) => ids.map(id => [id, category])));
const candidates = Object.entries(source).filter(([category]) => category !== packagingCategory)
  .map(([category, ids]) => [category, ids.filter(id => id !== withdrawnIdentity)]);

export function commercialCollection(product) {
  if (product.commercialCollection) return product.commercialCollection;
  const child = sourceCategories.get(product.externalCatalogId);
  return child && product.externalCatalogId !== withdrawnIdentity && child !== packagingCategory
    && product.catalogSource?.mainCategory === sourceDepartment && product.catalogSource?.subcategory === child ? 'signature' : 'other';
}

export function collectionFilter(value) {
  const inferred = { $or: candidates.map(([category, ids]) => ({
    externalCatalogId: { $in: ids }, 'catalogSource.mainCategory': sourceDepartment, 'catalogSource.subcategory': category,
  })) };
  return { $or: [{ commercialCollection: value }, { commercialCollection: null, ...(value === 'signature' ? inferred : { $nor: [inferred] }) }] };
}
