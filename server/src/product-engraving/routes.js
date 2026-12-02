import { Router } from 'express';
import { z } from 'zod';
import { Order } from '../models/Order.js';
import { commerceError } from '../commerce/errors.js';
export const productEngravingRoutes = Router(), adminProductEngravingRoutes = Router();
const reply = (res, data) => res.json({ ok: true, data }), id = z.string().regex(/^[a-f0-9]{24}$/i);
productEngravingRoutes.all(['/product-engraving/price', '/product-engraving/quote', '/product-engraving/cart/:lineId'], () => {
  throw commerceError(410, 'PRODUCT_ENGRAVING_RETIRED', 'Product engraving has been discontinued.');
});
async function orderDesign(req, res, admin) {
  const order = await Order.findOne({ _id: id.parse(req.params.id), ...(admin ? {} : { owner: req.commerceOwner }) }).select('lines').lean().maxTimeMS(3000), index = z.coerce.number().int().min(0).max(29).parse(req.params.index), line = order?.lines[index];
  if (!line?.productEngraving) throw commerceError(404, 'ORDER_NOT_FOUND', 'This product design is unavailable.');
  reply(res, { snapshot: line.productEngraving });
}
productEngravingRoutes.get('/orders/:id/product-engraving/:index', (req, res) => orderDesign(req, res, false));
adminProductEngravingRoutes.get('/orders/:id/product-engraving/:index', (req, res) => orderDesign(req, res, true));
