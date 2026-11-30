const Business = require('../models/Business');

// Atomic counters: $inc is done by MongoDB in one step, so two simultaneous sales
// can never receive the same number. (Unique index on invoiceNumber is a 2nd guard.)
async function nextInvoiceNumber(businessId, session = null) {
  const business = await Business.findByIdAndUpdate(
    businessId,
    { $inc: { 'counters.invoice': 1 } },
    { new: true, session }
  );
  const n = String(business.counters.invoice).padStart(5, '0');
  return `${business.settings.invoicePrefix || 'INV'}-${new Date().getFullYear()}-${n}`;
}

async function nextPONumber(businessId, session = null) {
  const business = await Business.findByIdAndUpdate(
    businessId,
    { $inc: { 'counters.purchaseOrder': 1 } },
    { new: true, session }
  );
  return `PO-${new Date().getFullYear()}-${String(business.counters.purchaseOrder).padStart(5, '0')}`;
}

module.exports = { nextInvoiceNumber, nextPONumber };
