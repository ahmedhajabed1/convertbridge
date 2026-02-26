import { Router, Request, Response } from 'express';
import { WebhookSchema, type InboundEvent } from '../types/events';
import { verifyWebhookSignature } from '../middleware/auth';
import { enrichEvent } from '../services/enrichment';
import { hashUserData } from '../utils/hash';
import { forwardToSgtm } from '../services/sgtm.forwarder';
import { log } from '../utils/logger';

export const webhooksRouter = Router();
webhooksRouter.use(verifyWebhookSignature);

// each CRM sends data in its own format — normalize to our schema here
type Mapper = (d: Record<string, unknown>) => InboundEvent;

const mappers: Record<string, Mapper> = {
  hubspot(d) {
    return {
      event_name: 'crm_lead_converted',
      source: 'crm',
      user_id: d.contact_id as string,
      value: (d.deal_amount as number) || undefined,
      currency: (d.currency as string) || 'EUR',
      transaction_id: d.deal_id as string,
      user_data: {
        email_address: d.email as string,
        first_name: d.first_name as string,
        last_name: d.last_name as string,
      },
    };
  },

  salesforce(d) {
    return {
      event_name: d.opportunity_won ? 'offline_purchase' : 'crm_lead_converted',
      source: 'crm',
      user_id: d.contact_id as string,
      value: (d.amount as number) || undefined,
      currency: (d.currency_code as string) || 'EUR',
      transaction_id: d.opportunity_id as string,
      user_data: {
        email_address: d.email as string,
        first_name: d.first_name as string,
        last_name: d.last_name as string,
      },
    };
  },

  callrail(d) {
    return {
      event_name: 'call_conversion',
      source: 'call',
      user_id: d.caller_id as string,
      user_data: {
        phone_number: d.caller_number as string,
        first_name: d.caller_name as string,
      },
    };
  },
};

webhooksRouter.post('/', async (req: Request, res: Response) => {
  try {
    const parsed = WebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ status: 'error', error: 'Invalid payload', details: parsed.error.errors });
    }

    const wh = parsed.data;
    const mapper = mappers[wh.webhook_type];

    // custom webhooks should already be in our event format
    const event: InboundEvent = mapper
      ? mapper(wh.data)
      : (wh.data as unknown as InboundEvent);

    const hashed = event.user_data ? hashUserData(event.user_data) : undefined;
    const enriched = await enrichEvent(event);
    await forwardToSgtm({ ...enriched, user_data: hashed });

    log.info({ message: 'webhook ok', type: wh.webhook_type, event: event.event_name });
    return res.status(200).json({ status: 'ok', event: event.event_name });

  } catch (err) {
    log.error({ message: 'webhook failed', error: String(err) });
    return res.status(500).json({ status: 'error', error: 'Processing failed' });
  }
});
