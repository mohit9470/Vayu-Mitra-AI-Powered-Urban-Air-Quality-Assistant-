import React, { useState } from 'react';
import { Clock, AlertCircle, CalendarDays } from 'lucide-react';
import { AirQualityData } from '@/types/aqi';
import {
  formatISTShortDate,
  getAQITheme,
  getBandForReading,
  getISTDateKey,
} from '@/lib/constants';

interface ForecastSparklineProps {
  airQuality: AirQualityData;
}

export const ForecastSparkline: React.FC<ForecastSparklineProps> = ({ airQuality }) => {
  const [hoveredIndex, setHoveredIndex] = useState<number>(0);
  const { hourlyForecast, dailyForecast, forecastStatus, city, aqiScale } = airQuality;
  const numericAqis = hourlyForecast
    .map((f) => f.aqi)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  if (forecastStatus.kind === 'provider_modeled' && numericAqis.length > 0) {
    const safeIdx = Math.min(hoveredIndex, hourlyForecast.length - 1);
    const maxAQI = Math.max(...numericAqis, 300);
    const minAQI = Math.min(...numericAqis, 30);
    const activeItem = hourlyForecast[safeIdx] || hourlyForecast[0];
    const activeTheme = getAQITheme(
      activeItem.category,
      getBandForReading(activeItem.aqi, activeItem.aqiScale ?? aqiScale)
    );

    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm flex flex-col justify-between w-full transition-colors">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center space-x-2">
              <Clock className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                {forecastStatus.label}
              </h3>
            </div>
            <span className="text-[11px] font-semibold text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 px-2.5 py-0.5 rounded-full border border-teal-200 dark:border-teal-800">
              Modeled PM-Only Estimate
            </span>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Provider-modeled 24-hour particulate outlook for {city} (Open-Meteo grid). Verify current conditions before strenuous outdoor activity.
          </p>

          <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/70 p-3 mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center space-x-3">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Time: <span className="text-slate-900 dark:text-white font-bold font-mono">{activeItem.displayTime}</span>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Est. Index:{' '}
                <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {activeItem.aqi ?? 'Unavailable'}
                </span>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 hidden sm:block">
                PM2.5:{' '}
                <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                  {activeItem.pm25 !== null ? `${activeItem.pm25} µg/m³` : 'Unavailable'}
                </span>
              </div>
            </div>

            <span
              className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
              style={{ color: activeTheme.hex }}
            >
              {activeItem.category}
            </span>
          </div>

          <div
            className="h-32 flex items-end justify-between gap-1 sm:gap-2 pt-2 px-1"
            role="group"
            aria-label="Provider hourly PM forecast slots"
          >
            {hourlyForecast.map((item, idx) => {
              const hasValue = item.aqi !== null && Number.isFinite(item.aqi);
              const val = hasValue ? item.aqi! : 0;
              const heightPercent = Math.max(18, Math.round(((val - minAQI * 0.5) / maxAQI) * 100));
              const isHovered = safeIdx === idx;
              const theme = getAQITheme(
                item.category,
                getBandForReading(item.aqi, item.aqiScale ?? aqiScale)
              );

              const currentDayKey = item.isoTime ? getISTDateKey(item.isoTime) : null;
              const prevIso = idx > 0 ? hourlyForecast[idx - 1]?.isoTime : undefined;
              const prevDayKey = prevIso ? getISTDateKey(prevIso) : null;
              const showDateMarker =
                currentDayKey !== null && prevDayKey !== null && currentDayKey !== prevDayKey;
              const shortDate = showDateMarker && item.isoTime ? formatISTShortDate(item.isoTime) : null;
              const axisTime = item.hour !== '--:--' ? item.hour : item.displayTime.replace(' ', '');

              return (
                <button
                  key={`${item.isoTime ?? item.hour}-${idx}`}
                  type="button"
                  aria-pressed={isHovered}
                  aria-label={
                    hasValue
                      ? `${item.displayTime}: Estimated PM AQI ${item.aqi}, ${item.category}`
                      : `${item.displayTime}: Forecast data unavailable`
                  }
                  onMouseEnter={() => setHoveredIndex(idx)}
                  onFocus={() => setHoveredIndex(idx)}
                  onClick={() => setHoveredIndex(idx)}
                  className="flex-1 min-w-0 flex flex-col items-center group cursor-pointer h-full justify-end rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                >
                  {hasValue ? (
                    <div
                      className={`w-full rounded-t-md transition-all duration-200 ${
                        isHovered
                          ? 'bg-teal-600 dark:bg-teal-400 ring-2 ring-teal-300 dark:ring-teal-700'
                          : 'bg-slate-300 dark:bg-slate-700 group-hover:bg-slate-400 dark:group-hover:bg-slate-600'
                      }`}
                      style={{
                        height: `${heightPercent}%`,
                        borderTop: isHovered ? `2px solid ${theme.hex}` : undefined,
                      }}
                    />
                  ) : (
                    <div
                      className={`w-full h-7 rounded-t-md border border-dashed flex items-center justify-center text-[10px] font-mono ${
                        isHovered
                          ? 'border-teal-500 text-teal-600 dark:text-teal-300 bg-teal-50/40 dark:bg-teal-950/30'
                          : 'border-slate-300 dark:border-slate-600 text-slate-400 dark:text-slate-500 bg-transparent'
                      }`}
                    >
                      —
                    </div>
                  )}
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-1.5 tracking-tighter truncate max-w-full">
                    {axisTime}
                  </span>
                  {shortDate && (
                    <span className="text-[9px] font-mono font-semibold text-teal-700 dark:text-teal-300 leading-none mt-0.5 truncate max-w-full">
                      {shortDate}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 mt-2">
          Forecast values represent hourly CAMS atmospheric model estimates using CPCB PM breakpoints (gaps mark missing slots), not guaranteed safe windows.
        </div>
      </div>
    );
  }

  if (forecastStatus.kind === 'provider_daily' && dailyForecast && dailyForecast.length > 0) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm flex flex-col justify-between w-full transition-colors">
        <div>
          <div className="flex items-center space-x-2 mb-3">
            <CalendarDays className="w-4 h-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              {forecastStatus.label}
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Daily pollutant sub-index outlook reported by WAQI for {city} (hourly series is unavailable from this endpoint).
          </p>
          <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
            {dailyForecast.slice(0, 6).map((row) => (
              <div
                key={`${row.pollutant}-${row.day}`}
                className="flex items-center justify-between text-xs p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60"
              >
                <div>
                  <span className="font-mono font-bold uppercase text-slate-900 dark:text-white mr-2">
                    {row.pollutant}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 font-mono">{row.day}</span>
                </div>
                <div className="font-mono text-slate-700 dark:text-slate-200">
                  min {row.min} / <strong>avg {row.avg}</strong> / max {row.max}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 mt-3">
          Units: US EPA AQI Sub-Index daily statistical bounds (not physical µg/m³).
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm flex flex-col justify-between w-full transition-colors">
      <div className="space-y-3">
        <div className="flex items-center space-x-2">
          <Clock className="w-4 h-4 text-slate-400" aria-hidden="true" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            {forecastStatus.label || 'Hourly Forecast Unavailable'}
          </h3>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-4 flex items-start space-x-2.5 text-xs text-slate-600 dark:text-slate-300">
          <AlertCircle className="w-4 h-4 text-slate-400 flex-shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-relaxed">
            {forecastStatus.reason ||
              `No verified hourly forecast feed is available for ${city}. Synthetic diurnal time windows are not shown when provider predictions are missing.`}
          </p>
        </div>
      </div>
      <div className="pt-4 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 mt-4">
        Only provider-supplied forecast curves are plotted; check live station sync for current readings.
      </div>
    </div>
  );
};
