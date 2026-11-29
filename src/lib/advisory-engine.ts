import {
  AirQualityData,
  AQIBand,
  HourlyForecast,
  RecommendationItem,
  RecommendationResponse,
  UserContext,
} from '@/types/aqi';
import { formatISTForecastDisplay, getBandForReading } from './constants';

const STALE_OBSERVATION_MS = 6 * 60 * 60 * 1000;

export const HEALTH_DISCLAIMER =
  'General environmental health guidance informed by WHO and CPCB/US EPA AQI advisories. Not medical advice; consult a qualified clinician for individual respiratory or cardiac care and follow your prescribed treatment plan.';

export function isObservationStale(
  observedAt: string | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!observedAt) return true;
  const parsed = Date.parse(observedAt);
  if (!Number.isFinite(parsed)) return true;
  return nowMs - parsed > STALE_OBSERVATION_MS;
}

function isElevatedBand(band: AQIBand): boolean {
  return band === 'unhealthy' || band === 'very_unhealthy' || band === 'hazardous';
}

function isSensitiveOrHigherBand(band: AQIBand): boolean {
  return band === 'sensitive' || isElevatedBand(band);
}

function isSupportiveOutdoorBand(band: AQIBand): boolean {
  return band === 'good' || band === 'moderate';
}

function findLowestForecastWindow(
  airQuality: AirQualityData,
  isStale: boolean,
  nowMs: number
): string | null {
  if (
    isStale ||
    airQuality.observationType === 'unavailable' ||
    airQuality.observationType === 'reference_baseline' ||
    airQuality.forecastStatus.kind !== 'provider_modeled'
  ) {
    return null;
  }

  let best: { slot: HourlyForecast; tsMs: number } | null = null;
  for (const slot of airQuality.hourlyForecast) {
    if (!slot.isoTime || slot.aqi === null || !Number.isFinite(slot.aqi) || slot.category === 'Unavailable') {
      continue;
    }
    const tsMs = Date.parse(slot.isoTime);
    if (!Number.isFinite(tsMs) || tsMs < nowMs) {
      continue;
    }
    const slotBand = getBandForReading(slot.aqi, slot.aqiScale ?? airQuality.aqiScale);
    if (!isSupportiveOutdoorBand(slotBand)) {
      continue;
    }
    if (
      !best ||
      slot.aqi < (best.slot.aqi ?? Number.POSITIVE_INFINITY) ||
      (slot.aqi === best.slot.aqi && tsMs < best.tsMs)
    ) {
      best = { slot, tsMs };
    }
  }

  if (!best?.slot.isoTime) return null;
  return formatISTForecastDisplay(best.slot.isoTime, nowMs).displayTime;
}

/**
 * Conservative, provenance-aware headline guidance derived from scale, observation kind, and freshness.
 */
export function getPrimaryHealthAction(
  airQuality: Pick<
    AirQualityData,
    'city' | 'aqi' | 'aqiBand' | 'observationType' | 'observedAt' | 'aqiScaleLabel'
  >,
  nowMs = Date.now()
): string {
  const { city, aqiBand, observationType, observedAt } = airQuality;

  if (observationType === 'unavailable' || aqiBand === 'unavailable') {
    return `Live air quality data is unavailable for ${city}. Check local monitoring reports before prolonged outdoor exertion and take standard precautions if you are air-quality sensitive.`;
  }

  const provenancePrefix =
    observationType === 'reference_baseline'
      ? `Offline reference snapshot for ${city} (live station feed unavailable). `
      : observationType === 'modeled_estimate'
      ? `Modeled PM-only estimate for ${city} (not a full multi-pollutant station AQI). `
      : isObservationStale(observedAt, nowMs)
      ? `Earlier station reading for ${city} (observation timestamp may be stale). `
      : '';

  if (aqiBand === 'very_unhealthy' || aqiBand === 'hazardous') {
    return `${provenancePrefix}Avoid strenuous outdoor exertion, keep indoor air filtered or windows closed when smoky outside, and consider a well-fitting N95/FFP2 respirator for necessary outdoor travel.`;
  }
  if (aqiBand === 'unhealthy') {
    return `${provenancePrefix}Reduce prolonged or heavy outdoor exertion; sensitive individuals should move vigorous activities indoors and limit time near heavy traffic.`;
  }
  if (aqiBand === 'sensitive') {
    return `${provenancePrefix}Sensitive groups (children, older adults, and people with asthma or heart disease) should limit prolonged outdoor exertion and watch for symptoms.`;
  }
  if (aqiBand === 'moderate') {
    return `${provenancePrefix}Air quality is acceptable for most people; unusually sensitive individuals should monitor symptoms during extended outdoor exertion.`;
  }
  return `${provenancePrefix}Air quality is in the low-risk band for routine outdoor activities and natural indoor ventilation when outdoor smoke/dust is absent.`;
}

