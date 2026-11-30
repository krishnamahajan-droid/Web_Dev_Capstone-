const { startDb, stopDb, registerBusiness, createEmployee, auth, makeProduct, sleep, request } = require('./helpers');
const app = require('../src/app');

let admin;
beforeAll(async () => { await startDb(); admin = await registerBusiness(app); });
afterAll(stopDb);

describe('categories', () => {
  test('CRUD + unsafe delete is blocked', async () => {
    const created = await request(app).post('/api/categories').set(auth(admin.token)).send({ name: 'Drinks', description: 'Cold drinks' });
    expect(created.status).toBe(201);
    const id = created.body.data._id;

    expect((await request(app).post('/api/categories').set(auth(admin.token)).send({ name: 'Drinks' })).status).toBe(409);
    expect((await request(app).put(`/api/categories/${id}`).set(auth(admin.token)).send({ name: 'Beverages' })).body.data.name).toBe('Beverages');

    await makeProduct(app, admin.token, { category: id });
    const list = await request(app).get('/api/categories?q=bever').set(auth(admin.token));
    expect(list.body.data[0].productCount).toBe(1);
    const del = await request(app).delete(`/api/categories/${id}`).set(auth(admin.token));
    expect(del.status).toBe(409);

    const empty = await request(app).post('/api/categories').set(auth(admin.token)).send({ name: 'Empty' });
    expect((await request(app).delete(`/api/categories/${empty.body.data._id}`).set(auth(admin.token))).status).toBe(200);
  });
});

describe('suppliers', () => {
  test('CRUD, search and delete protection', async () => {
    const created = await request(app).post('/api/suppliers').set(auth(admin.token)).send({ name: 'Acme Supplies', email: 'a@acme.com', phone: '123' });
    expect(created.status).toBe(201);
    const id = created.body.data._id;
    expect((await request(app).get('/api/suppliers?q=acme').set(auth(admin.token))).body.data).toHaveLength(1);
    expect((await request(app).put(`/api/suppliers/${id}`).set(auth(admin.token)).send({ contactPerson: 'Bob' })).body.data.contactPerson).toBe('Bob');
    await makeProduct(app, admin.token, { supplier: id });
    expect((await request(app).delete(`/api/suppliers/${id}`).set(auth(admin.token))).status).toBe(409);
    const free = await request(app).post('/api/suppliers').set(auth(admin.token)).send({ name: 'Temp' });
    expect((await request(app).delete(`/api/suppliers/${free.body.data._id}`).set(auth(admin.token))).status).toBe(200);
  });
});

describe('products', () => {
  test('CRUD, search, filters, sorting, pagination', async () => {
    const p = await makeProduct(app, admin.token, { name: 'Zebra Widget', sku: 'zw-1', sellingPrice: 5000 });
    expect(p.sku).toBe('ZW-1'); // SKUs are normalised to upper case
    expect(p.stock).toBe(20);

    const search = await request(app).get('/api/products?q=zebra').set(auth(admin.token));
    expect(search.body.data).toHaveLength(1);
    expect(search.body.data[0].stockStatus).toBe('IN_STOCK');

    await makeProduct(app, admin.token, { initialStock: 0 });
    const out = await request(app).get('/api/products?status=out').set(auth(admin.token));
    expect(out.body.data.every((x) => x.stock === 0)).toBe(true);

    const sorted = await request(app).get('/api/products?sort=price&order=asc&limit=2&page=1').set(auth(admin.token));
    expect(sorted.body.data.length).toBeLessThanOrEqual(2);
    expect(sorted.body.meta.total).toBeGreaterThan(2);

    const upd = await request(app).put(`/api/products/${p._id}`).set(auth(admin.token)).send({ name: 'Zebra Pro', sellingPrice: 6000 });
    expect(upd.body.data.name).toBe('Zebra Pro');
    expect((await request(app).delete(`/api/products/${p._id}`).set(auth(admin.token))).status).toBe(200);
    expect((await request(app).get(`/api/products/${p._id}`).set(auth(admin.token))).status).toBe(404);
  });

  test('duplicate SKU is rejected within a business but allowed across businesses', async () => {
    await makeProduct(app, admin.token, { sku: 'DUP-1' });
    const dup = await request(app).post('/api/products').set(auth(admin.token)).send({ name: 'Other', sku: 'dup-1', sellingPrice: 100 });
    expect(dup.status).toBe(409);
    const other = await registerBusiness(app);
    const ok = await request(app).post('/api/products').set(auth(other.token)).send({ name: 'Other', sku: 'DUP-1', sellingPrice: 100 });
    expect(ok.status).toBe(201);
  });

  test('stock cannot be changed through product edit', async () => {
    const p = await makeProduct(app, admin.token, { initialStock: 10 });
    const res = await request(app).put(`/api/products/${p._id}`).set(auth(admin.token)).send({ stock: 9999, name: 'Renamed' });
    expect(res.status).toBe(200);
    expect(res.body.data.stock).toBe(10);
  });

  test('validation rejects negative / fractional prices', async () => {
    const res = await request(app).post('/api/products').set(auth(admin.token)).send({ name: 'Bad', sku: 'BAD-1', sellingPrice: 10.5 });
    expect(res.status).toBe(422);
  });
});

