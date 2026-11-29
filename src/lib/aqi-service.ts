import {
  AirQualityData,
  AttributionSource,
  AveragingPeriod,
  DailyForecastDay,
  HourlyForecast,
  PollutantKey,
  PollutantSubIndices,
} from '@/types/aqi';
import {
  formatISTForecastDisplay,
  getBandForReading,
  getCategoryForScale,
  sanitizeText,
} from './constants';
import { getPrimaryHealthAction } from './advisory-engine';
import { createRequestId, logUpstreamEvent } from './logger';

interface CacheEntry {
  data: AirQualityData;
  cachedAt: number;
  ttlMs: number;
}

export interface AirQualityQuery {
  city?: string;
  lat?: number;
  lon?: number;
  forceRefresh?: boolean;
  requestId?: string;
}

const modeledAndFailureCache = new Map<string, CacheEntry>();
const inFlightLookups = new Map<string, Promise<AirQualityData>>();

const MODELED_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes (Open-Meteo modeled feed)
const FAILURE_COOLDOWN_TTL_MS = 60 * 1000; // 1 minute short retry cooldown after provider failures
const MAX_CACHE_ENTRIES = 50;
const FETCH_TIMEOUT_MS = 8000;
const KNOWN_STATION_PROXIMITY_KM = 25;

// Official Indian CPCB linear breakpoints: [concLo, concHi, aqiLo, aqiHi]
const PM25_BREAKPOINTS: Array<[number, number, number, number]> = [
  [0, 30, 0, 50],
  [30, 60, 51, 100],
  [60, 90, 101, 200],
  [90, 120, 201, 300],
  [120, 250, 301, 400],
  [250, 380, 401, 500],
];

const PM10_BREAKPOINTS: Array<[number, number, number, number]> = [
  [0, 50, 0, 50],
  [50, 100, 51, 100],
  [100, 250, 101, 200],
  [250, 350, 201, 300],
  [350, 430, 301, 400],
  [430, 550, 401, 500],
];

const STANDARD_UNITS = {
  pm25: 'µg/m³',
  pm10: 'µg/m³',
  no2: 'µg/m³',
  so2: 'µg/m³',
  co: 'mg/m³',
  o3: 'µg/m³',
} as const;

const SUB_INDEX_UNITS = {
  pm25: 'US EPA sub-index',
  pm10: 'US EPA sub-index',
  no2: 'US EPA sub-index',
  so2: 'US EPA sub-index',
  co: 'US EPA sub-index',
  o3: 'US EPA sub-index',
} as const;

const WAQI_AVERAGING_PERIODS: Record<PollutantKey, AveragingPeriod> = {
  pm25: 'instant',
  pm10: 'instant',
  no2: 'instant',
  so2: 'instant',
  co: 'instant',
  o3: 'instant',
};

const HOURLY_GRID_AVERAGING_PERIODS: Record<PollutantKey, AveragingPeriod> = {
  pm25: '1h',
  pm10: '1h',
  no2: '1h',
  so2: '1h',
  co: '1h',
  o3: '1h',
};

const REFERENCE_BASELINE_AVERAGING_PERIODS: Record<PollutantKey, AveragingPeriod> = {
  pm25: '24h',
  pm10: '24h',
  no2: '24h',
  so2: '24h',
  co: '8h',
  o3: '8h',
};

const UNKNOWN_AVERAGING_PERIODS: Record<PollutantKey, AveragingPeriod> = {
  pm25: 'unknown',
  pm10: 'unknown',
  no2: 'unknown',
  so2: 'unknown',
  co: 'unknown',
  o3: 'unknown',
};

/** Round GPS coordinates to 2 decimals (~1.1 km) before storage or outbound provider calls. */
export function minimizeCoordinate(coord: number): number {
  return Math.round(coord * 100) / 100;
}

function setCacheEntry(key: string, data: AirQualityData, ttlMs: number): void {
  if (!modeledAndFailureCache.has(key) && modeledAndFailureCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = modeledAndFailureCache.keys().next().value;
    if (oldestKey !== undefined) modeledAndFailureCache.delete(oldestKey);
  }
  modeledAndFailureCache.set(key, { data, cachedAt: Date.now(), ttlMs });
}

function readNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function sanitizeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function computeSubIndex(conc: number, bps: Array<[number, number, number, number]>): number {
  const c = Math.max(0, conc);
  for (const [bLo, bHi, iLo, iHi] of bps) {
    if (c <= bHi) {
      return Math.round(((iHi - iLo) / (bHi - bLo)) * (c - bLo) + iLo);
    }
  }
  return 500;
}

export function calculateIndianAQI(
  pm25: number | null,
  pm10: number | null
): { aqi: number; dominantPollutant: string } | null {
  if (pm25 === null && pm10 === null) return null;
  const sub25 = pm25 !== null ? computeSubIndex(pm25, PM25_BREAKPOINTS) : -1;
  const sub10 = pm10 !== null ? computeSubIndex(pm10, PM10_BREAKPOINTS) : -1;
  if (sub25 >= sub10) {
    return { aqi: Math.min(500, Math.max(0, sub25)), dominantPollutant: 'PM2.5' };
  }
  return { aqi: Math.min(500, Math.max(0, sub10)), dominantPollutant: 'PM10' };
}

