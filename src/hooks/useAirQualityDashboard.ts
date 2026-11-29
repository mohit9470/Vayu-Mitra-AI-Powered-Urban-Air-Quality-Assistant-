'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AirQualityData,
  Coordinates,
  LocationMode,
  RecommendationResponse,
  UserContext,
} from '@/types/aqi';
import { minimizeCoordinate, sanitizeText, VALID_COMMUTE_MODES, VALID_PERSONAS } from '@/lib/constants';

export const AUTO_REFRESH_INTERVAL_MS = 5 * 60 * 1000;
export const MANUAL_REFRESH_COOLDOWN_MS = 15 * 1000;
export const CONTEXT_STORAGE_KEY = 'vayumitra_user_context';
const REVERSE_GEOCODE_TIMEOUT_MS = 2500;

/**
 * Formats client-side reverse geocoding fields into a clean deduplicated place label
 * (e.g. "Malviya Nagar, Jaipur, Rajasthan") for display in place of raw GPS coordinates.
 */
export function formatReverseGeocodeLabel(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const raw = payload as Record<string, unknown>;
  const candidates = [raw.locality, raw.city, raw.principalSubdivision, raw.countryName];
  const parts: string[] = [];

  for (const entry of candidates) {
    const text = sanitizeText(entry, 60);
    if (!text) continue;
    const norm = text.toLowerCase();
    const alreadyIncluded = parts.some(
      (existing) => existing.toLowerCase() === norm || existing.toLowerCase().includes(norm)
    );
    if (!alreadyIncluded) {
      parts.push(text);
    }
    if (parts.length >= 3) break;
  }

  return parts.length > 0 ? parts.join(', ') : null;
}

export const DEFAULT_CONTEXT: UserContext = {
  city: 'Delhi',
  persona: 'daily_commuter',
  routine: {
    morningOutdoorTime: '08:30 - 09:30',
    commuteTime: '08:30 - 09:30',
    commuteMode: 'metro_transit',
    hasAirPurifier: false,
    indoorPlants: true,
  },
};

export interface PlanSnapshot {
  locationKey: string;
  aqi: number | null;
  aqiBand: AirQualityData['aqiBand'];
  observedAt: string | null;
  contextSignature: string;
}

export interface TelemetryOrderState {
  locationEpoch: number;
  nextSeq: number;
  appliedSeq: number;
}

export function createTelemetryOrderState(): TelemetryOrderState {
  return { locationEpoch: 0, nextSeq: 0, appliedSeq: 0 };
}

export function advanceTelemetryLocation(state: TelemetryOrderState): number {
  state.locationEpoch += 1;
  state.nextSeq = 0;
  state.appliedSeq = 0;
  return state.locationEpoch;
}

export function beginTelemetryWrite(state: TelemetryOrderState): {
  locationEpoch: number;
  seq: number;
} {
  state.nextSeq += 1;
  return { locationEpoch: state.locationEpoch, seq: state.nextSeq };
}

export function commitTelemetryWrite(
  state: TelemetryOrderState,
  token: { locationEpoch: number; seq: number }
): boolean {
  if (token.locationEpoch !== state.locationEpoch) return false;
  if (token.seq <= state.appliedSeq) return false;
  state.appliedSeq = token.seq;
  return true;
}

export function buildContextSignature(context: UserContext, mode: LocationMode, coords: Coordinates | null): string {
  const locationPart =
    mode === 'gps' && coords
      ? `gps:${minimizeCoordinate(coords.latitude).toFixed(2)},${minimizeCoordinate(coords.longitude).toFixed(2)}`
      : `city:${context.city.toLowerCase()}`;
  return JSON.stringify({
    loc: locationPart,
    persona: context.persona,
    commuteMode: context.routine.commuteMode ?? null,
    morning: context.routine.morningOutdoorTime ?? '',
    commuteTime: context.routine.commuteTime ?? '',
    evening: context.routine.eveningOutdoorTime ?? '',
    hasPurifier: context.routine.hasAirPurifier,
    plants: context.routine.indoorPlants,
    notes: context.notes ?? '',
  });
}

