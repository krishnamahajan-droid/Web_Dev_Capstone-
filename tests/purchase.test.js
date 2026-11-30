const { startDb, stopDb, registerBusiness, auth, makeProduct, request } = require('./helpers');
const app = require('../src/app');

let admin, supplier;
beforeAll(async () => {
  await startDb();
  admin = await registerBusiness(app);
  supplier = (await request(app).post('/api/suppliers').set(auth(admin.token)).send({ name: 'PO Supplier' })).body.data;
});
afterAll(stopDb);

const stockOf = async (id) => (await request(app).get(`/api/products/${id}`).set(auth(admin.token))).body.data.product.stock;

describe('purchase orders', () => {
  test('full lifecycle: draft -> ordered -> partial receive -> full receive', async () => {
    const a = await makeProduct(app, admin.token, { initialStock: 0 });
    const b = await makeProduct(app, admin.token, { initialStock: 0 });
    const created = await request(app).post('/api/purchases').set(auth(admin.token)).send({
      supplier: supplier._id, status: 'DRAFT', items: [{ product: a._id, quantity: 10, unitCost: 5000 }, { product: b._id, quantity: 4, unitCost: 2500 }],
    });
    expect(created.status).toBe(201);
    const po = created.body.data;
    expect(po.status).toBe('DRAFT');
    expect(po.totalAmount).toBe(10 * 5000 + 4 * 2500);
    expect(po.poNumber).toMatch(/^PO-\d{4}-\d{5}$/);

    // cannot receive a draft
    expect((await request(app).post(`/api/purchases/${po._id}/receive`).set(auth(admin.token)).send({})).status).toBe(409);
    // draft can be edited
    expect((await request(app).put(`/api/purchases/${po._id}`).set(auth(admin.token)).send({ notes: 'urgent' })).body.data.notes).toBe('urgent');

    expect((await request(app).patch(`/api/purchases/${po._id}/status`).set(auth(admin.token)).send({ status: 'ORDERED' })).body.data.status).toBe('ORDERED');
    // ordered orders are no longer editable
    expect((await request(app).put(`/api/purchases/${po._id}`).set(auth(admin.token)).send({ notes: 'x' })).status).toBe(409);

    const part = await request(app).post(`/api/purchases/${po._id}/receive`).set(auth(admin.token)).send({ items: [{ product: a._id, quantity: 6 }] });
    expect(part.body.data.status).toBe('PARTIALLY_RECEIVED');
    expect(await stockOf(a._id)).toBe(6);

    // cannot receive more than ordered
    const over = await request(app).post(`/api/purchases/${po._id}/receive`).set(auth(admin.token)).send({ items: [{ product: a._id, quantity: 5 }] });
    expect(over.status).toBe(400);
    expect(await stockOf(a._id)).toBe(6);

    // empty body = receive everything outstanding
    const rest = await request(app).post(`/api/purchases/${po._id}/receive`).set(auth(admin.token)).send({});
    expect(rest.body.data.status).toBe('RECEIVED');
    expect(await stockOf(a._id)).toBe(10);
    expect(await stockOf(b._id)).toBe(4);

    const ledger = await request(app).get(`/api/stock/movements?product=${a._id}&type=PURCHASE`).set(auth(admin.token));
    expect(ledger.body.meta.total).toBe(2);
    expect(ledger.body.data[0].reference).toBe(po.poNumber);
  });

  test('double receive at the same time only adds stock once', async () => {
    const a = await makeProduct(app, admin.token, { initialStock: 0 });
    const po = (await request(app).post('/api/purchases').set(auth(admin.token)).send({ supplier: supplier._id, status: 'ORDERED', items: [{ product: a._id, quantity: 7 }] })).body.data;
    const results = await Promise.all([1, 2, 3].map(() => request(app).post(`/api/purchases/${po._id}/receive`).set(auth(admin.token)).send({})));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await stockOf(a._id)).toBe(7);
  });

  test('cancel rules and supplier purchase history', async () => {
    const a = await makeProduct(app, admin.token);
    const po = (await request(app).post('/api/purchases').set(auth(admin.token)).send({ supplier: supplier._id, items: [{ product: a._id, quantity: 2 }] })).body.data;
    expect((await request(app).patch(`/api/purchases/${po._id}/status`).set(auth(admin.token)).send({ status: 'CANCELLED' })).body.data.status).toBe('CANCELLED');
    expect((await request(app).post(`/api/purchases/${po._id}/receive`).set(auth(admin.token)).send({})).status).toBe(409);
    expect((await request(app).patch(`/api/purchases/${po._id}/status`).set(auth(admin.token)).send({ status: 'ORDERED' })).status).toBe(409);

    const hist = await request(app).get(`/api/suppliers/${supplier._id}/purchases`).set(auth(admin.token));
    expect(hist.body.data.length).toBeGreaterThanOrEqual(3);
  });
});
