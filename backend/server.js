// server.js (or index.js)

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');
const path = require('path');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

// --- 1. CONFIGURATION LOADING ---
dotenv.config();

// --- 2. EXPRESS INITIALIZATION ---
const app = express();
app.set('trust proxy', 1);

const PORT = process.env.PORT || 5001;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/crm';

// The frontend origins that are allowed access (including the reported 5173)
const ALLOWED_ORIGINS = process.env.CORS_ORIGINS ?
                        process.env.CORS_ORIGINS.split(',').map(origin => origin.trim()).filter(Boolean) :
                        ['http://localhost:5173', 'http://localhost:5174', 'http://localhost:3000'];


// --- 3. KEYCLOAK CONFIGURATION ---
// Initialize Keycloak if configured
let keycloakMiddleware = null;
let keycloakRoutes = null;

if (process.env.KEYCLOAK_URL && process.env.KEYCLOAK_REALM) {
  try {
    const { keycloak, keycloakMiddleware: km } = require('./config/keycloak');
    keycloakMiddleware = km;
    keycloakRoutes = require('./routes/keycloakAuth');
    console.log('Keycloak configuration loaded');
  } catch (err) {
    console.warn('Keycloak initialization failed:', err.message);
  }
}

// --- 4. DATABASE CONNECTION ---
const connectDB = async () => {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log('MongoDB successfully connected');
  } catch (err) {
    console.error(`MongoDB connection error: ${err.message}`);
    // Exit process with failure code 1
    process.exit(1); 
  }
};

// --- 5. MIDDLEWARE ---
app.use((req, res, next) => {
  const crypto = require('crypto');
  const reqId = req.header('x-request-id') || crypto.randomUUID();
  req.requestId = reqId;
  res.setHeader('X-Request-Id', reqId);
  next();
});

app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));

app.use(cors({
  origin: ALLOWED_ORIGINS, // Whitelist of frontend origins
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key']
}));

// Global API rate limiter
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { msg: 'Too many requests, please try again later.' }
});
app.use('/api', apiLimiter);

// Rate limiting for authentication endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { msg: 'Too many authentication attempts, please try again later.' }
});
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/reset-password', authLimiter);

// B. Express JSON Parser (preserve rawBody for webhook HMAC verification)
app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));

// Serve uploaded files
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Apply Keycloak middleware if configured
if (keycloakMiddleware) {
  keycloakMiddleware(app);
}

// --- 6. ROUTES ---
// Mount modular routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/customers', require('./routes/customers'));
app.use('/api/contacts', require('./routes/contacts'));
app.use('/api/leads', require('./routes/leads'));
app.use('/api/deals', require('./routes/deals'));
app.use('/api/pipelines', require('./routes/pipelines'));
app.use('/api/products', require('./routes/products'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/activities', require('./routes/activities'));
app.use('/api/invoices', require('./routes/invoices'));
app.use('/api/tickets', require('./routes/tickets'));
app.use('/api/email-templates', require('./routes/emailTemplates'));
app.use('/api/campaigns', require('./routes/campaigns'));

app.use('/api/inventory', require('./routes/inventory'));


app.use('/api/analytics', require('./routes/analytics'));
app.use('/api/notifications', require('./routes/notifications'));

app.use('/api/messages', require('./routes/messages'));
app.use('/api/notes', require('./routes/notes'));
app.use('/api/tenders', require('./routes/tenders'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/documents', require('./routes/documents'));
app.use('/api/contracts', require('./routes/contracts'));
app.use('/api/search', require('./routes/search'));
app.use('/api/organizations', require('./routes/organizations'));
app.use('/api/accounts', require('./routes/accounts'));
app.use('/api/quotations', require('./routes/quotations'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/workflows', require('./routes/workflows'));
app.use('/api/webhooks', require('./routes/webhooks'));
app.use('/api/kb', require('./routes/kb'));
app.use('/api/custom-fields', require('./routes/customFields'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/enterprise', require('./routes/enterprise'));

// Keycloak authentication routes (if configured)
if (keycloakRoutes) {
  app.use('/api/keycloak', keycloakRoutes);
}

// Basic health check route
app.get('/', (req, res) => {
  res.status(200).json({ status: 'API is running', service: 'CRM Backend' });
});

// Global error handler (Multer limits, validation, unexpected errors)
app.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ msg: 'File is too large. Please upload a smaller file.' });
  }
  if (err.message && (err.message.includes('allowed!') || err.name === 'MulterError')) {
    return res.status(400).json({ msg: err.message });
  }
  console.error('Unhandled error:', err.stack || err.message);
  res.status(err.status || 500).json({ msg: err.message || 'Internal server error' });
});


// --- 7. SERVER STARTUP ---
// Connect to DB, then start the server
connectDB().then(() => {
    const { startWorkflowProcessor } = require('./utils/workflowEngine');
    startWorkflowProcessor(60000);
    app.listen(PORT, () => console.log(`Server listening on port ${PORT}`));
});