function buildPersonaTitle(persona: UserContext['persona']): string {
  const titles: Record<UserContext['persona'], string> = {
    parent_kids: 'Child & Household Air Protection Plan',
    senior_sensitive: 'Sensitive Adult & Respiratory Protection Plan',
    daily_commuter: 'Commute & Daily Exposure Reduction Plan',
    fitness_enthusiast: 'Outdoor Training & Pacing Advisory Plan',
  };
  return titles[persona] || 'Daily Air Quality Protection Plan';
}

function buildOutdoorPlan(
  airQuality: AirQualityData,
  userContext: UserContext,
  isUnavailable: boolean,
  isStale: boolean,
  nowMs: number
): RecommendationItem[] {
  const band = airQuality.aqiBand;
  const elevated = isElevatedBand(band);
  const sensitivePlus = isSensitiveOrHigherBand(band);
  const lowestForecastTime = findLowestForecastWindow(airQuality, isStale, nowMs);
  const routineSlot = userContext.routine.morningOutdoorTime || 'Check local readings first';

  if (isUnavailable) {
    return [
      {
        id: 'out-1',
        title: 'Confirm Local Air Quality Before Prolonged Outdoor Activity',
        description: `Because live readings could not be verified for ${airQuality.city}, avoid relying on unverified assumptions before intense outdoor activity, especially along busy roads or where visible haze is present.`,
        category: 'outdoor_schedule',
        impactJustification:
          'Aligning exertion with verified local conditions helps avoid unintended exposure during unmonitored pollution spikes.',
        exposureReductionPercent: null,
        timeframe: routineSlot,
        difficulty: 'Easy',
      },
      {
        id: 'out-2',
        title: 'Choose Routes Away From Idling Vehicle Exhaust',
        description:
          'When outdoors without live station coverage, prefer side streets or park paths away from stop-and-go intersections.',
        category: 'outdoor_schedule',
        impactJustification:
          'Vehicle emissions disperse rapidly with distance from active traffic lanes.',
        exposureReductionPercent: null,
        timeframe: userContext.routine.commuteTime || 'Daily travel',
        difficulty: 'Easy',
      },
    ];
  }

  const timingSuggestion = lowestForecastTime
    ? `Modeled hourly forecast shows a lower particulate window around ${lowestForecastTime}; verify outdoor air feels clear before heading out.`
    : isStale
    ? 'Observation or forecast currency could not be verified; follow general precautions and check a fresh local station update.'
    : 'No upcoming lower-risk modeled outdoor window is forecast; follow general exposure precautions.';

  if (userContext.persona === 'parent_kids') {
    return [
      {
        id: 'out-1',
        title: elevated
          ? 'Shift Vigorous Outdoor Play Indoors'
          : sensitivePlus
          ? 'Keep Outdoor Play Shorter and Lower Intensity'
          : 'Schedule Outdoor Play While Watching Local Conditions',
        description: elevated
          ? `Current ${airQuality.aqiScaleLabel} conditions indicate elevated particulate risk. Favor indoor play and postpone strenuous outdoor sports. ${lowestForecastTime ? timingSuggestion : ''}`.trim()
          : `Monitor children for coughing or shortness of breath during outdoor activity. ${timingSuggestion}`,
        category: 'outdoor_schedule',
        impactJustification:
          'Children breathe more air relative to body weight; lowering exertion intensity during polluted periods reduces total inhaled particle load.',
        exposureReductionPercent: null,
        timeframe: elevated ? 'While AQI stays elevated' : lowestForecastTime ?? routineSlot,
        difficulty: 'Easy',
      },
      {
        id: 'out-2',
        title: 'Limit Roadside Waiting During School Pickups',
        description:
          'Wait inside sheltered corridors or away from idling vehicle queues during school drop-off and pickup.',
        category: 'outdoor_schedule',
        impactJustification:
          'Tailpipe exhaust concentrations are highest immediately adjacent to idling traffic lanes.',
        exposureReductionPercent: null,
        timeframe: userContext.routine.commuteTime || 'School transit',
        difficulty: 'Easy',
      },
    ];
  }

  if (userContext.persona === 'senior_sensitive') {
    return [
      {
        id: 'out-1',
        title: elevated
          ? 'Replace Outdoor Walks With Light Indoor Activity'
          : 'Favor Calm Indoor Movement When Symptoms Flare',
        description: `${elevated ? 'High pollution levels increase airway and cardiovascular strain.' : 'Adjust activity intensity based on how you feel.'} ${timingSuggestion}`,
        category: 'outdoor_schedule',
        impactJustification:
          'Reducing vigorous outdoor breathing during elevated AQI lowers irritation on sensitive airways and cardiovascular workload.',
        exposureReductionPercent: null,
        timeframe: elevated ? 'Indoor / flexible' : lowestForecastTime ?? 'Indoor / flexible',
        difficulty: 'Moderate',
      },
      {
        id: 'out-2',
        title: 'Keep Reliever Devices Ready & Follow Clinician Guidance',
        description:
          'Carry prescribed rescue medications if advised by your physician and seek medical care promptly if wheezing, chest tightness, or breathlessness persists.',
        category: 'outdoor_schedule',
        impactJustification:
          'Preparedness with your prescribed medical plan helps manage unexpected environmental triggers safely without altering dosage independently.',
        exposureReductionPercent: null,
        timeframe: 'Always when away from home',
        difficulty: 'Easy',
      },
    ];
  }

  if (userContext.persona === 'fitness_enthusiast') {
    return [
      {
        id: 'out-1',
        title: elevated
          ? 'Move High-Intensity Workouts Indoors'
          : sensitivePlus
          ? 'Lower Workout Intensity or Shorten Outdoor Duration'
          : 'Maintain Normal Training With Route Awareness',
        description: `Vigorous aerobic exercise increases minute ventilation and deepens particle deposition. ${timingSuggestion}`,
        category: 'outdoor_schedule',
        impactJustification:
          'Substituting lower-intensity movement or indoor sessions cuts total inhaled particulate mass during elevated AQI episodes.',
        exposureReductionPercent: null,
        timeframe: elevated ? 'Indoor workout' : lowestForecastTime ?? routineSlot,
        difficulty: 'Moderate',
      },
      {
        id: 'out-2',
        title: 'Train Away From Arterial Traffic Corridors',
        description:
          'Choose green parks or residential tracks set back from heavy diesel and congestion corridors.',
        category: 'outdoor_schedule',
        impactJustification:
          'Increasing distance from combustion corridors reduces acute exposure to ultrafine exhaust and nitrogen dioxide.',
        exposureReductionPercent: null,
        timeframe: userContext.routine.eveningOutdoorTime || routineSlot,
        difficulty: 'Easy',
      },
    ];
  }

  return [
    {
      id: 'out-1',
      title: 'Step Back From Congested Intersections During Transit',
      description: `Stand back from curb lanes while waiting for transit and avoid idling traffic clusters where localized exhaust accumulates. ${timingSuggestion}`,
      category: 'outdoor_schedule',
      impactJustification:
        'Moving even a few meters away from tailpipe plumes reduces acute inhalation of road-level exhaust.',
      exposureReductionPercent: null,
      timeframe: userContext.routine.commuteTime || lowestForecastTime || routineSlot,
      difficulty: 'Easy',
    },
    {
      id: 'out-2',
      title: 'Use Sheltered or Off-Arterial Walking Links',
      description:
        'Prefer pedestrian subways, indoor concourses, or quieter parallel streets over open multi-lane junctions when walking.',
      category: 'outdoor_schedule',
      impactJustification:
        'Bypassing high-idling road edges reduces direct exposure to roadside dust and combustion particulates.',
      exposureReductionPercent: null,
      timeframe: userContext.routine.commuteTime || 'During commute',
      difficulty: 'Easy',
    },
  ];
}

