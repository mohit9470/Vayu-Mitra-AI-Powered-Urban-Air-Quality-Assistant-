import React, { useId, useState } from 'react';
import { ShieldAlert, Baby, HeartPulse, Activity } from 'lucide-react';
import { AirQualityData } from '@/types/aqi';

interface VulnerableGroupCardProps {
  airQuality: AirQualityData;
}

const groups = {
  children: {
    label: 'Children & Infants',
    icon: Baby,
    vulnerability:
      'Children breathe more air per kilogram of body weight and have developing respiratory systems.',
    risk: { critical: 'High Precaution', elevated: 'Sensitive Precaution', routine: 'Standard Watch' },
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
    risk: { critical: 'High Precaution', elevated: 'Moderate Precaution', routine: 'Routine Watch' },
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
    risk: { critical: 'Elevated Trigger Alert', elevated: 'Moderate Trigger Risk', routine: 'Routine Watch' },
    guidance: [
      'Follow your clinician-prescribed asthma action plan; consult your doctor before changing medication.',
      'Consider wearing a well-fitting N95/FFP2 respirator during unavoidable travel through polluted air.',
      'Run an unobstructed HEPA air purifier indoors with windows kept shut during smoky periods.',
    ],
  },
};

type GroupKey = keyof typeof groups;

export const VulnerableGroupCard: React.FC<VulnerableGroupCardProps> = ({ airQuality }) => {
  const groupName = useId();
  const [selectedGroup, setSelectedGroup] = useState<GroupKey>('children');
  const { aqiBand, observationType, aqiScaleLabel } = airQuality;

  const isUnavailable = observationType === 'unavailable' || aqiBand === 'unavailable';
  const isCritical = aqiBand === 'very_unhealthy' || aqiBand === 'hazardous';
  const isElevated = aqiBand === 'unhealthy' || aqiBand === 'sensitive' || isCritical;

  const active = groups[selectedGroup];
  const Icon = active.icon;
  const riskStatus = isUnavailable ? 'Live Index Unavailable'
    : active.risk[isCritical ? 'critical' : isElevated ? 'elevated' : 'routine'];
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

        <fieldset className="flex space-x-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl mb-4 border border-slate-200/80 dark:border-slate-700">
          <legend className="sr-only">Vulnerable population groups</legend>
          {(Object.keys(groups) as GroupKey[]).map((key) => (
            <label key={key} className="flex-1 cursor-pointer">
              <input
                className="peer sr-only"
                type="radio"
                name={groupName}
                value={key}
                checked={selectedGroup === key}
                onChange={() => setSelectedGroup(key)}
              />
              <span className="block h-full text-center py-1.5 px-2 text-xs font-semibold rounded-lg border border-transparent text-slate-600 dark:text-slate-300 peer-checked:bg-white dark:peer-checked:bg-slate-900 peer-checked:text-slate-900 dark:peer-checked:text-white peer-checked:border-slate-200 dark:peer-checked:border-slate-700 peer-focus-visible:ring-2 peer-focus-visible:ring-teal-600">
                {groups[key].label}
              </span>
            </label>
          ))}
        </fieldset>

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
            {riskStatus}
          </span>
        </div>

        <ul className="space-y-2 mt-4" role="list">
          {active.guidance.map((item, idx) => (
            <li
              key={item}
              className="flex items-start space-x-2 text-xs text-slate-700 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-800/70 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-700/70"
            >
              <div aria-hidden="true" className="w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center text-[10px] font-bold mt-0.5 flex-shrink-0">
                {idx + 1}
              </div>
              <span className="leading-snug">{item}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="pt-4 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 mt-4">
        Informational guidance adapted from WHO 2021 AQG &amp; {aqiScaleLabel} advisories — not individualized medical advice.
      </div>
    </div>
  );
};
