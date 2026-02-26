import { type InboundEvent, type EnrichedEvent } from '../types/events';
import { log } from '../utils/logger';

// In production this talks to Firestore/BigQuery/Redis.
// For now it's a stub — the interface is what matters.

interface CustomerRecord {
  segment: 'new' | 'returning' | 'vip';
  ltv: number;
  first_purchase: Date | null;
}

async function lookupCustomer(userId?: string, _email?: string): Promise<CustomerRecord | null> {
  if (!userId) return null;

  // TODO: wire up Firestore
  // const snap = await db.collection('customers').doc(userId).get();
  // if (!snap.exists) return null;
  // return snap.data() as CustomerRecord;

  return null;
}

export async function enrichEvent(event: InboundEvent): Promise<EnrichedEvent> {
  const profile = await lookupCustomer(event.user_id, event.user_data?.email_address);

  const enrichment: EnrichedEvent['enrichment'] = {
    processed_at: Date.now(),
  };

  if (profile) {
    enrichment.customer_segment = profile.segment;
    enrichment.lifetime_value = profile.ltv;
    if (profile.first_purchase) {
      enrichment.days_since_first_purchase = Math.floor(
        (Date.now() - profile.first_purchase.getTime()) / 86_400_000
      );
    }
    log.debug({ message: 'enriched', userId: event.user_id, segment: profile.segment });
  }

  return { ...event, enrichment, user_data_hashed: {} } as EnrichedEvent;
}
