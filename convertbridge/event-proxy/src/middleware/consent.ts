import { Request, Response, NextFunction } from 'express';
import { ConsentSchema, type ConsentState } from '../types/events';

// GDPR default: deny everything unless the browser explicitly says otherwise
const DEFAULTS: ConsentState = {
  analytics: 'denied',
  marketing: 'denied',
  personalization: 'denied',
};

export function checkConsent(req: Request, res: Response, next: NextFunction): void {
  const parsed = ConsentSchema.safeParse(req.body?.consent || {});
  (req as any).consent = parsed.success ? parsed.data : DEFAULTS;
  next();
}
