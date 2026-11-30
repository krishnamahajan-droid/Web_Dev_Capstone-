// Role-based access control, cross-business isolation and Socket.IO authentication.
const http = require('http');
const { io: ioClient } = require('socket.io-client');
const { startDb, stopDb, registerBusiness, createEmployee, auth, makeProduct, sleep, request } = require('./helpers');
const app = require('../src/app');
const { initSocket } = require('../src/config/socket');

let A, B, aMgr, aSales, server, port;
beforeAll(async () => {
  await startDb();
  A = await registerBusiness(app, 'Alpha');
  B = await registerBusiness(app, 'Beta');
  aMgr = await createEmployee(app, A.token, 'INVENTORY_MANAGER');
  aSales = await createEmployee(app, A.token, 'SALES_STAFF');
  server = http.createServer(app);
  initSocket(server);
  await new Promise((r) => server.listen(0, r));
  port = server.address().port;
});
afterAll(async () => { await new Promise((r) => server.close(r)); await stopDb(); });

describe('role-based access (enforced on the server)', () => {
  test('sales staff cannot manage inventory, suppliers, purchases, reports or employees', async () => {
    const t = aSales.token;
    expect((await request(app).post('/api/products').set(auth(t)).send({ name: 'x', sku: 'x', sellingPrice: 1 })).status).toBe(403);
    expect((await request(app).post('/api/categories').set(auth(t)).send({ name: 'x' })).status).toBe(403);
    expect((await request(app).get('/api/suppliers').set(auth(t))).status).toBe(403);
    expect((await request(app).post('/api/stock/in').set(auth(t)).send({})).status).toBe(403);
    expect((await request(app).get('/api/purchases').set(auth(t))).status).toBe(403);
    expect((await request(app).get('/api/reports/dashboard').set(auth(t))).status).toBe(403);
    expect((await request(app).get('/api/employees').set(auth(t))).status).toBe(403);
    expect((await request(app).put('/api/business').set(auth(t)).send({ name: 'Hacked' })).status).toBe(403);
    // but may browse products
    expect((await request(app).get('/api/products').set(auth(t))).status).toBe(200);
  });

  test('inventory manager can manage stock but not employees or business settings', async () => {
    const t = aMgr.token;
    expect((await request(app).post('/api/categories').set(auth(t)).send({ name: 'Mgr cat' })).status).toBe(201);
    expect((await request(app).get('/api/reports/dashboard').set(auth(t))).status).toBe(200);
    expect((await request(app).get('/api/employees').set(auth(t))).status).toBe(403);
    expect((await request(app).put('/api/business').set(auth(t)).send({ name: 'Nope' })).status).toBe(403);
    expect((await request(app).post('/api/employees').set(auth(t)).send({ name: 'x', email: 'x@x.com', password: 'Password@1', role: 'ADMIN' })).status).toBe(403);
  });

  test('nobody can escalate their own role via profile update', async () => {
    const res = await request(app).put('/api/auth/profile').set(auth(aSales.token)).send({ name: 'Sneaky', role: 'ADMIN' });
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe('SALES_STAFF');
  });
});