export function buildLocationRequestPayload(
  mode: LocationMode,
  manualCity: string,
  coords: Coordinates | null
): { city?: string; coordinates?: Coordinates } {
  if (mode === 'gps' && coords) {
    return {
      coordinates: {
        latitude: minimizeCoordinate(coords.latitude),
        longitude: minimizeCoordinate(coords.longitude),
      },
    };
  }
  return { city: manualCity || DEFAULT_CONTEXT.city };
}

export function isPlanSnapshotStale(
  snapshot: PlanSnapshot | null,
  airQuality: AirQualityData | null,
  currentContextSignature: string
): boolean {
  if (!snapshot || !airQuality) return false;
  if (snapshot.contextSignature !== currentContextSignature) return true;
  if (snapshot.locationKey !== airQuality.requestedLocation.label) return true;
  if (snapshot.aqi !== airQuality.aqi) return true;
  if (snapshot.aqiBand !== airQuality.aqiBand) return true;
  if (snapshot.observedAt !== airQuality.observedAt) return true;
  return false;
}

/**
 * Parses stored user preferences defensively, migrating legacy flat objects and discarding malformed values.
 */
export function parseSavedContext(rawJson?: string | null): UserContext {
  if (!rawJson) return DEFAULT_CONTEXT;
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return DEFAULT_CONTEXT;
    }

    const personaRaw = parsed.persona;
    const persona =
      typeof personaRaw === 'string' && VALID_PERSONAS.has(personaRaw as UserContext['persona'])
        ? (personaRaw as UserContext['persona'])
        : DEFAULT_CONTEXT.persona;

    const cleanCity = sanitizeText(parsed.city, 60);
    const city =
      cleanCity.length >= 2 && /^[a-zA-Z0-9\s,.-]+$/.test(cleanCity)
        ? cleanCity
        : DEFAULT_CONTEXT.city;

    // Support both current nested `routine` shape and legacy flat stored keys
    const routineObj =
      parsed.routine && typeof parsed.routine === 'object' && !Array.isArray(parsed.routine)
        ? (parsed.routine as Record<string, unknown>)
        : parsed;

    const commuteRaw = routineObj.commuteMode;
    const commuteMode =
      typeof commuteRaw === 'string' &&
      VALID_COMMUTE_MODES.has(commuteRaw as NonNullable<UserContext['routine']['commuteMode']>)
        ? (commuteRaw as NonNullable<UserContext['routine']['commuteMode']>)
        : DEFAULT_CONTEXT.routine.commuteMode;

    const eveningOutdoorTime = sanitizeText(routineObj.eveningOutdoorTime, 80);
    const notes = sanitizeText(parsed.notes, 160);

    return {
      city,
      persona,
      routine: {
        morningOutdoorTime:
          sanitizeText(routineObj.morningOutdoorTime, 80) ||
          DEFAULT_CONTEXT.routine.morningOutdoorTime,
        commuteTime:
          sanitizeText(routineObj.commuteTime, 80) ||
          DEFAULT_CONTEXT.routine.commuteTime,
        commuteMode,
        ...(eveningOutdoorTime ? { eveningOutdoorTime } : {}),
        hasAirPurifier:
          typeof routineObj.hasAirPurifier === 'boolean'
            ? routineObj.hasAirPurifier
            : DEFAULT_CONTEXT.routine.hasAirPurifier,
        indoorPlants:
          typeof routineObj.indoorPlants === 'boolean'
            ? routineObj.indoorPlants
            : DEFAULT_CONTEXT.routine.indoorPlants,
      },
      ...(notes ? { notes } : {}),
    };
  } catch {
    return DEFAULT_CONTEXT;
  }
}

function readLocalContext(): UserContext {
  try {
    return parseSavedContext(localStorage.getItem(CONTEXT_STORAGE_KEY));
  } catch {
    return DEFAULT_CONTEXT;
  }
}