/**
 * Parses WAQI station timestamp strictly; returns null if missing or invalid rather than inventing fetch time.
 */
export function parseWAQITimestamp(timeStr?: string | null, tz?: string | null): string | null {
  if (typeof timeStr !== 'string' || !timeStr.trim()) return null;
  const trimmed = timeStr.trim();
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const isoBody = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
  const offset = typeof tz === 'string' && /^[+-]\d{2}:\d{2}$/.test(tz.trim()) ? tz.trim() : '+05:30';
  const parsed = new Date(hasOffset ? isoBody : `${isoBody}${offset}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function parseUTCTimestamp(timeStr?: unknown): string | null {
  if (typeof timeStr !== 'string' || !timeStr.trim()) return null;
  const trimmed = timeStr.trim();
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const parsed = new Date(hasOffset ? trimmed : `${trimmed}Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

interface BaselineStation {
  city: string;
  stationName: string;
  state: string;
  country: string;
  aqi: number;
  dominantPollutant: string;
  pollutants: AirQualityData['pollutants'];
  source: string;
  coordinates: { latitude: number; longitude: number };
}

const VERIFIED_STATION_BASELINES: Record<string, BaselineStation> = {
  delhi: {
    city: 'Delhi',
    stationName: 'Anand Vihar, Delhi DPCC',
    state: 'Delhi',
    country: 'India',
    aqi: 388,
    dominantPollutant: 'PM2.5',
    pollutants: { pm25: 236.4, pm10: 362.1, no2: 68.2, so2: 18.5, co: 2.8, o3: 24.1 },
    source: 'CPCB / DPCC Calibrated Reference Baseline',
    coordinates: { latitude: 28.6502, longitude: 77.3027 },
  },
  mumbai: {
    city: 'Mumbai',
    stationName: 'Bandra Kurla Complex (BKC), Mumbai MPCB',
    state: 'Maharashtra',
    country: 'India',
    aqi: 174,
    dominantPollutant: 'PM10',
    pollutants: { pm25: 64.2, pm10: 174.5, no2: 44.1, so2: 12.0, co: 1.2, o3: 31.0 },
    source: 'CPCB / MPCB Calibrated Reference Baseline',
    coordinates: { latitude: 19.0664, longitude: 72.8687 },
  },
  kolkata: {
    city: 'Kolkata',
    stationName: 'Ballygunge, Kolkata WBPCB',
    state: 'West Bengal',
    country: 'India',
    aqi: 272,
    dominantPollutant: 'PM2.5',
    pollutants: { pm25: 122.5, pm10: 215.3, no2: 52.8, so2: 14.1, co: 1.9, o3: 20.4 },
    source: 'CPCB / WBPCB Calibrated Reference Baseline',
    coordinates: { latitude: 22.5280, longitude: 88.3653 },
  },
  bengaluru: {
    city: 'Bengaluru',
    stationName: 'BTM Layout / Silk Board, Bengaluru KSPCB',
    state: 'Karnataka',
    country: 'India',
    aqi: 92,
    dominantPollutant: 'PM10',
    pollutants: { pm25: 31.5, pm10: 92.4, no2: 38.2, so2: 8.5, co: 0.9, o3: 40.2 },
    source: 'CPCB / KSPCB Calibrated Reference Baseline',
    coordinates: { latitude: 12.9166, longitude: 77.6101 },
  },
  pune: {
    city: 'Pune',
    stationName: 'Shivajinagar, Pune MPCB',
    state: 'Maharashtra',
    country: 'India',
    aqi: 145,
    dominantPollutant: 'PM2.5',
    pollutants: { pm25: 52.8, pm10: 138.2, no2: 41.5, so2: 11.2, co: 1.1, o3: 28.6 },
    source: 'CPCB / MPCB Calibrated Reference Baseline',
    coordinates: { latitude: 18.5314, longitude: 73.8446 },
  },
  hyderabad: {
    city: 'Hyderabad',
    stationName: 'US Consulate / Gachibowli, Hyderabad TSPCB',
    state: 'Telangana',
    country: 'India',
    aqi: 118,
    dominantPollutant: 'PM2.5',
    pollutants: { pm25: 42.6, pm10: 112.0, no2: 36.4, so2: 9.1, co: 0.8, o3: 35.1 },
    source: 'CPCB / TSPCB Calibrated Reference Baseline',
    coordinates: { latitude: 17.4401, longitude: 78.3489 },
  },
  lucknow: {
    city: 'Lucknow',
    stationName: 'Lalbagh, Lucknow UPPCB',
    state: 'Uttar Pradesh',
    country: 'India',
    aqi: 315,
    dominantPollutant: 'PM2.5',
    pollutants: { pm25: 165.0, pm10: 280.4, no2: 58.7, so2: 16.3, co: 2.1, o3: 19.8 },
    source: 'CPCB / UPPCB Calibrated Reference Baseline',
    coordinates: { latitude: 26.8467, longitude: 80.9462 },
  },
  patna: {
    city: 'Patna',
    stationName: 'Muradpur, Patna BSPCB',
    state: 'Bihar',
    country: 'India',
    aqi: 342,
    dominantPollutant: 'PM2.5',
    pollutants: { pm25: 192.4, pm10: 310.2, no2: 61.2, so2: 17.0, co: 2.5, o3: 18.2 },
    source: 'CPCB / BSPCB Calibrated Reference Baseline',
    coordinates: { latitude: 25.6190, longitude: 85.1633 },
  },
};

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function findNearestBaseline(
  lat: number,
  lon: number
): { baseline: BaselineStation; distanceKm: number } {
  let closest = VERIFIED_STATION_BASELINES.delhi;
  let minKm = Number.POSITIVE_INFINITY;
  for (const station of Object.values(VERIFIED_STATION_BASELINES)) {
    const km = haversineKm(lat, lon, station.coordinates.latitude, station.coordinates.longitude);
    if (km < minKm) {
      minKm = km;
      closest = station;
    }
  }
  return { baseline: closest, distanceKm: minKm };
}

const CITY_ALIASES: Record<string, string> = {
  'new delhi': 'delhi',
  bombay: 'mumbai',
  calcutta: 'kolkata',
  bangalore: 'bengaluru',
};

function findCityBaseline(cityName: string): BaselineStation | undefined {
  const normalized = cityName.trim().toLowerCase().replace(/\s+/g, ' ');
  const canonical = CITY_ALIASES[normalized] ?? normalized;
  return VERIFIED_STATION_BASELINES[canonical];
}

function extractWAQIAttributions(raw: unknown): AttributionSource[] {
  const list: AttributionSource[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const name = sanitizeText(obj.name, 140);
        if (name) {
          list.push({ name, url: sanitizeHttpUrl(obj.url) });
        }
      }
    }
  }
  const hasWaqi = list.some((a) => /world air quality|waqi|aqicn/i.test(a.name));
  if (!hasWaqi) {
    list.push({ name: 'World Air Quality Index Project', url: 'https://waqi.info/' });
  }
  return list;
}

