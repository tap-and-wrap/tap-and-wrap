import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extraIncrementProblem } from './signature-extra-limits.mjs';

const policy = { maxRows: 40, maxPerBox: 80 };
const item = { id: 'fixture', kind: 'product', maxQuantity: 20, available: true };
const rows = (count, fields = {}) => Array.from({ length: count }, (_, index) =>
  ({ kind: 'product', id: 'other-' + index, quantity: 1, ...fields }));

test('distinguishes per-SKU, shared variant, and stock limits', () => {
  assert.equal(extraIncrementProblem(item, 19, [], policy, 1), null);
  assert.match(extraIncrementProblem(item, 20, [], policy, 1), /20 units/);
  assert.match(extraIncrementProblem({ ...item, sharedMaxQuantity: 3 }, 2,
    [{ ...item, variantKey: 'another', quantity: 1 }], policy, 1), /3 units/);
  assert.match(extraIncrementProblem({ ...item, stockLimit: 3 }, 1, [], policy, 2), /Only 3/);
});

test('uses separate bounds for choices, units and pending prices', () => {
  assert.match(extraIncrementProblem(item, 0, rows(40), policy, 1), /different extras/);
  assert.match(extraIncrementProblem(item, 0, rows(4, { quantity: 20 }), policy, 1), /80 extras per box/);
  assert.match(extraIncrementProblem({ ...item, priceState: 'pending' }, 0,
    rows(20, { priceState: 'pending' }), policy, 1), /20 extras requiring price confirmation/);
  assert.equal(extraIncrementProblem({ ...item, priceState: 'pending' }, 1,
    rows(19, { priceState: 'pending' }), policy, 1), null);
  assert.match(extraIncrementProblem(item, 0, rows(2), { maxPerBox: 2 }, 1), /2 extras per box/);
});
