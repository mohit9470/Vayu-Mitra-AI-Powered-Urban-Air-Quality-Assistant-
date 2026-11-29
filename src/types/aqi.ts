export type AQICategory =
  | 'Good'
  | 'Satisfactory'
  | 'Moderate'
  | 'Poor'
  | 'Very Poor'
  | 'Severe'
  | 'Unhealthy for Sensitive Groups'
  | 'Unhealthy'
  | 'Very Unhealthy'
  | 'Hazardous'
  | 'Unavailable';

export type AQIScale =
  | 'us_epa'
  | 'indian_cpcb'
  | 'pm_modeled_cpcb_breakpoints'
  | 'unavailable';

export type ObservationType =
  | 'station_observation'
  | 'modeled_estimate'
  | 'reference_baseline'
  | 'unavailable';

export type AQIBand =
  | 'good'
  | 'moderate'
  | 'sensitive'
  | 'unhealthy'
  | 'very_unhealthy'
  | 'hazardous'
  | 'unavailable';

export type PollutantKey = 'pm25' | 'pm10' | 'no2' | 'so2' | 'co' | 'o3';

export type AveragingPeriod = '1h' | '8h' | '24h' | 'instant' | 'unknown';

export interface PollutantValues {
  pm25: number | null; // µg/m³
  pm10: number | null; // µg/m³
  no2?: number | null; // µg/m³
  so2?: number | null; // µg/m³
  co?: number | null;  // mg/m³
  o3?: number | null;  // µg/m³
}

export interface PollutantSubIndices {
  pm25?: number | null;
  pm10?: number | null;
  no2?: number | null;
  so2?: number | null;
  co?: number | null;
  o3?: number | null;
  scaleLabel: string;
}

export interface AttributionSource {
  name: string;
  url?: string;
}

export interface MeasurementMetadata {
  aqiAveragingPeriod: string;
  pollutantAveragingPeriod: string;
  supportsWho24hComparison: boolean;
  pollutantAveragingPeriods?: Partial<Record<PollutantKey, AveragingPeriod>>;
  pollutantUnits: {
    pm25: string;
    pm10: string;
    no2: string;
    so2: string;
    co: string;
    o3: string;
  };
  caveats: string[];
}

export interface HourlyForecast {
  hour: string;        // e.g. "06:00"
  displayTime: string; // e.g. "6 AM"
  isoTime?: string;
  aqi: number | null;
  aqiScale?: AQIScale;
  pm25: number | null;
  pm10?: number | null;
  category: AQICategory;
  notes: string;
}

export interface DailyForecastDay {
  day: string;
  pollutant: 'pm25' | 'pm10' | 'o3';
  avg: number;
  min: number;
  max: number;
  unitLabel: string;
}

export interface ForecastStatus {
  kind: 'provider_modeled' | 'provider_daily' | 'unavailable';
  label: string;
  reason?: string;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface RequestedLocation {
  mode: 'city' | 'coordinates';
  label: string;
  coordinates?: Coordinates;
}

export interface ReferenceLocation {
  isDifferentLocation: boolean;
  city: string;
  stationName: string;
  distanceKm?: number;
}

export interface AirQualityData {
  city: string;
  stationName: string;
  state?: string;
  country: string;
  aqi: number | null;
  category: AQICategory;
  aqiBand: AQIBand;
  aqiScale: AQIScale;
  aqiScaleLabel: string;
  observationType: ObservationType;
  dominantPollutant: string;
  pollutants: PollutantValues;
  pollutantSubIndices?: PollutantSubIndices;
  measurementMetadata: MeasurementMetadata;
  attributions: AttributionSource[];
  observedAt: string | null;
  fetchedAt: string;
  timestamp: string | null;
  source: string;
  coordinates?: Coordinates;
  requestedLocation: RequestedLocation;
  referenceLocation?: ReferenceLocation;
  isFallback?: boolean;
  isLiveLocation?: boolean;
  hourlyForecast: HourlyForecast[];
  dailyForecast?: DailyForecastDay[];
  forecastStatus: ForecastStatus;
  primaryHealthAction?: string;
}

export type PersonaType =
  | 'parent_kids'
  | 'senior_sensitive'
  | 'daily_commuter'
  | 'fitness_enthusiast';

export type LocationMode = 'city' | 'gps';

export interface UserContext {
  persona: PersonaType;
  city: string;
  routine: {
    morningOutdoorTime?: string;
    commuteTime?: string;
    commuteMode?: 'two_wheeler' | 'metro_transit' | 'car_cab' | 'walking';
    eveningOutdoorTime?: string;
    hasAirPurifier: boolean;
    indoorPlants: boolean;
  };
  notes?: string;
}

export interface RecommendationItem {
  id: string;
  title: string;
  description: string;
  category: 'outdoor_schedule' | 'indoor_hacks' | 'sustainable_commute';
  impactJustification: string;
  exposureReductionPercent: number | null;
  timeframe?: string;
  difficulty: 'Easy' | 'Moderate' | 'Proactive';
}

export interface GuidanceMetadata {
  observationType: ObservationType;
  aqiScale: AQIScale;
  aqiScaleLabel: string;
  confidence: 'high' | 'moderate' | 'low' | 'unavailable';
  isStale: boolean;
  isUnavailable: boolean;
  sourceModel: 'gemini' | 'deterministic';
  assumptions: string[];
  healthDisclaimer: string;
}

export interface RecommendationResponse {
  timestamp: string | null;
  observedAt: string | null;
  fetchedAt: string;
  city: string;
  liveAQI: number | null;
  category: AQICategory;
  aqiBand: AQIBand;
  aqiScale: AQIScale;
  personaTitle: string;
  summaryQuote: string;
  outdoorSchedulePlan: RecommendationItem[];
  indoorAirHacks: RecommendationItem[];
  commuteAlternatives: RecommendationItem[];
  overallExposureReduction: number | null;
  environmentalBenefit: string;
  actionChecklist: Array<{
    id: string;
    text: string;
    category: string;
  }>;
  guidanceMetadata: GuidanceMetadata;
}
