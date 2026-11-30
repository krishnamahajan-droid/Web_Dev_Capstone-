const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    type: { type: String, enum: ['LOW_STOCK', 'OUT_OF_STOCK', 'SALE', 'PURCHASE', 'SYSTEM'], required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    link: String,
    // Which roles may see it
    audience: [{ type: String, enum: ['ADMIN', 'INVENTORY_MANAGER', 'SALES_STAFF'] }],
    // Users who have marked it as read
    readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    // LOW/OUT notifications stay "active" until the stock recovers. While one is
    // active we do NOT create another (prevents duplicate alerts).
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

notificationSchema.index({ business: 1, createdAt: -1 });
notificationSchema.index({ business: 1, type: 1, product: 1, active: 1 });

module.exports = mongoose.model('Notification', notificationSchema);
