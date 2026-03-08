import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import { Pool } from 'pg';
import { requestMetrics } from './middleware/requestMetrics.js';
import { Prisma } from './generated/prisma/client.js';
import { dynamoEnabled } from './services/dynamoCache.js';
import { s3DocsEnabled } from './services/s3ObjectStore.js';

// Load environment variables FIRST
dotenv.config();

// Then import passport (which will use the env vars)
import passport from './config/passport.js';
import authRoutes from './routes/auth.js';
import profileRoutes from './routes/profile.js';

const app = express();
const PORT = process.env.PORT || 5001;

// CORS: allow frontend origin(s). FRONTEND_URL = comma-separated list (e.g. https://ai-counsellor-roan.vercel.app)
const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:5173')
  .split(',')
  .map((u) => u.trim().replace(/\/+$/, ''))
  .filter(Boolean);
app.use(cors({
  origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean | string | RegExp) => void) => {
    if (!origin) return cb(null, true);
    const o = origin.replace(/\/+$/, '');
    if (allowedOrigins.some((a) => o === a)) return cb(null, origin);
    if (process.env.NODE_ENV !== 'production' && allowedOrigins.length === 0) return cb(null, origin);
    console.warn('CORS blocked origin:', origin, 'allowed:', allowedOrigins.join(', ') || '(none – set FRONTEND_URL on Render)');
    return cb(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(express.json());
app.use(requestMetrics);

// Session middleware (required for Passport). Use PostgreSQL store in production to avoid MemoryStore warning and scale.
const sessionOpts: session.SessionOptions = {
  secret: process.env.SESSION_SECRET || 'your-session-secret-change-in-production',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    maxAge: 24 * 60 * 60 * 1000, // 24 hours
  },
};
if (process.env.DATABASE_URL) {
  const PGStore = connectPgSimple(session);
  // Keep session-store pool intentionally small so Prisma has room.
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.SESSION_DB_POOL_MAX || 3),
    idleTimeoutMillis: Number(process.env.SESSION_DB_IDLE_TIMEOUT_MS || 10000),
    connectionTimeoutMillis: Number(process.env.SESSION_DB_CONN_TIMEOUT_MS || 10000),
  });
  sessionOpts.store = new PGStore({ pool, createTableIfMissing: true });
}
app.use(session(sessionOpts));

// Initialize Passport
app.use(passport.initialize());
app.use(passport.session());

// Routes
app.get('/api/health', (req: express.Request, res: express.Response) => {
  const payload: Record<string, string | boolean> = {
    status: 'ok',
    message: 'AI Counsellor API is running',
    awsS3DocsEnabled: s3DocsEnabled(),
    awsDynamoEnabled: dynamoEnabled(),
  };
  const googleCallbackUrl = process.env.GOOGLE_CALLBACK_URL || 'http://localhost:5001/api/auth/google/callback';
  payload.googleRedirectUri = googleCallbackUrl;
  res.json(payload);
});

// Auth routes
app.use('/api/auth', authRoutes);

// Profile routes
app.use('/api/profile', profileRoutes);

// Dashboard routes
import dashboardRoutes from './routes/dashboard.js';
app.use('/api/dashboard', dashboardRoutes);

// Chat routes (AI)
import chatRoutes from './routes/chat.js';
app.use('/api/chat', chatRoutes);

// Onboarding chat (AI assistant for profile collection)
import onboardingChatRoutes from './routes/onboardingChat.js';
app.use('/api/onboarding', onboardingChatRoutes);

// Shortlist routes
import shortlistRoutes from './routes/shortlist.js';
app.use('/api/shortlist', shortlistRoutes);

// Strategy (multi-lock workspace hub)
import strategyRoutes from './routes/strategy.js';
app.use('/api/strategy', strategyRoutes);

// University normalization (Hipo API - backend only, do not call from frontend)
import normalizeUniversityRoutes from './routes/normalizeUniversity.js';
app.use('/api/normalize-university', normalizeUniversityRoutes);

// University search for Discover page (data/universities.json)
import universitiesRoutes from './routes/universities.js';
app.use('/api/universities', universitiesRoutes);

// Documents vault routes
import documentsRoutes from './routes/documents.js';
app.use('/api/documents', documentsRoutes);

// Global error handler: catches async route errors and normalizes responses.
app.use((error: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const message = String(error?.message || '');
  const code = String(error?.code || '');
  const type = String(error?.type || '');

  const isDbTransient =
    code === 'P2024' ||
    code === 'P1017' ||
    code === 'P1001' ||
    message.toLowerCase().includes('timed out fetching a new connection from the connection pool') ||
    message.toLowerCase().includes("can't reach database server") ||
    message.toLowerCase().includes('server has closed the connection');

  if (isDbTransient) {
    console.warn('[GlobalError] transient database issue:', message);
    return res.status(503).json({ message: 'Database is waking up or busy. Please retry in a few seconds.' });
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    console.error('[GlobalError] Prisma known request error:', error.code, message);
    return res.status(500).json({ message: 'Database request failed. Please try again.' });
  }

  if (type === 'entity.parse.failed' || error?.status === 400 || error?.statusCode === 400) {
    console.warn('[GlobalError] Invalid request payload:', message);
    return res.status(400).json({ message: 'Invalid request payload format.' });
  }

  console.error('[GlobalError] Unhandled route error:', error);
  return res.status(500).json({ message: 'Internal server error' });
});

// Process-level guards to avoid hard crashes from unhandled async errors.
process.on('unhandledRejection', (reason) => {
  console.error('[Process] Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[Process] Uncaught exception:', err);
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});