function buildIndoorHacks(
  airQuality: AirQualityData,
  userContext: UserContext,
  isUnavailable: boolean
): RecommendationItem[] {
  const highOutdoorPollution = !isUnavailable && isSensitiveOrHigherBand(airQuality.aqiBand);

  return [
    {
      id: 'in-1',
      title: highOutdoorPollution
        ? 'Keep Windows Closed When Outdoor Air Is Polluted'
        : 'Ventilate Selectively When Outdoor Air Is Clear',
      description: highOutdoorPollution
        ? 'Keep exterior windows and gaps closed during smoky or high-AQI periods; use kitchen and bath exhaust fans sparingly and avoid indoor smoke sources such as incense or candles.'
        : 'Open cross-ventilating windows when outdoor air looks clear and traffic is light, while keeping indoor combustion sources minimal.',
      category: 'indoor_hacks',
      impactJustification:
        'Controlling outdoor air infiltration while eliminating indoor combustion sources lowers indoor particulate buildup.',
      exposureReductionPercent: null,
      timeframe: highOutdoorPollution ? 'While outdoor AQI stays elevated' : 'Low-traffic hours',
      difficulty: 'Easy',
    },
    {
      id: 'in-2',
      title: 'Use Damp Wiping and Mopping Instead of Dry Sweeping',
      description: userContext.routine.indoorPlants
        ? 'Clean hard floors with a damp microfiber mop to avoid resuspending settled dust, and keep any indoor plant foliage wiped free of dust.'
        : 'Clean hard floors and surfaces with a damp microfiber mop or HEPA-filtered vacuum instead of a dry broom, which re-aerosolizes settled PM10.',
      category: 'indoor_hacks',
      impactJustification:
        'Wet cleaning captures settled road dust and coarse particulates instead of lofting them back into breathing zones.',
      exposureReductionPercent: null,
      timeframe: 'Daily cleaning',
      difficulty: 'Easy',
    },
    {
      id: 'in-3',
      title: userContext.routine.hasAirPurifier
        ? 'Run Your HEPA Air Purifier Unobstructed'
        : 'Seal Major Door Drafts or Use MERV-13 Filtration',
      description: userContext.routine.hasAirPurifier
        ? 'Keep your HEPA purifier away from walls and curtains in the primary occupied room, check pre-filters regularly, and seal obvious door gaps.'
        : 'Use simple draft stoppers under exterior doors and avoid indoor burning; in persistent smoky periods, a properly assembled MERV-13 fan filter or certified HEPA unit can help filter fine particulates indoors.',
      category: 'indoor_hacks',
      impactJustification:
        'Unobstructed HEPA or MERV-13 mechanical filtration captures fine airborne particles indoors without generating ozone.',
      exposureReductionPercent: null,
      timeframe: 'Continuous when indoors',
      difficulty: userContext.routine.hasAirPurifier ? 'Easy' : 'Moderate',
    },
  ];
}

