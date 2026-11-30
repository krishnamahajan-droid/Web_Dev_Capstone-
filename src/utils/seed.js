// Seeds a DEMO business with sample users, products, sales and a purchase order.
// Run with:  npm run seed      (refuses to run when NODE_ENV=production)
const mongoose = require('mongoose');
const env = require('../config/env');
const connectDB = require('../config/db');
const Business = require('../models/Business');
const User = require('../models/User');
const Category = require('../models/Category');
const Supplier = require('../models/Supplier');
const Product = require('../models/Product');
const Sale = require('../models/Sale');
const PurchaseOrder = require('../models/PurchaseOrder');
const StockMovement = require('../models/StockMovement');
const Notification = require('../models/Notification');
const RefreshToken = require('../models/RefreshToken');
const stockService = require('../services/stockService');
const salesService = require('../services/salesService');
const purchaseService = require('../services/purchaseService');
const notificationService = require('../services/notificationService');
const { toPaise } = require('./money');

const DEMO_PASSWORD = 'Password@123';
const DEMO_USERS = [
  { name: 'Aarav Admin', email: 'admin@stockflow.demo', role: 'ADMIN' },
  { name: 'Meera Manager', email: 'manager@stockflow.demo', role: 'INVENTORY_MANAGER' },
  { name: 'Sanjay Sales', email: 'sales@stockflow.demo', role: 'SALES_STAFF' },
];

// [name, sku, category, supplierIndex, costRs, sellRs, openingStock, minThreshold, unit]
const PRODUCTS = [
  ['Basmati Rice 5kg', 'GRC-RICE-5', 'Groceries', 0, 380, 450, 60, 15, 'bag'],
  ['Sunflower Oil 1L', 'GRC-OIL-1', 'Groceries', 0, 120, 150, 80, 20, 'btl'],
  ['Toor Dal 1kg', 'GRC-DAL-1', 'Groceries', 0, 105, 135, 45, 12, 'pkt'],
  ['Wireless Mouse', 'ELC-MOU-01', 'Electronics', 1, 250, 399, 30, 8, 'pcs'],
  ['USB-C Cable 1m', 'ELC-CAB-01', 'Electronics', 1, 90, 199, 100, 25, 'pcs'],
  ['Bluetooth Speaker', 'ELC-SPK-01', 'Electronics', 1, 900, 1499, 12, 5, 'pcs'],
  ['A4 Notebook 200pg', 'STN-NB-A4', 'Stationery', 2, 45, 70, 150, 40, 'pcs'],
  ['Gel Pen (Blue)', 'STN-PEN-BL', 'Stationery', 2, 6, 12, 400, 100, 'pcs'],
  ['Desk Organizer', 'STN-ORG-01', 'Stationery', 2, 180, 299, 18, 6, 'pcs'],
  ['Hand Sanitizer 500ml', 'HLT-SAN-500', 'Health', 0, 85, 130, 40, 10, 'btl'],
  ['Face Masks (50)', 'HLT-MSK-50', 'Health', 0, 150, 249, 25, 10, 'box'],
  ['Power Bank 10000mAh', 'ELC-PWR-10', 'Electronics', 1, 650, 999, 9, 5, 'pcs'],
];

async function wipeDemo() {
  const old = await User.findOne({ email: DEMO_USERS[0].email });
  if (!old) return;
  const b = old.business;
  await Promise.all([
    Product, Category, Supplier, Sale, PurchaseOrder, StockMovement, Notification, RefreshToken, User,
  ].map((M) => M.deleteMany({ business: b })));
  await Business.deleteOne({ _id: b });
}

