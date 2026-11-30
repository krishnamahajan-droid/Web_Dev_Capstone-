const mongoose = require('mongoose');
const env = require('./env');

// Connects to MongoDB. Called once from server.js.
async function connectDB() {
  mongoose.set('strictQuery', true);
  const conn = await mongoose.connect(env.mongoUri);
  console.log(`MongoDB connected: ${conn.connection.host}`);
}

module.exports = connectDB;
