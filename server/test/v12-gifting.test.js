import test from 'node:test';
import assert from 'node:assert/strict';
import { commercialCollection, sourceCategories, sourceDepartment, withdrawnIdentity } from '../src/catalog/commercial-collection.js';
import { planGifting } from '../src/catalog/plan-gifting.js';
import { publicProductCard } from '../src/catalog/public-presentation.js';
import { publicProductQuerySchema, updateProductSchema } from '../src/catalog/validation.js';
import { occasionCreate } from '../src/catalog/gifting.js';
import { budgets } from '../../shared/gifting.mjs';

function snapshot() {
  const categories = [{_id:'root',name:sourceDepartment,active:true}];
  const products = [];
  for (const [id,subcategory] of sourceCategories) {
    if (!categories.some(row => row._id === subcategory)) categories.push({_id:subcategory,parentId:'root',name:subcategory,active:true});
    products.push({_id:id,externalCatalogId:id,categoryId:'root',subcategoryId:subcategory,
      catalogSource:{mainCategory:sourceDepartment,subcategory},visibility:id === withdrawnIdentity ? 'withdrawn':'public'});
  }
  for (let i=0;i<1505;i++) products.push({_id:'other-'+i,categoryId:'root',visibility:'public'});
  return {database:'tapandwrap_production',cluster:'taw-production',categories,products,occasions:[],componentSettings:[]};
}
test('audited source group produces 85 / 1509 / 1 with an idempotent, field-only plan',() => {
  const data = snapshot(), original = structuredClone(data);
  const result = planGifting(data,'production');
  assert.deepEqual(result.counts,result.auditBaseline);
  assert.deepEqual(original,data);
  assert.equal(result.auditedMembers,90);
  assert.equal(result.changes.length,1594);
  assert.equal(result.createOccasions.length,6);
  for (const change of result.changes) {
    assert.notEqual(change.match.externalCatalogId,withdrawnIdentity);
    assert.deepEqual(Object.keys(change.set),['commercialCollection']);
    Object.assign(data.products.find(row => row._id === change.match._id),change.set);
  }
  data.occasions = result.createOccasions;
  const again = planGifting(data,'production');
  assert.deepEqual(again.changes,[]); assert.deepEqual(again.createOccasions,[]);
});
test('rejects misidentified target, broken references and withdrawn drift; preserves explicit classifications',() => {
  const data = snapshot(), first = data.products[0];
  assert.throws(() => planGifting(data,'staging'),/target/);
  first.commercialCollection = 'other';
  assert.equal(commercialCollection(first),'other');
  assert.ok(!planGifting(data,'production').changes.some(row => row.match._id === first._id));
  first.occasionSlugs = ['missing'];
  assert.throws(() => planGifting(data,'production'),/occasion/);
  first.occasionSlugs = [];
  first.subcategoryId = 'missing';
  assert.throws(() => planGifting(data,'production'),/relationship/);
  const changed = snapshot();changed.products.find(row => row.externalCatalogId === withdrawnIdentity).visibility = 'public';
  assert.throws(() => planGifting(changed,'production'),/Withdrawn/);
});
test('legacy unpriced cards expose enquiry state and exclude source metadata and nominal compare-at',() => {
  const base = {_id:'x',name:'Fixture',slug:'example',visibility:'public',compareAtPiastres:20000};
  const card = publicProductCard(base);
  assert.equal(card.commercialCollection,'other');assert.equal(card.pricePiastres,null);assert.equal(card.orderingAvailable,false);
  assert.equal(publicProductCard({...base,pricePiastres:15000}).compareAtPiastres,null);
  assert.equal(Object.hasOwn(card,'catalogSource'),false);
  assert.equal(commercialCollection({...base,externalCatalogId:'B6-BOX-054'}),'other');
});
test('bounded, nonoverlapping budget ranges and strict gifting writes',() => {
  assert.equal(Number(budgets[0].maxPrice)+1,Number(budgets[1].minPrice));
  assert.equal(Number(budgets[1].maxPrice)+1,Number(budgets[2].minPrice));
  assert.equal(publicProductQuerySchema.parse({collection:'signature',limit:'40'}).limit,20);
  assert.equal(publicProductQuerySchema.safeParse({collection:'unknown'}).success,false);
  assert.equal(updateProductSchema.safeParse({expectedRevision:0,occasionSlugs:['birthday','birthday']}).success,false);
  assert.equal(updateProductSchema.safeParse({contents:[{label:'Flower',quantity:1}]}).success,false);
  assert.equal(occasionCreate.safeParse({slug:'new-baby',name:'New Baby',active:true,order:1,imageKey:'private/customer.jpg'}).success,false);
});
