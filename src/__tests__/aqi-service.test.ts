import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  getAirQuality,
  clearAQICache,
  parseWAQITimestamp,
  calculateIndianAQI,
} from '../lib/aqi-service';
import {
  getCPCBCategory,
  minimizeCoordinate,
  getBandForReading,
  getCategoryForScale,
  getWhoComparison,
} from '../lib/constants';

describe('AQI Service, Provenance, Scales & Caching', () => {
  const originalEnv = process.env.WAQI_API_TOKEN;

  beforeEach(() => {
    clearAQICache();
    delete process.env.WAQI_API_TOKEN;
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (originalEnv !== undefined) {
      process.env.WAQI_API_TOKEN = originalEnv;
    } else {
      delete process.env.WAQI_API_TOKEN;
    }
  });

  it('distinguishes CPCB and US EPA AQI categories and normalized risk bands', () => {
    expect(getCPCBCategory(35)).toBe('Good');
    expect(getCPCBCategory(85)).toBe('Satisfactory');
    expect(getCategoryForScale(160, 'indian_cpcb')).toBe('Moderate');
    expect(getCategoryForScale(160, 'us_epa')).toBe('Unhealthy');
    expect(getBandForReading(160, 'us_epa')).toBe('unhealthy');
    expect(getBandForReading(160, 'indian_cpcb')).toBe('sensitive');
    expect(getCategoryForScale(null, 'unavailable')).toBe('Unavailable');
  });

  it('computes PM sub-index CPCB estimate correctly', () => {
    expect(calculateIndianAQI(0, 0)).toEqual({ aqi: 0, dominantPollutant: 'PM2.5' });
    expect(calculateIndianAQI(null, null)).toBeNull();
    const pm10Dominant = calculateIndianAQI(20, 250);
    expect(pm10Dominant?.dominantPollutant).toBe('PM10');
    expect(pm10Dominant?.aqi).toBe(200);
  });

  it('keeps missing or invalid timestamps strictly null instead of fabricating fetch time', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T06:00:00.000Z'));

    expect(parseWAQITimestamp('2026-11-27 22:00:00', '+05:30')).toBe('2026-11-27T16:30:00.000Z');
    expect(parseWAQITimestamp(undefined, '+05:30')).toBeNull();
    expect(parseWAQITimestamp('not-a-date', '+05:30')).toBeNull();
  });

  it('separates WAQI iaqi sub-indices from physical concentrations, keeps EPA scale & attributions, and does not cache WAQI responses', async () => {
    process.env.WAQI_API_TOKEN = 'test-token';
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T08:00:00.000Z'));

    const waqiPayload = () =>
      new Response(
        JSON.stringify({
          status: 'ok',
          data: {
            aqi: 162,
            dominentpol: 'pm25',
            city: { name: 'US Embassy, New Delhi' },
            attributions: [
              { name: 'Delhi Pollution Control Committee', url: 'https://dpcc.delhigovt.nic.in/' },
              { name: 'World Air Quality Index Project', url: 'https://waqi.info/' },
            ],
            iaqi: { pm25: { v: 162 }, no2: { v: 41 } },
            forecast: {
              daily: {
                pm25: [{ day: '2026-11-29', avg: 155, min: 110, max: 190 }],
              },
            },
          },
        }),
        { status: 200 }
      );

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(waqiPayload())
      .mockResolvedValueOnce(waqiPayload());

    const data = await getAirQuality('Delhi');
    expect(data.observationType).toBe('station_observation');
    expect(data.aqiScale).toBe('us_epa');
    expect(data.category).toBe('Unhealthy');
    expect(data.aqiBand).toBe('unhealthy');
    expect(data.pollutants.pm25).toBeNull();
    expect(data.pollutants.no2).toBeNull();
    expect(data.pollutantSubIndices?.pm25).toBe(162);
    expect(data.pollutantSubIndices?.no2).toBe(41);
    expect(data.measurementMetadata.supportsWho24hComparison).toBe(false);
    expect(data.attributions.length).toBe(2);
    expect(data.observedAt).toBeNull();
    expect(data.timestamp).toBeNull();
    expect(data.fetchedAt).toBe('2026-11-29T08:00:00.000Z');
    expect(data.hourlyForecast).toEqual([]);
    expect(data.forecastStatus.kind).toBe('provider_daily');

    // Second WAQI request must hit upstream again rather than redistributing archived cache
    await getAirQuality('Delhi');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('requests rolling forward Open-Meteo hours without us_aqi, filters past/missing slots, and rechecks clock across midnight cache hits', async () => {
    vi.useFakeTimers();
    // 2026-11-29T10:00:00.000Z == 3:30 PM IST
    vi.setSystemTime(new Date('2026-11-29T10:00:00.000Z'));

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          current: {
            time: '2026-11-29T10:00',
            pm2_5: 75,
            pm10: 140,
            carbon_monoxide: 1500,
            nitrogen_dioxide: 32,
            sulphur_dioxide: 10,
            ozone: 45,
          },
          hourly: {
            time: [
              '2026-11-29T00:00', // 5:30 AM IST (past, lower value must be skipped)
              '2026-11-29T10:00', // 3:30 PM IST (current)
              '2026-11-29T12:00', // missing data -> rendered as gap
              '2026-11-29T21:30', // 3:00 AM IST on 30 Nov (midnight rollover)
            ],
            pm2_5: [12, 75, null, 20],
            pm10: [20, 140, null, 35],
          },
        }),
        { status: 200 }
      )
    );

    const data = await getAirQuality({ lat: 26.912488, lon: 75.787399 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchSpy.mock.calls[0][0]);
    expect(calledUrl).toContain('latitude=26.91');
    expect(calledUrl).toContain('longitude=75.79');
    expect(calledUrl).toContain('forecast_hours=24');
    expect(calledUrl).not.toContain('forecast_days');
    expect(calledUrl).not.toContain('us_aqi');
    expect(calledUrl).not.toContain('bigdatacloud');

    expect(data.observationType).toBe('modeled_estimate');
    expect(data.aqiScale).toBe('pm_modeled_cpcb_breakpoints');
    expect(data.measurementMetadata.supportsWho24hComparison).toBe(false);
    expect(data.pollutants.co).toBe(1.5);
    expect(data.forecastStatus.kind).toBe('provider_modeled');

    // Past 00:00Z slot is filtered out; missing slot preserved with aqi=null; midnight rollover labeled with 30 Nov
    expect(data.hourlyForecast.map((s) => s.isoTime)).toEqual([
      '2026-11-29T10:00:00.000Z',
      '2026-11-29T12:00:00.000Z',
      '2026-11-29T21:30:00.000Z',
    ]);
    expect(data.hourlyForecast[1].aqi).toBeNull();
    expect(data.hourlyForecast[1].category).toBe('Unavailable');
    expect(data.hourlyForecast[2].displayTime).toContain('30 Nov');

    // Advance 12 minutes while cached response is still valid; only strictly future slots (>= 10:12Z) survive
    vi.setSystemTime(new Date('2026-11-29T10:12:00.000Z'));
    const cachedFollowUp = await getAirQuality({ lat: 26.912488, lon: 75.787399 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(cachedFollowUp.hourlyForecast.map((s) => s.isoTime)).toEqual([
      '2026-11-29T12:00:00.000Z',
      '2026-11-29T21:30:00.000Z',
    ]);
  });

  it('coalesces concurrent identical lookups per normalized location and respects failure cooldown', async () => {
    vi.useFakeTimers();
    let resolveFetch!: (value: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );

    const p1 = getAirQuality({ lat: 19.0661, lon: 72.8689 });
    const p2 = getAirQuality({ lat: 19.0749, lon: 72.8712, forceRefresh: true }); // Rounds to identical 19.07, 72.87
    expect(minimizeCoordinate(19.0661)).toBe(19.07);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    resolveFetch(
      new Response(
        JSON.stringify({ current: { time: '2026-11-29T07:00', pm2_5: 45, pm10: 90 } }),
        { status: 200 }
      )
    );
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.fetchedAt).toBe(r2.fetchedAt);

    // Failure cooldown test
    clearAQICache();
    const failSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('down'));
    failSpy.mockClear();
    await getAirQuality('Bengaluru');
    await getAirQuality('Bengaluru');
    expect(failSpy).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(61_000);
    await getAirQuality('Bengaluru');
    expect(failSpy).toHaveBeenCalledTimes(2);
  });

  it('uses fallback when the provider reports impossible PM concentrations', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({
      current: { time: '2026-11-29T07:00', pm2_5: -4, pm10: -2 },
    }));
    const reading = await getAirQuality({ lat: 26.91, lon: 75.79 });
    expect(reading.observationType).toBe('unavailable');
    expect(reading.aqi).toBeNull();
  });

  it('omits synthetic Delhi distance for unmatched cities, keeps exact/alias lookup only, and preserves real GPS reference distance', async () => {
    const cityRes = await getAirQuality('Chennai');
    expect(cityRes.observationType).toBe('unavailable');
    expect(cityRes.aqi).toBeNull();
    expect(cityRes.category).toBe('Unavailable');
    expect(cityRes.city).toBe('Chennai');
    expect(cityRes.requestedLocation.label).toBe('Chennai');
    expect(cityRes.referenceLocation).toBeUndefined();

    // Substring matching must NOT match unrelated city names like Delhi
    const substringRes = await getAirQuality('New Delhi Bypass Rural');
    expect(substringRes.observationType).toBe('unavailable');
    expect(substringRes.referenceLocation).toBeUndefined();

    // Explicit canonical alias matches calibrated offline station reference
    const aliasRes = await getAirQuality('Bangalore');
    expect(aliasRes.observationType).toBe('reference_baseline');
    expect(aliasRes.city).toBe('Bengaluru');

    const distantGps = await getAirQuality({ lat: 26.91, lon: 75.79 });
    expect(distantGps.observationType).toBe('unavailable');
    expect(distantGps.aqi).toBeNull();
    expect(distantGps.requestedLocation.label).toContain('26.91');
    expect(distantGps.referenceLocation?.city).toBeDefined();
    expect((distantGps.referenceLocation?.distanceKm ?? 0)).toBeGreaterThan(100);
  });

  it('gates WHO pollutant comparisons by matching units and averaging period (rejecting 8h CO and unknown periods)', async () => {
    const mumbai = await getAirQuality('Mumbai');
    expect(mumbai.observationType).toBe('reference_baseline');
    expect(mumbai.aqiScale).toBe('indian_cpcb');
    expect(mumbai.observedAt).toBeNull();
    expect(mumbai.isFallback).toBe(true);

    // 24h PM2.5 in µg/m³ compares validly against 15 µg/m³ 24h WHO limit
    const pm25Who = getWhoComparison('pm25', mumbai.pollutants.pm25, mumbai.measurementMetadata);
    expect(pm25Who).not.toBeNull();
    expect(pm25Who!.ratio).toBeCloseTo(64.2 / 15, 2);

    // 8h CO in offline baseline must NOT compare against WHO 24h CO limit (4 mg/m³)
    const coWho = getWhoComparison('co', mumbai.pollutants.co, mumbai.measurementMetadata);
    expect(coWho).toBeNull();

    // Unknown or missing period omits WHO ratios cleanly
    const unknownPeriodWho = getWhoComparison('pm25', mumbai.pollutants.pm25, {
      ...mumbai.measurementMetadata,
      pollutantAveragingPeriods: { pm25: 'unknown', co: 'unknown' },
    });
    expect(unknownPeriodWho).toBeNull();

    // Wrong physical unit (e.g. ppm vs mg/m³) omits WHO ratio
    const wrongUnitWho = getWhoComparison('pm25', mumbai.pollutants.pm25, {
      ...mumbai.measurementMetadata,
      pollutantUnits: { ...mumbai.measurementMetadata.pollutantUnits, pm25: 'ppm' },
    });
    expect(wrongUnitWho).toBeNull();
  });
});