function parseWAQIDailyForecast(rawDaily: unknown): DailyForecastDay[] {
  if (!rawDaily || typeof rawDaily !== 'object') return [];
  const d = rawDaily as Record<string, unknown>;
  const results: DailyForecastDay[] = [];
  const keys: Array<'pm25' | 'pm10' | 'o3'> = ['pm25', 'pm10', 'o3'];
  for (const pollutant of keys) {
    const entries = d[pollutant];
    if (!Array.isArray(entries)) continue;
    for (const entry of entries.slice(0, 3)) {
      if (!entry || typeof entry !== 'object') continue;
      const row = entry as Record<string, unknown>;
      const day = sanitizeText(row.day, 24);
      const avg = readNum(row.avg);
      const min = readNum(row.min);
      const max = readNum(row.max);
      if (day && avg !== null && min !== null && max !== null) {
        results.push({
          day,
          pollutant,
          avg,
          min,
          max,
          unitLabel: 'US EPA AQI Sub-Index',
        });
      }
    }
  }
  return results;
}

export function parseWAQIPayload(
  json: unknown,
  context: {
    requestedLabel: string;
    isLiveLocation: boolean;
    requestedCoords?: { latitude: number; longitude: number };
    fetchedAt: string;
  }
): AirQualityData | null {
  if (!json || typeof json !== 'object') return null;
  const root = json as Record<string, unknown>;
  if (root.status !== 'ok' || !root.data || typeof root.data !== 'object') return null;

  const d = root.data as Record<string, unknown>;
  const rawAqi = d.aqi;
  const parsedAqi =
    typeof rawAqi === 'number'
      ? rawAqi
      : typeof rawAqi === 'string' && rawAqi.trim() !== '' && rawAqi.trim() !== '-'
      ? Number(rawAqi)
      : Number.NaN;

  if (!Number.isFinite(parsedAqi) || parsedAqi < 0 || parsedAqi > 500) {
    return null;
  }

  const cityObj = d.city && typeof d.city === 'object' ? (d.city as Record<string, unknown>) : {};
  const stationName = sanitizeText(cityObj.name, 140) || `${context.requestedLabel} Monitoring Station`;
  const cityLabel = context.isLiveLocation
    ? stationName.split(',')[0].trim() || context.requestedLabel
    : context.requestedLabel;

  const iaqi = d.iaqi && typeof d.iaqi === 'object' ? (d.iaqi as Record<string, unknown>) : {};
  const readIaqi = (key: string): number | null => {
    const entry = iaqi[key];
    if (!entry || typeof entry !== 'object') return null;
    return readNum((entry as Record<string, unknown>).v);
  };

  const pollutantSubIndices: PollutantSubIndices = {
    pm25: readIaqi('pm25'),
    pm10: readIaqi('pm10'),
    no2: readIaqi('no2'),
    so2: readIaqi('so2'),
    co: readIaqi('co'),
    o3: readIaqi('o3'),
    scaleLabel: 'US EPA AQI Sub-Index (InstantCast)',
  };

  const timeObj = d.time && typeof d.time === 'object' ? (d.time as Record<string, unknown>) : {};
  const observedAt =
    parseUTCTimestamp(timeObj.iso) ??
    parseWAQITimestamp(
      typeof timeObj.s === 'string' ? timeObj.s : null,
      typeof timeObj.tz === 'string' ? timeObj.tz : null
    );

  const dailyForecast = parseWAQIDailyForecast(
    d.forecast && typeof d.forecast === 'object' ? (d.forecast as Record<string, unknown>).daily : null
  );

  const geoArr = Array.isArray(cityObj.geo) ? cityObj.geo : null;
  const geoLat = geoArr && typeof geoArr[0] === 'number' && Number.isFinite(geoArr[0]) ? geoArr[0] : null;
  const geoLon = geoArr && typeof geoArr[1] === 'number' && Number.isFinite(geoArr[1]) ? geoArr[1] : null;

  const aqiScale = 'us_epa' as const;
  const aqiScaleLabel = 'US EPA AQI (WAQI InstantCast)';
  const category = getCategoryForScale(parsedAqi, aqiScale);
  const aqiBand = getBandForReading(parsedAqi, aqiScale);

  const attributions = extractWAQIAttributions(d.attributions);
  const forecastStatus: AirQualityData['forecastStatus'] =
    dailyForecast.length > 0
      ? {
          kind: 'provider_daily',
          label: 'WAQI Daily Forecast (Min / Avg / Max Sub-Index)',
        }
      : {
          kind: 'unavailable',
          label: 'Hourly Forecast Unavailable',
          reason: 'WAQI station feed did not supply hourly predictions for this station.',
        };

  const result: AirQualityData = {
    city: cityLabel,
    stationName,
    country: 'India',
    aqi: parsedAqi,
    category,
    aqiBand,
    aqiScale,
    aqiScaleLabel,
    observationType: 'station_observation',
    dominantPollutant:
      typeof d.dominentpol === 'string' && d.dominentpol.trim()
        ? sanitizeText(d.dominentpol, 16).toUpperCase()
        : 'PM2.5',
    // WAQI iaqi values are sub-indices, not physical µg/m³ / mg/m³ concentrations
    pollutants: {
      pm25: null,
      pm10: null,
      no2: null,
      so2: null,
      co: null,
      o3: null,
    },
    pollutantSubIndices,
    measurementMetadata: {
      aqiAveragingPeriod: 'Real-time / InstantCast station index (not a 24h mean)',
      pollutantAveragingPeriod: 'US EPA iaqi sub-indices only; physical concentrations unreported',
      supportsWho24hComparison: false,
      pollutantAveragingPeriods: { ...WAQI_AVERAGING_PERIODS },
      pollutantUnits: { ...SUB_INDEX_UNITS },
      caveats: [
        'WAQI reports US EPA AQI (0-500) via InstantCast rather than Indian CPCB NAQI.',
        'Individual iaqi numbers represent dimensionless sub-indices, not physical µg/m³ values, and cannot be compared to WHO 24-hour physical limits.',
      ],
    },
    attributions,
    observedAt,
    fetchedAt: context.fetchedAt,
    timestamp: observedAt,
    source: attributions.map((a) => a.name).join(' • '),
    coordinates:
      geoLat !== null && geoLon !== null
        ? { latitude: minimizeCoordinate(geoLat), longitude: minimizeCoordinate(geoLon) }
        : context.requestedCoords,
    requestedLocation: {
      mode: context.isLiveLocation ? 'coordinates' : 'city',
      label: context.requestedLabel,
      coordinates: context.requestedCoords,
    },
    isFallback: false,
    isLiveLocation: context.isLiveLocation,
    hourlyForecast: [],
    dailyForecast: dailyForecast.length > 0 ? dailyForecast : undefined,
    forecastStatus,
  };

  const parsedFetch = Date.parse(context.fetchedAt);
  result.primaryHealthAction = getPrimaryHealthAction(
    result,
    Number.isFinite(parsedFetch) ? parsedFetch : Date.now()
  );
  return result;
}

