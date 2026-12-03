import { publicContacts } from '../../../shared/storefront-content.mjs';
import { productHref } from '../../../shared/product-paths.mjs';
export function whatsappUrl(phone) {
  if (typeof phone !== 'string' || !/^(?:\+20|0)1[0125]\d{8}$/.test(phone)) return null;
  return `https://wa.me/${phone.replace(/^\+20/, '20').replace(/^0/, '20')}`;
}

export function productEnquiryUrl(product, extras = [], variant = '') {
  const address = publicContacts.website + productHref(product);
  return whatsappUrl(publicContacts.whatsapp) + '?text=' + encodeURIComponent('Hello Tap & Wrap, please confirm the price and availability of ' + product.name + ': ' + address + (variant ? '\nSelected option: ' + variant : '') + (extras.length ? '\nExtras per box: ' + extras.slice(0, 5).join(', ') : ''));
}
