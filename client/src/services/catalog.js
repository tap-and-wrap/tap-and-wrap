import { api, readPublicStartup, safePost, safePatch } from './api.js';
import { productListParams } from '../utils/catalog.js';

async function get(path, params, signal, headers) {
  try {
    if (!headers && /^\/public\/products(?:\/|$)/.test(path)) {
      const startup = await readPublicStartup(path, params, signal);
      if (startup) return startup;
    }
    const response = await api.get(path, { params, signal, headers });
    return response.data.data;
  } catch (error) {
    if (signal?.aborted || error.code === 'ERR_CANCELED' || !path.startsWith('/public/')) throw error;
    const publicError = new Error(error.response?.status === 404 ? 'This product or category is not available.' : 'Please try again in a moment.');
    publicError.status = error.response?.status;
    throw publicError;
  }
}
export const listProducts = (params = {}, signal, { searchEventId } = {}) => get('/public/products', productListParams(params), signal, searchEventId ? { 'x-search-event-id': searchEventId } : undefined);
export const listOccasions = signal => get('/public/occasions', undefined, signal);
export const giftFacets = signal => get('/public/gift-facets', undefined, signal);
export const getProduct = (slug, signal) => get(`/public/products/${encodeURIComponent(slug)}`, undefined, signal);
export const getCategory = (slug, signal) => get(`/public/categories/${encodeURIComponent(slug)}`, undefined, signal);
export const listCategories = (params = {}, signal) => get('/public/categories', { ...params, limit: Math.min(params.limit ?? 20, 20) }, signal);
// Bound requests to the API's twenty-item / two-hundred-page contract.
export async function listCategoryChildren(parent, signal) {
  const categories = [];
  for (let page = 1; page <= 200; page++) {
    const result = await listCategories({ parent, page, limit: 20, includeProductCounts: false }, signal);
    const pages = result.pagination?.pages;
    if (!Number.isInteger(pages) || pages < 0 || pages > 200) throw new Error('Subcategories could not be loaded.');
    categories.push(...result.categories);
    if (page >= pages) return { categories };
  }
  throw new Error('Subcategories could not be loaded.');
}
export const listAdminProducts = (params = {}, signal) => get('/admin/products', { includePriceRange: false, ...params, limit: Math.min(params.limit ?? 20, 20) }, signal);
export const getAdminProduct = (id, signal) => get(`/admin/products/${encodeURIComponent(id)}`, undefined, signal);
export const getAdminProductPreview = (id, signal) => get(`/admin/products/${encodeURIComponent(id)}/preview`, undefined, signal);
export const listAdminCategories = (params = {}, signal) => get('/admin/categories', { ...params, limit: Math.min(params.limit ?? 20, 20) }, signal);
export const getCurrentUser = signal => get('/auth/me', undefined, signal);
export const verifyAdmin = signal => get('/admin/ping', undefined, signal);
export async function saveAdminProduct(id, payload) {
  const response = id ? await safePatch(`/admin/products/${encodeURIComponent(id)}`, payload) : await safePost('/admin/products', payload);
  return response.data.data;
}
