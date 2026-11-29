import { describe, it, expect } from 'vitest';
import {
  advanceTelemetryLocation,
  beginTelemetryWrite,
  buildContextSignature,
  buildLocationRequestPayload,
  commitTelemetryWrite,
  createTelemetryOrderState,
  DEFAULT_CONTEXT,
  formatReverseGeocodeLabel,
  isPlanSnapshotStale,
  parseSavedContext,
} from '../hooks/useAirQualityDashboard';
import { AirQualityData } from '../types/aqi';

describe('Dashboard Controller Helpers & Edge Cases', () => {
  it('migrates legacy flat saved context safely and discards malformed values', () => {
    expect(parseSavedContext(null)).toEqual(DEFAULT_CONTEXT);
    expect(parseSavedContext('{corrupt-json')).toEqual(DEFAULT_CONTEXT);

    const legacyFlat = JSON.stringify({
      city: 'Kolkata',
      persona: 'parent_kids',
      commuteMode: 'walking',
      morningOutdoorTime: '06:30 - 07:30',
      commuteTime: '08:00 - 09:00',
      eveningOutdoorTime: '18:00 - 19:00',
      hasAirPurifier: true,
      indoorPlants: false,
      notes: 'Child walks past arterial junction',
    });
    const migrated = parseSavedContext(legacyFlat);
    expect(migrated.city).toBe('Kolkata');
    expect(migrated.persona).toBe('parent_kids');
    expect(migrated.routine.commuteMode).toBe('walking');
    expect(migrated.routine.commuteTime).toBe('08:00 - 09:00');
    expect(migrated.routine.eveningOutdoorTime).toBe('18:00 - 19:00');
    expect(migrated.routine.hasAirPurifier).toBe(true);
    expect(migrated.routine.indoorPlants).toBe(false);
    expect(migrated.notes).toBe('Child walks past arterial junction');

    const hostile = JSON.stringify({
      city: '<script>alert(1)</script>',
      persona: 'admin_override',
      routine: {
        commuteMode: 'helicopter',
        hasAirPurifier: 'yes-string',
      },
    });
    const sanitized = parseSavedContext(hostile);
    expect(sanitized.city).toBe(DEFAULT_CONTEXT.city);
    expect(sanitized.persona).toBe(DEFAULT_CONTEXT.persona);
    expect(sanitized.routine.commuteMode).toBe(DEFAULT_CONTEXT.routine.commuteMode);
    expect(sanitized.routine.hasAirPurifier).toBe(false);
  });

  it('sends strictly one active location mode in each request payload', () => {
    expect(buildLocationRequestPayload('city', 'Pune', { latitude: 12.9, longitude: 77.6 })).toEqual({
      city: 'Pune',
    });
    expect(buildLocationRequestPayload('gps', 'Pune', { latitude: 12.901234, longitude: 77.604321 })).toEqual({
      coordinates: { latitude: 12.9, longitude: 77.6 },
    });
  });

  it('detects stale plan snapshot when telemetry AQI, location, or any routine input such as commuteTime changes', () => {
    const aq = {
      aqi: 180,
      aqiBand: 'sensitive',
      observedAt: '2026-11-29T05:00:00.000Z',
      requestedLocation: { mode: 'city', label: 'Mumbai' },
    } as AirQualityData;

    const baseCtx = { ...DEFAULT_CONTEXT, city: 'Mumbai' };
    const sig = buildContextSignature(baseCtx, 'city', null);
    const snapshot = {
      locationKey: 'Mumbai',
      aqi: 180,
      aqiBand: 'sensitive' as const,
      observedAt: '2026-11-29T05:00:00.000Z',
      contextSignature: sig,
    };

    expect(isPlanSnapshotStale(snapshot, aq, sig)).toBe(false);
    expect(isPlanSnapshotStale(snapshot, { ...aq, aqi: 245, aqiBand: 'unhealthy' }, sig)).toBe(true);

    // Changing commuteTime must invalidate the plan context signature
    const updatedCommuteSig = buildContextSignature(
      { ...baseCtx, routine: { ...baseCtx.routine, commuteTime: '17:30 - 18:30' } },
      'city',
      null
    );
    expect(updatedCommuteSig).not.toBe(sig);
    expect(isPlanSnapshotStale(snapshot, aq, updatedCommuteSig)).toBe(true);

    const updatedNotesSig = buildContextSignature({ ...baseCtx, notes: 'Avoiding ring road' }, 'city', null);
    expect(isPlanSnapshotStale(snapshot, aq, updatedNotesSig)).toBe(true);
  });

  it('enforces shared telemetry write ordering per location and drops prior-location completions', () => {
    const order = createTelemetryOrderState();
    const slowPlanWrite = beginTelemetryWrite(order); // seq 1, epoch 0
    const fastSyncWrite = beginTelemetryWrite(order); // seq 2, epoch 0

    // Newer manual sync completes first with AQI 420
    expect(commitTelemetryWrite(order, fastSyncWrite)).toBe(true);
    // Delayed recommendation carrying AQI 160 must NOT overwrite newer displayed telemetry
    expect(commitTelemetryWrite(order, slowPlanWrite)).toBe(false);

    // Changing location invalidates any pending telemetry write from the previous epoch
    const nextInSameEpoch = beginTelemetryWrite(order); // seq 3, epoch 0
    advanceTelemetryLocation(order); // epoch 1
    expect(commitTelemetryWrite(order, nextInSameEpoch)).toBe(false);

    const newLocWrite = beginTelemetryWrite(order); // seq 1, epoch 1
    expect(commitTelemetryWrite(order, newLocWrite)).toBe(true);
  });

  it('formats deduplicated exact reverse-geocoded place names for GPS display', () => {
    expect(
      formatReverseGeocodeLabel({
        locality: 'Malviya Nagar',
        city: 'Jaipur',
        principalSubdivision: 'Rajasthan',
        countryName: 'India',
      })
    ).toBe('Malviya Nagar, Jaipur, Rajasthan');

    expect(
      formatReverseGeocodeLabel({
        locality: 'New Delhi',
        city: 'New Delhi',
        principalSubdivision: 'Delhi',
        countryName: 'India',
      })
    ).toBe('New Delhi, India');

    expect(
      formatReverseGeocodeLabel({
        locality: '',
        city: 'Bengaluru',
        principalSubdivision: 'Karnataka',
        countryName: 'India',
      })
    ).toBe('Bengaluru, Karnataka, India');

    expect(formatReverseGeocodeLabel({})).toBeNull();
    expect(formatReverseGeocodeLabel(null)).toBeNull();
  });
});
