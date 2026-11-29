import {
  AQIBand,
  AQICategory,
  AQIScale,
  MeasurementMetadata,
  PersonaType,
  PollutantKey,
} from '@/types/aqi';

export const VALID_PERSONAS: ReadonlySet<PersonaType> = new Set<PersonaType>([
  'parent_kids',
  'senior_sensitive',
  'daily_commuter',
  'fitness_enthusiast',
]);

export const VALID_COMMUTE_MODES = new Set([
  'two_wheeler',
  'metro_transit',
  'car_cab',
  'walking',
] as const);

/** Round coordinates to two decimal places before sending telemetry requests. */
export function minimizeCoordinate(value: number): number {
  return Math.round(value * 100) / 100;
}

export function sanitizeText(value: unknown, maxLen = 100): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t\x00-\x1F\x7F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/**
 * WHO 2021 Global Air Quality Guidelines (short-term averaging periods).
 * Comparisons are valid ONLY when measured concentrations share matching averaging periods and units.
 */
export const WHO_2021_GUIDELINES: Record<
  PollutantKey,
  { limit: number; unit: string; period: '24h' | '8h'; averagingPeriod: string }
> = {
  pm25: { limit: 15, unit: 'µg/m³', period: '24h', averagingPeriod: '24-hour mean' },
  pm10: { limit: 45, unit: 'µg/m³', period: '24h', averagingPeriod: '24-hour mean' },
  no2: { limit: 25, unit: 'µg/m³', period: '24h', averagingPeriod: '24-hour mean' },
  so2: { limit: 40, unit: 'µg/m³', period: '24h', averagingPeriod: '24-hour mean' },
  co: { limit: 4, unit: 'mg/m³', period: '24h', averagingPeriod: '24-hour mean' },
  o3: { limit: 100, unit: 'µg/m³', period: '8h', averagingPeriod: '8-hour daily max' },
};

export interface WhoComparisonResult {
  ratio: number;
  limit: number;
  unit: string;
  averagingPeriod: string;
  period: '24h' | '8h';
}

/**
 * Returns a WHO comparison ratio only when the pollutant has finite data, matching physical units,
 * and an explicit matching averaging period (never extrapolating 1h/8h/unknown data to 24h limits).
 */
export function getWhoComparison(
  pollutant: PollutantKey,
  value: number | null | undefined,
  metadata: MeasurementMetadata
): WhoComparisonResult | null {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) {
    return null;
  }
  const guideline = WHO_2021_GUIDELINES[pollutant];
  const actualUnit = metadata.pollutantUnits?.[pollutant];
  if (!actualUnit || actualUnit !== guideline.unit) {
    return null;
  }
  const period = metadata.pollutantAveragingPeriods?.[pollutant];
  if (!period || period === 'unknown' || period === 'instant' || period !== guideline.period) {
    return null;
  }
  return {
    ratio: value / guideline.limit,
    limit: guideline.limit,
    unit: guideline.unit,
    averagingPeriod: guideline.averagingPeriod,
    period: guideline.period,
  };
}

const istTime24Formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const istClock12Formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const istDayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const istShortDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
});

export function getISTDateKey(isoOrMs: string | number): string | null {
  const dt = new Date(isoOrMs);
  if (Number.isNaN(dt.getTime())) return null;
  return istDayKeyFormatter.format(dt);
}

export function formatISTShortDate(isoTime: string): string | null {
  const dt = new Date(isoTime);
  if (Number.isNaN(dt.getTime())) return null;
  return istShortDateFormatter.format(dt);
}

/**
 * Formats an ISO timestamp into IST clock fields, prepending the calendar date when it crosses
 * onto a different calendar day from `referenceNowMs`.
 */
export function formatISTForecastDisplay(
  isoTime: string,
  referenceNowMs: number
): { hour: string; displayTime: string } {
  const dt = new Date(isoTime);
  if (Number.isNaN(dt.getTime())) {
    return { hour: '--:--', displayTime: '--' };
  }
  const hour = istTime24Formatter.format(dt);
  const clock12 = istClock12Formatter.format(dt);
  const slotDay = istDayKeyFormatter.format(dt);
  const nowDay = istDayKeyFormatter.format(new Date(referenceNowMs));
  const displayTime =
    slotDay !== nowDay ? `${istShortDateFormatter.format(dt)}, ${clock12}` : clock12;
  return { hour, displayTime };
}

export interface AQITheme {
  hex: string;
  glowHex: string;
  pillBg: string;
  pillText: string;
  pillBorder: string;
}