async function seed() {
  if (env.isProd) {
    console.error('Refusing to seed demo data when NODE_ENV=production');
    process.exit(1);
  }
  await connectDB();
  await wipeDemo();

  const business = await Business.create({ name: 'Demo Traders', email: 'hello@demotraders.example', phone: '9876543210', address: '12 Market Road, Gurugram, Haryana', settings: { taxRatePercent: 5, defaultLowStockThreshold: 10 } });
  const users = [];
  for (const u of DEMO_USERS) {
    users.push(await User.create({ ...u, business: business._id, password: DEMO_PASSWORD, isOwner: u.role === 'ADMIN' }));
  }
  business.owner = users[0]._id;
  await business.save();
  const [admin, , salesUser] = users;

  const categories = {};
  for (const name of ['Groceries', 'Electronics', 'Stationery', 'Health']) {
    categories[name] = await Category.create({ business: business._id, name, description: `${name} products` });
  }
  const suppliers = await Supplier.create([
    { business: business._id, name: 'Fresh Foods Wholesale', companyName: 'Fresh Foods Pvt Ltd', email: 'orders@freshfoods.example', phone: '9811100001', contactPerson: 'Ravi Kumar', address: 'Sector 18, Noida' },
    { business: business._id, name: 'TechSource India', companyName: 'TechSource India LLP', email: 'sales@techsource.example', phone: '9811100002', contactPerson: 'Neha Singh', address: 'Nehru Place, Delhi' },
    { business: business._id, name: 'Paper Planet', companyName: 'Paper Planet Traders', email: 'hello@paperplanet.example', phone: '9811100003', contactPerson: 'Imran Khan', address: 'Sadar Bazaar, Delhi' },
  ]);

  const products = [];
  for (const [name, sku, cat, sup, cost, sell, stock, min, unit] of PRODUCTS) {
    const p = await Product.create({
      business: business._id, name, sku, category: categories[cat]._id, supplier: suppliers[sup]._id,
      costPrice: toPaise(cost), sellingPrice: toPaise(sell), minStockThreshold: min, unit, stock: 0,
    });
    await stockService.applyMovement({ business: business._id, productId: p._id, change: stock, type: 'PURCHASE', userId: admin._id, unitCost: p.costPrice, supplier: p.supplier, reference: 'OPENING', notes: 'Opening stock' });
    products.push(p);
  }

  // ~30 sales spread over the last 30 days (backdated so charts look real)
  const methods = ['CASH', 'UPI', 'CARD', 'CASH', 'UPI'];
  for (let i = 0; i < 30; i++) {
    const lines = [];
    const count = 1 + Math.floor(Math.random() * 3);
    // The two "alert demo" products are left alone so their final stock is predictable
    const sellable = products.filter((p) => !['ELC-PWR-10', 'ELC-SPK-01'].includes(p.sku));
    const picks = sellable.sort(() => Math.random() - 0.5).slice(0, count);
    picks.forEach((p) => lines.push({ product: p._id, quantity: 1 + Math.floor(Math.random() * 3) }));
    const sale = await salesService.createSale({
      businessId: business._id, user: i % 3 === 0 ? salesUser : admin, items: lines,
      paymentMethod: methods[i % methods.length], customer: i % 4 === 0 ? { name: `Customer ${i + 1}` } : undefined,
    });
    const when = new Date(Date.now() - Math.floor(Math.random() * 29) * 86400000 - Math.floor(Math.random() * 40000000));
    await Sale.collection.updateOne({ _id: sale._id }, { $set: { createdAt: when, updatedAt: when } });
    await StockMovement.collection.updateMany({ sale: sale._id }, { $set: { createdAt: when, updatedAt: when } });
  }

  // Force one low-stock and one out-of-stock product for the alerts demo
  const powerBank = products.find((p) => p.sku === 'ELC-PWR-10');
  const speaker = products.find((p) => p.sku === 'ELC-SPK-01');
  const pb = await Product.findById(powerBank._id);
  const sp = await Product.findById(speaker._id);
  if (pb.stock > 3) await stockService.applyMovement({ business: business._id, productId: pb._id, change: -(pb.stock - 3), type: 'DAMAGE', userId: admin._id, reason: 'Demo: damaged units' });
  if (sp.stock > 0) await stockService.applyMovement({ business: business._id, productId: sp._id, change: -sp.stock, type: 'MANUAL_ADJUSTMENT', userId: admin._id, reason: 'Demo: stock count correction' });

  // One purchase order, partly received
  const po = await purchaseService.createPO({
    businessId: business._id, user: admin, supplier: suppliers[1]._id, status: 'ORDERED', notes: 'Restock electronics',
    items: [{ product: powerBank._id, quantity: 20 }, { product: speaker._id, quantity: 10 }],
  });
  await purchaseService.receiveStock({ businessId: business._id, poId: po._id, user: admin, receipts: [{ product: powerBank._id, quantity: 2 }] });
  await purchaseService.createPO({ businessId: business._id, user: admin, supplier: suppliers[0]._id, status: 'DRAFT', items: [{ product: products[0]._id, quantity: 30 }] });

  // Create alerts for the current stock levels (listeners are not running in this script)
  for (const p of await Product.find({ business: business._id })) await notificationService.evaluateStockLevel(p);

  console.log('\nSeed complete. Demo logins (development only):');
  DEMO_USERS.forEach((u) => console.log(`  ${u.role.padEnd(18)} ${u.email}  /  ${DEMO_PASSWORD}`));
  await mongoose.disconnect();
}

seed().catch(async (err) => {
  console.error('Seed failed:', err);
  await mongoose.disconnect();
  process.exit(1);
});
