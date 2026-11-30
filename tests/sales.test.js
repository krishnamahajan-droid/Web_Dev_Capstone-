const { startDb, stopDb, registerBusiness, createEmployee, auth, makeProduct, request } = require('./helpers');
const app = require('../src/app');

let admin, sales;
beforeAll(async () => {
  await startDb();
  admin = await registerBusiness(app);
  sales = await createEmployee(app, admin.token, 'SALES_STAFF');
});
afterAll(stopDb);

const stockOf = async (id) => (await request(app).get(`/api/products/${id}`).set(auth(admin.token))).body.data.product.stock;

describe('sales', () => {
  test('creates a sale: totals are exact integers, stock decreases, invoice number generated', async () => {
    const a = await makeProduct(app, admin.token, { sellingPrice: 9999, initialStock: 10 });
    const b = await makeProduct(app, admin.token, { sellingPrice: 2550, initialStock: 10 });
    const res = await request(app).post('/api/sales').set(auth(admin.token)).send({
      items: [{ product: a._id, quantity: 2 }, { product: b._id, quantity: 3 }],
      discountPercent: 10, taxPercent: 18, paymentMethod: 'UPI', customer: { name: 'Ravi' },
    });
    expect(res.status).toBe(201);
    const s = res.body.data;
    // subtotal = 9999*2 + 2550*3 = 27648 ; discount 10% = 2765 (rounded) ; tax 18% of 24883 = 4479
    expect(s.subtotal).toBe(27648);
    expect(s.discountTotal).toBe(2765);
    expect(s.taxAmount).toBe(4479);
    expect(s.grandTotal).toBe(27648 - 2765 + 4479);
    expect(s.invoiceNumber).toMatch(/^INV-\d{4}-\d{5}$/);
    expect(await stockOf(a._id)).toBe(8);
    expect(await stockOf(b._id)).toBe(7);
  });

  test('client-sent prices are ignored (server uses database prices)', async () => {
    const a = await makeProduct(app, admin.token, { sellingPrice: 5000 });
    const res = await request(app).post('/api/sales').set(auth(admin.token)).send({ items: [{ product: a._id, quantity: 1, unitPrice: 1 }], taxPercent: 0 });
    expect(res.body.data.items[0].unitPrice).toBe(5000);
  });

  test('insufficient stock fails and nothing is deducted (all-or-nothing)', async () => {
    const a = await makeProduct(app, admin.token, { initialStock: 10 });
    const b = await makeProduct(app, admin.token, { initialStock: 1 });
    const res = await request(app).post('/api/sales').set(auth(admin.token)).send({ items: [{ product: a._id, quantity: 5 }, { product: b._id, quantity: 2 }] });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/Insufficient stock/);
    expect(await stockOf(a._id)).toBe(10);
    expect(await stockOf(b._id)).toBe(1);
  });

  test('overselling race: 6 simultaneous sales of the last 3 units -> exactly 3 succeed', async () => {
    const p = await makeProduct(app, admin.token, { initialStock: 3 });
    const results = await Promise.all(Array.from({ length: 6 }, () =>
      request(app).post('/api/sales').set(auth(sales.token)).send({ items: [{ product: p._id, quantity: 1 }] })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(await stockOf(p._id)).toBe(0);
    const invoices = results.filter((r) => r.status === 201).map((r) => r.body.data.invoiceNumber);
    expect(new Set(invoices).size).toBe(3); // unique invoice numbers
  });

  test('cancel restores stock exactly once; refund path works; staff cannot cancel', async () => {
    const p = await makeProduct(app, admin.token, { initialStock: 10 });
    const sale = (await request(app).post('/api/sales').set(auth(sales.token)).send({ items: [{ product: p._id, quantity: 4 }] })).body.data;
    expect(await stockOf(p._id)).toBe(6);

    expect((await request(app).post(`/api/sales/${sale._id}/cancel`).set(auth(sales.token)).send({})).status).toBe(403);
    const cancel = await request(app).post(`/api/sales/${sale._id}/cancel`).set(auth(admin.token)).send({ status: 'CANCELLED', reason: 'customer changed mind' });
    expect(cancel.status).toBe(200);
    expect(cancel.body.data.status).toBe('CANCELLED');
    expect(await stockOf(p._id)).toBe(10);
    expect((await request(app).post(`/api/sales/${sale._id}/cancel`).set(auth(admin.token)).send({})).status).toBe(409);
    expect(await stockOf(p._id)).toBe(10);

    const s2 = (await request(app).post('/api/sales').set(auth(admin.token)).send({ items: [{ product: p._id, quantity: 2 }] })).body.data;
    const refund = await request(app).post(`/api/sales/${s2._id}/cancel`).set(auth(admin.token)).send({ status: 'REFUNDED' });
    expect(refund.body.data.status).toBe('REFUNDED');
  });

  test('sales staff only see their own sales; admin sees all', async () => {
    const p = await makeProduct(app, admin.token, { initialStock: 10 });
    const mine = (await request(app).post('/api/sales').set(auth(sales.token)).send({ items: [{ product: p._id, quantity: 1 }] })).body.data;
    const adminSale = (await request(app).post('/api/sales').set(auth(admin.token)).send({ items: [{ product: p._id, quantity: 1 }] })).body.data;

    const staffList = await request(app).get('/api/sales').set(auth(sales.token));
    const ids = staffList.body.data.map((s) => s._id);
    expect(ids).toContain(mine._id);
    expect(ids).not.toContain(adminSale._id);
    expect((await request(app).get(`/api/sales/${adminSale._id}`).set(auth(sales.token))).status).toBe(404);

    const adminList = await request(app).get('/api/sales').set(auth(admin.token));
    expect(adminList.body.data.map((s) => s._id)).toEqual(expect.arrayContaining([mine._id, adminSale._id]));
    expect((await request(app).get(`/api/sales/${mine._id}`).set(auth(admin.token))).body.data.business.name).toBeTruthy();
  });

  test('validation: empty cart / bad quantity / bad payment method', async () => {
    const p = await makeProduct(app, admin.token);
    expect((await request(app).post('/api/sales').set(auth(admin.token)).send({ items: [] })).status).toBe(422);
    expect((await request(app).post('/api/sales').set(auth(admin.token)).send({ items: [{ product: p._id, quantity: 0 }] })).status).toBe(422);
    expect((await request(app).post('/api/sales').set(auth(admin.token)).send({ items: [{ product: p._id, quantity: 1 }], paymentMethod: 'BITCOIN' })).status).toBe(422);
  });
});
