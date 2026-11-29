import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getAirQuality } from '@/lib/aqi-service';
import { generateActionPlan } from '@/lib/gemini-service';
import { sanitizeText } from '@/lib/constants';
import { createRequestId, logUpstreamEvent } from '@/lib/logger';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { apiError, apiJson, citySchema, rateLimitError } from '@/lib/api-response';
import { UserContext } from '@/types/aqi';

const RECOMMEND_RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60_000;
const MAX_BODY_BYTES = 16_384;

const optionalRoutineText = z
  .string()
  .transform((s) => sanitizeText(s, 100) || undefined)
  .optional();

const recommendBodySchema = z
  .object({
    city: citySchema.optional(),
    coordinates: z
      .object({
        latitude: z.number().finite().min(-90).max(90),
        longitude: z.number().finite().min(-180).max(180),
      })
      .strict()
      .optional(),
    persona: z
      .enum(['parent_kids', 'senior_sensitive', 'daily_commuter', 'fitness_enthusiast'])
      .default('daily_commuter'),
    routine: z
      .object({
        morningOutdoorTime: optionalRoutineText,
        commuteTime: optionalRoutineText,
        commuteMode: z
          .enum(['two_wheeler', 'metro_transit', 'car_cab', 'walking'])
          .optional(),
        eveningOutdoorTime: optionalRoutineText,
        hasAirPurifier: z.boolean().default(false),
        indoorPlants: z.boolean().default(true),
      })
      .strict()
      .optional(),
    notes: z
      .string()
      .transform((s) => sanitizeText(s, 160) || undefined)
      .optional(),
    forceRefresh: z.boolean().optional(),
  })
  .strict();

type BodyReadResult =
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 413; error: string };

async function readJsonWithinLimit(
  request: NextRequest,
  maxBytes: number
): Promise<BodyReadResult> {
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return { ok: false, status: 413, error: 'Request payload too large' };
  }

  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return { ok: false, status: 413, error: 'Request payload too large' };
        }
        chunks.push(value);
      }
    } catch {
      await reader.cancel().catch(() => undefined);
      return { ok: false, status: 400, error: 'Unable to read request body' };
    } finally {
      reader.releaseLock();
    }
  }

  let rawText: string;
  try {
    rawText = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, totalBytes));
  } catch {
    return { ok: false, status: 400, error: 'Invalid UTF-8 request body' };
  }

  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return { ok: false, status: 400, error: 'Malformed JSON payload' };
  }
}

export async function POST(request: NextRequest) {
  const requestId = createRequestId();
  const started = Date.now();
  const ip = getClientIp(request);
  const limit = await checkRateLimit(`recommend:${ip}`, RECOMMEND_RATE_LIMIT, RATE_WINDOW_MS, requestId);

  if (!limit.allowed) return rateLimitError(limit.retryAfterSeconds);

  const bodyResult = await readJsonWithinLimit(request, MAX_BODY_BYTES);
  if (!bodyResult.ok) {
    return apiError(bodyResult.error, bodyResult.status);
  }

  const parsed = recommendBodySchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return apiError('Invalid request payload', 400);
  }

  const { city, coordinates, persona, routine, notes, forceRefresh } = parsed.data;

  try {
    const airQuality = await getAirQuality(
      coordinates
        ? { lat: coordinates.latitude, lon: coordinates.longitude, forceRefresh, requestId }
        : { city: city ?? 'Delhi', forceRefresh, requestId }
    );

    const userContext: UserContext = {
      persona,
      city: airQuality.city,
      routine: {
        morningOutdoorTime: routine?.morningOutdoorTime,
        commuteTime: routine?.commuteTime,
        commuteMode: routine?.commuteMode,
        eveningOutdoorTime: routine?.eveningOutdoorTime,
        hasAirPurifier: routine?.hasAirPurifier ?? false,
        indoorPlants: routine?.indoorPlants ?? true,
      },
      notes,
    };

    if (!limit.sharedQuotaEnforced) {
      logUpstreamEvent('warn', 'gemini_quota_fallback', {
        requestId,
        provider: 'gemini',
        latencyMs: Date.now() - started,
        status: 'fallback',
        fallbackReason: 'shared_rate_limiter_unavailable',
      });
    }

    const plan = await generateActionPlan(airQuality, userContext, {
      allowGemini: limit.sharedQuotaEnforced,
      requestId,
    });

    return apiJson({ success: true, airQuality, plan }, { 'X-RateLimit-Backend': limit.backend });
  } catch {
    logUpstreamEvent('error', 'api_recommend_unhandled', {
      requestId,
      provider: 'internal',
      latencyMs: Date.now() - started,
      status: 'error',
      fallbackReason: 'unexpected_route_error',
    });
    return apiError('Unable to process recommendation request', 500);
  }
}
