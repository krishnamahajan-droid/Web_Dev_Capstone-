# StockFlow – Smart Inventory & Stock Management System

A multi-business (multi-tenant) inventory management platform built with the **MERN** stack for the Web Development 3 capstone.

> **Honesty note.** Section 25 lists exactly what was tested and how. The backend has an automated test suite (run with `npm test`). The React frontend was **compiled successfully** (`npm run build`) and its dev-proxy → API → Socket.IO path was checked with `curl`, but **the screens were not clicked through in a real browser** by the author of this code generator. Do a quick manual walkthrough (checklist in section 25) before your demo.

---

## 1. Project Title
**StockFlow – Smart Inventory & Stock Management System**

## 2. Project Overview
StockFlow lets small businesses, shops, distributors and warehouses manage products, categories, suppliers, stock movements, sales (with invoices), purchase orders, employees, reports and real-time low-stock alerts. Every registered business is a separate tenant: its data is invisible to every other business.

## 3. Problem Statement
Small businesses track stock in notebooks and spreadsheets. This causes overselling, unnoticed stock-outs, no audit trail, and no clear view of sales and purchasing.

## 4. Proposed Solution
A web application where every stock change goes through one audited service (a ledger of `StockMovement` records), sales automatically reduce stock, purchase orders automatically increase it, and Socket.IO pushes alerts the moment stock gets low.

## 5. Key Features
- Business registration (creates the business **and** its first Admin together)
- JWT access tokens + rotating refresh tokens in HttpOnly cookies, forgot/reset password
- Role-based access control (Admin, Inventory Manager, Sales Staff) enforced on the **server**
- Products with search, filters, sorting, pagination, unique SKU per business
- Categories and suppliers with safe-delete rules
- Stock-in / stock-out with a complete movement ledger and no negative stock
- Sales with multiple items, discount, tax, invoice number, print, cancel/refund with stock restoration
- Purchase orders (Draft → Ordered → Partially Received → Received / Cancelled)
- Low-stock / out-of-stock alerts (no duplicates), real-time via Socket.IO
- 11 aggregation-based reports with date filters and CSV export, plus a live dashboard
- Employee management, profile, business settings
- Loading skeletons, empty/error states, confirmation dialogs, toasts, responsive layout

## 6. Technology Stack
| Layer | Tech |
|---|---|
| Frontend | React 18, Vite, React Router, Tailwind CSS 3, Axios, Recharts, Lucide icons, react-hot-toast, socket.io-client |
| Backend | Node.js, Express 4, MongoDB, Mongoose 8, JWT, bcryptjs, dotenv, Socket.IO, Nodemailer, helmet, cors, express-validator, express-rate-limit |
| Tests | Jest, Supertest, mongodb-memory-server, socket.io-client |

## 7. System Architecture
```
 Browser (React SPA)
   │  HTTPS/JSON  (Authorization: Bearer <access token>, HttpOnly refresh cookie)
   │  WebSocket   (Socket.IO, token in handshake)
   ▼
 Express app ── middleware chain: helmet → cors → json → cookies → routes
   routes ─► protect (JWT) ─► authorize (role) ─► validate ─► controller
   controller ─► service (business logic) ─► Mongoose model ─► MongoDB
                     │
                     └─► EventEmitter ("stockUpdated", "saleCreated", …)
                              └─► listeners ─► notifications + Socket.IO rooms
```
*Controllers* handle HTTP, *services* hold business rules (stock, sales, purchases, notifications), *models* talk to the database, *middleware* does auth/validation/errors.