describe('cross-business data isolation', () => {
  test('business B can never read, edit, delete or sell business A data', async () => {
    const pA = await makeProduct(app, A.token, { name: 'Alpha Secret' });
    const cat = (await request(app).post('/api/categories').set(auth(A.token)).send({ name: 'Alpha cat' })).body.data;
    const sup = (await request(app).post('/api/suppliers').set(auth(A.token)).send({ name: 'Alpha sup' })).body.data;
    const sale = (await request(app).post('/api/sales').set(auth(A.token)).send({ items: [{ product: pA._id, quantity: 1 }] })).body.data;

    // reads
    expect((await request(app).get(`/api/products/${pA._id}`).set(auth(B.token))).status).toBe(404);
    expect((await request(app).get('/api/products?q=Alpha').set(auth(B.token))).body.data).toHaveLength(0);
    expect((await request(app).get(`/api/sales/${sale._id}`).set(auth(B.token))).status).toBe(404);
    expect((await request(app).get('/api/sales').set(auth(B.token))).body.data).toHaveLength(0);
    expect((await request(app).get('/api/categories').set(auth(B.token))).body.data.map((c) => c.name)).not.toContain('Alpha cat');
    expect((await request(app).get(`/api/suppliers/${sup._id}`).set(auth(B.token))).status).toBe(404);
    // writes
    expect((await request(app).put(`/api/products/${pA._id}`).set(auth(B.token)).send({ name: 'Pwned' })).status).toBe(404);
    expect((await request(app).delete(`/api/products/${pA._id}`).set(auth(B.token))).status).toBe(404);
    expect((await request(app).post('/api/stock/out').set(auth(B.token)).send({ product: pA._id, quantity: 1 })).status).toBe(404);
    expect((await request(app).post('/api/sales').set(auth(B.token)).send({ items: [{ product: pA._id, quantity: 1 }] })).status).toBe(404);
    expect((await request(app).post(`/api/sales/${sale._id}/cancel`).set(auth(B.token)).send({})).status).toBe(404);
    // linking B's product to A's category/supplier
    const link = await request(app).post('/api/products').set(auth(B.token)).send({ name: 'Link', sku: 'LNK', sellingPrice: 1, category: cat._id });
    expect(link.status).toBe(400);
    const poCross = await request(app).post('/api/purchases').set(auth(B.token)).send({ supplier: sup._id, items: [{ product: pA._id, quantity: 1 }] });
    expect(poCross.status).toBe(404);
    // a business id sent in the body is ignored
    const forged = await request(app).post('/api/products').set(auth(B.token)).send({ name: 'Mine', sku: 'MINE', sellingPrice: 1, business: A.business._id });
    expect(forged.body.data.business).toBe(B.business._id);
    // reports only contain own data
    const best = await request(app).get('/api/reports/product-sales').set(auth(B.token));
    expect(best.body.data.rows).toHaveLength(0);
    // A's product is untouched
    expect((await request(app).get(`/api/products/${pA._id}`).set(auth(A.token))).body.data.product.name).toBe('Alpha Secret');
  });
});

describe('Socket.IO', () => {
  const connect = (token) => new Promise((resolve, reject) => {
    const s = ioClient(`http://localhost:${port}`, { auth: token ? { token } : {}, transports: ['websocket'], reconnection: false });
    s.on('connect', () => resolve(s));
    s.on('connect_error', (e) => { s.close(); reject(e); });
  });

  test('rejects missing and invalid tokens', async () => {
    await expect(connect(null)).rejects.toThrow(/Authentication required/);
    await expect(connect('bad.token')).rejects.toThrow(/Invalid or expired/);
  });

  test('alerts reach only the right business and roles', async () => {
    const sA = await connect(A.token);
    const sAsales = await connect(aSales.token);
    const sB = await connect(B.token);
    const got = { A: [], Asales: [], B: [] };
    sA.on('notification:new', (n) => got.A.push(n));
    sAsales.on('notification:new', (n) => got.Asales.push(n));
    sB.on('notification:new', (n) => got.B.push(n));
    const sales = { A: [], Asales: [], B: [] };
    sA.on('sale:created', (n) => sales.A.push(n));
    sAsales.on('sale:created', (n) => sales.Asales.push(n));
    sB.on('sale:created', (n) => sales.B.push(n));

    const p = await makeProduct(app, A.token, { initialStock: 6, minStockThreshold: 5 });
    await request(app).post('/api/sales').set(auth(A.token)).send({ items: [{ product: p._id, quantity: 2 }] }); // 4 left -> LOW_STOCK
    await sleep(800);

    expect(got.A.some((n) => n.type === 'LOW_STOCK')).toBe(true);
    expect(got.Asales.some((n) => n.type === 'LOW_STOCK')).toBe(true); // sales staff get stock alerts
    expect(got.Asales.some((n) => n.type === 'SALE')).toBe(false); // ...but not sale notifications
    expect(sales.A).toHaveLength(1);
    expect(sales.Asales).toHaveLength(0);
    expect(got.B).toHaveLength(0); // other business hears nothing
    expect(sales.B).toHaveLength(0);
    [sA, sAsales, sB].forEach((s) => s.close());
  });
});
