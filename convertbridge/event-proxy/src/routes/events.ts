import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { InboundEventSchema } from '../types/events';
import { validateApiKey } from '../middleware/auth';
import { checkConsent } from '../middleware/consent';
import { enrichEvent } from '../services/enrichment';
import { hashUserData } from '../utils/hash';
import { forwardToSgtm } from '../services/sgtm.forwarder';
import { log } from '../utils/logger';

export const eventsRouter = Router();

eventsRouter.use(validateApiKey);

// POST /api/events — single event
eventsRouter.post('/', checkConsent, async (req: Request, res: Response) => {
  try {
    const parsed = InboundEventSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        status: 'error',
        error: 'Validation failed',
        details: parsed.error.errors,
      });
    }

    const event = parsed.data;
    const hashed = event.user_data ? hashUserData(event.user_data) : undefined;
    const enriched = await enrichEvent(event);

    // swap raw PII for hashed version
    const forwarded = {
      ...enriched,
      user_data: hashed,
      timestamp: event.timestamp || Date.now(),
      source: event.source || 'browser',
    };

    await forwardToSgtm(forwarded);

    const eventId = event.transaction_id || crypto.randomUUID();
    return res.status(200).json({
      status: 'ok',
      event: event.event_name,
      event_id: eventId,
      ts: Date.now(),
    });
  } catch (err) {
    log.error({ message: 'event processing failed', error: String(err) });
    return res.status(500).json({ status: 'error', error: 'Internal error' });
  }
});

// POST /api/events/batch — up to 50 events at once
eventsRouter.post('/batch', checkConsent, async (req: Request, res: Response) => {
  const events = req.body?.events;
  if (!Array.isArray(events) || events.length === 0) {
    return res.status(400).json({ status: 'error', error: 'events array required' });
  }
  if (events.length > 50) {
    return res.status(400).json({ status: 'error', error: 'max 50 per batch' });
  }

  const results = await Promise.allSettled(
    events.map(async (raw: unknown) => {
      const parsed = InboundEventSchema.safeParse(raw);
      if (!parsed.success) throw new Error('validation: ' + parsed.error.message);

      const ev = parsed.data;
      const hashed = ev.user_data ? hashUserData(ev.user_data) : undefined;
      const enriched = await enrichEvent(ev);
      await forwardToSgtm({ ...enriched, user_data: hashed });
      return ev.event_name;
    })
  );

  const ok = results.filter(r => r.status === 'fulfilled').length;
  return res.status(200).json({
    status: 'ok',
    processed: ok,
    failed: results.length - ok,
    total: events.length,
  });
});
