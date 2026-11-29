export interface UpstreamLogFields {
  requestId: string;
  provider: 'waqi' | 'open-meteo' | 'gemini' | 'upstash-ratelimit' | 'internal';
  latencyMs: number;
  status: number | 'ok' | 'timeout' | 'error' | 'blocked' | 'fallback';
  fallbackReason?: string;
}

export function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().slice(0, 12);
  }
  return Math.random().toString(36).slice(2, 14);
}

/**
 * Emits redacted structured logs containing operational telemetry only.
 * Never logs coordinates, free-form user notes, API keys, prompts, or raw upstream bodies.
 */
export function logUpstreamEvent(
  level: 'info' | 'warn' | 'error',
  event: string,
  fields: UpstreamLogFields
): void {
  const payload = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    requestId: fields.requestId,
    provider: fields.provider,
    latencyMs: Math.max(0, Math.round(fields.latencyMs)),
    status: fields.status,
    ...(fields.fallbackReason ? { fallbackReason: fields.fallbackReason } : {}),
  });

  if (level === 'error') {
    console.error(payload);
  } else if (level === 'warn') {
    console.warn(payload);
  } else if (process.env.NODE_ENV !== 'test') {
    console.info(payload);
  }
}
