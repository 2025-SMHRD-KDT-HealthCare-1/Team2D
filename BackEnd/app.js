const express = require('express');
const cors = require('cors');
const session = require('express-session');
require('dotenv').config({ path: require('path').join(__dirname, '.env') });

const { getCorsOrigins, getSessionConfig } = require('./config/env');
const logger = require('./middlewares/logger');
const { notFoundHandler, errorHandler } = require('./middlewares/errorHandler');
const routes = require('./routes');

const app = express();
const sessionConfig = getSessionConfig();
const corsOrigins = getCorsOrigins();
const isProduction = process.env.NODE_ENV === 'production';
const allowAllOrigins = process.env.CORS_ALLOW_ALL === 'true' || corsOrigins.includes('*');
const devLocalOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
];
const allowedOrigins = new Set([
  ...(isProduction ? [] : devLocalOrigins),
  ...corsOrigins,
]);
const corsOptions = {
  origin(origin, callback) {
    // Allow browser requests from configured origins and non-browser tools without Origin.
    const isDevLocalOrigin =
      process.env.NODE_ENV !== 'production' &&
      /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(String(origin || ''));

    if (allowAllOrigins || !origin || allowedOrigins.has(origin) || isDevLocalOrigin) {
      if (origin) {
        console.log('[cors] allow', origin);
      }
      return callback(null, true);
    }
    console.warn('[cors] block', origin);
    return callback(new Error('Not allowed by CORS'));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'X-AI-KEY'],
  credentials: true,
  optionsSuccessStatus: 204,
};

app.set('trust proxy', 1);
app.set('etag', false);

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

app.use(express.json());

app.use((req, res, next) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  next();
});

const sessionOptions = {
  name: sessionConfig.cookieName,
  secret: sessionConfig.secret,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: sessionConfig.secure,
    sameSite: 'lax',
    maxAge: sessionConfig.maxAgeMs,
  },
};

console.log('[session] using MemoryStore');

app.use(session(sessionOptions));

app.use(logger);

app.get('/favicon.ico', (req, res) => {
  res.status(204).end();
});

app.use('/api', routes);
app.use('/', routes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