function persistLocalContext(ctx: UserContext): void {
  try {
    localStorage.setItem(CONTEXT_STORAGE_KEY, JSON.stringify(ctx));
  } catch {
    // Ignore storage quota or private browsing restrictions
  }
}

export function useAirQualityDashboard() {
  const [locationMode, setLocationMode] = useState<LocationMode>('city');
  const [liveCoords, setLiveCoords] = useState<Coordinates | null>(null);
  const [gpsLabel, setGpsLabel] = useState<string | null>(null);
  const [airQuality, setAirQuality] = useState<AirQualityData | null>(null);
  const [userContext, setUserContext] = useState<UserContext>(DEFAULT_CONTEXT);
  const [plan, setPlan] = useState<RecommendationResponse | null>(null);
  const [planSnapshot, setPlanSnapshot] = useState<PlanSnapshot | null>(null);
  const [isLoadingAQI, setIsLoadingAQI] = useState<boolean>(false);
  const [isLoadingPlan, setIsLoadingPlan] = useState<boolean>(false);
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState<boolean>(true);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const locationModeRef = useRef(locationMode);
  const userContextRef = useRef(userContext);
  const liveCoordsRef = useRef(liveCoords);

  const geoEpochRef = useRef(0);
  const telemetryOrderRef = useRef<TelemetryOrderState>(createTelemetryOrderState());
  const aqiSeqRef = useRef(0);
  const planSeqRef = useRef(0);
  const aqiAbortRef = useRef<AbortController | null>(null);
  const planAbortRef = useRef<AbortController | null>(null);
  const geoLabelAbortRef = useRef<AbortController | null>(null);
  const lastManualRefreshAtRef = useRef<number>(0);

  useEffect(() => {
    locationModeRef.current = locationMode;
    userContextRef.current = userContext;
    liveCoordsRef.current = liveCoords;
  }, [locationMode, userContext, liveCoords]);

  useEffect(() => {
    return () => {
      aqiAbortRef.current?.abort();
      planAbortRef.current?.abort();
      geoLabelAbortRef.current?.abort();
    };
  }, []);

  const resolveBrowserLocationName = useCallback(async (coords: Coordinates, locEpoch: number) => {
    geoLabelAbortRef.current?.abort();
    const controller = new AbortController();
    geoLabelAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), REVERSE_GEOCODE_TIMEOUT_MS);

    try {
      const lat3 = (Math.round(coords.latitude * 1000) / 1000).toFixed(3);
      const lon3 = (Math.round(coords.longitude * 1000) / 1000).toFixed(3);
      const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat3)}&longitude=${encodeURIComponent(lon3)}&localityLanguage=en`;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return;
      const json: unknown = await res.json();
      if (
        controller.signal.aborted ||
        locEpoch !== telemetryOrderRef.current.locationEpoch ||
        locationModeRef.current !== 'gps'
      ) {
        return;
      }
      const placeName = formatReverseGeocodeLabel(json);
      if (placeName) {
        setGpsLabel(placeName);
      }
    } catch {
      // Ignore network/abort failures cleanly; telemetry continues with server station or coordinate fallback
    } finally {
      window.clearTimeout(timeoutId);
    }
  }, []);

  const invalidatePendingForLocationChange = useCallback(() => {
    const nextLocEpoch = advanceTelemetryLocation(telemetryOrderRef.current);
    aqiSeqRef.current += 1;
    planSeqRef.current += 1;
    aqiAbortRef.current?.abort();
    planAbortRef.current?.abort();
    geoLabelAbortRef.current?.abort();
    setIsLoadingAQI(false);
    return nextLocEpoch;
  }, []);

  const fetchPlanForState = useCallback(
    async (
      context: UserContext,
      mode: LocationMode,
      coords: Coordinates | null,
      forceRefresh = false,
      preserveNotice = false
    ) => {
      planAbortRef.current?.abort();
      const controller = new AbortController();
      planAbortRef.current = controller;
      const reqSeq = ++planSeqRef.current;
      const telemToken = beginTelemetryWrite(telemetryOrderRef.current);

      setIsLoadingPlan(true);
      if (!preserveNotice) {
        setErrorNotice(null);
      }

      try {
        const locationPayload = buildLocationRequestPayload(mode, context.city, coords);
        const response = await fetch('/api/recommend', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...locationPayload,
            persona: context.persona,
            routine: context.routine,
            notes: context.notes,
            forceRefresh,
          }),
          signal: controller.signal,
        });

        if (
          reqSeq !== planSeqRef.current ||
          telemToken.locationEpoch !== telemetryOrderRef.current.locationEpoch
        ) {
          return;
        }

        if (!response.ok) {
          setErrorNotice(
            response.status === 429
              ? 'Rate limit reached. Please wait a few seconds before retrying.'
              : 'Unable to fetch live telemetry plan. Please verify inputs or retry.'
          );
          return;
        }

        const json = (await response.json()) as {
          airQuality?: AirQualityData;
          plan?: RecommendationResponse;
        };
        if (
          reqSeq !== planSeqRef.current ||
          telemToken.locationEpoch !== telemetryOrderRef.current.locationEpoch
        ) {
          return;
        }

        // Only advance displayed gauge/location telemetry if no newer telemetry write succeeded first
        if (json.airQuality && commitTelemetryWrite(telemetryOrderRef.current, telemToken)) {
          setAirQuality(json.airQuality);
          if (mode === 'gps') {
            const fallbackCity = json.airQuality.city;
            setGpsLabel((prev) => prev || (!/^GPS\s*\(/i.test(fallbackCity) ? fallbackCity : prev));
          }
        }
        if (json.plan) {
          setPlan(json.plan);
          if (json.airQuality) {
            setPlanSnapshot({
              locationKey: json.airQuality.requestedLocation.label,
              aqi: json.airQuality.aqi,
              aqiBand: json.airQuality.aqiBand,
              observedAt: json.airQuality.observedAt,
              contextSignature: buildContextSignature(context, mode, coords),
            });
          }
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (
          reqSeq === planSeqRef.current &&
          telemToken.locationEpoch === telemetryOrderRef.current.locationEpoch
        ) {
          setErrorNotice('Network or telemetry connection interruption. Please retry in a moment.');
        }
      } finally {
        if (reqSeq === planSeqRef.current) {
          setIsLoadingPlan(false);
        }
      }
    },
    []
  );

  // Telemetry-only refresh (never triggers paid Gemini recommendation regeneration automatically)
  const refreshAQI = useCallback(async (isManual = true) => {
    const activeMode = locationModeRef.current;
    const activeCoords = liveCoordsRef.current;
    const activeCity = userContextRef.current.city;
    if (activeMode === 'gps' && !activeCoords) return;
    if (activeMode === 'city' && !activeCity) return;

    if (isManual) {
      const elapsed = Date.now() - lastManualRefreshAtRef.current;
      if (elapsed < MANUAL_REFRESH_COOLDOWN_MS) {
        const waitSec = Math.ceil((MANUAL_REFRESH_COOLDOWN_MS - elapsed) / 1000);
        setErrorNotice(`Manual sync cooldown active. Please wait ${waitSec}s before forcing a refresh.`);
        return;
      }
      lastManualRefreshAtRef.current = Date.now();
    }

    aqiAbortRef.current?.abort();
    const controller = new AbortController();
    aqiAbortRef.current = controller;
    const reqSeq = ++aqiSeqRef.current;
    const telemToken = beginTelemetryWrite(telemetryOrderRef.current);

    setIsLoadingAQI(true);
    if (isManual) setErrorNotice(null);

    try {
      const { coordinates, city } = buildLocationRequestPayload(activeMode, activeCity, activeCoords);
      const params = coordinates
        ? `lat=${coordinates.latitude}&lon=${coordinates.longitude}`
        : `city=${encodeURIComponent(city ?? DEFAULT_CONTEXT.city)}`;
      const freshParam = isManual ? '&fresh=1' : '';
      const response = await fetch(`/api/aqi?${params}${freshParam}`, {
        signal: controller.signal,
      });

      if (
        reqSeq !== aqiSeqRef.current ||
        telemToken.locationEpoch !== telemetryOrderRef.current.locationEpoch
      ) {
        return;
      }

      if (response.ok) {
        const data = (await response.json()) as AirQualityData;
        if (
          reqSeq !== aqiSeqRef.current ||
          telemToken.locationEpoch !== telemetryOrderRef.current.locationEpoch
        ) {
          return;
        }
        if (commitTelemetryWrite(telemetryOrderRef.current, telemToken)) {
          setAirQuality(data);
          if (activeMode === 'gps') {
            setGpsLabel((prev) => prev || (!/^GPS\s*\(/i.test(data.city) ? data.city : prev));
          }
        }
      } else if (isManual) {
        setErrorNotice(
          response.status === 429
            ? 'Rate limit reached while syncing telemetry. Please wait briefly.'
            : 'Unable to refresh station feed at this moment. Showing latest recorded metrics.'
        );
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      if (
        isManual &&
        reqSeq === aqiSeqRef.current &&
        telemToken.locationEpoch === telemetryOrderRef.current.locationEpoch
      ) {
        setErrorNotice('Station synchronization failed. Showing latest loaded telemetry.');
      }
    } finally {
      if (reqSeq === aqiSeqRef.current) {
        setIsLoadingAQI(false);
      }
    }
  }, []);

  // Request live browser location on startup and initialize saved manual city cleanly
  useEffect(() => {
    let cancelled = false;
    const epoch = ++geoEpochRef.current;

    queueMicrotask(() => {
      if (cancelled || epoch !== geoEpochRef.current) return;
      const initial = readLocalContext();
      userContextRef.current = initial;
      setUserContext(initial);

      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        locationModeRef.current = 'city';
        setLocationMode('city');
        setErrorNotice('Geolocation is not supported in this browser. Showing saved city telemetry.');
        fetchPlanForState(initial, 'city', null, false, true);
        return;
      }

      setIsLocating(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled || epoch !== geoEpochRef.current) return;
          const coords: Coordinates = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          };
          const locEpoch = invalidatePendingForLocationChange();
          locationModeRef.current = 'gps';
          liveCoordsRef.current = coords;
          setLocationMode('gps');
          setLiveCoords(coords);
          setGpsLabel(null);
          setIsLocating(false);
          resolveBrowserLocationName(coords, locEpoch);
          fetchPlanForState(initial, 'gps', coords, true);
        },
        (geoError) => {
          if (cancelled || epoch !== geoEpochRef.current) return;
          setIsLocating(false);
          locationModeRef.current = 'city';
          setLocationMode('city');
          const denied = geoError.code === geoError.PERMISSION_DENIED;
          if (denied) {
            setErrorNotice(
              'Location permission was denied. Showing saved city telemetry; you can switch cities below.'
            );
          }
          fetchPlanForState(initial, 'city', null, false, denied);
        },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
      );
    });

    return () => {
      cancelled = true;
    };
  }, [fetchPlanForState, invalidatePendingForLocationChange, resolveBrowserLocationName]);

  // Automatic 5-minute background live telemetry refresh (never triggers paid Gemini plan automatically)
  useEffect(() => {
    if (!autoRefreshEnabled) return;
    const intervalId = window.setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        refreshAQI(false);
      }
    }, AUTO_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(intervalId);
  }, [autoRefreshEnabled, refreshAQI]);

  const selectCity = useCallback(
    (city: string) => {
      geoEpochRef.current += 1;
      invalidatePendingForLocationChange();
      setIsLocating(false);
      locationModeRef.current = 'city';
      liveCoordsRef.current = null;
      setLocationMode('city');
      setLiveCoords(null);
      setGpsLabel(null);

      const updated: UserContext = { ...userContextRef.current, city };
      userContextRef.current = updated;
      setUserContext(updated);
      persistLocalContext(updated);
      fetchPlanForState(updated, 'city', null, true);
    },
    [fetchPlanForState, invalidatePendingForLocationChange]
  );

  const detectLiveLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setErrorNotice('Geolocation is not supported in this browser. Choose a city below.');
      return;
    }

    const epoch = ++geoEpochRef.current;
    aqiSeqRef.current += 1;
    aqiAbortRef.current?.abort();
    setIsLocating(true);
    setErrorNotice(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (epoch !== geoEpochRef.current) return;
        const coords: Coordinates = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        const locEpoch = invalidatePendingForLocationChange();
        locationModeRef.current = 'gps';
        liveCoordsRef.current = coords;
        setLocationMode('gps');
        setLiveCoords(coords);
        setGpsLabel(null);
        setIsLocating(false);
        resolveBrowserLocationName(coords, locEpoch);
        fetchPlanForState(userContextRef.current, 'gps', coords, true);
      },
      (geoError) => {
        if (epoch !== geoEpochRef.current) return;
        setIsLocating(false);
        const msg =
          geoError.code === geoError.PERMISSION_DENIED
            ? 'Location permission was denied. Allow browser location access or select a city.'
            : 'Unable to determine your GPS coordinates right now. Please select a city or retry.';
        setErrorNotice(msg);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  }, [fetchPlanForState, invalidatePendingForLocationChange, resolveBrowserLocationName]);

  const updateUserContext = useCallback((updated: UserContext) => {
    userContextRef.current = updated;
    setUserContext(updated);
    persistLocalContext(updated);
  }, []);

  const regeneratePlan = useCallback(() => {
    fetchPlanForState(
      userContextRef.current,
      locationModeRef.current,
      liveCoordsRef.current,
      false
    );
  }, [fetchPlanForState]);

  const currentContextSignature = buildContextSignature(userContext, locationMode, liveCoords);
  const isPlanStale = isPlanSnapshotStale(planSnapshot, airQuality, currentContextSignature);
  const activeLocationLabel =
    locationMode === 'gps'
      ? gpsLabel || airQuality?.city || 'Live GPS Location'
      : userContext.city;

  const replaceRawGeoText = (text: string | undefined, aq: AirQualityData, resolvedName: string) => {
    if (!text) return text;
    let next = text.split(aq.requestedLocation.label).join(resolvedName);
    if (/^(GPS\s*\(|Near\s+)/i.test(aq.city)) {
      next = next.split(aq.city).join(resolvedName);
    }
    return next;
  };

  const displayAirQuality: AirQualityData | null =
    locationMode === 'gps' && airQuality?.isLiveLocation && gpsLabel
      ? {
          ...airQuality,
          city: gpsLabel,
          requestedLocation: {
            ...airQuality.requestedLocation,
            label: gpsLabel,
          },
          primaryHealthAction: replaceRawGeoText(airQuality.primaryHealthAction, airQuality, gpsLabel),
        }
      : airQuality;

  const displayPlan: RecommendationResponse | null =
    locationMode === 'gps' && plan && airQuality?.isLiveLocation && gpsLabel && plan.city === airQuality.city
      ? {
          ...plan,
          city: gpsLabel,
          summaryQuote: replaceRawGeoText(plan.summaryQuote, airQuality, gpsLabel) ?? plan.summaryQuote,
        }
      : plan;

  return {
    locationMode,
    liveCoords,
    activeLocationLabel,
    airQuality: displayAirQuality,
    userContext,
    plan: displayPlan,
    isPlanStale,
    isLoadingAQI,
    isLoadingPlan,
    isLocating,
    autoRefreshEnabled,
    errorNotice,
    setAutoRefreshEnabled,
    setErrorNotice,
    selectCity,
    detectLiveLocation,
    updateUserContext,
    regeneratePlan,
    refreshAQI,
  };
}