## 8. Folder Structure
```
stockflow/
├── README.md
├── .gitignore
├── backend/
│   ├── .env.example
│   ├── package.json
│   ├── tests/                  helpers + 7 test files
│   └── src/
│       ├── app.js              Express app (middleware + routes)
│       ├── server.js           HTTP server + Socket.IO + DB connect
│       ├── config/             env.js, db.js, socket.js
│       ├── controllers/        auth, business, product, category, supplier, stock,
│       │                       sale, purchase, report, employee, notification
│       ├── routes/             one file per controller
│       ├── middleware/         authMiddleware, roleMiddleware, validateMiddleware, errorMiddleware
│       ├── models/             10 Mongoose models
│       ├── services/           stockService, salesService, purchaseService, notificationService
│       ├── events/             eventEmitter.js, stockEvents.js
│       └── utils/              apiResponse, asyncHandler, generateToken, generateInvoice,
│                               money, csv, pagination, mailer, transaction, constants, seed
└── frontend/
    ├── .env.example, vite.config.js, tailwind.config.js, index.html
    └── src/
        ├── main.jsx, App.jsx, index.css
        ├── api/client.js       axios + silent token refresh
        ├── context/            AuthContext, SocketContext
        ├── hooks/useFetch.js
        ├── utils/format.js
        ├── components/         Sidebar, Navbar, Layout, DataTable, Modal, ConfirmDialog, StatCard,
        │                       SearchBar, FilterSelect, Pagination, FormField, ProductPicker, States, charts/
        └── pages/              21 pages (see section 5 / routes in App.jsx)
```

## 9. Database Design
| Model | Purpose |
|---|---|
| **Business** | The tenant. Name, contact, currency, settings (tax %, invoice prefix, default low-stock threshold, notification flags) and atomic counters for invoice / PO numbers. |
| **User** | Login account. Belongs to one business. Role: `ADMIN`, `INVENTORY_MANAGER`, `SALES_STAFF`. Password stored as a bcrypt hash (hidden by default). |
| **RefreshToken** | One record per issued refresh token (only the SHA-256 hash is stored). Grouped in a "family" for theft detection. TTL index deletes expired ones. |
| **Category** | Product grouping. Unique name per business. |
| **Supplier** | Who you buy from. |
| **Product** | Catalogue item. Prices in integer **paise**. `stock` is changed **only** by `stockService`. Unique `(business, sku)`. |
| **StockMovement** | Immutable ledger: type, signed `change`, `balanceAfter`, unit cost, reference, reason, who did it. |
| **Sale** | Invoice with item snapshots (name/SKU/price at time of sale), totals, payment method, status. |
| **PurchaseOrder** | Order to a supplier with items, received quantities and status. |
| **Notification** | Low/out-of-stock, sale and purchase notifications with an audience (roles) and `readBy` list. |

**Indexes:** unique `(business, sku)`, `(business, name)` on categories, `(business, invoiceNumber)`, `(business, poNumber)`; compound `(business, createdAt)` on sales/movements; `(business, category)`, `(business, supplier)`, `(business, stock)` on products; TTL on refresh tokens.

**Money:** all amounts are stored as **integer paise** (₹10.50 = `1050`). The API sends/receives paise; the frontend converts. This avoids floating-point errors.

## 10. Database Relationships
```
Business 1 ──< User            Business 1 ──< Product ──> Category (optional)
Business 1 ──< Category                          └──────> Supplier (optional)
Business 1 ──< Supplier        Product 1 ──< StockMovement >── User (performedBy)
Business 1 ──< Sale  ──< items (embedded, reference Product)   Sale >── User (soldBy)
Business 1 ──< PurchaseOrder ──< items (embedded, reference Product)   PO >── Supplier
Business 1 ──< Notification >── Product (optional)
User 1 ──< RefreshToken
```
Every document except `User` → `Business` itself carries a `business` ObjectId, and **every query filters by `req.user.business`** (taken from the verified token, never from the request body).