function filterFutureHourlyForecasts(
  slots: HourlyForecast[],
  nowMs: number
): HourlyForecast[] {
  const validFuture: HourlyForecast[] = [];
  for (const slot of slots) {
    if (!slot.isoTime) continue;
    const tsMs = Date.parse(slot.isoTime);
    if (!Number.isFinite(tsMs) || tsMs < nowMs) continue;
    const { hour, displayTime } = formatISTForecastDisplay(slot.isoTime, nowMs);
    validFuture.push({
      ...slot,
      hour,
      displayTime,
    });
  }
  return validFuture;
}

function reconcileCachedAirQuality(cachedData: AirQualityData, nowMs: number): AirQualityData {
  if (cachedData.forecastStatus.kind !== 'provider_modeled') {
    const action = getPrimaryHealthAction(cachedData, nowMs);
    return action === cachedData.primaryHealthAction
      ? cachedData
      : { ...cachedData, primaryHealthAction: action };
  }

  const hourlyForecast = filterFutureHourlyForecasts(cachedData.hourlyForecast, nowMs);
  const hasUsableSlot = hourlyForecast.some(
    (s) => s.aqi !== null && Number.isFinite(s.aqi)
  );
  const forecastStatus: AirQualityData['forecastStatus'] = hasUsableSlot
    ? cachedData.forecastStatus
    : {
        kind: 'unavailable',
        label: 'Hourly Forecast Unavailable',
        reason: 'No upcoming valid modeled forecast slots remain for the current time.',
      };

  const reconciled: AirQualityData = {
    ...cachedData,
    hourlyForecast,
    forecastStatus,
  };
  reconciled.primaryHealthAction = getPrimaryHealthAction(reconciled, nowMs);
  return reconciled;
}

