import { z } from 'zod';

// --- consent ---

export const ConsentSchema = z.object({
  analytics: z.enum(['granted', 'denied']).default('denied'),
  marketing: z.enum(['granted', 'denied']).default('denied'),
  personalization: z.enum(['granted', 'denied']).default('denied'),
});
export type ConsentState = z.infer<typeof ConsentSchema>;

// --- user PII (gets hashed before leaving the proxy) ---

export const UserDataSchema = z.object({
  email_address: z.string().email().max(254).optional(),
  phone_number: z.string().regex(/^\+?[\d\s\-().]{7,20}$/).optional(),
  first_name: z.string().max(100).optional(),
  last_name: z.string().max(100).optional(),
  city: z.string().max(100).optional(),
  region: z.string().max(100).optional(),
  postal_code: z.string().max(20).optional(),
  country: z.string().length(2).optional(),
});
export type UserData = z.infer<typeof UserDataSchema>;

// --- ecommerce items ---

export const ItemSchema = z.object({
  item_id: z.string().max(100),
  item_name: z.string().max(200).optional(),
  item_brand: z.string().max(200).optional(),
  item_category: z.string().max(200).optional(),
  price: z.number().nonnegative().optional(),
  quantity: z.number().int().positive().default(1),
  item_variant: z.string().max(200).optional(),
  coupon: z.string().max(100).optional(),
});
export type Item = z.infer<typeof ItemSchema>;

// --- event names ---

export const BROWSER_EVENTS = [
  'page_view', 'purchase', 'add_to_cart', 'remove_from_cart',
  'begin_checkout', 'view_item', 'view_item_list',
  'sign_up', 'login', 'generate_lead', 'form_submit',
  'scroll', 'click', 'search',
] as const;

export const OFFLINE_EVENTS = [
  'offline_purchase', 'crm_lead_converted',
  'call_conversion', 'subscription_renewed',
] as const;

export const ALL_EVENTS = [...BROWSER_EVENTS, ...OFFLINE_EVENTS] as const;
export type EventName = typeof ALL_EVENTS[number];

// --- inbound event (what hits our API) ---

export const InboundEventSchema = z.object({
  event_name: z.enum(ALL_EVENTS),
  client_id: z.string().max(150).optional(),
  user_id: z.string().max(150).optional(),
  page_url: z.string().url().max(2000).optional(),
  page_title: z.string().max(500).optional(),
  page_referrer: z.string().max(2000).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  value: z.number().nonnegative().max(999999999).optional(), // billion-dollar cart? nah
  transaction_id: z.string().max(100).optional(),
  items: z.array(ItemSchema).max(200).optional(),
  user_data: UserDataSchema.optional(),
  consent: ConsentSchema.optional(),
  source: z.enum(['browser', 'crm', 'call', 'proxy']).default('browser'),
  timestamp: z.number().int().positive().optional(),
}).strict(); // reject unknown fields — don't let garbage through

export type InboundEvent = z.infer<typeof InboundEventSchema>;

// --- enriched (after proxy processing) ---

export interface EnrichedEvent extends InboundEvent {
  enrichment: {
    customer_segment?: 'new' | 'returning' | 'vip';
    lifetime_value?: number;
    days_since_first_purchase?: number;
    processed_at: number;
  };
  user_data_hashed: Record<string, string | undefined>;
}

// --- webhooks from CRM / call tracking ---

export const WebhookSchema = z.object({
  webhook_type: z.enum(['hubspot', 'salesforce', 'callrail', 'custom']),
  webhook_id: z.string().max(100),
  timestamp: z.number(),
  data: z.record(z.unknown()),
  signature: z.string().optional(),
}).strict();

export type WebhookPayload = z.infer<typeof WebhookSchema>;

// --- API responses ---

export interface SuccessResponse {
  status: 'ok';
  event: string;
  event_id: string;
  ts: number;
}

export interface ErrorResponse {
  status: 'error';
  error: string;
  details?: z.ZodError['errors'];
}
