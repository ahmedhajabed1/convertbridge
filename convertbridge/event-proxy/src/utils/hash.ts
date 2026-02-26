import crypto from 'crypto';
import { type UserData } from '../types/events';

// Both Meta and Google want: lowercase, trimmed, sha256'd.
// We normalize first, then hash. If the input's empty we bail.

function sha256(val: string | undefined): string | undefined {
  if (!val?.trim()) return undefined;
  return crypto.createHash('sha256').update(val.toLowerCase().trim()).digest('hex');
}

function hashEmail(email: string | undefined): string | undefined {
  if (!email) return undefined;
  let normalized = email.toLowerCase().trim();

  // gmail ignores dots in the local part — strip them so hashes match
  const atIdx = normalized.indexOf('@');
  if (atIdx > 0) {
    const domain = normalized.slice(atIdx + 1);
    if (domain === 'gmail.com' || domain === 'googlemail.com') {
      normalized = normalized.slice(0, atIdx).replace(/\./g, '') + '@' + domain;
    }
  }

  return crypto.createHash('sha256').update(normalized).digest('hex');
}

function hashPhone(phone: string | undefined): string | undefined {
  if (!phone) return undefined;
  // strip everything except digits and leading +
  const cleaned = phone.replace(/[^\d+]/g, '');
  if (cleaned.length < 7) return undefined; // too short to be real
  return crypto.createHash('sha256').update(cleaned).digest('hex');
}

export function hashUserData(ud: UserData): Record<string, string | undefined> {
  return {
    email_address: hashEmail(ud.email_address),
    phone_number:  hashPhone(ud.phone_number),
    first_name:    sha256(ud.first_name),
    last_name:     sha256(ud.last_name),
    city:          sha256(ud.city),
    region:        sha256(ud.region),
    postal_code:   sha256(ud.postal_code),
    country:       sha256(ud.country),
  };
}
