import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluatePromotions } from '../src/commerce/promotions.js';
import { initialPaymentGroups } from '../src/commerce/payment-groups.js';
import { UPFRONT_ENGRAVING_POLICY } from '../../shared/engraving/definitions.mjs';

const signature = { kind: 'product', productId: 'signature', categoryId: 'boxes', commercialCollection: 'signature',
  quantity: 1, unitPricePiastres: 266000, lineTotalPiastres: 266000, promotionalUnitPricePiastres: 200000,
  addOnItems: [{ kind: 'product', id: 'extra', quantity: 1, unitPricePiastres: 66000 },
    { kind: 'product', id: 'pending', priceState: 'pending', quantity: 3, unitPricePiastres: null }],
  inventoryClaims: [{ kind: 'product', id: 'extra', categoryIds: ['extra-category'] }] };
const builder = { kind: 'gift_box_v2', quantity: 1, unitPricePiastres: 120000, lineTotalPiastres: 120000 };
const engraving = { kind: 'engraving_service_v2', quantity: 1, unitPricePiastres: 30000, lineTotalPiastres: 30000 };
const cart = [signature, builder, engraving];
const code = changes => ({ _id: 'fixture', code: 'FIXTURE10', name: 'Isolated fixture discount', active: true,
  kind: 'percentage', value: 1000, minimumSubtotalPiastres: 0, ...changes });
const evaluate = (lines, changes) => evaluatePromotions(lines, [], code(changes));
const amounts = result => [result.qualifyingSubtotalPiastres, result.discountPiastres, result.totalPiastres];

test('approved mixed arithmetic includes priced extras and excludes pending extras and later delivery', () => {
  const result = evaluate(cart, { minimumSubtotalPiastres: 400000 });
  assert.deepEqual(amounts(result), [416000, 41600, 374400]);
  assert.equal(result.subtotalPiastres, 416000);
  assert.equal(result.engravingDiscountPiastres, 3000);
  const groups = initialPaymentGroups(cart, result, 'instapay', UPFRONT_ENGRAVING_POLICY, result.engravingDiscountPiastres);
  assert.deepEqual(groups.map(group => [group.id, group.amountPiastres]), [['merchandise', 347400], ['engraving', 27000]]);
  assert.deepEqual(amounts(evaluate([builder])), [120000, 12000, 108000]);
  assert.deepEqual(amounts(evaluate([engraving])), [30000, 3000, 27000]);
  assert.deepEqual([1, 2, 3].map(quantity => {
    const line = { ...signature, quantity, lineTotalPiastres: signature.unitPricePiastres * quantity };
    return amounts(evaluate([line]));
  }), [[266000, 26600, 239400], [532000, 53200, 478800], [798000, 79800, 718200]]);
});

test('fixed and capped discounts reconcile all eligible scopes with deterministic integer rounding', () => {
  for (const changes of [{ kind: 'fixed', value: 33333 }, { maximumDiscountPiastres: 33333 }]) {
    const result = evaluate(cart, changes);
    assert.deepEqual(amounts(result), [416000, 33333, 382667]);
    assert.equal(result.engravingDiscountPiastres, 2403);
    assert.deepEqual(initialPaymentGroups(cart, result, 'cod', UPFRONT_ENGRAVING_POLICY, result.engravingDiscountPiastres)
      .map(group => group.amountPiastres), [355070, 27597]);
  }
  const zero = evaluate([engraving], { kind: 'fixed', value: 35000 });
  assert.deepEqual(amounts(zero), [30000, 30000, 0]);
  assert.equal(initialPaymentGroups([engraving], zero, 'instapay', UPFRONT_ENGRAVING_POLICY, zero.engravingDiscountPiastres)[0].amountPiastres, 0);
});

test('restricted minimum, family intersection, and legacy IDs use the qualifying portion only', () => {
  const targets = { productIds: ['signature'], categoryIds: ['extra-category'] };
  assert.deepEqual(amounts(evaluate(cart, targets)), [200000, 20000, 396000]);
  assert.throws(() => evaluate(cart, { ...targets, minimumSubtotalPiastres: 200001 }),
    { code: 'DISCOUNT_MINIMUM', minimumSubtotalPiastres: 200001, qualifyingSubtotalPiastres: 200000 });
  assert.deepEqual(amounts(evaluate(cart, { eligibilityMode: 'restricted', itemFamilies: ['extras'], ...targets })),
    [66000, 6600, 409400]);
  assert.deepEqual(amounts(evaluate(cart, { eligibilityMode: 'restricted', itemFamilies: ['extras', 'gift_box_v2'] })),
    [186000, 18600, 397400]);
  assert.throws(() => evaluate(cart, { eligibilityMode: 'restricted' }), { code: 'DISCOUNT_INELIGIBLE' });
  assert.throws(() => evaluate(cart, { eligibilityMode: 'restricted', itemFamilies: ['extras'], productIds: ['signature'] }),
    { code: 'DISCOUNT_INELIGIBLE' });
});
