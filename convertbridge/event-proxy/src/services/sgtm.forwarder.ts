import { log } from '../utils/logger';

const SGTM_URL = process.env.SGTM_ENDPOINT || 'https://tracking.yourdomain.com/collect';
const SGTM_KEY = process.env.SGTM_API_KEY || '';
const RETRIES = 3;
const TIMEOUT = 5000;

// basic circuit breaker — if sGTM is down, stop hammering it
let failures = 0;
let openUntil = 0;
const THRESHOLD = 10;
const COOLDOWN = 30_000;

export async function forwardToSgtm(payload: Record<string, unknown>): Promise<void> {
  if (failures >= THRESHOLD && Date.now() < openUntil) {
    log.warn({ message: 'circuit open, dropping event', event: payload.event_name });
    return;
  }

  for (let attempt = 0; attempt < RETRIES; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT);

    try {
      const res = await fetch(SGTM_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(SGTM_KEY ? { 'x-cb-key': SGTM_KEY } : {}),
        },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        failures = 0; // reset
        return;
      }

      // 4xx = our problem, don't retry
      if (res.status < 500) {
        log.error({ message: 'sgtm rejected', status: res.status, event: payload.event_name });
        return;
      }

      log.warn({ message: 'sgtm 5xx', status: res.status, attempt: attempt + 1 });
    } catch (err) {
      clearTimeout(timer);
      const msg = err instanceof Error ? err.message : 'unknown';
      log.warn({ message: 'sgtm request failed', error: msg, attempt: attempt + 1 });
    }

    // backoff: 1s, 2s, 4s
    if (attempt < RETRIES - 1) {
      await new Promise(r => setTimeout(r, Math.pow(2, attempt) * 1000));
    }
  }

  // all retries burned
  failures++;
  if (failures >= THRESHOLD) {
    openUntil = Date.now() + COOLDOWN;
    log.error({ message: 'circuit breaker tripped — sgtm appears down' });
  }
}
