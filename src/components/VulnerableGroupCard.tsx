import React, { useState } from 'react';
import { ShieldAlert, Baby, HeartPulse, Activity } from 'lucide-react';
import { AirQualityData } from '@/types/aqi';

interface VulnerableGroupCardProps {
  airQuality: AirQualityData;
}

type GroupKey = 'children' | 'elderly' | 'respiratory';

export const VulnerableGroupCard: React.FC<VulnerableGroupCardProps> = ({ airQuality }) => {
  const [selectedGroup, setSelectedGroup] = useState<GroupKey>('children');
  const { aqiBand, observationType, aqiScaleLabel } = airQuality;

  const isUnavailable = observationType === 'unavailable' || aqiBand === 'unavailable';
  const isCritical = aqiBand === 'very_unhealthy' || aqiBand === 'hazardous';
  const isElevated = aqiBand === 'unhealthy' || aqiBand === 'sensitive' || isCritical;

  const groups = {
    children: {
      label: 'Children & Infants',
      icon: Baby,
      vulnerability:
        'Children breathe more air per kilogram of body weight and have developing respiratory systems.',
      riskStatus: isUnavailable
        ? 'Live Index Unavailable'
        : isCritical
        ? 'High Precaution'
        : isElevated
        ? 'Sensitive Precaution'
        : 'Standard Watch',
      guidance: [
        'Shorten or shift vigorous outdoor play indoors when local pollution is elevated or haze is visible.',
        'Avoid waiting directly alongside idling school-bus or roadside exhaust queues.',
        'Use indoor clean-air spaces with closed windows when smoky outdoor conditions persist.',
      ],
    },
    elderly: {
      label: 'Elderly Citizens',
      icon: HeartPulse,
      vulnerability:
        'Older adults face higher cardiopulmonary vulnerability during high fine-particulate and combustion episodes.',
      riskStatus: isUnavailable
        ? 'Live Index Unavailable'
        : isCritical
        ? 'High Precaution'
        : isElevated
        ? 'Moderate Precaution'
        : 'Routine Watch',
      guidance: [
        'Choose lower-exertion indoor mobility over vigorous outdoor walks during poor or uncertain air quality.',
        'Monitor for unusual shortness of breath, fatigue, or chest discomfort after outdoor exposure.',
        'Keep physician-prescribed respiratory or cardiac medications accessible per your care plan.',
      ],
    },
    respiratory: {
      label: 'Asthma / Respiratory',
      icon: Activity,
      vulnerability:
        'Elevated particulates and traffic gases can trigger airway irritation and bronchospasm in sensitive individuals.',
      riskStatus: isUnavailable
        ? 'Live Index Unavailable'
        : isCritical
        ? 'Elevated Trigger Alert'
        : isElevated
        ? 'Moderate Trigger Risk'
        : 'Routine Watch',
      guidance: [
        'Follow your clinician-prescribed asthma action plan; consult your doctor before changing medication.',
        'Consider wearing a well-fitting N95/FFP2 respirator during unavoidable travel through polluted air.',
        'Run an unobstructed HEPA air purifier indoors with windows kept shut during smoky periods.',
      ],
    },
  };

  const active = groups[selectedGroup];
  const Icon = active.icon;
  const riskBadgeClass = isUnavailable
    ? 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700'
    : isCritical
    ? 'text-rose-800 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800'
    : isElevated
    ? 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800'
    : 'text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800';

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm flex flex-col justify-between w-full transition-colors">
      <div>
        <div className="flex items-center space-x-2 mb-3">
          <ShieldAlert className="w-4 h-4 text-slate-700 dark:text-teal-400" aria-hidden="true" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Sensitive Group Exposure Precautions
          </h3>
        </div>

        <div
          className="flex space-x-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl mb-4 border border-slate-200/80 dark:border-slate-700"
          role="tablist"
          aria-label="Vulnerable population groups"
        >
          {(Object.keys(groups) as GroupKey[]).map((key) => {
            const isCurrent = selectedGroup === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={isCurrent}
                onClick={() => setSelectedGroup(key)}
                className={`flex-1 py-1.5 px-2 text-xs font-semibold rounded-lg transition-all ${
                  isCurrent
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm border border-slate-200 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {groups[key].label}
              </button>
            );
          })}
        </div>

        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 flex items-center justify-center flex-shrink-0">
              <Icon className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <span className="text-xs font-bold text-slate-900 dark:text-white block leading-tight">
                {active.label}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                {active.vulnerability}
              </span>
            </div>
          </div>

          <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border flex-shrink-0 ${riskBadgeClass}`}>
            {active.riskStatus}
          </span>
        </div>

        <div className="space-y-2 mt-4">
          {active.guidance.map((item, idx) => (
            <div
              key={idx}
              className="flex items-start space-x-2 text-xs text-slate-700 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-800/70 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-700/70"
            >
              <div className="w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center text-[10px] font-bold mt-0.5 flex-shrink-0">
                {idx + 1}
              </div>
              <span className="leading-snug">{item}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="pt-4 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 mt-4">
        Informational guidance adapted from WHO 2021 AQG &amp; {aqiScaleLabel} advisories — not individualized medical advice.
      </div>
    </div>
  );
};
