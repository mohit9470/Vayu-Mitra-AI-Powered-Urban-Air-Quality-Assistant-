import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as getAQI } from '../app/api/aqi/route';
import { POST as postRecommend } from '../app/api/recommend/route';
import { clearAQICache } from '../lib/aqi-service';
import { clearRateLimits } from '../lib/rate-limit';

describe('API Route Handlers Validation, Streaming Caps & Rate Limiting', () => {
  const mutableEnv = process.env as Record<string, string | undefined>;
  const origUpstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const origUpstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const origGeminiKey = process.env.GEMINI_API_KEY;
  const origNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    clearAQICache();
    clearRateLimits();
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.GEMINI_API_KEY;
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    mutableEnv.NODE_ENV = origNodeEnv;
    if (origUpstashUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = origUpstashUrl;
    else delete process.env.UPSTASH_REDIS_REST_URL;
    if (origUpstashToken !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = origUpstashToken;
    else delete process.env.UPSTASH_REDIS_REST_TOKEN;
    if (origGeminiKey !== undefined) process.env.GEMINI_API_KEY = origGeminiKey;
    else delete process.env.GEMINI_API_KEY;
  });

  it('GET /api/aqi rejects invalid city/coords with 400 and returns no-store for valid requests', async () => {
    expect((await getAQI(new NextRequest('http://localhost:3000/api/aqi?city=!!!invalid!!!'))).status).toBe(400);
    expect((await getAQI(new NextRequest('http://localhost:3000/api/aqi?lat=28.6'))).status).toBe(400);
    expect((await getAQI(new NextRequest('http://localhost:3000/api/aqi?lat=999&lon=77.2'))).status).toBe(400);

    const cityRes = await getAQI(new NextRequest('http://localhost:3000/api/aqi?city=Mumbai'));
    expect(cityRes.status).toBe(200);
    expect(cityRes.headers.get('cache-control')).toBe('no-store');
    const cityJson = await cityRes.json();
    expect(cityJson.city).toBe('Mumbai');
    expect(cityJson.aqi).toBe(174);
  });

  it('POST /api/recommend rejects malformed JSON, unknown root keys, and unknown nested routine keys with 400', async () => {
    const badJson = new NextRequest('http://localhost:3000/api/recommend', {
      method: 'POST',
      body: '{not-valid-json',
    });
    expect((await postRecommend(badJson)).status).toBe(400);

    const extraRoot = new NextRequest('http://localhost:3000/api/recommend', {
      method: 'POST',
      body: JSON.stringify({ city: 'Delhi', user_id: 'spoofed' }),
    });
    expect((await postRecommend(extraRoot)).status).toBe(400);

    const extraNested = new NextRequest('http://localhost:3000/api/recommend', {
      method: 'POST',
      body: JSON.stringify({
        city: 'Delhi',
        persona: 'daily_commuter',
        routine: { hasAirPurifier: false, unexpectedKey: true },
      }),
    });
    expect((await postRecommend(extraNested)).status).toBe(400);
  });

  it('POST /api/recommend aborts reading oversized chunked body streams early and returns 413', async () => {
    let chunksPulled = 0;
    const cancelSpy = vi.fn();
    const bigStream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          chunksPulled += 1;
          controller.enqueue(new Uint8Array(6000).fill(97)); // 6 KB per chunk -> crosses 16 KiB on chunk 3
        },
        cancel() {
          cancelSpy();
        },
      },
      new CountQueuingStrategy({ highWaterMark: 0 })
    );

    const webReq = new Request('http://localhost:3000/api/recommend', {
      method: 'POST',
      body: bigStream,
      duplex: 'half',
    } as globalThis.RequestInit & { duplex: 'half' });
    const req = new NextRequest(webReq);

    const res = await postRecommend(req);
    expect(res.status).toBe(413);
    expect(chunksPulled).toBeLessThanOrEqual(3);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it('POST /api/recommend preserves strict UTF-8 validation and no-store on errors', async () => {
    const body = new Uint8Array([0xff]);
    const request = new NextRequest('http://localhost:3000/api/recommend', { method: 'POST', body });
    const result = await postRecommend(request);
    expect(result.status).toBe(400);
    expect(result.headers.get('cache-control')).toBe('no-store');
    expect(await result.json()).toEqual({ error: 'Invalid UTF-8 request body' });
  });

  it('POST /api/recommend enforces per-IP rate limiting with 429 and Retry-After', async () => {
    for (let i = 0; i < 20; i++) {
      const okReq = new NextRequest('http://localhost:3000/api/recommend', {
        method: 'POST',
        headers: { 'x-real-ip': '203.0.113.50' },
        body: JSON.stringify({ city: 'Delhi', persona: 'daily_commuter' }),
      });
      expect((await postRecommend(okReq)).status).toBe(200);
    }

    const blockedReq = new NextRequest('http://localhost:3000/api/recommend', {
      method: 'POST',
      headers: { 'x-real-ip': '203.0.113.50' },
      body: JSON.stringify({ city: 'Delhi', persona: 'daily_commuter' }),
    });
    const blockedRes = await postRecommend(blockedReq);
    expect(blockedRes.status).toBe(429);
    expect(Number(blockedRes.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
  });

  it('uses shared Upstash rate limit when configured and degrades to deterministic-only when unavailable in production', async () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example.test';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'upstash-token';

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ result: [21, 45000] }), { status: 200 })
    );

    const req = new NextRequest('http://localhost:3000/api/recommend', {
      method: 'POST',
      headers: { 'x-vercel-forwarded-for': '198.51.100.7' },
      body: JSON.stringify({ city: 'Delhi', persona: 'daily_commuter' }),
    });
    const res = await postRecommend(req);
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('45');

    // In production without shared rate store, Gemini is skipped in favor of deterministic plan
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    mutableEnv.NODE_ENV = 'production';
    process.env.GEMINI_API_KEY = 'secret-gemini-key';

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const prodRes = await postRecommend(
      new NextRequest('http://localhost:3000/api/recommend', {
        method: 'POST',
        headers: { 'x-real-ip': '198.51.100.88' },
        body: JSON.stringify({ city: 'Mumbai', persona: 'daily_commuter' }),
      })
    );
    expect(prodRes.status).toBe(200);
    const prodJson = await prodRes.json();
    expect(prodJson.plan.guidanceMetadata.sourceModel).toBe('deterministic');
    const calledGemini = fetchSpy.mock.calls.some((c) => String(c[0]).includes('generativelanguage'));
    expect(calledGemini).toBe(false);
  });
});
