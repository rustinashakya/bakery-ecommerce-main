// v1.2 — GET /payments/esewa/gateway-status (contract §12.9, SPEC §17.7). Never hits the network.
import { jest } from '@jest/globals';
import { setGatewayProbe } from '../src/services/gatewayStatus.service.js';
import { addToCart, app, createProduct, customerAgent, orderBody, request, useTestDb } from './helpers/index.js';

useTestDb();

const get = (q = '') => request(app).get(`/api/payments/esewa/gateway-status${q}`);
let now;
beforeEach(() => {
  now = 1_900_000_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
});
afterEach(() => jest.restoreAllMocks());

describe('gateway-status', () => {
  test('unreachable → 200 with reachable:false, host, message, latency null; public (no auth)', async () => {
    const probe = jest.fn(async () => ({ reachable: false, latencyMs: null, message: 'Connection to rc-epay.esewa.com.np timed out after 4000 ms' }));
    setGatewayProbe(probe);
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ reachable: false, host: 'rc-epay.esewa.com.np', latencyMs: null, cached: false });
    expect(res.body.data.message).toMatch(/timed out/);
    expect(new Date(res.body.data.checkedAt).toString()).not.toBe('Invalid Date');
    expect(probe).toHaveBeenCalledTimes(1);
    expect(probe.mock.calls[0][0].timeoutMs).toBe(4000);
  });

  test('probe that throws is mapped to reachable:false (still 200)', async () => {
    setGatewayProbe(async () => {
      const e = new Error('getaddrinfo ENOTFOUND');
      e.code = 'ENOTFOUND';
      throw e;
    });
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.data.reachable).toBe(false);
    expect(res.body.data.message).toMatch(/DNS lookup/);
  });

  test('reachable → latencyMs and standard message', async () => {
    setGatewayProbe(async () => ({ reachable: true, latencyMs: 312 }));
    const res = await get();
    expect(res.body.data).toMatchObject({ reachable: true, latencyMs: 312, message: 'eSewa gateway is reachable' });
  });

  test('cache: 60 s TTL, refresh bypass limited to once per 10 s', async () => {
    const probe = jest.fn(async () => ({ reachable: false, latencyMs: null, message: 'down' }));
    setGatewayProbe(probe);
    expect((await get()).body.data.cached).toBe(false);
    now += 5_000;
    expect((await get()).body.data.cached).toBe(true);
    expect((await get('?refresh=true')).body.data.cached).toBe(true); // < 10 s → still cached
    expect(probe).toHaveBeenCalledTimes(1);
    now += 6_000; // 11 s
    expect((await get('?refresh=true')).body.data.cached).toBe(false);
    expect(probe).toHaveBeenCalledTimes(2);
    now += 30_000;
    expect((await get()).body.data.cached).toBe(true);
    now += 31_000; // > 60 s since last probe
    expect((await get()).body.data.cached).toBe(false);
    expect(probe).toHaveBeenCalledTimes(3);
  });

  test('concurrent requests share one in-flight probe', async () => {
    let release;
    const probe = jest.fn(() => new Promise((r) => { release = () => r({ reachable: true, latencyMs: 5 }); }));
    setGatewayProbe(probe);
    const p = Promise.all([get(), get(), get()]);
    await new Promise((r) => { setTimeout(r, 50); });
    release();
    const rs = await p;
    expect(rs.every((r) => r.status === 200 && r.body.data.reachable)).toBe(true);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  test('invalid refresh value → 400 (validated query) or ignored, never 500', async () => {
    setGatewayProbe(async () => ({ reachable: true, latencyMs: 1 }));
    expect((await get('?refresh=maybe')).status).toBeLessThan(500);
  });

  test('order create payment.gatewayReachable = cached result only (null before any probe, false after a failed probe)', async () => {
    const probe = jest.fn(async () => ({ reachable: false, latencyMs: null, message: 'down' }));
    setGatewayProbe(probe);
    const product = await createProduct({ stock: 20 });
    const { agent } = await customerAgent();
    await addToCart(agent, product, 1);
    const first = await agent.post('/api/orders').send(orderBody({ paymentMethod: 'eSewa' }));
    expect(first.status).toBe(201);
    expect(first.body.data.payment.gatewayReachable).toBeNull();
    expect(probe).not.toHaveBeenCalled(); // never waits on a probe
    await get();
    const init = await agent.post('/api/payments/esewa/initiate').send({ orderId: first.body.data.order._id });
    expect(init.status).toBe(200);
    expect(init.body.data.payment.gatewayReachable).toBe(false);
  });
});
