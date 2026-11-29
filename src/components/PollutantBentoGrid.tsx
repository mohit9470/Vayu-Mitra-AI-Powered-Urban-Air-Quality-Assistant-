import React, { useState } from 'react';
import { HelpCircle, AlertCircle } from 'lucide-react';
import { AirQualityData } from '@/types/aqi';
import { getWhoComparison, WHO_2021_GUIDELINES } from '@/lib/constants';

interface PollutantBentoGridProps {
  airQuality: AirQualityData;
}

interface PollutantMetric {
  key: 'pm25' | 'pm10' | 'no2' | 'co';
  symbol: string;
  physicalValue: number | null;
  subIndexValue: number | null;
  unit: string;
  whoLimit: number;
  whoLimitLabel: string;
  source: string;
  healthImpact: string;
  isDominant: boolean;
}

export const PollutantBentoGrid: React.FC<PollutantBentoGridProps> = ({ airQuality }) => {
  const [activeTooltipKey, setActiveTooltipKey] = useState<string | null>(null);
  const { pollutants, pollutantSubIndices, measurementMetadata, dominantPollutant, observationType } =
    airQuality;

  const metrics: PollutantMetric[] = [
    {
      key: 'pm25',
      symbol: 'PM2.5',
      physicalValue: pollutants.pm25 ?? null,
      subIndexValue: pollutantSubIndices?.pm25 ?? null,
      unit: measurementMetadata.pollutantUnits.pm25 || WHO_2021_GUIDELINES.pm25.unit,
      whoLimit: WHO_2021_GUIDELINES.pm25.limit,
      whoLimitLabel: `${WHO_2021_GUIDELINES.pm25.limit} ${WHO_2021_GUIDELINES.pm25.unit} (24h)`,
      source: 'Combustion, crop residue, diesel exhaust',
      healthImpact:
        'Fine particulate matter penetrates deep into small airways and alveoli, increasing respiratory and vascular strain.',
      isDominant: dominantPollutant.includes('2.5'),
    },
    {
      key: 'pm10',
      symbol: 'PM10',
      physicalValue: pollutants.pm10 ?? null,
      subIndexValue: pollutantSubIndices?.pm10 ?? null,
      unit: measurementMetadata.pollutantUnits.pm10 || WHO_2021_GUIDELINES.pm10.unit,
      whoLimit: WHO_2021_GUIDELINES.pm10.limit,
      whoLimitLabel: `${WHO_2021_GUIDELINES.pm10.limit} ${WHO_2021_GUIDELINES.pm10.unit} (24h)`,
      source: 'Road dust, construction debris, mechanical wear',
      healthImpact:
        'Inhalable coarse particles irritate upper airways and can aggravate asthma or bronchitis.',
      isDominant: dominantPollutant.includes('10'),
    },
    {
      key: 'no2',
      symbol: 'NO2',
      physicalValue: pollutants.no2 ?? null,
      subIndexValue: pollutantSubIndices?.no2 ?? null,
      unit: measurementMetadata.pollutantUnits.no2 || WHO_2021_GUIDELINES.no2.unit,
      whoLimit: WHO_2021_GUIDELINES.no2.limit,
      whoLimitLabel: `${WHO_2021_GUIDELINES.no2.limit} ${WHO_2021_GUIDELINES.no2.unit} (24h)`,
      source: 'High-temperature internal combustion engines',
      healthImpact:
        'Inflames airway linings and can heighten sensitivity to respiratory infections and wheezing.',
      isDominant: dominantPollutant.toUpperCase().includes('NO2'),
    },
    {
      key: 'co',
      symbol: 'CO',
      physicalValue: pollutants.co ?? null,
      subIndexValue: pollutantSubIndices?.co ?? null,
      unit: measurementMetadata.pollutantUnits.co || WHO_2021_GUIDELINES.co.unit,
      whoLimit: WHO_2021_GUIDELINES.co.limit,
      whoLimitLabel: `${WHO_2021_GUIDELINES.co.limit} ${WHO_2021_GUIDELINES.co.unit} (24h)`,
      source: 'Incomplete vehicular combustion & idling',
      healthImpact:
        'Reduces oxygen transport in blood when elevated in poorly ventilated or traffic-heavy areas.',
      isDominant: dominantPollutant.toUpperCase() === 'CO',
    },
  ];

  const headerUnitBadge = pollutantSubIndices
    ? 'Sub-Indices (iaqi)'
    : observationType === 'reference_baseline'
    ? '24h PM / 8h CO Ref'
    : observationType === 'modeled_estimate'
    ? '1h Grid Units'
    : 'Unavailable';

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm w-full flex flex-col justify-between transition-colors">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Pollutant Breakdown &amp; Units
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {measurementMetadata.pollutantAveragingPeriod}
            </p>
          </div>
          <span className="text-[11px] font-mono font-medium text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 rounded">
            {headerUnitBadge}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {metrics.map((m) => {
            const isSelected = activeTooltipKey === m.key;
            const hasPhysical = m.physicalValue !== null;
            const hasSubIndex = !hasPhysical && m.subIndexValue !== null;
            const comparison = getWhoComparison(m.key, m.physicalValue, measurementMetadata);
            const ratio = comparison?.ratio ?? null;
            const actualPeriod = measurementMetadata.pollutantAveragingPeriods?.[m.key];

            const barWidth =
              ratio !== null
                ? Math.min(100, Math.max(8, Math.round((ratio / 6) * 100)))
                : hasSubIndex
                ? Math.min(100, Math.max(8, Math.round(((m.subIndexValue ?? 0) / 300) * 100)))
                : hasPhysical
                ? 45
                : 0;
            const barColor =
              ratio !== null
                ? ratio > 3
                  ? 'bg-rose-500'
                  : ratio > 1
                  ? 'bg-amber-500'
                  : 'bg-emerald-500'
                : hasSubIndex
                ? (m.subIndexValue ?? 0) > 150
                  ? 'bg-rose-500'
                  : (m.subIndexValue ?? 0) > 100
                  ? 'bg-amber-500'
                  : 'bg-teal-500'
                : 'bg-slate-400 dark:bg-slate-500';

            const footerLabel = hasSubIndex
              ? 'Physical µg/m³:'
              : comparison !== null
              ? 'WHO 24h Guide:'
              : actualPeriod === '8h'
              ? 'Measured period:'
              : actualPeriod === '1h'
              ? 'WHO 24h Ref (not 1h):'
              : 'Averaging period:';

            const footerValue = hasSubIndex
              ? 'Unreported'
              : comparison !== null
              ? m.whoLimitLabel
              : actualPeriod === '8h'
              ? '8h basis (no WHO 24h ratio)'
              : actualPeriod === '1h'
              ? m.whoLimitLabel
              : 'Unverified (no ratio)';

            return (
              <button
                key={m.key}
                type="button"
                aria-expanded={isSelected}
                onClick={() => setActiveTooltipKey(isSelected ? null : m.key)}
                className={`text-left rounded-xl border p-4 transition-all cursor-pointer relative focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${
                  isSelected
                    ? 'border-slate-400 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 shadow-sm'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/50 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/60 dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex items-start justify-between mb-1.5">
                  <div className="flex items-center space-x-1.5">
                    <span className="text-xs font-bold font-mono text-slate-900 dark:text-white">
                      {m.symbol}
                    </span>
                    {m.isDominant && (
                      <span className="text-[10px] font-semibold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 px-1.5 py-0.5 rounded border border-purple-200 dark:border-purple-800">
                        Dominant
                      </span>
                    )}
                  </div>
                  <HelpCircle className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                </div>

                <div className="flex items-baseline justify-between gap-2 mb-2">
                  <div className="flex items-baseline space-x-1.5">
                    <span className="text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-white tracking-tight">
                      {hasPhysical ? m.physicalValue : hasSubIndex ? m.subIndexValue : 'Unavailable'}
                    </span>
                    {hasPhysical && (
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400">{m.unit}</span>
                    )}
                    {hasSubIndex && (
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">idx</span>
                    )}
                  </div>

                  {ratio !== null && (
                    <span
                      className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded ${
                        ratio > 3
                          ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                          : ratio > 1
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                          : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {ratio.toFixed(1)}x WHO
                    </span>
                  )}

                  {hasSubIndex && (
                    <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                      iaqi sub-index
                    </span>
                  )}
                </div>

                <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden mb-2">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                    style={{ width: `${barWidth}%` }}
                  />
                </div>

                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex justify-between gap-2">
                  <span>{footerLabel}</span>
                  <span className="font-mono text-slate-700 dark:text-slate-300 font-medium">
                    {footerValue}
                  </span>
                </div>

                {isSelected && (
                  <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 space-y-1">
                    <div className="font-semibold text-slate-900 dark:text-white flex items-center space-x-1 text-[11px]">
                      <AlertCircle className="w-3 h-3 text-slate-600 dark:text-slate-400" aria-hidden="true" />
                      <span>Context &amp; Effects:</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                      {hasSubIndex
                        ? 'WAQI reports US EPA iaqi sub-indices rather than raw physical concentrations; therefore WHO 24-hour physical ratios are omitted. ' +
                          m.healthImpact
                        : !hasPhysical
                        ? 'Provider did not report this pollutant for the current reading.'
                        : comparison === null
                        ? actualPeriod === '8h'
                          ? 'Reported on an 8-hour averaging period rather than a 24-hour mean, so WHO 24-hour ratio and threshold coloring are omitted. ' +
                            m.healthImpact
                          : actualPeriod === '1h'
                          ? 'Modeled 1-hour concentration shown (not directly equivalent to 24-hour WHO guideline averaging period). ' +
                            m.healthImpact
                          : 'No verified matching WHO averaging period or unit is available for threshold comparison. ' +
                            m.healthImpact
                        : m.healthImpact}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 italic">
                      Source: {m.source}
                    </p>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