export function parseOpenMeteoPayload(
  json: unknown,
  context: {
    lat: number;
    lon: number;
    cityLabel: string;
    isLiveLocation: boolean;
    requestedLabel: string;
    fetchedAt: string;
  }
): AirQualityData | null {
  if (!json || typeof json !== 'object') return null;
  const root = json as Record<string, unknown>;
  const cur = root.current && typeof root.current === 'object' ? (root.current as Record<string, unknown>) : null;
  if (!cur) return null;

  const pm25Val = readNum(cur.pm2_5);
  const pm10Val = readNum(cur.pm10);
  const computed = calculateIndianAQI(pm25Val, pm10Val);
  if (!computed) return null;

  const rawCoUg = readNum(cur.carbon_monoxide);
  const coMg = rawCoUg !== null ? parseFloat((rawCoUg / 1000).toFixed(2)) : null;

  const parsedNow = Date.parse(context.fetchedAt);
  const nowMs = Number.isFinite(parsedNow) ? parsedNow : Date.now();

  const aqiScale = 'pm_modeled_cpcb_breakpoints' as const;
  const aqiScaleLabel = 'Modeled PM-Only Est. (CPCB Breakpoints)';
  const category = getCategoryForScale(computed.aqi, aqiScale);
  const aqiBand = getBandForReading(computed.aqi, aqiScale);

  const hourlyObj =
    root.hourly && typeof root.hourly === 'object' ? (root.hourly as Record<string, unknown>) : null;
  const futureSlots: HourlyForecast[] = [];
  if (hourlyObj && Array.isArray(hourlyObj.time)) {
    const times = hourlyObj.time as unknown[];
    const pm25Arr = Array.isArray(hourlyObj.pm2_5) ? (hourlyObj.pm2_5 as unknown[]) : [];
    const pm10Arr = Array.isArray(hourlyObj.pm10) ? (hourlyObj.pm10 as unknown[]) : [];

    for (let i = 0; i < Math.min(times.length, 48); i += 1) {
      const iso = parseUTCTimestamp(times[i]);
      if (!iso) continue;
      const tsMs = Date.parse(iso);
      if (!Number.isFinite(tsMs) || tsMs < nowMs) continue;

      const hPm25 = readNum(pm25Arr[i]);
      const hPm10 = readNum(pm10Arr[i]);
      const hAqi = calculateIndianAQI(hPm25, hPm10)?.aqi ?? null;
      const { hour, displayTime } = formatISTForecastDisplay(iso, nowMs);
      const hCat = getCategoryForScale(hAqi, aqiScale);

      futureSlots.push({
        hour,
        displayTime,
        isoTime: iso,
        aqi: hAqi,
        aqiScale,
        pm25: hPm25 !== null ? parseFloat(hPm25.toFixed(1)) : null,
        pm10: hPm10 !== null ? parseFloat(hPm10.toFixed(1)) : null,
        category: hCat,
        notes: hAqi !== null ? `Modeled PM-only est. (${hCat})` : 'Hourly modeled data unavailable',
      });
    }
  }

  // Thin 24-hour rolling streams down to at most 12 evenly spaced points while keeping short series intact
  const step = futureSlots.length > 12 ? 2 : 1;
  const hourlyForecast = futureSlots.filter((_, idx) => idx % step === 0).slice(0, 12);
  const hasUsableForecastSlot = hourlyForecast.some(
    (s) => s.aqi !== null && Number.isFinite(s.aqi)
  );

  const observedAt = parseUTCTimestamp(cur.time);
  const attributions: AttributionSource[] = [
    {
      name: 'Open-Meteo Air Quality API (CAMS Modeled Grid)',
      url: 'https://open-meteo.com/en/docs/air-quality-api',
    },
  ];

  const forecastStatus: AirQualityData['forecastStatus'] = hasUsableForecastSlot
    ? {
        kind: 'provider_modeled',
        label: 'Modeled Hourly PM Forecast (Open-Meteo)',
      }
    : {
        kind: 'unavailable',
        label: 'Hourly Forecast Unavailable',
        reason: 'No upcoming valid modeled forecast values were available from provider payload.',
      };

  const result: AirQualityData = {
    city: context.cityLabel,
    stationName: `Modeled Grid (${context.lat.toFixed(2)}°N, ${context.lon.toFixed(2)}°E)`,
    country: 'India',
    aqi: computed.aqi,
    category,
    aqiBand,
    aqiScale,
    aqiScaleLabel,
    observationType: 'modeled_estimate',
    dominantPollutant: computed.dominantPollutant,
    pollutants: {
      pm25: pm25Val !== null ? parseFloat(pm25Val.toFixed(1)) : null,
      pm10: pm10Val !== null ? parseFloat(pm10Val.toFixed(1)) : null,
      no2: readNum(cur.nitrogen_dioxide),
      so2: readNum(cur.sulphur_dioxide),
      co: coMg,
      o3: readNum(cur.ozone),
    },
    measurementMetadata: {
      aqiAveragingPeriod: '1-hour modeled grid (CPCB sub-index breakpoints)',
      pollutantAveragingPeriod: '1-hour modeled grid concentrations (not 24h station means)',
      supportsWho24hComparison: false,
      pollutantAveragingPeriods: { ...HOURLY_GRID_AVERAGING_PERIODS },
      pollutantUnits: { ...STANDARD_UNITS },
      caveats: [
        'Modeled estimate computed from hourly PM2.5/PM10 grid values rather than full 16h–24h multi-pollutant CPCB station averages.',
        'Hourly 1h grid concentrations should not be directly equated to WHO 24-hour mean guidelines.',
      ],
    },
    attributions,
    observedAt,
    fetchedAt: context.fetchedAt,
    timestamp: observedAt,
    source: 'Open-Meteo Modeled Atmospheric Grid (PM-Only Est.)',
    coordinates: { latitude: context.lat, longitude: context.lon },
    requestedLocation: {
      mode: context.isLiveLocation ? 'coordinates' : 'city',
      label: context.requestedLabel,
      coordinates: context.isLiveLocation
        ? { latitude: context.lat, longitude: context.lon }
        : undefined,
    },
    isFallback: false,
    isLiveLocation: context.isLiveLocation,
    hourlyForecast,
    forecastStatus,
  };

  const parsedFetch = Date.parse(context.fetchedAt);
  result.primaryHealthAction = getPrimaryHealthAction(
    result,
    Number.isFinite(parsedFetch) ? parsedFetch : Date.now()
  );
  return result;
}

