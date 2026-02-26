import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { log } from '../utils/logger';

const API_KEY = process.env.CONVERTBRIDGE_API_KEY || '';

const WEBHOOK_SECRETS: Record<string, string> = {
  hubspot:    process.env.HUBSPOT_WEBHOOK_SECRET || '',
  salesforce: process.env.SALESFORCE_WEBHOOK_SECRET || '',
  callrail:   process.env.CALLRAIL_WEBHOOK_SECRET || '',
  custom:     process.env.CUSTOM_WEBHOOK_SECRET || '',
};

// track failed auth attempts per IP — simple brute-force mitigation
const failedAttempts = new Map<string, { count: number; blockedUntil: number }>();
const MAX_FAILURES = 10;
const BLOCK_DURATION = 5 * 60 * 1000; // 5 min

function getClientIp(req: Request): string {
  const xff = req.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return req.ip || 'unknown';
}

function isBlocked(ip: string): boolean {
  const record = failedAttempts.get(ip);
  if (!record) return false;
  if (Date.now() > record.blockedUntil) {
    failedAttempts.delete(ip);
    return false;
  }
  return record.count >= MAX_FAILURES;
}

function recordFailure(ip: string) {
  const existing = failedAttempts.get(ip);
  if (existing) {
    existing.count++;
    existing.blockedUntil = Date.now() + BLOCK_DURATION;
  } else {
    failedAttempts.set(ip, { count: 1, blockedUntil: Date.now() + BLOCK_DURATION });
  }

  // don't let the map grow forever
  if (failedAttempts.size > 10000) {
    const oldest = failedAttempts.keys().next().value;
    if (oldest) failedAttempts.delete(oldest);
  }
}

export function validateApiKey(req: Request, res: Response, next: NextFunction): void {
  if (process.env.NODE_ENV === 'development' && !API_KEY) {
    next();
    return;
  }

  const ip = getClientIp(req);
  if (isBlocked(ip)) {
    res.status(429).json({ status: 'error', error: 'Too many failed attempts' });
    return;
  }

  const provided = req.get('x-api-key') || req.get('authorization')?.replace('Bearer ', '');
  if (!provided) {
    recordFailure(ip);
    res.status(401).json({ status: 'error', error: 'Missing API key' });
    return;
  }

  // timing-safe compare
  const a = Buffer.from(API_KEY);
  const b = Buffer.from(provided);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    recordFailure(ip);
    log.warn({ message: 'bad api key', ip });
    res.status(401).json({ status: 'error', error: 'Invalid API key' });
    return;
  }

  next();
}

export function verifyWebhookSignature(req: Request, res: Response, next: NextFunction): void {
  const type = req.body?.webhook_type;
  if (!type || !WEBHOOK_SECRETS[type]) {
    res.status(400).json({ status: 'error', error: 'Unknown webhook type' });
    return;
  }

  const secret = WEBHOOK_SECRETS[type];
  if (!secret) {
    // no secret configured — skip verification in dev, but log it
    log.warn({ message: 'webhook secret not set', type });
    next();
    return;
  }

  const sig = req.get('x-webhook-signature') || req.body?.signature;
  if (!sig) {
    res.status(401).json({ status: 'error', error: 'Missing signature' });
    return;
  }

  const expected = crypto.createHmac('sha256', secret).update(JSON.stringify(req.body)).digest('hex');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);

  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    log.warn({ message: 'webhook signature mismatch', type });
    res.status(401).json({ status: 'error', error: 'Invalid signature' });
    return;
  }

  next();
}