function buildCommuteAlternatives(
  airQuality: AirQualityData,
  userContext: UserContext,
  isUnavailable: boolean
): RecommendationItem[] {
  const isOpenAir =
    userContext.routine.commuteMode === 'two_wheeler' ||
    userContext.routine.commuteMode === 'walking';
  const highPollution = !isUnavailable && isElevatedBand(airQuality.aqiBand);

  return [
    {
      id: 'com-1',
      title: isOpenAir
        ? 'Consider Enclosed Transit or Well-Fitting Respirator Protection'
        : 'Combine Errands and Prefer Shared or Rapid Transit',
      description: isOpenAir
        ? highPollution
          ? 'Open-air travel exposes you directly to traffic plumes. Where practical, switch to enclosed AC transit or wear a well-fitting, certified N95/FFP2 respirator with snug nose seal.'
          : 'When traveling in open air along busy roads, consider an enclosed transit route during heavy haze or use a well-fitting N95/FFP2 mask where dust is heavy.'
        : 'Consolidate errands into fewer trips or opt for metro/rail transit where feasible to lower time spent in congested corridors and cut overall emissions.',
      category: 'sustainable_commute',
      impactJustification:
        'Enclosed rapid transit and proper respirator fit substantially reduce direct exposure to roadway particulate plumes compared to unprotected open-road travel.',
      exposureReductionPercent: null,
      timeframe: userContext.routine.commuteTime || 'Commute hours',
      difficulty: 'Moderate',
    },
    {
      id: 'com-2',
      title: 'Use Vehicle Cabin Recirculation Through Congested Zones',
      description:
        'Set car or cab HVAC to internal recirculation when passing dense traffic queues or tunnels, and briefly crack fresh air on open roads to manage cabin CO2 buildup.',
      category: 'sustainable_commute',
      impactJustification:
        'Switching from fresh intake to recirculation limits immediate draw-in of neighboring vehicle exhaust while keeping cabin air manageable.',
      exposureReductionPercent: null,
      timeframe: 'Inside vehicles in heavy traffic',
      difficulty: 'Easy',
    },
  ];
}

/**
 * Conservative, provenance-aware deterministic environmental health guidance engine.
 * Owns all AQI scale logic, staleness flags, and health-sensitive boundaries.
 */