## 11. Actors and User Roles
| Capability | Admin | Inventory Manager | Sales Staff |
|---|:-:|:-:|:-:|
| Business profile & settings | ✅ | ❌ | ❌ |
| Manage employees / roles | ✅ | ❌ | ❌ |
| Dashboard & reports | ✅ | ✅ | ❌ |
| Products, categories, suppliers (create/edit/delete) | ✅ | ✅ | ❌ (can browse/search products) |
| Stock in / out, movement history | ✅ | ✅ | ❌ |
| Purchase orders | ✅ | ✅ | ❌ |
| Create sales | ✅ | ✅ | ✅ |
| View sales | all | all | **own only** |
| Cancel / refund sales | ✅ | ✅ | ❌ |
| Stock notifications | ✅ | ✅ | ✅ (sale notifications: Admin/Manager only) |

## 12. Authentication and Authorization
- **Register** creates a Business + its Admin (the *owner*).
- **Login** returns a 15-minute **access token** (kept in memory by the frontend) and sets a 7-day **refresh token** as an **HttpOnly cookie** scoped to `/api/auth`.
- **Refresh** (`POST /api/auth/refresh`) *rotates* the refresh token: the old one is revoked, a new one issued. Re-using a revoked token (outside a 10 s grace window) revokes the whole token family.
- Changing/resetting a password, or deactivating a user, revokes their refresh tokens. A deactivated user's access token stops working immediately (the user is re-checked on each request).
- `protect` verifies the JWT; `authorize(...roles)` enforces roles; `express-validator` validates input; Mongoose validates again.
- Anti-escalation: nobody can change their own role/status, the owner cannot be modified, a profile update ignores `role`.
- Auth routes are rate-limited in production.

---

## 13. Complete API Documentation

**Base URL:** `http://localhost:5000/api` · **Auth header:** `Authorization: Bearer <accessToken>` · **Money fields are integer paise.**

**Success shape:** `{ "success": true, "message": "OK", "data": …, "meta": { "page", "limit", "total", "pages" } }`
**Error shape:** `{ "success": false, "message": "…", "details": [{ "field", "message" }] | null }` (plus `stack` outside production)

