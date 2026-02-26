import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import crypto from 'crypto';
import { eventsRouter } from './routes/events';
import { webhooksRouter } from './routes/webhooks';
import { healthRouter } from './routes/health';
import { apiLimiter, strictLimiter } from './middleware/rateLimit';
import { log } from './utils/logger';

const app = express();
const PORT = parseInt(process.env.PORT || '8080', 10);

// --- security headers ---
app.use(helmet({
  contentSecurityPolicy: { directives: { defaultSrc: ["'none'"] } },
  crossOriginEmbedderPolicy: true,
  crossOriginResourcePolicy: { policy: 'same-origin' },
}));
app.disable('x-powered-by');

// --- CORS ---
const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(',').map(o => o.trim()) || [];
app.use(cors({
  origin: allowedOrigins.length > 0 ? allowedOrigins : '*',
  methods: ['POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key', 'x-webhook-signature'],
  maxAge: 86400,
}));

// --- body parsing with size cap ---
app.use(express.json({ limit: '64kb' }));

// reject non-JSON content types on API routes
app.use('/api', (req, res, next) => {
  if (req.method === 'POST') {
    const ct = req.get('content-type') || '';
    if (!ct.includes('application/json')) {
      return res.status(415).json({ status: 'error', error: 'Content-Type must be application/json' });
    }
  }
  next();
});

// --- request ID for tracing ---
app.use((req, _res, next) => {
  (req as any).id = req.get('x-request-id') || crypto.randomUUID().slice(0, 8);
  next();
});

// --- request logging ---
app.use((req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => {
    log.info({
      message: `${req.method} ${req.path} ${res.statusCode}`,
      ms: Date.now() - t0,
      reqId: (req as any).id,
    });
  });
  next();
});

// --- routes ---
app.use('/health', healthRouter);
app.use('/api/events', apiLimiter, eventsRouter);
app.use('/api/webhooks', strictLimiter, webhooksRouter);

// catch-all
app.use((_req, res) => {
  res.status(404).json({ status: 'error', error: 'Not found' });
});

// error handler — never leak stack traces in prod
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  log.error({ message: err.message, stack: process.env.NODE_ENV === 'development' ? err.stack : undefined });
  res.status(500).json({ status: 'error', error: 'Internal error' });
});

app.listen(PORT, '0.0.0.0', () => {
  log.info({ message: `convertbridge proxy listening on :${PORT}` });
});

export default app;