async function fetchWAQILive(
  feedPath: string,
  token: string,
  context: {
    requestedLabel: string;
    isLiveLocation: boolean;
    requestedCoords?: { latitude: number; longitude: number };
    requestId: string;
  }
): Promise<AirQualityData | null> {
  const start = Date.now();
  const url = `https://api.waqi.info/feed/${feedPath}/?token=${encodeURIComponent(token)}`;
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const latencyMs = Date.now() - start;
    if (!response.ok) {
      logUpstreamEvent('warn', 'upstream_fetch_failed', {
        requestId: context.requestId,
        provider: 'waqi',
        latencyMs,
        status: response.status,
        fallbackReason: 'http_error',
      });
      return null;
    }

    const json: unknown = await response.json();
    const parsed = parseWAQIPayload(json, {
      requestedLabel: context.requestedLabel,
      isLiveLocation: context.isLiveLocation,
      requestedCoords: context.requestedCoords,
      fetchedAt: new Date().toISOString(),
    });
    if (!parsed) {
      logUpstreamEvent('warn', 'upstream_payload_rejected', {
        requestId: context.requestId,
        provider: 'waqi',
        latencyMs,
        status: 'fallback',
        fallbackReason: 'invalid_or_unavailable_payload',
      });
      return null;
    }
    logUpstreamEvent('info', 'upstream_fetch_ok', {
      requestId: context.requestId,
      provider: 'waqi',
      latencyMs,
      status: response.status,
    });
    return parsed;
  } catch (err) {
    logUpstreamEvent('warn', 'upstream_fetch_error', {
      requestId: context.requestId,
      provider: 'waqi',
      latencyMs: Date.now() - start,
      status: err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'error',
      fallbackReason: 'network_or_timeout',
    });
    return null;
  }
}

