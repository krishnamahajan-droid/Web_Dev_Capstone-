// Runs `fn(session)` inside a MongoDB transaction when USE_TRANSACTIONS=true
// (needs a replica set, e.g. Atlas). Otherwise runs fn(null): stock safety then
// comes from atomic conditional updates + manual rollback (see stockService).
const mongoose = require('mongoose');
const env = require('../config/env');

async function withTransaction(fn) {
  if (!env.useTransactions) return fn(null);
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    session.endSession();
  }
}

module.exports = { withTransaction };
