const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const env = require('./config/env');
const { notFound, errorHandler } = require('./middleware/errorMiddleware');
const { registerEventListeners } = require('./events/stockEvents');

const app = express();

app.use(helmet());
// credentials:true lets the browser send the HttpOnly refresh-token cookie
app.use(cors({ origin: env.clientUrl, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
if (env.nodeEnv !== 'test') app.use(morgan('dev'));

registerEventListeners(); // internal EventEmitter listeners

app.get('/api/health', (req, res) => res.json({ success: true, message: 'StockFlow API is running' }));

// Middleware chain per route: protect -> authorize -> validate -> controller
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/business', require('./routes/businessRoutes'));
app.use('/api/products', require('./routes/productRoutes'));
app.use('/api/categories', require('./routes/categoryRoutes'));
app.use('/api/suppliers', require('./routes/supplierRoutes'));
app.use('/api/stock', require('./routes/stockRoutes'));
app.use('/api/sales', require('./routes/saleRoutes'));
app.use('/api/purchases', require('./routes/purchaseRoutes'));
app.use('/api/reports', require('./routes/reportRoutes'));
app.use('/api/employees', require('./routes/employeeRoutes'));
app.use('/api/notifications', require('./routes/notificationRoutes'));

app.use(notFound);
app.use(errorHandler);

module.exports = app;
