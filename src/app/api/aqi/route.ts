import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getAirQuality } from '@/lib/aqi-service';
import { createRequestId, logUpstreamEvent } from '@/lib/logger';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { apiError, apiJson, citySchema, rateLimitError } from '@/lib/api-response';

export const dynamic = 'force-dynamic';

const AQI_RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;

const numericCoord = (min: number, max: number) =>
  z.string().trim().min(1).transform(Number).pipe(z.number().finite().min(min).max(max));

const aqiQuerySchema = z.object({
  city: citySchema.optional(),
  lat: numericCoord(-90, 90).optional(),
  lon: numericCoord(-180, 180).optional(),
  fresh: z.enum(['0', '1']).optional(),
});

export async function GET(request: NextRequest) {
  const requestId = createRequestId();
  const started = Date.now();
  const ip = getClientIp(request);
  const limit = await checkRateLimit(`aqi:${ip}`, AQI_RATE_LIMIT, RATE_WINDOW_MS, requestId);

  if (!limit.allowed) return rateLimitError(limit.retryAfterSeconds);

  try {
    const { searchParams } = new URL(request.url);
    const rawLat = searchParams.get('lat');
    const rawLon = searchParams.get('lon');
    const rawCity = searchParams.get('city');
    const rawFresh = searchParams.get('fresh');

    if ((rawLat !== null) !== (rawLon !== null)) {
      return apiError('Both lat and lon parameters are required together.', 400);
    }

    const parsed = aqiQuerySchema.safeParse({
      city: rawCity ?? undefined,
      lat: rawLat ?? undefined,
      lon: rawLon ?? undefined,
      fresh: rawFresh ?? undefined,
    });

    if (!parsed.success) {
      return apiError('Invalid query parameters.', 400);
    }

    const { lat, lon, city, fresh } = parsed.data;
    const forceRefresh = fresh === '1';

    const data =
      lat !== undefined && lon !== undefined
        ? await getAirQuality({ lat, lon, forceRefresh, requestId })
        : await getAirQuality({ city: city ?? 'Delhi', forceRefresh, requestId });

    return apiJson(data, { 'X-RateLimit-Backend': limit.backend });
  } catch {
    logUpstreamEvent('error', 'api_aqi_unhandled', {
      requestId,
      provider: 'internal',
      latencyMs: Date.now() - started,
      status: 'error',
      fallbackReason: 'unexpected_route_error',
    });
    return apiError('Unable to fetch air quality data', 500);
  }
}