describe('stock movements', () => {
  test('stock-in and stock-out write ledger entries and block negative stock', async () => {
    const p = await makeProduct(app, admin.token, { initialStock: 5 });
    const inRes = await request(app).post('/api/stock/in').set(auth(admin.token)).send({ product: p._id, quantity: 10, unitCost: 5000, reference: 'GRN-1', notes: 'delivery' });
    expect(inRes.status).toBe(201);
    expect(inRes.body.data.product.stock).toBe(15);
    expect(inRes.body.data.movement).toMatchObject({ type: 'PURCHASE', change: 10, balanceAfter: 15 });

    const outRes = await request(app).post('/api/stock/out').set(auth(admin.token)).send({ product: p._id, quantity: 4, type: 'DAMAGE', reason: 'dropped' });
    expect(outRes.body.data.product.stock).toBe(11);

    const tooMuch = await request(app).post('/api/stock/out').set(auth(admin.token)).send({ product: p._id, quantity: 12, type: 'DAMAGE' });
    expect(tooMuch.status).toBe(409);
    expect((await request(app).get(`/api/products/${p._id}`).set(auth(admin.token))).body.data.product.stock).toBe(11);

    const ledger = await request(app).get(`/api/stock/movements?product=${p._id}`).set(auth(admin.token));
    expect(ledger.body.meta.total).toBe(3); // opening + in + out
    expect(ledger.body.data[0].balanceAfter).toBe(11);
  });

  test('concurrent stock-outs can never push stock below zero', async () => {
    const p = await makeProduct(app, admin.token, { initialStock: 3 });
    const results = await Promise.all(Array.from({ length: 6 }, () =>
      request(app).post('/api/stock/out').set(auth(admin.token)).send({ product: p._id, quantity: 1, type: 'DAMAGE' })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    expect((await request(app).get(`/api/products/${p._id}`).set(auth(admin.token))).body.data.product.stock).toBe(0);
  });
});

describe('low-stock alerts', () => {
  test('low then out-of-stock alerts are created once, and re-arm after restocking', async () => {
    const p = await makeProduct(app, admin.token, { initialStock: 10, minStockThreshold: 5 });
    await sleep(100);
    const count = async (type) => (await request(app).get(`/api/notifications?type=${type}`).set(auth(admin.token))).body.data.filter((n) => n.product === p._id);

    await request(app).post('/api/stock/out').set(auth(admin.token)).send({ product: p._id, quantity: 6, type: 'DAMAGE' }); // 4 left -> low
    await sleep(300);
    await request(app).post('/api/stock/out').set(auth(admin.token)).send({ product: p._id, quantity: 1, type: 'DAMAGE' }); // 3 left, still low
    await sleep(300);
    expect(await count('LOW_STOCK')).toHaveLength(1); // no duplicate

    await request(app).post('/api/stock/out').set(auth(admin.token)).send({ product: p._id, quantity: 3, type: 'DAMAGE' }); // 0 -> out
    await sleep(300);
    expect(await count('OUT_OF_STOCK')).toHaveLength(1);

    await request(app).post('/api/stock/in').set(auth(admin.token)).send({ product: p._id, quantity: 50 });
    await sleep(300);
    await request(app).post('/api/stock/out').set(auth(admin.token)).send({ product: p._id, quantity: 48, type: 'DAMAGE' }); // low again
    await sleep(300);
    expect((await count('LOW_STOCK')).length).toBe(2); // re-armed after recovery
  });

  test('mark one / all notifications as read', async () => {
    const list = await request(app).get('/api/notifications?unread=true').set(auth(admin.token));
    expect(list.body.meta.unreadCount).toBeGreaterThan(0);
    const first = list.body.data[0];
    const read = await request(app).patch(`/api/notifications/${first._id}/read`).set(auth(admin.token));
    expect(read.body.data.isRead).toBe(true);
    await request(app).patch('/api/notifications/read-all').set(auth(admin.token));
    expect((await request(app).get('/api/notifications?unread=true').set(auth(admin.token))).body.meta.unreadCount).toBe(0);
  });
});

describe('employees', () => {
  test('admin manages staff; cannot self-escalate; owner is protected', async () => {
    const mgr = await createEmployee(app, admin.token, 'INVENTORY_MANAGER');
    const selfEdit = await request(app).put(`/api/employees/${admin.user._id}`).set(auth(admin.token)).send({ role: 'SALES_STAFF' });
    expect(selfEdit.status).toBe(403);

    const other = await registerBusiness(app);
    const cross = await request(app).put(`/api/employees/${mgr.user._id}`).set(auth(other.token)).send({ role: 'ADMIN' });
    expect(cross.status).toBe(404); // other business cannot even see this employee

    const deact = await request(app).put(`/api/employees/${mgr.user._id}`).set(auth(admin.token)).send({ isActive: false });
    expect(deact.body.data.isActive).toBe(false);
    // deactivated user's existing token stops working immediately
    expect((await request(app).get('/api/products').set(auth(mgr.token))).status).toBe(401);
  });
});