export function generateDeterministicPlan(
  airQuality: AirQualityData,
  userContext: UserContext,
  options?: { sourceModel?: 'gemini' | 'deterministic'; nowMs?: number }
): RecommendationResponse {
  const nowMs = options?.nowMs ?? Date.now();
  const isUnavailable =
    airQuality.observationType === 'unavailable' ||
    airQuality.aqiBand === 'unavailable' ||
    airQuality.aqi === null;
  const isStale =
    isUnavailable ||
    airQuality.observationType === 'reference_baseline' ||
    isObservationStale(airQuality.observedAt, nowMs);

  const confidence: RecommendationResponse['guidanceMetadata']['confidence'] = isUnavailable
    ? 'unavailable'
    : airQuality.observationType === 'station_observation' && !isStale
    ? 'high'
    : airQuality.observationType === 'modeled_estimate' && !isStale
    ? 'moderate'
    : 'low';

  const outdoorSchedulePlan = buildOutdoorPlan(airQuality, userContext, isUnavailable, isStale, nowMs);
  const indoorAirHacks = buildIndoorHacks(airQuality, userContext, isUnavailable);
  const commuteAlternatives = buildCommuteAlternatives(airQuality, userContext, isUnavailable);

  const assumptions: string[] = [
    `Scale & source: ${airQuality.aqiScaleLabel} (${airQuality.source}).`,
    'Quantitative individual % inhalation reduction and exact CO2/NOx figures are omitted because user exposure depends on building leakage, mask seal fit, exertion rate, and traffic proximity.',
  ];
  if (isUnavailable) {
    assumptions.push(
      `No verified telemetry or local reference station was available for ${airQuality.city}; guidance reflects general precautions only.`
    );
  } else if (airQuality.observationType === 'reference_baseline') {
    assumptions.push(
      'Reading comes from a static offline reference baseline for this city rather than live measurements.'
    );
  } else if (airQuality.observationType === 'modeled_estimate') {
    assumptions.push(
      'Modeled hourly PM2.5/PM10 grid estimate mapped via CPCB sub-index breakpoints; does not constitute a full multi-pollutant 16h–24h station CPCB AQI.'
    );
  } else if (isStale) {
    assumptions.push('Observation timestamp is missing or older than 6 hours.');
  }

  let summaryQuote: string;
  if (isUnavailable) {
    summaryQuote = `Air quality readings are currently unavailable for ${airQuality.city}. Use general precautions around visible smoke or heavy traffic until live local telemetry is verified.`;
  } else if (airQuality.observationType === 'reference_baseline') {
    summaryQuote = `Using offline reference snapshot for ${airQuality.city} (${airQuality.stationName}; AQI ${airQuality.aqi}, ${airQuality.category} on ${airQuality.aqiScaleLabel}). Verify current local conditions when connectivity resumes.`;
  } else if (isStale) {
    summaryQuote = `Latest available ${airQuality.aqiScaleLabel} reading for ${airQuality.city} shows ${airQuality.aqi} (${airQuality.category}), though observation time is missing or stale. Treat guidance cautiously.`;
  } else {
    summaryQuote = `Current ${airQuality.aqiScaleLabel} reading for ${airQuality.city} is ${airQuality.aqi} (${airQuality.category}). Adjust outdoor exertion, indoor ventilation, and commute exposure using the source-grounded steps below.`;
  }

  const environmentalBenefit = isUnavailable
    ? 'Combining errands, walking on quieter side streets, and preferring rapid transit reduces personal roadside exposure and tailpipe emissions regardless of local station coverage.'
    : 'Preferring rapid transit, trip-chaining errands, and maintaining indoor filtration lowers personal particulate exposure and avoids unnecessary vehicle cold-start emissions.';

  const actionChecklist = [
    { id: 'chk-1', text: outdoorSchedulePlan[0].title, category: 'Outdoor' },
    { id: 'chk-2', text: indoorAirHacks[0].title, category: 'Indoor' },
    { id: 'chk-3', text: indoorAirHacks[1].title, category: 'Indoor' },
    { id: 'chk-4', text: commuteAlternatives[0].title, category: 'Commute' },
    { id: 'chk-5', text: commuteAlternatives[1].title, category: 'Commute' },
  ];

  return {
    timestamp: airQuality.timestamp,
    observedAt: airQuality.observedAt,
    fetchedAt: airQuality.fetchedAt,
    city: airQuality.city,
    liveAQI: airQuality.aqi,
    category: airQuality.category,
    aqiBand: airQuality.aqiBand,
    aqiScale: airQuality.aqiScale,
    personaTitle: buildPersonaTitle(userContext.persona),
    summaryQuote,
    outdoorSchedulePlan,
    indoorAirHacks,
    commuteAlternatives,
    overallExposureReduction: null,
    environmentalBenefit,
    actionChecklist,
    guidanceMetadata: {
      observationType: airQuality.observationType,
      aqiScale: airQuality.aqiScale,
      aqiScaleLabel: airQuality.aqiScaleLabel,
      confidence,
      isStale,
      isUnavailable,
      sourceModel: options?.sourceModel ?? 'deterministic',
      assumptions,
      healthDisclaimer: HEALTH_DISCLAIMER,
    },
  };
}
