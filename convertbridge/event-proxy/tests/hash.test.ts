import { describe, it, expect } from 'vitest';
import { hashUserData } from '../src/utils/hash';

describe('hashUserData', () => {
  it('produces 64-char hex for email', () => {
    const r = hashUserData({ email_address: 'test@example.com' });
    expect(r.email_address).toHaveLength(64);
    expect(r.email_address).toMatch(/^[a-f0-9]{64}$/);
  });

  it('case-insensitive email hashing', () => {
    const a = hashUserData({ email_address: 'Test@Example.COM' });
    const b = hashUserData({ email_address: 'test@example.com' });
    expect(a.email_address).toBe(b.email_address);
  });

  it('strips dots from gmail', () => {
    const dotted = hashUserData({ email_address: 'john.doe@gmail.com' });
    const clean  = hashUserData({ email_address: 'johndoe@gmail.com' });
    expect(dotted.email_address).toBe(clean.email_address);
  });

  it('does NOT strip dots from other domains', () => {
    const a = hashUserData({ email_address: 'john.doe@company.com' });
    const b = hashUserData({ email_address: 'johndoe@company.com' });
    expect(a.email_address).not.toBe(b.email_address);
  });

  it('normalizes phone numbers', () => {
    const a = hashUserData({ phone_number: '+49 170 123 4567' });
    const b = hashUserData({ phone_number: '+491701234567' });
    expect(a.phone_number).toBe(b.phone_number);
  });

  it('rejects too-short phone numbers', () => {
    const r = hashUserData({ phone_number: '123' });
    expect(r.phone_number).toBeUndefined();
  });

  it('hashes all fields when present', () => {
    const r = hashUserData({
      email_address: 'x@y.com',
      phone_number: '+491701234567',
      first_name: 'John',
      last_name: 'Doe',
      city: 'Berlin',
      region: 'BB',
      postal_code: '10115',
      country: 'DE',
    });

    for (const val of Object.values(r)) {
      if (val) {
        expect(val).toMatch(/^[a-f0-9]{64}$/);
      }
    }
  });

  it('returns undefined for missing fields', () => {
    const r = hashUserData({});
    expect(r.email_address).toBeUndefined();
    expect(r.phone_number).toBeUndefined();
  });
});