**Common errors (all protected endpoints):** `401` missing/invalid/expired token (`details.code` = `TOKEN_EXPIRED` or `TOKEN_INVALID`), `403` role not allowed, `404` not found (also returned for other businesses' records), `422` validation failed, `409` conflict, `400` bad id / bad input.

Roles: **A** = Admin, **M** = Inventory Manager, **S** = Sales Staff.

### Health
| Method | URL | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | no | Liveness check → `200 {success, message}` |

### Auth – `/api/auth`
| Method | URL | Auth / Role | Purpose | Body / params | Success | Errors |
|---|---|---|---|---|---|---|
| POST | `/auth/register` | public | Create business + Admin | `businessName*, name*, email*, password*(≥8), phone` | `201` `{user, business, accessToken}` + cookie | 409 email exists, 422 |
| POST | `/auth/login` | public | Log in | `email*, password*` | `200` `{user, business, accessToken}` + cookie | 401 bad credentials, 403 deactivated, 422 |
| POST | `/auth/refresh` | refresh cookie | Rotate refresh token, get new access token | – | `200` `{accessToken, user}` + new cookie | 401 missing/used/expired |
| POST | `/auth/logout` | cookie | Revoke refresh token, clear cookie | – | `200` | – |
| GET | `/auth/me` | A M S | Current user + business | – | `200` `{user, business}` | 401 |
| PUT | `/auth/profile` | A M S | Update own name/phone/notification prefs (never role) | `name, phone, notificationPreferences{lowStock,sales}` | `200` user | 401, 422 |
| PUT | `/auth/change-password` | A M S | Change own password; signs out other devices | `currentPassword*, newPassword*(≥8)` | `200` `{accessToken}` | 400 wrong current, 422 |
| POST | `/auth/forgot-password` | public | Email a reset link (always `200`) | `email*` | `200` generic message | 422 |
| POST | `/auth/reset-password/:token` | public | Set new password using emailed token (30 min) | `password*(≥8)` | `200` | 400 invalid/expired, 422 |

### Business – `/api/business`
| Method | URL | Role | Purpose | Body | Success | Errors |
|---|---|---|---|---|---|---|
| GET | `/business` | A M S | Get own business | – | `200` business | – |
| PUT | `/business` | A | Update profile, currency, settings | `name, email, phone, address, currency, currencySymbol, settings{taxRatePercent, defaultLowStockThreshold, invoicePrefix, notifications{inApp,email}}` | `200` business | 403, 422 |

### Products – `/api/products`
| Method | URL | Role | Purpose | Body / query | Success | Errors |
|---|---|---|---|---|---|---|
| GET | `/products` | A M S | List | `q` (name/SKU/barcode), `category` (id or `none`), `supplier`, `status` (`in\|low\|out`), `sort` (`name\|sku\|price\|stock\|created`), `order`, `page`, `limit≤100` | `200` array + meta; each has virtual `stockStatus` | – |
| GET | `/products/:id` | A M S | Details + last 15 movements | – | `200` `{product, movements}` | 404, 400 |
| POST | `/products` | A M | Create | `name*, sku*, sellingPrice*(paise int), costPrice, minStockThreshold, unit, barcode, description, category, supplier, imageUrl, initialStock` | `201` product | 409 duplicate SKU, 400 bad category/supplier, 422 |
| PUT | `/products/:id` | A M | Update (**stock is ignored**) | same fields, all optional | `200` product | 404, 409, 422 |
| DELETE | `/products/:id` | A M | Delete (blocked if used in sales/POs) | – | `200` | 404, 409 |

### Categories – `/api/categories`
| Method | URL | Role | Purpose | Body / query | Success | Errors |
|---|---|---|---|---|---|---|
| GET | `/categories` | A M S | List with `productCount` | `q` | `200` | – |
| GET | `/categories/:id` | A M S | Category + its products | – | `200` `{category, products}` | 404 |
| POST | `/categories` | A M | Create | `name*, description` | `201` | 409 duplicate name, 422 |
| PUT | `/categories/:id` | A M | Update | `name, description` | `200` | 404, 409 |
| DELETE | `/categories/:id` | A M | Delete if no products use it | – | `200` | 409 in use, 404 |

### Suppliers – `/api/suppliers` (A M only)
| Method | URL | Purpose | Body / query | Success | Errors |
|---|---|---|---|---|---|
| GET | `/suppliers` | List | `q` | `200` | 403 for S |
| GET | `/suppliers/:id` | Details + products + last purchases | – | `200` `{supplier, products, purchases}` | 404 |
| GET | `/suppliers/:id/purchases` | All purchase orders of supplier | – | `200` array | 404 |
| POST | `/suppliers` | Create | `name*, companyName, email, phone, address, contactPerson` | `201` | 422 |
| PUT | `/suppliers/:id` | Update | same, optional | `200` | 404, 422 |
| DELETE | `/suppliers/:id` | Delete if not linked to products/orders | – | `200` | 409, 404 |

### Stock – `/api/stock` (A M only)
| Method | URL | Purpose | Body / query | Success | Errors |
|---|---|---|---|---|---|
| POST | `/stock/in` | Add stock | `product*, quantity*(int≥1), type` (`PURCHASE\|RETURN\|MANUAL_ADJUSTMENT`), `supplier, unitCost(paise), reference, notes` | `201` `{product, movement}` | 404, 400, 422 |
| POST | `/stock/out` | Remove stock | `product*, quantity*, type` (`DAMAGE\|MANUAL_ADJUSTMENT\|TRANSFER\|RETURN`), `reason, reference, notes` | `201` `{product, movement}` | **409 insufficient stock**, 404, 422 |
| GET | `/stock/movements` | Ledger | `product, type, from, to, page, limit` | `200` array + meta | – |

### Sales – `/api/sales`
| Method | URL | Role | Purpose | Body / query | Success | Errors |
|---|---|---|---|---|---|---|
| POST | `/sales` | A M S | Create a sale; stock is deducted atomically | `items*[{product, quantity}], paymentMethod (CASH\|UPI\|CARD\|OTHER), discountPercent, discountAmount(paise), taxPercent, customer{name,phone,email}, notes` — prices come from the database | `201` sale with `invoiceNumber`, `subtotal, discountTotal, taxAmount, grandTotal` | **409 insufficient stock (nothing is deducted)**, 404 product, 422 |
| GET | `/sales` | A M S (S: own only) | List | `q, status, payment, from, to, soldBy (A/M), page, limit` | `200` + meta | – |
| GET | `/sales/:id` | A M S (S: own only) | Invoice data | – | `200` `{sale, business}` | 404 |
| POST | `/sales/:id/cancel` | A M | Cancel/refund; stock restored once | `status (CANCELLED\|REFUNDED), reason` | `200` sale | 409 already cancelled, 404, 403 |

### Purchase orders – `/api/purchases` (A M only)
| Method | URL | Purpose | Body / query | Success | Errors |
|---|---|---|---|---|---|
| GET | `/purchases` | List | `status, supplier, q, page, limit` | `200` + meta | – |
| POST | `/purchases` | Create (`DRAFT` or `ORDERED`) | `supplier*, items*[{product, quantity, unitCost(paise)}], status, expectedDate, notes` | `201` PO with `poNumber` | 404, 400, 422 |
| GET | `/purchases/:id` | Details | – | `200` | 404 |
| PUT | `/purchases/:id` | Edit a **draft** | same, optional | `200` | 409 not a draft |
| PATCH | `/purchases/:id/status` | `ORDERED` or `CANCELLED` | `status*` | `200` | 409 invalid transition |
| POST | `/purchases/:id/receive` | Receive stock (omit `items` = receive everything outstanding) | `items[{product, quantity}]` | `200` PO (`PARTIALLY_RECEIVED` or `RECEIVED`) | 409 wrong status / concurrent, 400 over-receive |

### Reports – `/api/reports` (A M only)
`GET /reports/dashboard?from&to` – stats, recent sales/movements, sales overview, category distribution, monthly performance (default last 30 days).
`GET /reports/:name` with `name` ∈ `sales` (`period=day|week|month`), `product-sales`, `category-sales`, `best-selling` (`limit`), `inventory-valuation`, `low-stock`, `out-of-stock`, `supplier-purchases` (`supplier`), `stock-movements` (`type`). All accept `from`, `to` (YYYY-MM-DD) where meaningful and `format=csv` to download a CSV. Response: `{columns, rows, summary?}`. Errors: `400` bad date, `404` unknown report.

### Employees – `/api/employees` (A only)
| Method | URL | Purpose | Body | Success | Errors |
|---|---|---|---|---|---|
| GET | `/employees` | List staff (`q`, `role`) | – | `200` | 403 |
| POST | `/employees` | Create account | `name*, email*, password*(≥8), role*, phone` | `201` | 409 email exists, 422 |
| PUT | `/employees/:id` | Update role/active/name/phone/password | any of those | `200` | **403 own role/status or owner**, 404 |
| GET | `/employees/:id/activity` | Recent sales and stock actions | – | `200` `{user, sales, movements}` | 404 |

### Notifications – `/api/notifications` (A M S, filtered by role & preferences)
| Method | URL | Purpose | Query | Success |
|---|---|---|---|---|
| GET | `/notifications` | List | `unread=true, type, page, limit` | `200` + meta incl. `unreadCount`; each item has `isRead` |
| PATCH | `/notifications/read-all` | Mark all read | – | `200` |
| PATCH | `/notifications/:id/read` | Mark one read | – | `200` (404 if not visible to you) |

## 14. Sample API Requests and Responses
```bash
# Register
curl -i -X POST http://localhost:5000/api/auth/register -H "Content-Type: application/json" \
  -d '{"businessName":"Acme Traders","name":"Asha","email":"asha@acme.test","password":"Password@123"}'
# → 201 {"success":true,"message":"Registration successful","data":{"user":{…"role":"ADMIN"},"business":{…},"accessToken":"eyJ…"}}
#   + Set-Cookie: refreshToken=…; HttpOnly; Path=/api/auth

# Create a product (₹99.99 = 9999 paise)
curl -X POST http://localhost:5000/api/products -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"USB Cable","sku":"usb-1","sellingPrice":9999,"costPrice":6000,"minStockThreshold":5,"initialStock":20}'
# → 201 {"success":true,"message":"Product created","data":{"_id":"…","sku":"USB-1","stock":20,…}}

# Sell 2 pieces with 10% discount and 18% tax
curl -X POST http://localhost:5000/api/sales -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"items":[{"product":"<productId>","quantity":2}],"discountPercent":10,"taxPercent":18,"paymentMethod":"UPI"}'
# → 201 …"invoiceNumber":"INV-2026-00001","subtotal":19998,"discountTotal":2000,"taxAmount":3240,"grandTotal":21238

# Selling more than is in stock
# → 409 {"success":false,"message":"Insufficient stock for \"USB Cable\". Available: 18","details":null}

# Validation error
# → 422 {"success":false,"message":"Validation failed","details":[{"field":"password","message":"Password must be at least 8 characters"}]}

# CSV export
curl -H "Authorization: Bearer $TOKEN" "http://localhost:5000/api/reports/product-sales?format=csv" -o product-sales.csv
```
**Postman:** create an environment with `baseUrl` and `token`; call *Login*, copy `data.accessToken` into `token`, and use `{{baseUrl}}/products` etc. Enable "Send cookies" for `/auth/refresh`.

## 15. Environment Variables
`backend/.env` (copy from `.env.example`):
| Variable | Meaning |
|---|---|
| `PORT` | API port (default 5000) |
| `NODE_ENV` | `development` / `production` / `test` |
| `CLIENT_URL` | Frontend origin for CORS and reset links (`http://localhost:5173`) |
| `MONGODB_URI` | MongoDB connection string **(required)** |
| `USE_TRANSACTIONS` | `true` only for replica sets/Atlas (see section 19–20) |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Long random strings **(required)** |
| `ACCESS_TOKEN_EXPIRES_IN`, `REFRESH_TOKEN_EXPIRES_IN` | e.g. `15m`, `7d` |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS` | Optional SMTP. If empty, emails are skipped and (in development) printed in the backend console. |

`frontend/.env` is optional (`VITE_API_URL`, `VITE_SOCKET_URL`) – only needed for production builds. Generate secrets with:
`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

## 16. Prerequisites
Node.js 18+ (20 or 22 recommended), npm, Git, and either a MongoDB Atlas account or MongoDB Community Server installed locally.

## 17. Installation Instructions
```bash
git clone <your-repo-url> stockflow
cd stockflow
cd backend && npm install && cp .env.example .env     # Windows: copy .env.example .env
cd ../frontend && npm install
```
Edit `backend/.env`: set `MONGODB_URI` and the two JWT secrets.

## 18. How to Run Locally
Open **two terminals**:
```bash
# Terminal 1 – API (http://localhost:5000)
cd backend
npm run seed        # optional: demo data + 3 demo accounts (development only)
npm run dev

# Terminal 2 – web app (http://localhost:5173)
cd frontend
npm run dev
```
Open http://localhost:5173. In development the Vite server proxies `/api` and `/socket.io` to port 5000, so cookies work without CORS trouble.

**Demo accounts (created only by `npm run seed`; the seed refuses to run in production):**
| Role | Email | Password |
|---|---|---|
| Admin | `admin@stockflow.demo` | `Password@123` |
| Inventory Manager | `manager@stockflow.demo` | `Password@123` |
| Sales Staff | `sales@stockflow.demo` | `Password@123` |

Change these before any real deployment (or never run the seed there).

## 19. MongoDB Atlas Setup
1. Create a free cluster at mongodb.com/atlas → *Database Access*: add a user + password.
2. *Network Access*: add your IP (or `0.0.0.0/0` for testing only).
3. *Connect → Drivers*: copy the string, add a database name: `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/stockflow`.
4. Put it in `MONGODB_URI`. Atlas is a replica set, so you may set `USE_TRANSACTIONS=true`.

## 20. Local MongoDB Setup
Install MongoDB Community Server and use `MONGODB_URI=mongodb://127.0.0.1:27017/stockflow` with `USE_TRANSACTIONS=false`.

**Transactions need a replica set.** A standalone local `mongod` rejects them. Either keep `USE_TRANSACTIONS=false` (stock is still protected from overselling – see below) or run a single-node replica set:
```bash
mongod --dbpath ./data --replSet rs0
# in another terminal:
mongosh --eval "rs.initiate()"
# then:  MONGODB_URI=mongodb://127.0.0.1:27017/stockflow?replicaSet=rs0   USE_TRANSACTIONS=true
```
**How overselling is prevented either way:** a stock-out is one atomic MongoDB update with the condition `stock >= quantity`, so two simultaneous sales of the last unit cannot both succeed. With transactions on, multi-item sales/receipts are also all-or-nothing in the database; with them off, the code undoes already-applied items itself on failure.

## 21. Frontend Setup
`cd frontend && npm install && npm run dev`. Production build: `npm run build` (output in `frontend/dist`). For a deployed build set `VITE_API_URL=https://your-api/api` and `VITE_SOCKET_URL=https://your-api` before building, and set `CLIENT_URL` on the backend to your site's origin. (Cross-site cookies in production use `SameSite=None; Secure`, so both must be HTTPS.)

## 22. Backend Setup
`cd backend && npm install`, configure `.env`, then `npm run dev` (nodemon) or `npm start`. Scripts: `dev`, `start`, `seed`, `test`.

## 23. Socket.IO Implementation
- `src/config/socket.js` attaches Socket.IO to the same Node `http` server as Express.
- **Authentication:** the client sends its access token in `socket.handshake.auth.token`; an `io.use` middleware verifies the JWT and re-loads the user (inactive users are refused).
- **Isolation:** every socket joins `business:<id>` and `business:<id>:role:<ROLE>`; events are emitted only to those rooms.
- **Events:** `notification:new` (low/out-of-stock, purchase), `stock:updated`, `sale:created` and `sale:updated` (Admin/Manager only), `purchase:updated` (Admin/Manager only).
- The React `SocketContext` shows toasts, keeps the unread badge, and pages (dashboard, products, sales, notifications, purchases) refetch on relevant events.

## 24. Node.js Course Concepts Implemented
| Concept | Where |
|---|---|
| Modules (CommonJS) | every file uses `require` / `module.exports` |
| Core modules | `path` (config/env.js), `crypto` (token hashing, secure random), `events` (EventEmitter), `http` (server.js), `process` (env, `process.exit`, signals) |
| process & CLI | `process.env`, `process.exit(1)` on bad config, `SIGINT/SIGTERM` handlers, npm scripts |
| HTTP server | `http.createServer(app)` in `server.js` |
| Express | routing, middleware chaining, REST, centralized error handler, 404 handler |
| MVC | `models/`, `controllers/`, `routes/` (+ `services/`) |
| MongoDB | CRUD, filtering, sorting, pagination, relationships, indexes, **aggregation pipelines** (`reportController.js`), `$lookup`, atomic `$inc` |
| Mongoose | schemas, validation, refs, virtuals (`stockStatus`), hooks (password hashing `pre('save')`), `toJSON` transform, compound/unique/TTL indexes |
| dotenv | `config/env.js`, `.env.example` |
| bcrypt | `bcryptjs` in `User.js` |
| JWT | access tokens + rotating refresh tokens (`generateToken.js`, `authController.js`) |
| Authorization | `authMiddleware.js`, `roleMiddleware.js` |
| EventEmitter | `events/eventEmitter.js` & `stockEvents.js` (`saleCreated`, `stockUpdated`, `lowStockDetected`, `purchaseReceived`, …) |
| WebSockets / Socket.IO | `config/socket.js` with authenticated rooms |

## 25. Testing Instructions

### Automated backend tests
```bash
cd backend
npm test                       # in-memory MongoDB (mongodb-memory-server downloads a mongod binary on first run, needs internet)
USE_TRANSACTIONS=true npm test # runs against an in-memory replica set so the real transaction path is exercised
```
**Results from the build of this project (run in the author's sandbox):**
- `npm test`: **7 suites, 44 tests, all passed** (auth, inventory, sales, purchases, security/RBAC/isolation/Socket.IO, reports, utilities).
- `USE_TRANSACTIONS=true` on the sales, purchase and inventory suites: **21 tests, all passed**.
- The sandbox used a system `mongod` binary (v8.3.7) via `MONGOMS_SYSTEM_BINARY`; on your computer the library downloads its own, so you will not need that.

What the suite covers: registration, login, refresh rotation and replay rejection, logout, expired/invalid tokens, password change/reset, product/category/supplier CRUD, duplicate SKU, stock-in/out with ledger, concurrent stock-outs, low-stock alert de-duplication and re-arming, sale totals, overselling race (6 simultaneous sales of 3 units → exactly 3 succeed), cancel/refund restoring stock exactly once, purchase receiving (partial/full/double-receive race), RBAC for each role, **cross-business isolation** (reads, writes, linking, forged `business` in body), Socket.IO authentication and room isolation, reports and CSV, error handling.

### Also verified manually against a running server (with seeded data)
Seed script, login, dashboard aggregation, notifications, CSV export; through the Vite dev proxy: login, cookie-based refresh, and the Socket.IO endpoint. The frontend production build compiles.

### Not verified – please check yourself
The React screens were **not opened in a browser** during generation. Suggested 10-minute walkthrough: log in as each demo role and check the sidebar; add a product; stock in/out; make a sale and print the invoice; cancel it and confirm stock returns; create + receive a purchase order; drop a product below its threshold and watch the toast/bell update live (use two browser windows); open Reports and export a CSV; as Admin add an employee and deactivate them. Frontend has no automated tests.

## 26. Screenshots Section
_No screenshots are included. After running the app, add yours here:_
`![Dashboard](docs/dashboard.png)` `![Products](docs/products.png)` `![New sale](docs/new-sale.png)` `![Invoice](docs/invoice.png)` `![Reports](docs/reports.png)`

## 27. Future Enhancements / Known Limitations
- **Known limitations:** employees are created by an Admin who sets a starting password (there is no email-invite link flow); one email = one account across the whole platform; refresh tokens are not tied to device lists in the UI; no automated frontend tests; the frontend bundle is a single ~840 kB chunk (route-based code splitting would help); the in-memory access token means a page reload performs one silent refresh; with `USE_TRANSACTIONS=false` a server crash in the middle of a multi-item sale could leave a partial deduction (use a replica set in production).
- **Ideas:** barcode scanning, multi-warehouse transfers, PDF invoices, email invites, audit log screen, payment gateway integration, forecasting.

## 28. Contributors
- _Your name / team members here_

---

## GitHub Deployment Instructions
```bash
cd stockflow
git init
git add .
git status            # confirm backend/.env is NOT listed (it is in .gitignore)
git commit -m "StockFlow: initial commit"
git branch -M main
git remote add origin https://github.com/<your-username>/stockflow.git
git push -u origin main
```
**Optional hosting:** backend → Render/Railway (root `backend`, build `npm install`, start `npm start`, set all env vars, `NODE_ENV=production`, `CLIENT_URL=<frontend url>`, Atlas `MONGODB_URI`); frontend → Netlify/Vercel (root `frontend`, build `npm run build`, publish `dist`, set `VITE_API_URL` and `VITE_SOCKET_URL`, add a rewrite of all paths to `/index.html` for React Router). Never commit `.env`.