const BAND_THEMES: Record<AQIBand, AQITheme> = {
  good: {
    hex: '#10B981',
    glowHex: 'rgba(16, 185, 129, 0.16)',
    pillBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    pillText: 'text-emerald-700 dark:text-emerald-300',
    pillBorder: 'border-emerald-200 dark:border-emerald-800',
  },
  moderate: {
    hex: '#10B981',
    glowHex: 'rgba(16, 185, 129, 0.16)',
    pillBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    pillText: 'text-emerald-700 dark:text-emerald-300',
    pillBorder: 'border-emerald-200 dark:border-emerald-800',
  },
  sensitive: {
    hex: '#F59E0B',
    glowHex: 'rgba(245, 158, 11, 0.16)',
    pillBg: 'bg-amber-50 dark:bg-amber-950/60',
    pillText: 'text-amber-800 dark:text-amber-300',
    pillBorder: 'border-amber-200 dark:border-amber-800',
  },
  unhealthy: {
    hex: '#F97316',
    glowHex: 'rgba(249, 115, 22, 0.16)',
    pillBg: 'bg-orange-50 dark:bg-orange-950/60',
    pillText: 'text-orange-800 dark:text-orange-300',
    pillBorder: 'border-orange-200 dark:border-orange-800',
  },
  very_unhealthy: {
    hex: '#EF4444',
    glowHex: 'rgba(239, 68, 68, 0.20)',
    pillBg: 'bg-rose-50 dark:bg-rose-950/60',
    pillText: 'text-rose-800 dark:text-rose-300',
    pillBorder: 'border-rose-200 dark:border-rose-800',
  },
  hazardous: {
    hex: '#8B5CF6',
    glowHex: 'rgba(139, 92, 246, 0.22)',
    pillBg: 'bg-purple-50 dark:bg-purple-950/60',
    pillText: 'text-purple-800 dark:text-purple-300',
    pillBorder: 'border-purple-200 dark:border-purple-800',
  },
  unavailable: {
    hex: '#64748B',
    glowHex: 'rgba(100, 116, 139, 0.12)',
    pillBg: 'bg-slate-100 dark:bg-slate-800',
    pillText: 'text-slate-700 dark:text-slate-300',
    pillBorder: 'border-slate-300 dark:border-slate-700',
  },
};

export const AQI_PALETTE: Record<AQICategory, AQITheme> = {
  Good: BAND_THEMES.good,
  Satisfactory: BAND_THEMES.moderate,
  Moderate: BAND_THEMES.sensitive,
  Poor: BAND_THEMES.unhealthy,
  'Very Poor': BAND_THEMES.very_unhealthy,
  Severe: BAND_THEMES.hazardous,
  'Unhealthy for Sensitive Groups': BAND_THEMES.sensitive,
  Unhealthy: BAND_THEMES.unhealthy,
  'Very Unhealthy': BAND_THEMES.very_unhealthy,
  Hazardous: BAND_THEMES.hazardous,
  Unavailable: BAND_THEMES.unavailable,
};

export function getCPCBCategory(aqi: number): AQICategory {
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Satisfactory';
  if (aqi <= 200) return 'Moderate';
  if (aqi <= 300) return 'Poor';
  if (aqi <= 400) return 'Very Poor';
  return 'Severe';
}
export function getUSEPACategory(aqi: number): AQICategory {
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Moderate';
  if (aqi <= 150) return 'Unhealthy for Sensitive Groups';
  if (aqi <= 200) return 'Unhealthy';
  if (aqi <= 300) return 'Very Unhealthy';
  return 'Hazardous';
}

export function getCategoryForScale(aqi: number | null, scale: AQIScale): AQICategory {
  if (aqi === null || !Number.isFinite(aqi) || scale === 'unavailable') {
    return 'Unavailable';
  }
  return scale === 'us_epa' ? getUSEPACategory(aqi) : getCPCBCategory(aqi);
}

export function getBandForReading(aqi: number | null, scale: AQIScale): AQIBand {
  if (aqi === null || !Number.isFinite(aqi) || scale === 'unavailable') {
    return 'unavailable';
  }
  if (scale === 'us_epa') {
    if (aqi <= 50) return 'good';
    if (aqi <= 100) return 'moderate';
    if (aqi <= 150) return 'sensitive';
    if (aqi <= 200) return 'unhealthy';
    if (aqi <= 300) return 'very_unhealthy';
    return 'hazardous';
  }
  if (aqi <= 50) return 'good';
  if (aqi <= 100) return 'moderate';
  if (aqi <= 200) return 'sensitive';
  if (aqi <= 300) return 'unhealthy';
  if (aqi <= 400) return 'very_unhealthy';
  return 'hazardous';
}

export function getAQITheme(category: AQICategory, band?: AQIBand): AQITheme {
  if (band && BAND_THEMES[band]) return BAND_THEMES[band];
  return AQI_PALETTE[category] || BAND_THEMES.unavailable;
}

export const INDIAN_MONITORED_CITIES = [
  { city: 'Delhi', state: 'Delhi', defaultStation: 'Anand Vihar, Delhi DPCC' },
  { city: 'Mumbai', state: 'Maharashtra', defaultStation: 'Bandra Kurla Complex (BKC), Mumbai MPCB' },
  { city: 'Kolkata', state: 'West Bengal', defaultStation: 'Ballygunge, Kolkata WBPCB' },
  { city: 'Bengaluru', state: 'Karnataka', defaultStation: 'BTM Layout / Silk Board, Bengaluru KSPCB' },
  { city: 'Pune', state: 'Maharashtra', defaultStation: 'Shivajinagar, Pune MPCB' },
  { city: 'Hyderabad', state: 'Telangana', defaultStation: 'US Consulate / Gachibowli, Hyderabad TSPCB' },
  { city: 'Lucknow', state: 'Uttar Pradesh', defaultStation: 'Lalbagh, Lucknow UPPCB' },
  { city: 'Patna', state: 'Bihar', defaultStation: 'Muradpur, Patna BSPCB' },
];
