import type { NextRequest } from 'next/server';
import { logUpstreamEvent } from './logger';

interface RateBucket {
  timestamps: number[];
}

const MAX_BUCKETS = 2000;
const REDIS_TIMEOUT_MS = 1500;
const buckets = new Map<string, RateBucket>();

const FIXED_WINDOW_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  backend: 'upstash' | 'memory' | 'unavailable';
  sharedQuotaEnforced: boolean;
}

/**
 * Resolves the client IP using Vercel-overwritten ingress headers first, falling back to the
 * leftmost X-Forwarded-For entry when deployed behind an ingress proxy that strips spoofed headers.
 */
export function getClientIp(request: NextRequest): string {
  const vercelIp = request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
  if (vercelIp) return vercelIp.slice(0, 64);

  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);

  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return forwarded.slice(0, 64);

  return 'local-client';
}

function checkInMemoryRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const windowStart = now - windowMs;
  const existing = buckets.get(key);
  const recent = existing ? existing.timestamps.filter((t) => t > windowStart) : [];

  if (recent.length >= maxRequests) {
    const oldestInWindow = recent[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldestInWindow + windowMs - now) / 1000));
    buckets.set(key, { timestamps: recent });
    return { allowed: false, retryAfterSeconds };
  }

  recent.push(now);
  if (!buckets.has(key) && buckets.size >= MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (oldestKey !== undefined) buckets.delete(oldestKey);
  }
  buckets.set(key, { timestamps: recent });

  return { allowed: true, retryAfterSeconds: 0 };
}

async function checkUpstashRateLimit(
  url: string,
  token: string,
  key: string,
  maxRequests: number,
  windowMs: number,
  requestId: string
): Promise<{ allowed: boolean; retryAfterSeconds: number } | null> {
  const started = Date.now();
  const baseUrl = url.replace(/\/+$/, '');
  try {
    const res = await fetch(baseUrl, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(['EVAL', FIXED_WINDOW_LUA, 1, `rl:${key}`, String(windowMs)]),
      signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
    });
    if (!res.ok) {
      logUpstreamEvent('warn', 'ratelimit_store_error', {
        requestId,
        provider: 'upstash-ratelimit',
        latencyMs: Date.now() - started,
        status: res.status,
        fallbackReason: 'upstash_http_error',
      });
      return null;
    }

    const data: unknown = await res.json();
    const pair =
      data && typeof data === 'object' && Array.isArray((data as Record<string, unknown>).result)
        ? ((data as Record<string, unknown>).result as unknown[])
        : null;
    if (!pair || typeof pair[0] !== 'number' || typeof pair[1] !== 'number') {
      return null;
    }
    const count = pair[0];
    const pttlMs = Math.max(1000, pair[1]);
    if (count > maxRequests) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(pttlMs / 1000)),
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  } catch (err) {
    logUpstreamEvent('warn', 'ratelimit_store_unreachable', {
      requestId,
      provider: 'upstash-ratelimit',
      latencyMs: Date.now() - started,
      status: err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'error',
      fallbackReason: 'upstash_network_or_timeout',
    });
    return null;
  }
}

export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  requestId = 'internal'
): Promise<RateLimitResult> {
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (upstashUrl && upstashToken) {
    const shared = await checkUpstashRateLimit(
      upstashUrl,
      upstashToken,
      key,
      maxRequests,
      windowMs,
      requestId
    );
    if (shared) {
      return {
        allowed: shared.allowed,
        retryAfterSeconds: shared.retryAfterSeconds,
        backend: 'upstash',
        sharedQuotaEnforced: true,
      };
    }
  }

  const localAllowed = checkInMemoryRateLimit(key, maxRequests, windowMs);
  const singleInstanceMode =
    process.env.NODE_ENV !== 'production' || process.env.ALLOW_IN_MEMORY_RATE_LIMIT === '1';

  return {
    allowed: localAllowed.allowed,
    retryAfterSeconds: localAllowed.retryAfterSeconds,
    backend: singleInstanceMode ? 'memory' : 'unavailable',
    sharedQuotaEnforced: singleInstanceMode,
  };
}

export function clearRateLimits(): void {
  buckets.clear();
}
