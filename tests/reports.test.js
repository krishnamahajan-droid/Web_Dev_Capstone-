const { startDb, stopDb, registerBusiness, auth, makeProduct, request } = require('./helpers');
const app = require('../src/app');

let admin;
beforeAll(async () => {
  await startDb();
  admin = await registerBusiness(app);
  const cat = (await request(app).post('/api/categories').set(auth(admin.token)).send({ name: 'Snacks' })).body.data;
  const p1 = await makeProduct(app, admin.token, { name: 'Chips', sellingPrice: 2000, costPrice: 1000, initialStock: 50, category: cat._id });
  const p2 = await makeProduct(app, admin.token, { name: 'Soda', sellingPrice: 3000, costPrice: 1500, initialStock: 2, minStockThreshold: 5 });
  await makeProduct(app, admin.token, { name: 'Gone', initialStock: 0 });
  await request(app).post('/api/sales').set(auth(admin.token)).send({ items: [{ product: p1._id, quantity: 5 }], taxPercent: 0 });
  await request(app).post('/api/sales').set(auth(admin.token)).send({ items: [{ product: p1._id, quantity: 3 }, { product: p2._id, quantity: 1 }], taxPercent: 0 });
});
afterAll(stopDb);

describe('reports & analytics (aggregation pipelines)', () => {
  test('dashboard values come from real data', async () => {
    const res = await request(app).get('/api/reports/dashboard').set(auth(admin.token));
    expect(res.status).toBe(200);
    const s = res.body.data.stats;
    expect(s.totalProducts).toBe(3);
    expect(s.totalSales).toBe(5 * 2000 + 3 * 2000 + 3000);
    expect(s.orders).toBe(2);
    expect(s.lowStock).toBe(1);
    expect(s.outOfStock).toBe(1);
    expect(s.inventoryValue).toBe(42 * 1000 + 1 * 1500);
    expect(res.body.data.salesOverview.length).toBeGreaterThan(0);
    expect(res.body.data.categoryDistribution.map((c) => c.name)).toEqual(expect.arrayContaining(['Snacks', 'Uncategorized']));
  });

  test('sales by day / week / month and product / category / best-seller reports', async () => {
    for (const period of ['day', 'week', 'month']) {
      const r = await request(app).get(`/api/reports/sales?period=${period}`).set(auth(admin.token));
      expect(r.body.data.rows[0].orders).toBe(2);
      expect(r.body.data.rows[0].revenue).toBe(19000);
    }
    const ps = await request(app).get('/api/reports/product-sales').set(auth(admin.token));
    expect(ps.body.data.rows[0]).toMatchObject({ name: 'Chips', quantity: 8, revenue: 16000 });
    const cs = await request(app).get('/api/reports/category-sales').set(auth(admin.token));
    expect(cs.body.data.rows.find((r) => r.category === 'Snacks').quantity).toBe(8);
    const best = await request(app).get('/api/reports/best-selling?limit=1').set(auth(admin.token));
    expect(best.body.data.rows).toHaveLength(1);
  });

  test('inventory valuation, low / out of stock, movements, date filter', async () => {
    const val = await request(app).get('/api/reports/inventory-valuation').set(auth(admin.token));
    expect(val.body.data.summary.units).toBe(43);
    expect(val.body.data.summary.costValue).toBe(43500);
    expect((await request(app).get('/api/reports/low-stock').set(auth(admin.token))).body.data.rows.map((r) => r.name)).toEqual(['Soda']);
    expect((await request(app).get('/api/reports/out-of-stock').set(auth(admin.token))).body.data.rows.map((r) => r.name)).toEqual(['Gone']);
    expect((await request(app).get('/api/reports/stock-movements?type=SALE').set(auth(admin.token))).body.data.rows).toHaveLength(3);
    const old = await request(app).get('/api/reports/sales?from=2020-01-01&to=2020-01-31').set(auth(admin.token));
    expect(old.body.data.rows).toHaveLength(0);
    expect((await request(app).get('/api/reports/sales?from=nonsense').set(auth(admin.token))).status).toBe(400);
    expect((await request(app).get('/api/reports/unknown').set(auth(admin.token))).status).toBe(404);
  });

  test('CSV export', async () => {
    const res = await request(app).get('/api/reports/product-sales?format=csv').set(auth(admin.token));
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment/);
    expect(res.text.split('\n')[0]).toBe('Product,SKU,Units sold,Revenue');
    expect(res.text).toMatch(/Chips,.*,8,160\.00/); // paise converted to rupees
  });
});
