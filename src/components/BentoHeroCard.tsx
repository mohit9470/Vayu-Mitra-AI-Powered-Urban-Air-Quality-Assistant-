import React from 'react';
import { ShieldCheck, MapPin, Info } from 'lucide-react';
import { AirQualityData } from '@/types/aqi';
import { getAQITheme, getWhoComparison, WHO_2021_GUIDELINES } from '@/lib/constants';
import { AQIRadialGauge } from './AQIRadialGauge';
import { AtmosphericParticleSphere } from './AtmosphericParticleSphere';

interface BentoHeroCardProps {
  airQuality: AirQualityData;
}

function describeDominantPollutant(dominant: string): string {
  const norm = dominant.toUpperCase();
  if (norm.includes('2.5')) return 'Fine combustion & secondary particles (PM2.5)';
  if (norm.includes('10')) return 'Coarse dust & mechanical particulates (PM10)';
  if (norm.includes('NO2')) return 'Traffic combustion gas (NO2)';
  if (norm.includes('CO')) return 'Incomplete combustion gas (CO)';
  if (norm.includes('O3')) return 'Photochemical ground-level ozone (O3)';
  if (norm.includes('SO2')) return 'Sulfur dioxide emission indicator (SO2)';
  return 'Live pollutant driver unavailable';
}

export const BentoHeroCard: React.FC<BentoHeroCardProps> = ({ airQuality }) => {
  const theme = getAQITheme(airQuality.category, airQuality.aqiBand);
  const pm25 = airQuality.pollutants.pm25;
  const pm25SubIndex = airQuality.pollutantSubIndices?.pm25 ?? null;
  const pm25Who = getWhoComparison('pm25', pm25, airQuality.measurementMetadata);
  const hasDistance =
    typeof airQuality.referenceLocation?.distanceKm === 'number' &&
    Number.isFinite(airQuality.referenceLocation.distanceKm);

  const badgeLabel =
    airQuality.observationType === 'station_observation'
      ? airQuality.isLiveLocation
        ? 'Live GPS Station Observation'
        : 'Station Observation'
      : airQuality.observationType === 'modeled_estimate'
      ? 'Modeled PM Estimate'
      : airQuality.observationType === 'reference_baseline'
      ? 'Offline Reference Snapshot'
      : 'Telemetry Unavailable';

  return (
    <div
      className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-7 shadow-sm transition-colors h-full w-full flex flex-col justify-between"
      style={{
        boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.06)',
      }}
    >
      <AtmosphericParticleSphere
        aqi={airQuality.aqi}
        category={airQuality.category}
        aqiBand={airQuality.aqiBand}
        size={240}
      />

      <div
        className="pointer-events-none absolute -left-12 -top-12 h-80 w-80 rounded-full blur-3xl opacity-70 dark:opacity-50 transition-all duration-700"
        style={{
          background: `radial-gradient(circle, ${theme.glowHex} 0%, transparent 70%)`,
        }}
      />

      {/* Header telemetry line */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-slate-100 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex h-2 w-2 relative">
            {airQuality.observationType === 'station_observation' && (
              <span
                className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
                style={{ backgroundColor: theme.hex }}
              />
            )}
            <span
              className="relative inline-flex rounded-full h-2 w-2"
              style={{ backgroundColor: theme.hex }}
            />
          </span>
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {badgeLabel}
          </span>
          <span className="text-slate-300 dark:text-slate-600">•</span>
          <div className="flex items-center space-x-1 text-xs text-slate-600 dark:text-slate-300 font-medium">
            <MapPin className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span>{airQuality.requestedLocation.label}</span>
            <span className="text-slate-400 dark:text-slate-500 truncate max-w-[200px] sm:max-w-xs">
              ({airQuality.stationName})
            </span>
          </div>
        </div>

        <div className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: theme.hex }} />
          <span>{airQuality.category}</span>
        </div>
      </div>

      {/* Hero Body */}
      <div className="relative z-10 grid grid-cols-1 md:grid-cols-12 gap-6 items-center pt-6">
        <div className="md:col-span-5 flex justify-center py-2 relative">
          <AQIRadialGauge
            aqi={airQuality.aqi}
            category={airQuality.category}
            aqiBand={airQuality.aqiBand}
            scaleLabel={airQuality.aqiScaleLabel}
            size={190}
          />
        </div>

        <div className="md:col-span-7 flex flex-col justify-center space-y-3.5">
          <div className="inline-flex items-center space-x-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            <ShieldCheck className="w-4 h-4 text-slate-700 dark:text-teal-400" aria-hidden="true" />
            <span>Primary Protective Guidance</span>
          </div>

          <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-snug">
            {airQuality.primaryHealthAction}
          </h2>

          {airQuality.observationType === 'unavailable' && airQuality.referenceLocation?.isDifferentLocation && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/80 p-3 text-[11px] text-slate-600 dark:text-slate-300 flex items-start space-x-2">
              <Info className="w-4 h-4 text-slate-400 flex-shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                No local baseline exists for <strong>{airQuality.requestedLocation.label}</strong>.{' '}
                {hasDistance
                  ? `Nearest monitored reference station is ${airQuality.referenceLocation.stationName} (~${airQuality.referenceLocation.distanceKm} km away), not used for local severity here.`
                  : `Reference station (${airQuality.referenceLocation.stationName}) is shown for context only and not used for local severity here.`}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-800/80 p-3 backdrop-blur-sm">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block uppercase tracking-wider">
                Dominant Pollutant
              </span>
              <span className="text-base font-bold text-slate-900 dark:text-white font-mono">
                {airQuality.dominantPollutant}
              </span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                {describeDominantPollutant(airQuality.dominantPollutant)}
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-800/80 p-3 backdrop-blur-sm">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block uppercase tracking-wider">
                {pm25 !== null ? 'PM2.5 Concentration' : pm25SubIndex !== null ? 'PM2.5 Sub-Index (iaqi)' : 'PM2.5 Reading'}
              </span>
              <span className="text-base font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                {pm25 !== null ? (
                  <>
                    {pm25} <span className="text-xs font-normal text-slate-500 dark:text-slate-400">µg/m³</span>
                  </>
                ) : pm25SubIndex !== null ? (
                  <>
                    {pm25SubIndex} <span className="text-xs font-normal text-slate-500 dark:text-slate-400">US EPA idx</span>
                  </>
                ) : (
                  'Unavailable'
                )}
              </span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                {pm25 !== null
                  ? pm25Who
                    ? `${pm25Who.ratio.toFixed(1)}x WHO 24h guide (${pm25Who.limit} ${pm25Who.unit})`
                    : `${airQuality.measurementMetadata.pollutantAveragingPeriods?.pm25 === '1h' ? '1h modeled' : 'Period unverified'} (${airQuality.measurementMetadata.aqiAveragingPeriod}); WHO 24h guide = ${WHO_2021_GUIDELINES.pm25.limit} µg/m³`
                  : pm25SubIndex !== null
                  ? 'WAQI reports sub-index only, not physical µg/m³'
                  : 'Provider did not report PM2.5'}
              </span>
            </div>
          </div>

          {airQuality.attributions.length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold uppercase tracking-wider">Attribution:</span>
              {airQuality.attributions.map((attr, idx) => (
                <React.Fragment key={`${attr.name}-${idx}`}>
                  {idx > 0 && <span>•</span>}
                  {attr.url ? (
                    <a
                      href={attr.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline hover:text-slate-800 dark:hover:text-slate-200"
                    >
                      {attr.name}
                    </a>
                  ) : (
                    <span>{attr.name}</span>
                  )}
                </React.Fragment>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
