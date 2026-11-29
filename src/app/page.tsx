'use client';

import { AlertCircle, RefreshCw, X } from 'lucide-react';
import { Header } from '@/components/Header';
import { PersistentBanner } from '@/components/PersistentBanner';
import { BentoHeroCard } from '@/components/BentoHeroCard';
import { ForecastSparkline } from '@/components/ForecastSparkline';
import { PollutantBentoGrid } from '@/components/PollutantBentoGrid';
import { VulnerableGroupCard } from '@/components/VulnerableGroupCard';
import { TiltCard } from '@/components/TiltCard';
import { LocationQuickBar } from '@/components/LocationQuickBar';
import { PersonaSelector } from '@/components/PersonaSelector';
import { ActionCards } from '@/components/ActionCards';
import { ImpactBreakdown } from '@/components/ImpactBreakdown';
import { AdoptedChecklist } from '@/components/AdoptedChecklist';
import { useAirQualityDashboard } from '@/hooks/useAirQualityDashboard';

export default function Dashboard() {
  const {
    locationMode,
    activeLocationLabel,
    airQuality,
    userContext,
    plan,
    isPlanStale,
    isLoadingAQI,
    isLoadingPlan,
    isLocating,
    autoRefreshEnabled,
    errorNotice,
    telemetryError,
    planError,
    setTelemetryError,
    setAutoRefreshEnabled,
    setErrorNotice,
    selectCity,
    detectLiveLocation,
    updateUserContext,
    regeneratePlan,
    refreshAQI,
  } = useAirQualityDashboard();
  const notice = errorNotice ?? (airQuality ? telemetryError : null);
  const isWaitingForTelemetry = isLocating || isLoadingAQI || !telemetryError;

  return (
    <div className="flex-1 flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 selection:bg-slate-800 selection:text-white transition-colors">
      <a href="#dashboard-main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-md focus:bg-white focus:p-3 focus:text-slate-900">
        Skip to main content
      </a>
      <Header />

      <PersistentBanner
        airQuality={airQuality}
        isLoading={isLoadingAQI}
        onRefresh={() => refreshAQI()}
        autoRefreshEnabled={autoRefreshEnabled}
        onToggleAutoRefresh={() => setAutoRefreshEnabled((prev) => !prev)}
      />

      {notice && (
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4">
          <div
            className="bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 rounded-xl px-4 py-3 flex items-center justify-between text-xs shadow-sm"
            role="alert"
          >
            <div className="flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0" aria-hidden="true" />
              <span className="font-medium">{notice}</span>
            </div>
            <button
              type="button"
              onClick={() => errorNotice ? setErrorNotice(null) : setTelemetryError(null)}
              className="text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-white p-1 rounded-md"
              aria-label="Dismiss alert"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <main id="dashboard-main" tabIndex={-1} className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-7">
        <LocationQuickBar
          activeCity={activeLocationLabel}
          onUseLiveLocation={detectLiveLocation}
          isLocating={isLocating}
          isLiveLocationActive={locationMode === 'gps'}
        />

        {/* SECTION 1: Balanced Atmospheric Bento Grid */}
        {airQuality ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <div>
                <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                  Atmospheric Telemetry &amp; Exposure Overview
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Source-attributed air quality readings, provider forecasts, and conservative guidance
                </p>
              </div>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-0.5 rounded-full">
                {autoRefreshEnabled ? 'Auto-Sync Active' : 'Manual Sync'}
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <div className="lg:col-span-7 flex">
                <TiltCard className="w-full flex" maxTilt={4}>
                  <BentoHeroCard airQuality={airQuality} />
                </TiltCard>
              </div>
              <div className="lg:col-span-5 flex">
                <TiltCard className="w-full flex" maxTilt={4}>
                  <ForecastSparkline airQuality={airQuality} />
                </TiltCard>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <div className="lg:col-span-6 flex">
                <TiltCard className="w-full flex" maxTilt={4}>
                  <PollutantBentoGrid airQuality={airQuality} />
                </TiltCard>
              </div>
              <div className="lg:col-span-6 flex">
                <TiltCard className="w-full flex" maxTilt={4}>
                  <VulnerableGroupCard airQuality={airQuality} />
                </TiltCard>
              </div>
            </div>
          </div>
        ) : (
          <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 text-center">
            {isWaitingForTelemetry ? (
              <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
                Loading air-quality readings…
              </p>
            ) : (
              <>
                <p role="alert" className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  {telemetryError}
                </p>
                <button
                  type="button"
                  onClick={() => refreshAQI('recovery')}
                  className="mt-3 px-4 py-2 rounded-xl bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-teal-800 focus-visible:ring-2 focus-visible:ring-teal-600"
                >
                  Retry air quality
                </button>
              </>
            )}
          </section>
        )}

        {/* SECTION 2: Household Persona & Routine Context Form */}
        <div className="pt-2">
          {planError && airQuality && (
            <p role="status" className="mb-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-3 text-sm text-amber-900 dark:text-amber-200">
              {planError}
            </p>
          )}
          <PersonaSelector
            userContext={userContext}
            activeLocationLabel={activeLocationLabel}
            onChangeUserContext={updateUserContext}
            onSelectCity={selectCity}
            onUseLiveLocation={detectLiveLocation}
            onGenerate={regeneratePlan}
            isLoading={isLoadingPlan}
            isLocating={isLocating}
            isLiveLocationActive={locationMode === 'gps'}
          />
        </div>

        {/* SECTION 3: Personalized Action Plan & Impact */}
        {plan && (
          <div
            className={`space-y-6 pt-3 transition-opacity duration-200 ${
              isLoadingPlan ? 'opacity-60 pointer-events-none' : 'opacity-100'
            }`}
          >
            {isPlanStale && (
              <div
                className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200"
                role="status"
              >
                <span>
                  Telemetry or routine settings changed since this plan was generated. Regenerate to align recommendations with the latest snapshot.
                </span>
                <button
                  type="button"
                  onClick={regeneratePlan}
                  disabled={isLoadingPlan}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-teal-700 text-white font-semibold hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Regenerate Plan</span>
                </button>
              </div>
            )}

            <div className="border-t border-slate-200 dark:border-slate-800 pt-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                    {plan.personaTitle}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    For {plan.city} • Scale Index:{' '}
                    <span className="font-mono font-bold">
                      {plan.liveAQI !== null ? plan.liveAQI : 'Unavailable'}
                    </span>{' '}
                    ({plan.category})
                  </p>
                </div>
                {isLoadingPlan && (
                  <span className="text-xs font-medium text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 px-3 py-1 rounded-full self-start sm:self-auto">
                    Updating recommendations...
                  </span>
                )}
              </div>

              <ActionCards plan={plan} />
            </div>

            <ImpactBreakdown plan={plan} />
            <AdoptedChecklist items={plan.actionChecklist} />
          </div>
        )}
      </main>

      <footer className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 py-6 mt-12 text-center text-xs text-slate-500 dark:text-slate-400 transition-colors">
        <div className="max-w-7xl mx-auto px-4">
          <p className="font-semibold text-slate-700 dark:text-slate-200 mb-1">
            VayuMitra — AI-Powered Urban Air Quality Assistant
          </p>
          <p>
            Source-Attributed Atmospheric Telemetry • Open-Meteo &amp; WAQI • Light &amp; Dark Adaptive UI
          </p>
        </div>
      </footer>
    </div>
  );
}
