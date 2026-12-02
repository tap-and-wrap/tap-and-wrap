import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { once } from 'node:events';
import { app } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Product } from '../src/models/Product.js';
import { CatalogMedia } from '../src/models/CatalogMedia.js';
import { GiftBoxComponentSetting } from '../src/models/GiftBoxComponentSetting.js';
import { Category } from '../src/models/Category.js';
import { User } from '../src/models/User.js';
import { Session } from '../src/models/Session.js';
import { newSessionToken, hashSession, makeCsrfToken } from '../src/utils/tokens.js';
import { startTestDatabase } from './helpers/database.js';

// All names, prices and approvals below belong solely to this disposable test database.
describe('Stage 1 gifting API contracts', { concurrency: false }, () => {
  let database;
  let server;
  let baseUrl;
  let main;
  let child;
  let adminHeaders;
  const originalMediaBase = process.env.CATALOG_MEDIA_BASE_URL;

  async function request(path, { method = 'GET', headers = {}, body } = {}) {
    const response = await fetch(`${baseUrl}/api/v1${path}`, {
      method, headers: { ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const payload = await response.json();
    return { status: response.status, body: payload.data ?? payload };
  }

  function ready(slug, overrides = {}) {
    return {
      name: `Fixture ${slug}`, slug, description: 'Isolated fixture description',
      categoryId: main._id, subcategoryId: child._id,
      mainImageKey: `fixtures/${slug}.webp`, galleryKeys: [`fixtures/${slug}.webp`, `fixtures/${slug}-detail.webp`],
      pricePiastres: 1000, priceApproved: true, reviewRequired: false, visibility: 'public', status: 'ready',
      inventory: { mode: 'tracked', quantity: 10, approved: true, available: true },
      ...overrides,
    };
  }

  before(async () => {
    database = await startTestDatabase({ models: [User, Session], transactions: true });
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (originalMediaBase === undefined) delete process.env.CATALOG_MEDIA_BASE_URL;
    else process.env.CATALOG_MEDIA_BASE_URL = originalMediaBase;
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (database) await database.stop();
  });

  beforeEach(async () => {
    delete process.env.CATALOG_MEDIA_BASE_URL;
    await Promise.all([Product.deleteMany({}), Category.deleteMany({}), User.deleteMany({}), Session.deleteMany({})]);
    main = await Category.create({ name: 'Phase 1B fixture category', slug: 'phase1b-fixture', featured: true });
    child = await Category.create({ name: 'Fixture child', slug: 'phase1b-child', parentId: main._id });
    const user = await User.create({ name: 'Admin fixture', email: 'phase1b-admin@example.test', passwordHash: 'isolated-password-hash', role: 'admin', active: true });
    const token = newSessionToken();
    const csrf = makeCsrfToken(env.sessionSecret);
    await Session.create({ userId: user._id, tokenHash: hashSession(token), expiresAt: new Date(Date.now() + 3600000) });
    adminHeaders = { Cookie: `tw_session=${token}; tw_csrf=${csrf}`, Origin: env.clientOrigin, 'x-csrf-token': csrf };
  });

  it('edits occasion metadata and product memberships with auth, CSRF, revisions and truthful public filters', async () => {
    const path = '/admin/occasions';
    const data = {slug:'test-season',name:'Fixture season',active:true,order:7,imageKey:null};
    assert.equal((await request(path,{method:'POST',body:data})).status,401);
    const noCsrf = {...adminHeaders};delete noCsrf['x-csrf-token'];
    assert.equal((await request(path,{method:'POST',headers:noCsrf,body:data})).status,403);
    const write = (url,method,body) => request(url,{method,body,headers:adminHeaders});
    const created = await write(path,'POST',data);
    assert.equal(created.status,201);
    const saved = created.body.occasion;
    const edit = (changes,revision=saved.revision) => write(path+'/'+data.slug,'PATCH',{expectedRevision:revision,...changes});
    const hidden = await edit({active:false,order:2});
    assert.equal(hidden.status,200);assert.equal((await edit({name:'Stale'})).status,409);
    assert.ok(!(await request('/public/occasions')).body.occasions.some(item => item.slug === data.slug));
    const visible = await edit({active:true},hidden.body.occasion.revision);
    const product = await Product.create(ready('season-gift',{pricePiastres:null,priceApproved:false}));
    const productPath = '/admin/products/'+product._id;
    const updated = await write(productPath,'PATCH',{expectedRevision:0,occasionSlugs:[data.slug,'birthday'],commercialCollection:'signature',recipientTags:['Friend'],contents:[{label:'Flowers',quantity:2}]});
    assert.equal(updated.status,200);
    const base = '/public/products?collection=signature&occasion=test-season&recipient=Friend&content=Flowers';
    const list = (await request(base)).body;
    assert.equal(list.pagination.total,1);assert.equal(list.products[0].orderingAvailable,false);
    assert.equal((await request(base+'&maxPrice=99999')).body.pagination.total,0);
    assert.equal((await request('/public/products?collection=other')).body.pagination.total,0);
    assert.equal((await request('/public/categories/'+main.slug+'/products')).body.pagination.total,1);
    const retire = () => write(path+'/'+data.slug+'/retire','POST',{expectedRevision:visible.body.occasion.revision});
    assert.equal((await retire()).status,409);
    assert.equal((await write(productPath,'PATCH',{expectedRevision:updated.body.product.revision,occasionSlugs:[]})).status,200);
    assert.equal((await retire()).status,200);
    assert.ok(!(await request(path,{headers:adminHeaders})).body.occasions.some(item => item.slug === data.slug));
  });

  it('filters unmigrated products on stable source identity and keeps packaging and unknown imports in Other Gifts',async () => {
    const legacy = (id,sub) => ({externalCatalogId:id,catalogSource:{mainCategory:'Gifts & Occasions',subcategory:'Boxes Gifts / '+sub},pricePiastres:null,priceApproved:false});
    await Product.create([ready('box',legacy('B6-BOX-054','Flowers')),ready('bag',legacy('B6-BOX-036','Gift Packaging')),
      ready('unrelated'),ready('withdrawn',{...legacy('B6-BOX-050','Photo & Memory'),visibility:'withdrawn'})]);
    const signature=(await request('/public/products?collection=signature')).body;
    assert.equal(signature.pagination.total,1);assert.equal(signature.products[0].commercialCollection,'signature');
    const other=(await request('/public/products?collection=other&limit=1&page=2')).body;
    assert.equal(other.pagination.total,2);assert.equal(other.products.length,1);
    assert.equal((await request('/public/products?collection=signature&minPrice=0')).body.pagination.total,0);
    assert.equal((await request('/public/products/withdrawn')).status,404);
    assert.equal((await request('/public/products/box')).body.product.pricePiastres,null);
  });

  it('add-on references require eligible records and preserve their price and inventory',async () => {
    const gift=await Product.create(ready('parent')), extra=await Product.create(ready('extra',{addOnEligible:true}));
    const patch=(body,revision=0) => request('/admin/products/'+gift._id,{method:'PATCH',headers:adminHeaders,body:{...body,expectedRevision:revision}});
    assert.equal((await patch({addOnProductIds:[String(gift._id)]})).status,400);
    assert.equal((await patch({addOnComponentIds:['box-1']})).status,400);
    const admin = await User.findOne();
    const component = await GiftBoxComponentSetting.create({componentId:'rose-red',displayOrder:1,createdBy:admin._id,updatedBy:admin._id});
    const before = await GiftBoxComponentSetting.findById(component._id).lean();
    const saved=await patch({addOnProductIds:[String(extra._id)],addOnComponentIds:['rose-red']});assert.equal(saved.status,200);
    assert.deepEqual(saved.body.product.addOnProductIds,[String(extra._id)]);
    assert.deepEqual(saved.body.product.addOnComponentIds,['rose-red']);
    assert.deepEqual(await GiftBoxComponentSetting.findById(component._id).lean(),before);
    const unchanged=await Product.findById(extra._id).lean();
    assert.equal(unchanged.pricePiastres,extra.pricePiastres);assert.equal(unchanged.inventory.quantity,extra.inventory.quantity);
    const detail=(await request('/public/products/parent')).body.product;
    assert.equal(Object.hasOwn(detail,'addOnProductIds'),false);
  });

  it('publishes a revision-checked storefront save while rejecting unverified images', async () => {
    const path = '/admin/website/storefront';
    const original = (await request(path,{headers:adminHeaders})).body.storefront;
    const save = patch => request(path,{method:'PATCH',headers:adminHeaders,body:{expectedRevision:original.revision,...patch}});
    assert.equal((await save({desktopHeroKey:'private/proof.png'})).status,400);
    assert.equal((await save({desktopHeroKey:'catalog-media/v1/'+'a'.repeat(64)+'.webp'})).status,400);
    const hash = 'b'.repeat(64);
    const key = 'catalog-media/v1/'+hash+'.webp';
    await CatalogMedia.create({key,sha256:hash,mimeType:'image/webp',sizeBytes:100,width:20,height:10,uploadedBy:(await User.findOne())._id});
    process.env.CATALOG_MEDIA_BASE_URL='https://fixture.invalid/';
    assert.equal((await save({headline:'Fixture headline',desktopHeroKey:key})).status,200);
    const occasion = await request('/admin/occasions/birthday',{method:'PATCH',headers:adminHeaders,body:{expectedRevision:(await request('/admin/occasions',{headers:adminHeaders})).body.occasions.find(item=>item.slug==='birthday').revision,imageKey:key}});
    assert.equal(occasion.status,200);
    assert.ok(!(await request('/public/occasions')).body.occasions.some(item => item.slug === 'birthday'));
    await Product.create(ready('birthday-gift', { occasionSlugs: ['birthday'] }));
    assert.equal((await request('/public/occasions')).body.occasions.find(item => item.slug==='birthday').imageUrl,'https://fixture.invalid/'+key);
    assert.equal((await save({headline:'Stale headline'})).status,409);
    const {storefront} = (await request('/public/site-content')).body;
    assert.equal(storefront.headline,'Fixture headline');assert.equal(storefront.desktopHeroUrl,'https://fixture.invalid/'+key);
    assert.ok(!Object.hasOwn(storefront,'desktopHeroKey'));
  });

});
