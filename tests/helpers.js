// Shared test helpers. Spins up an in-memory MongoDB and sets safe test env vars.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://placeholder';
process.env.JWT_ACCESS_SECRET = 'test-access-secret';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret';

const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer, MongoMemoryReplSet } = require('mongodb-memory-server');

let mongod;

async function startDb() {
  // USE_TRANSACTIONS=true npm test  -> runs the suite against a replica set so
  // the real MongoDB-transaction code path is exercised.
  mongod = process.env.USE_TRANSACTIONS === 'true'
    ? await MongoMemoryReplSet.create({ replSet: { count: 1 } })
    : await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  // Make sure unique indexes exist before tests rely on them
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}

async function stopDb() {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
}

let counter = 0;
const unique = () => `${Date.now()}${counter++}`;

// Registers a new business + admin and returns handy values
async function registerBusiness(app, label = 'Biz') {
  const id = unique();
  const email = `admin${id}@test.com`;
  const res = await request(app).post('/api/auth/register').send({
    businessName: `${label} ${id}`, name: `Admin ${id}`, email, password: 'Password@123',
  });
  if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  return { token: res.body.data.accessToken, user: res.body.data.user, business: res.body.data.business, email, password: 'Password@123' };
}

// Admin creates an employee with the given role and we log in as them
async function createEmployee(app, adminToken, role) {
  const id = unique();
  const email = `${role.toLowerCase()}${id}@test.com`;
  const create = await request(app).post('/api/employees').set('Authorization', `Bearer ${adminToken}`)
    .send({ name: `${role} ${id}`, email, password: 'Password@123', role });
  if (create.status !== 201) throw new Error(`employee create failed: ${JSON.stringify(create.body)}`);
  const login = await request(app).post('/api/auth/login').send({ email, password: 'Password@123' });
  return { token: login.body.data.accessToken, user: login.body.data.user };
}

const auth = (token) => ({ Authorization: `Bearer ${token}` });

// Creates a product (price in paise) with opening stock
async function makeProduct(app, token, overrides = {}) {
  const id = unique();
  const res = await request(app).post('/api/products').set(auth(token)).send({
    name: `Item ${id}`, sku: `SKU-${id}`, sellingPrice: 10000, costPrice: 6000, minStockThreshold: 5, initialStock: 20, ...overrides,
  });
  if (res.status !== 201) throw new Error(`product create failed: ${JSON.stringify(res.body)}`);
  return res.body.data;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { startDb, stopDb, registerBusiness, createEmployee, auth, makeProduct, sleep, request };
