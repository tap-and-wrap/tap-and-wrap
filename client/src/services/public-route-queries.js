import { getProduct, listProducts } from './catalog.js';
import { catalogApiParams, readShopRoute } from '../utils/catalog.js';

export { readShopRoute };

export function shopProductsQuery(params, fetchProducts = listProducts) {
  return {
    queryKey: ['catalog', 'products', params],
    queryFn: ({ signal }) => fetchProducts(catalogApiParams(params), signal),
  };
}

export function productDetailQuery(slug) {
  return {
    queryKey: ['catalog', 'product', slug],
    queryFn: ({ signal }) => getProduct(slug, signal),
  };
}

export function coldCatalogQuery({ pathname, search }) {
  if (/^\/shop\/?$/.test(pathname)) {
    const { params, priceErrors } = readShopRoute(new URLSearchParams(search));
    return Object.keys(priceErrors).length ? null : shopProductsQuery(params);
  }
  const product = /^\/products\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(pathname);
  return product ? productDetailQuery(product[1]) : null;
}
