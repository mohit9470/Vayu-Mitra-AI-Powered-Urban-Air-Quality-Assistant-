import React, { useState } from 'react';
import { Calendar, Home, Bike, ArrowUpRight } from 'lucide-react';
import { RecommendationResponse, RecommendationItem } from '@/types/aqi';

interface ActionCardsProps {
  plan: RecommendationResponse;
}

const categories = [
  {
    id: 'outdoor', items: 'outdoorSchedulePlan', label: 'Outdoor Timing', icon: Calendar,
    active: 'bg-teal-700', badge: 'Activity Schedule',
    badgeColor: 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-800',
  },
  {
    id: 'indoor', items: 'indoorAirHacks', label: 'Indoor Hacks', icon: Home,
    active: 'bg-emerald-700', badge: 'Indoor IAQ Hack',
    badgeColor: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  {
    id: 'commute', items: 'commuteAlternatives', label: 'Commute Shifts', icon: Bike,
    active: 'bg-sky-700', badge: 'Commute Alternative',
    badgeColor: 'bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  },
] as const;
const filters = [{ id: 'all', label: 'All Actions', icon: null, active: 'bg-slate-900 dark:bg-teal-700' }, ...categories] as const;
type Category = (typeof categories)[number];
type Filter = (typeof filters)[number]['id'];

export const ActionCards: React.FC<ActionCardsProps> = ({ plan }) => {
  const [activeFilter, setActiveFilter] = useState<Filter>('all');
  const totalCount = categories.reduce((total, category) => total + (plan[category.items]?.length ?? 0), 0);
  const visibleCategories = activeFilter === 'all'
    ? categories
    : categories.filter(({ id }) => id === activeFilter);

  const renderCard = (item: RecommendationItem, { badge, badgeColor }: Category) => (
    <div
      key={item.id}
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm hover:shadow-md hover:border-slate-300 dark:hover:border-slate-700 transition-all flex flex-col justify-between"
    >
      <div>
        <div className="flex items-start justify-between gap-2 mb-2.5">
          <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${badgeColor}`}>
            {badge}
          </span>
          {item.timeframe && (
            <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">
              {item.timeframe}
            </span>
          )}
        </div>

        <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2 leading-snug">
          {item.title}
        </h3>

        <p className="text-xs text-slate-600 dark:text-slate-300 mb-4 leading-relaxed">
          {item.description}
        </p>
      </div>

      <div className="pt-3 border-t border-emerald-100 dark:border-emerald-900/60 mt-2 bg-emerald-50/50 dark:bg-emerald-950/40 -mx-5 -mb-5 p-4 rounded-b-2xl">
        <div className="flex items-start space-x-2">
          <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 mt-0.5 flex-shrink-0" aria-hidden="true" />
          <div className="text-xs">
            <span className="font-semibold text-emerald-900 dark:text-emerald-200 block mb-0.5">
              Exposure Mechanism:
            </span>
            <span className="text-emerald-800 dark:text-emerald-300/90 leading-snug text-[11px]">
              {item.impactJustification}
            </span>
          </div>
        </div>

        <div className="mt-2.5 flex items-center justify-between text-[11px]">
          <span className="font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-100/70 dark:bg-emerald-900/50 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
            {item.exposureReductionPercent !== null && item.exposureReductionPercent !== undefined
              ? `~${item.exposureReductionPercent}% Est. Reduction`
              : 'Qualitative Mitigation'}
          </span>
          <span className="text-slate-600 dark:text-slate-400 font-medium">Difficulty: {item.difficulty}</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div role="group" aria-label="Filter action recommendations by category" className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {filters.map(({ id, label, icon: Icon, active }) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === activeFilter}
              onClick={() => setActiveFilter(id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-teal-600 ${
                id === activeFilter
                  ? `${active} text-white shadow-sm`
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800'
              }`}
            >
              {Icon && <Icon className="w-3.5 h-3.5" aria-hidden="true" />}
              {label}{id === 'all' && <span>({totalCount})</span>}
            </button>
          ))}
        </div>

        <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
          Context: {plan.guidanceMetadata.aqiScaleLabel}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {visibleCategories.map((category) =>
          plan[category.items]?.map((item) => renderCard(item, category))
        )}
      </div>
    </div>
  );
};
