import { describe, it, expect } from 'vitest';
import request from 'supertest';
import express from 'express';
import { eventsRouter } from '../src/routes/events';
import { healthRouter } from '../src/routes/health';

process.env.NODE_ENV = 'development';
process.env.CONVERTBRIDGE_API_KEY = 'test-key-123';
process.env.SGTM_ENDPOINT = 'http://localhost:9999/collect'; // intentionally unreachable

const app = express();
app.use(express.json());
app.use('/health', healthRouter);
app.use('/api/events', eventsRouter);

const HEADERS = { 'x-api-key': 'test-key-123' };

describe('health', () => {
  it('responds', async () => {
    const r = await request(app).get('/health');
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('healthy');
  });
});

describe('POST /api/events', () => {
  it('accepts valid page_view', async () => {
    const r = await request(app)
      .post('/api/events')
      .set(HEADERS)
      .send({ event_name: 'page_view', client_id: 'u1' });

    expect(r.status).toBe(200);
    expect(r.body.status).toBe('ok');
    expect(r.body.event_id).toBeDefined();
  });

  it('accepts purchase with items and user_data', async () => {
    const r = await request(app)
      .post('/api/events')
      .set(HEADERS)
      .send({
        event_name: 'purchase',
        client_id: 'u1',
        value: 99.99,
        currency: 'EUR',
        transaction_id: 'txn_001',
        items: [{ item_id: 'SKU-01', item_name: 'Widget', price: 99.99, quantity: 1 }],
        user_data: { email_address: 'test@example.com' },
      });

    expect(r.status).toBe(200);
    expect(r.body.event).toBe('purchase');
  });

  it('rejects unknown event name', async () => {
    const r = await request(app)
      .post('/api/events')
      .set(HEADERS)
      .send({ event_name: 'xss_attack' });

    expect(r.status).toBe(400);
  });

  it('rejects empty body', async () => {
    const r = await request(app)
      .post('/api/events')
      .set(HEADERS)
      .send({});

    expect(r.status).toBe(400);
  });

  it('rejects extra unknown fields (strict mode)', async () => {
    const r = await request(app)
      .post('/api/events')
      .set(HEADERS)
      .send({ event_name: 'page_view', malicious_field: 'gotcha' });

    expect(r.status).toBe(400);
  });

  it('rejects insane currency value', async () => {
    const r = await request(app)
      .post('/api/events')
      .set(HEADERS)
      .send({ event_name: 'purchase', currency: 'NOTREAL' });

    expect(r.status).toBe(400);
  });

  it('401 without api key', async () => {
    const r = await request(app)
      .post('/api/events')
      .send({ event_name: 'page_view' });

    expect(r.status).toBe(401);
  });

  it('401 with wrong api key', async () => {
    const r = await request(app)
      .post('/api/events')
      .set({ 'x-api-key': 'wrong' })
      .send({ event_name: 'page_view' });

    expect(r.status).toBe(401);
  });
});

describe('POST /api/events/batch', () => {
  it('processes a batch', async () => {
    const r = await request(app)
      .post('/api/events/batch')
      .set(HEADERS)
      .send({
        events: [
          { event_name: 'page_view', client_id: 'u1' },
          { event_name: 'add_to_cart', client_id: 'u1', items: [{ item_id: 'SKU-01' }] },
        ],
      });

    expect(r.status).toBe(200);
    expect(r.body.total).toBe(2);
  });

  it('rejects empty batch', async () => {
    const r = await request(app)
      .post('/api/events/batch')
      .set(HEADERS)
      .send({ events: [] });

    expect(r.status).toBe(400);
  });

  it('rejects >50 batch', async () => {
    const events = Array.from({ length: 51 }, () => ({ event_name: 'page_view' }));
    const r = await request(app)
      .post('/api/events/batch')
      .set(HEADERS)
      .send({ events });

    expect(r.status).toBe(400);
  });
});