async function fetchOpenMeteoLive(
  lat: number,
  lon: number,
  context: {
    cityLabel: string;
    isLiveLocation: boolean;
    requestedLabel: string;
    requestId: string;
  }
): Promise<AirQualityData | null> {
  const start = Date.now();
  const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=pm2_5,pm10,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone&hourly=pm2_5,pm10&forecast_hours=24&timezone=UTC`;
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const latencyMs = Date.now() - start;
    if (!response.ok) {
      logUpstreamEvent('warn', 'upstream_fetch_failed', {
        requestId: context.requestId,
        provider: 'open-meteo',
        latencyMs,
        status: response.status,
        fallbackReason: 'http_error',
      });
      return null;
    }

    const json: unknown = await response.json();
    const parsed = parseOpenMeteoPayload(json, {
      lat,
      lon,
      cityLabel: context.cityLabel,
      isLiveLocation: context.isLiveLocation,
      requestedLabel: context.requestedLabel,
      fetchedAt: new Date().toISOString(),
    });
    if (!parsed) {
      logUpstreamEvent('warn', 'upstream_payload_rejected', {
        requestId: context.requestId,
        provider: 'open-meteo',
        latencyMs,
        status: 'fallback',
        fallbackReason: 'invalid_payload',
      });
      return null;
    }
    logUpstreamEvent('info', 'upstream_fetch_ok', {
      requestId: context.requestId,
      provider: 'open-meteo',
      latencyMs,
      status: response.status,
    });
    return parsed;
  } catch (err) {
    logUpstreamEvent('warn', 'upstream_fetch_error', {
      requestId: context.requestId,
      provider: 'open-meteo',
      latencyMs: Date.now() - start,
      status: err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'error',
      fallbackReason: 'network_or_timeout',
    });
    return null;
  }
}

function buildBaselineResponse(
  baseline: BaselineStation,
  context: {
    requestedLabel: string;
    isLiveLocation: boolean;
    requestedCoords?: { latitude: number; longitude: number };
    distanceKm?: number;
  }
): AirQualityData {
  const fetchedAt = new Date().toISOString();
  const aqiScale = 'indian_cpcb' as const;
  const result: AirQualityData = {
    city: baseline.city,
    stationName: baseline.stationName,
    state: baseline.state,
    country: baseline.country,
    aqi: baseline.aqi,
    category: getCategoryForScale(baseline.aqi, aqiScale),
    aqiBand: getBandForReading(baseline.aqi, aqiScale),
    aqiScale,
    aqiScaleLabel: 'CPCB Reference Baseline (Offline)',
    observationType: 'reference_baseline',
    dominantPollutant: baseline.dominantPollutant,
    pollutants: { ...baseline.pollutants },
    measurementMetadata: {
      aqiAveragingPeriod: 'Calibrated static reference snapshot (24h PM / 8h gas baseline)',
      pollutantAveragingPeriod: '24-hour (PM2.5/PM10/NO2/SO2) & 8-hour (CO/O3) reference baseline',
      supportsWho24hComparison: true,
      pollutantAveragingPeriods: { ...REFERENCE_BASELINE_AVERAGING_PERIODS },
      pollutantUnits: { ...STANDARD_UNITS },
      caveats: [
        'Offline reference snapshot used because live station and modeled feeds are unavailable; values do not represent current real-time conditions.',
        'CO is represented on an 8-hour CPCB basis and is not compared against the WHO 24-hour CO guideline.',
      ],
    },
    attributions: [{ name: baseline.source }],
    observedAt: null,
    fetchedAt,
    timestamp: null,
    source: baseline.source,
    coordinates: baseline.coordinates,
    requestedLocation: {
      mode: context.isLiveLocation ? 'coordinates' : 'city',
      label: context.requestedLabel,
      coordinates: context.requestedCoords,
    },
    referenceLocation: context.isLiveLocation
      ? {
          isDifferentLocation: (context.distanceKm ?? 0) > 5,
          city: baseline.city,
          stationName: baseline.stationName,
          distanceKm: context.distanceKm !== undefined ? Math.round(context.distanceKm) : undefined,
        }
      : undefined,
    isFallback: true,
    isLiveLocation: context.isLiveLocation,
    hourlyForecast: [],
    forecastStatus: {
      kind: 'unavailable',
      label: 'Forecast Unavailable Offline',
      reason: 'Live hourly forecast services could not be reached.',
    },
  };
  result.primaryHealthAction = getPrimaryHealthAction(result, Date.parse(fetchedAt));
  return result;
}

function buildUnavailableResponse(context: {
  requestedLabel: string;
  isLiveLocation: boolean;
  requestedCoords?: { latitude: number; longitude: number };
  nearestBaseline?: { baseline: BaselineStation; distanceKm: number };
}): AirQualityData {
  const fetchedAt = new Date().toISOString();
  const result: AirQualityData = {
    city: context.requestedLabel,
    stationName: 'Live monitoring unavailable for this location',
    country: 'India',
    aqi: null,
    category: 'Unavailable',
    aqiBand: 'unavailable',
    aqiScale: 'unavailable',
    aqiScaleLabel: 'Unavailable',
    observationType: 'unavailable',
    dominantPollutant: 'Unavailable',
    pollutants: {
      pm25: null,
      pm10: null,
      no2: null,
      so2: null,
      co: null,
      o3: null,
    },
    measurementMetadata: {
      aqiAveragingPeriod: 'Unavailable',
      pollutantAveragingPeriod: 'Unavailable',
      supportsWho24hComparison: false,
      pollutantAveragingPeriods: { ...UNKNOWN_AVERAGING_PERIODS },
      pollutantUnits: { ...STANDARD_UNITS },
      caveats: [
        `Live station and modeled telemetry are currently unreachable for ${context.requestedLabel}, and no local offline baseline exists for this location.`,
      ],
    },
    attributions: [],
    observedAt: null,
    fetchedAt,
    timestamp: null,
    source: 'Live Feeds Unavailable',
    coordinates: context.requestedCoords,
    requestedLocation: {
      mode: context.isLiveLocation ? 'coordinates' : 'city',
      label: context.requestedLabel,
      coordinates: context.requestedCoords,
    },
    referenceLocation: context.nearestBaseline
      ? {
          isDifferentLocation: true,
          city: context.nearestBaseline.baseline.city,
          stationName: context.nearestBaseline.baseline.stationName,
          distanceKm: Math.round(context.nearestBaseline.distanceKm),
        }
      : undefined,
    isFallback: true,
    isLiveLocation: context.isLiveLocation,
    hourlyForecast: [],
    forecastStatus: {
      kind: 'unavailable',
      label: 'Telemetry & Forecast Unavailable',
      reason: 'Upstream station and modeled air-quality providers could not be reached.',
    },
  };
  result.primaryHealthAction = getPrimaryHealthAction(result, Date.parse(fetchedAt));
  return result;
}

async function resolveAirQuality(query: AirQualityQuery): Promise<AirQualityData> {
  const requestId = query.requestId ?? createRequestId();
  const hasCoords =
    typeof query.lat === 'number' &&
    typeof query.lon === 'number' &&
    Number.isFinite(query.lat) &&
    Number.isFinite(query.lon);

  const safeLat = hasCoords ? minimizeCoordinate(query.lat!) : undefined;
  const safeLon = hasCoords ? minimizeCoordinate(query.lon!) : undefined;
  const cleanCity = sanitizeText(query.city, 60) || 'Delhi';
  const requestedLabel = hasCoords
    ? `GPS (${safeLat!.toFixed(2)}°, ${safeLon!.toFixed(2)}°)`
    : cleanCity;
  const requestedCoords =
    safeLat !== undefined && safeLon !== undefined
      ? { latitude: safeLat, longitude: safeLon }
      : undefined;

  const cacheKey = hasCoords
    ? `geo:${safeLat!.toFixed(2)},${safeLon!.toFixed(2)}`
    : `city:${cleanCity.toLowerCase()}`;

  if (!query.forceRefresh) {
    const cached = modeledAndFailureCache.get(cacheKey);
    const nowMs = Date.now();
    if (cached && nowMs - cached.cachedAt < cached.ttlMs) {
      return reconcileCachedAirQuality(cached.data, nowMs);
    }
  }

  const token = process.env.WAQI_API_TOKEN;
  const hasLiveToken = Boolean(token && token !== 'your_waqi_token_here');
  const cityBaseline = hasCoords ? undefined : findCityBaseline(cleanCity);

  // 1. Primary live station observation: WAQI (respects cache terms — never stored in shared archive cache)
  if (hasLiveToken && token) {
    const feedPath = hasCoords
      ? `geo:${safeLat};${safeLon}`
      : encodeURIComponent(cleanCity);
    const waqiData = await fetchWAQILive(feedPath, token, {
      requestedLabel,
      isLiveLocation: hasCoords,
      requestedCoords,
      requestId,
    });
    if (waqiData) {
      return waqiData;
    }
  }

  // 2. Modeled grid fallback: Open-Meteo (privacy-minimized coordinates, CC BY 4.0)
  const targetCoords = hasCoords
    ? { latitude: safeLat!, longitude: safeLon! }
    : cityBaseline?.coordinates
    ? {
        latitude: minimizeCoordinate(cityBaseline.coordinates.latitude),
        longitude: minimizeCoordinate(cityBaseline.coordinates.longitude),
      }
    : undefined;

  if (targetCoords) {
    const nearestForGps = hasCoords
      ? findNearestBaseline(targetCoords.latitude, targetCoords.longitude)
      : undefined;
    const gridCityLabel = hasCoords
      ? nearestForGps && nearestForGps.distanceKm <= KNOWN_STATION_PROXIMITY_KM
        ? `Near ${nearestForGps.baseline.city}`
        : requestedLabel
      : cityBaseline!.city;

    const liveGridData = await fetchOpenMeteoLive(targetCoords.latitude, targetCoords.longitude, {
      cityLabel: gridCityLabel,
      isLiveLocation: hasCoords,
      requestedLabel,
      requestId,
    });
    if (liveGridData) {
      setCacheEntry(cacheKey, liveGridData, MODELED_CACHE_TTL_MS);
      return liveGridData;
    }
  }

  // 3. Offline behavior: known monitored station reference vs honest unavailable location state
  if (hasCoords) {
    const nearest = findNearestBaseline(safeLat!, safeLon!);
    if (nearest.distanceKm <= KNOWN_STATION_PROXIMITY_KM) {
      const refData = buildBaselineResponse(nearest.baseline, {
        requestedLabel,
        isLiveLocation: true,
        requestedCoords,
        distanceKm: nearest.distanceKm,
      });
      setCacheEntry(cacheKey, refData, FAILURE_COOLDOWN_TTL_MS);
      return refData;
    }
    const unavailableGps = buildUnavailableResponse({
      requestedLabel,
      isLiveLocation: true,
      requestedCoords,
      nearestBaseline: nearest,
    });
    setCacheEntry(cacheKey, unavailableGps, FAILURE_COOLDOWN_TTL_MS);
    return unavailableGps;
  }

  if (cityBaseline) {
    const refData = buildBaselineResponse(cityBaseline, {
      requestedLabel: cityBaseline.city,
      isLiveLocation: false,
    });
    setCacheEntry(cacheKey, refData, FAILURE_COOLDOWN_TTL_MS);
    return refData;
  }

  const unavailableCity = buildUnavailableResponse({
    requestedLabel: cleanCity,
    isLiveLocation: false,
  });
  setCacheEntry(cacheKey, unavailableCity, FAILURE_COOLDOWN_TTL_MS);
  return unavailableCity;
}

export async function getAirQuality(input: string | AirQualityQuery): Promise<AirQualityData> {
  const query: AirQualityQuery = typeof input === 'string' ? { city: input } : input;
  const hasCoords =
    typeof query.lat === 'number' &&
    typeof query.lon === 'number' &&
    Number.isFinite(query.lat) &&
    Number.isFinite(query.lon);

  const normalizedKey = hasCoords
    ? `geo:${minimizeCoordinate(query.lat!).toFixed(2)},${minimizeCoordinate(query.lon!).toFixed(2)}`
    : `city:${(sanitizeText(query.city, 60) || 'Delhi').toLowerCase()}`;
  const inFlightKey = `${normalizedKey}:${query.forceRefresh ? 'fresh' : 'cached'}`;

  const existingPromise = inFlightLookups.get(inFlightKey);
  if (existingPromise) {
    return existingPromise;
  }

  const pending = resolveAirQuality(query).finally(() => {
    inFlightLookups.delete(inFlightKey);
  });
  inFlightLookups.set(inFlightKey, pending);
  return pending;
}

export function clearAQICache(): void {
  modeledAndFailureCache.clear();
  inFlightLookups.clear();
}
