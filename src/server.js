// Entry point: connects to MongoDB, then starts the HTTP server (+ Socket.IO).
const http = require('http'); // core Node module: Express is mounted on this server
const env = require('./config/env');
const connectDB = require('./config/db');
const { initSocket } = require('./config/socket');
const app = require('./app');

async function start() {
  await connectDB();
  const server = http.createServer(app);
  initSocket(server);
  server.listen(env.port, () => {
    console.log(`StockFlow API running on http://localhost:${env.port} (${env.nodeEnv})`);
  });

  // Graceful shutdown on Ctrl+C / deploy restarts
  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down...`);
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', err);
  process.exit(1);
});

start().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
