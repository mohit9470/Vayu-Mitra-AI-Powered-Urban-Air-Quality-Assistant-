import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  DEFAULT_GEMINI_MODEL,
  generateActionPlan,
  generateDeterministicPlan,
} from '../lib/gemini-service';
import { AirQualityData, UserContext } from '../types/aqi';

describe('Conservative Advisory Engine & Hardened Gemini Adapter', () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalModel = process.env.GEMINI_MODEL;

  const mockDelhiSevereAQI: AirQualityData = {
    city: 'Delhi',
    stationName: 'Anand Vihar, Delhi DPCC',
    country: 'India',
    aqi: 388,
    category: 'Very Poor',
    aqiBand: 'very_unhealthy',
    aqiScale: 'indian_cpcb',
    aqiScaleLabel: 'CPCB Reference Baseline',
    observationType: 'station_observation',
    dominantPollutant: 'PM2.5',
    pollutants: {
      pm25: 236.4,
      pm10: 362.1,
      no2: 68.2,
      so2: 18.5,
      co: 2.8,
    },
    measurementMetadata: {
      aqiAveragingPeriod: '24-hour station',
      pollutantAveragingPeriod: '24-hour station',
      supportsWho24hComparison: true,
      pollutantUnits: { pm25: 'µg/m³', pm10: 'µg/m³', no2: 'µg/m³', so2: 'µg/m³', co: 'mg/m³', o3: 'µg/m³' },
      caveats: [],
    },
    attributions: [{ name: 'CPCB / DPCC' }],
    observedAt: new Date().toISOString(),
    fetchedAt: new Date().toISOString(),
    timestamp: new Date().toISOString(),
    source: 'CPCB / DPCC Real-Time Feed',
    requestedLocation: { mode: 'city', label: 'Delhi' },
    hourlyForecast: [],
    forecastStatus: { kind: 'unavailable', label: 'Unavailable' },
  };

  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalKey !== undefined) process.env.GEMINI_API_KEY = originalKey;
    else delete process.env.GEMINI_API_KEY;
    if (originalModel !== undefined) process.env.GEMINI_MODEL = originalModel;
    else delete process.env.GEMINI_MODEL;
  });

  it('produces conservative rules without fabricated percentages or medication directives when offline', () => {
    const context: UserContext = {
      city: 'Delhi',
      persona: 'senior_sensitive',
      routine: { hasAirPurifier: true, indoorPlants: true },
    };

    const plan = generateDeterministicPlan(mockDelhiSevereAQI, context);
    expect(plan.liveAQI).toBe(388);
    expect(plan.overallExposureReduction).toBeNull();
    expect(plan.outdoorSchedulePlan[0].exposureReductionPercent).toBeNull();
    expect(plan.guidanceMetadata.sourceModel).toBe('deterministic');
    expect(JSON.stringify(plan)).not.toMatch(/pre-treat/i);
    expect(JSON.stringify(plan)).not.toMatch(/3\.2 kg/);
  });

  it('marks unavailable telemetry plans safely and skips Gemini requests', async () => {
    process.env.GEMINI_API_KEY = 'secret-gemini-key';
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const unavailableData: AirQualityData = {
      ...mockDelhiSevereAQI,
      city: 'Jaipur',
      aqi: null,
      category: 'Unavailable',
      aqiBand: 'unavailable',
      aqiScale: 'unavailable',
      aqiScaleLabel: 'Unavailable',
      observationType: 'unavailable',
      observedAt: null,
      timestamp: null,
      requestedLocation: { mode: 'city', label: 'Jaipur' },
    };

    const plan = await generateActionPlan(unavailableData, {
      city: 'Jaipur',
      persona: 'daily_commuter',
      routine: { hasAirPurifier: false, indoorPlants: true },
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(plan.guidanceMetadata.isUnavailable).toBe(true);
    expect(plan.guidanceMetadata.confidence).toBe('unavailable');
    expect(plan.liveAQI).toBeNull();
  });

  it('skips lower past forecast slots, avoids elevated/stale windows, and preserves midnight rollover dates', () => {
    // 2026-11-29T10:00:00.000Z == 3:30 PM IST
    const nowMs = Date.parse('2026-11-29T10:00:00.000Z');
    const modeledForecastData: AirQualityData = {
      ...mockDelhiSevereAQI,
      city: 'Bengaluru',
      aqi: 135,
      category: 'Moderate',
      aqiBand: 'sensitive',
      aqiScale: 'pm_modeled_cpcb_breakpoints',
      aqiScaleLabel: 'Modeled PM-Only Est. (CPCB Breakpoints)',
      observationType: 'modeled_estimate',
      observedAt: '2026-11-29T10:00:00.000Z',
      fetchedAt: '2026-11-29T10:00:00.000Z',
      timestamp: '2026-11-29T10:00:00.000Z',
      forecastStatus: { kind: 'provider_modeled', label: 'Modeled Hourly PM Forecast (Open-Meteo)' },
      hourlyForecast: [
        {
          hour: '05:00',
          displayTime: '5:00 AM',
          isoTime: '2026-11-28T23:30:00.000Z', // Past lower slot on same IST day
          aqi: 20,
          aqiScale: 'pm_modeled_cpcb_breakpoints',
          pm25: 10,
          category: 'Good',
          notes: 'Past slot',
        },
        {
          hour: '17:30',
          displayTime: '5:30 PM',
          isoTime: '2026-11-29T12:00:00.000Z',
          aqi: 145,
          aqiScale: 'pm_modeled_cpcb_breakpoints',
          pm25: 72,
          category: 'Moderate',
          notes: 'Sensitive future slot',
        },
        {
          hour: '03:00',
          displayTime: '3:00 AM', // Deliberately ambiguous label re-formatted cleanly by engine
          isoTime: '2026-11-29T21:30:00.000Z', // 3:00 AM IST on 30 Nov
          aqi: 45,
          aqiScale: 'pm_modeled_cpcb_breakpoints',
          pm25: 25,
          category: 'Good',
          notes: 'Clean post-midnight window',
        },
      ],
    };

    const midnightPlan = generateDeterministicPlan(
      modeledForecastData,
      {
        city: 'Bengaluru',
        persona: 'fitness_enthusiast',
        routine: { hasAirPurifier: false, indoorPlants: true },
      },
      { nowMs }
    );
    const serialized = JSON.stringify(midnightPlan.outdoorSchedulePlan);
    expect(serialized).not.toContain('5:00 AM');
    expect(serialized).toContain('30 Nov, 3:00 AM');

    // No usable supportive future slot (only elevated/null future slots) -> general precautions, no time slot recommended
    const noSupportiveFuturePlan = generateDeterministicPlan(
      {
        ...modeledForecastData,
        hourlyForecast: [
          {
            hour: '05:00',
            displayTime: '5:00 AM',
            isoTime: '2026-11-28T23:30:00.000Z',
            aqi: 18,
            aqiScale: 'pm_modeled_cpcb_breakpoints',
            pm25: 9,
            category: 'Good',
            notes: 'Past low slot',
          },
          {
            hour: '17:30',
            displayTime: '5:30 PM',
            isoTime: '2026-11-29T12:00:00.000Z',
            aqi: null,
            aqiScale: 'pm_modeled_cpcb_breakpoints',
            pm25: null,
            category: 'Unavailable',
            notes: 'Missing data',
          },
          {
            hour: '19:30',
            displayTime: '7:30 PM',
            isoTime: '2026-11-29T14:00:00.000Z',
            aqi: 260,
            aqiScale: 'pm_modeled_cpcb_breakpoints',
            pm25: 108,
            category: 'Poor',
            notes: 'Elevated slot does not support outdoor workout',
          },
        ],
      },
      {
        city: 'Bengaluru',
        persona: 'fitness_enthusiast',
        routine: { hasAirPurifier: false, indoorPlants: true },
      },
      { nowMs }
    );
    expect(JSON.stringify(noSupportiveFuturePlan.outdoorSchedulePlan)).not.toContain('7:30 PM');
    expect(JSON.stringify(noSupportiveFuturePlan.outdoorSchedulePlan)).not.toContain('5:00 AM');
  });

  it('keeps user-visible copy server-owned and only accepts server-approved baseline IDs with finishReason STOP', async () => {
    process.env.GEMINI_API_KEY = 'secret-gemini-key';
    const userCtx: UserContext = {
      city: 'Delhi',
      persona: 'daily_commuter',
      routine: { hasAirPurifier: false, indoorPlants: true },
    };
    const baseline = generateDeterministicPlan(mockDelhiSevereAQI, userCtx);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      outdoorOrder: ['out-2', 'out-1'],
                      indoorOrder: ['in-3', 'in-1', 'in-2'],
                      commuteOrder: ['com-2', 'com-1'],
                      checklistIds: ['chk-4', 'chk-1', 'chk-2'],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )
    );

    const plan = await generateActionPlan(mockDelhiSevereAQI, userCtx);

    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toContain(DEFAULT_GEMINI_MODEL);
    expect(String(url)).not.toContain('secret-gemini-key');
    expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('secret-gemini-key');
    const reqJson = JSON.parse(String(init?.body));
    expect(reqJson.generationConfig.responseJsonSchema).toBeDefined();
    expect(reqJson.generationConfig.maxOutputTokens).toBeLessThanOrEqual(500);

    expect(plan.guidanceMetadata.sourceModel).toBe('gemini');
    expect(plan.overallExposureReduction).toBeNull();
    expect(plan.liveAQI).toBe(388);
    expect(plan.outdoorSchedulePlan.map((i) => i.id)).toEqual(['out-2', 'out-1']);
    expect(plan.outdoorSchedulePlan[0].title).toBe(baseline.outdoorSchedulePlan[1].title);
    expect(plan.indoorAirHacks[0].id).toBe('in-3');
    expect(plan.commuteAlternatives[0].id).toBe('com-2');
    expect(plan.actionChecklist.map((c) => c.id)).toEqual(['chk-4', 'chk-1', 'chk-2']);
    expect(plan.summaryQuote).toBe(baseline.summaryQuote);
  });

  it('falls back to deterministic baseline when finishReason is missing, blocked, or returned IDs are invalid', async () => {
    process.env.GEMINI_API_KEY = 'secret-gemini-key';

    // 1. Blocked by finishReason
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ candidates: [{ finishReason: 'SAFETY' }] }), { status: 200 })
    );
    const blockedPlan = await generateActionPlan(mockDelhiSevereAQI, {
      city: 'Delhi',
      persona: 'parent_kids',
      routine: { hasAirPurifier: true, indoorPlants: false },
    });
    expect(blockedPlan.guidanceMetadata.sourceModel).toBe('deterministic');

    // 2. Missing finishReason (undefined) must NOT be accepted
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      outdoorOrder: ['out-1', 'out-2'],
                      indoorOrder: ['in-1', 'in-2', 'in-3'],
                      commuteOrder: ['com-1', 'com-2'],
                      checklistIds: ['chk-1', 'chk-2', 'chk-3'],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )
    );
    const missingFinishPlan = await generateActionPlan(mockDelhiSevereAQI, {
      city: 'Delhi',
      persona: 'daily_commuter',
      routine: { hasAirPurifier: false, indoorPlants: true },
    });
    expect(missingFinishPlan.guidanceMetadata.sourceModel).toBe('deterministic');

    // 3. Returned IDs not belonging to the baseline must be rejected
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      outdoorOrder: ['out-unapproved', 'out-1'],
                      indoorOrder: ['in-1', 'in-2', 'in-3'],
                      commuteOrder: ['com-1', 'com-2'],
                      checklistIds: ['chk-1', 'chk-2', 'chk-3'],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )
    );
    const unapprovedIdPlan = await generateActionPlan(mockDelhiSevereAQI, {
      city: 'Delhi',
      persona: 'senior_sensitive',
      routine: { hasAirPurifier: false, indoorPlants: true },
    });
    expect(unapprovedIdPlan.guidanceMetadata.sourceModel).toBe('deterministic');
  });
});
