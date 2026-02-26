import rateLimit from 'express-rate-limit';

// general API rate limit
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'error', error: 'Rate limit exceeded' },
  keyGenerator: (req) => {
    return req.get('x-forwarded-for')?.split(',')[0].trim() || req.ip || 'unknown';
  },
});

// tighter limit on auth endpoints / webhooks to slow down brute force
export const strictLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'error', error: 'Too many requests' },
  keyGenerator: (req) => {
    return req.get('x-forwarded-for')?.split(',')[0].trim() || req.ip || 'unknown';
  },
});
