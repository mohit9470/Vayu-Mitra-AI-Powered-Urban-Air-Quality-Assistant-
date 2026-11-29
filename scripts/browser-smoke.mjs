import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const PORT = 3106;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const NEXT_BIN = './node_modules/next/dist/bin/next';

function resolveBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);

  for (const path of candidates) {
    if (existsSync(path)) return path;
  }
  return null;
}

async function waitForServer(serverLogsRef) {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(BASE_URL);
      if (res.ok) return res;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Next server failed to start:\n${serverLogsRef.logs}`);
}

function makeMockAirQuality(city, aqi, scale = 'pm_modeled_cpcb_breakpoints') {
  const category = aqi > 300 ? 'Very Poor' : aqi > 200 ? 'Poor' : 'Moderate';
  const aqiBand = aqi > 300 ? 'very_unhealthy' : aqi > 200 ? 'unhealthy' : 'sensitive';
  return {
    city,
    stationName: `${city} Test Monitor`,
    country: 'India',
    aqi,
    category,
    aqiBand,
    aqiScale: scale,
    aqiScaleLabel: 'Modeled PM-Only Est. (CPCB Breakpoints)',
    observationType: 'modeled_estimate',
    dominantPollutant: 'PM2.5',
    pollutants: { pm25: 65, pm10: 120, no2: 30, so2: 10, co: 1.1, o3: 28 },
    measurementMetadata: {
      aqiAveragingPeriod: '1-hour modeled grid (CPCB sub-index breakpoints)',
      pollutantAveragingPeriod: '1-hour modeled grid concentrations (not 24h station means)',
      supportsWho24hComparison: false,
      pollutantUnits: { pm25: 'µg/m³', pm10: 'µg/m³', no2: 'µg/m³', so2: 'µg/m³', co: 'mg/m³', o3: 'µg/m³' },
      caveats: ['Modeled hourly PM estimate'],
    },
    attributions: [{ name: 'Open-Meteo Air Quality API', url: 'https://open-meteo.com/en/docs/air-quality-api' }],
    observedAt: '2026-11-29T05:00:00.000Z',
    fetchedAt: '2026-11-29T05:05:00.000Z',
    timestamp: '2026-11-29T05:00:00.000Z',
    source: 'Open-Meteo Modeled Atmospheric Grid (PM-Only Est.)',
    requestedLocation: { mode: 'city', label: city },
    isFallback: false,
    isLiveLocation: false,
    hourlyForecast: [
      {
        hour: '15:30',
        displayTime: '3:30 PM',
        isoTime: '2026-11-29T10:00:00.000Z',
        aqi: Math.max(50, aqi - 40),
        pm25: 42,
        category: 'Moderate',
        notes: 'Modeled PM-only est.',
      },
      {
        hour: '17:30',
        displayTime: '5:30 PM',
        isoTime: '2026-11-29T12:00:00.000Z',
        aqi: null,
        pm25: null,
        category: 'Unavailable',
        notes: 'Hourly modeled data unavailable',
      },
      {
        hour: '01:30',
        displayTime: '30 Nov, 1:30 AM',
        isoTime: '2026-11-29T20:00:00.000Z',
        aqi: Math.max(40, aqi - 60),
        pm25: 36,
        category: 'Moderate',
        notes: 'Modeled PM-only est.',
      },
    ],
    forecastStatus: { kind: 'provider_modeled', label: 'Modeled Hourly PM Forecast (Open-Meteo)' },
    primaryHealthAction: `Test protective headline for ${city}.`,
  };
}

function makeMockPlan(airQuality) {
  return {
    timestamp: airQuality.timestamp,
    observedAt: airQuality.observedAt,
    fetchedAt: airQuality.fetchedAt,
    city: airQuality.city,
    liveAQI: airQuality.aqi,
    category: airQuality.category,
    aqiBand: airQuality.aqiBand,
    aqiScale: airQuality.aqiScale,
    personaTitle: `Plan for ${airQuality.city}`,
    summaryQuote: `Summary grounded for ${airQuality.city}.`,
    outdoorSchedulePlan: [
      {
        id: 'out-1',
        title: `Outdoor guidance (${airQuality.city})`,
        description: 'Check conditions before intense exercise.',
        category: 'outdoor_schedule',
        impactJustification: 'Reduces heavy breathing outdoors.',
        exposureReductionPercent: null,
        difficulty: 'Easy',
      },
    ],
    indoorAirHacks: [
      {
        id: 'in-1',
        title: 'Keep windows closed during peaks',
        description: 'Limit outdoor particulate infiltration.',
        category: 'indoor_hacks',
        impactJustification: 'Lowers indoor smoke accumulation.',
        exposureReductionPercent: null,
        difficulty: 'Easy',
      },
    ],
    commuteAlternatives: [
      {
        id: 'com-1',
        title: 'Use enclosed transit',
        description: 'Avoid prolonged kerbside idling plumes.',
        category: 'sustainable_commute',
        impactJustification: 'Reduces roadside exhaust inhalation.',
        exposureReductionPercent: null,
        difficulty: 'Moderate',
      },
    ],
    overallExposureReduction: null,
    environmentalBenefit: 'Lowers roadside emissions and particulate burden.',
    actionChecklist: [
      { id: 'c1', text: 'Verify local AQI', category: 'Outdoor' },
      { id: 'c2', text: 'Close windows in peaks', category: 'Indoor' },
      { id: 'c3', text: 'Use recirculation in traffic', category: 'Commute' },
    ],
    guidanceMetadata: {
      observationType: airQuality.observationType,
      aqiScale: airQuality.aqiScale,
      aqiScaleLabel: airQuality.aqiScaleLabel,
      confidence: 'moderate',
      isStale: false,
      isUnavailable: false,
      sourceModel: 'deterministic',
      assumptions: ['Test assumption'],
      healthDisclaimer: 'Not medical advice.',
    },
  };
}

const executablePath = resolveBrowserExecutable();
if (!executablePath) {
  console.error('No Chrome/Edge executable found for browser smoke tests.');
  process.exit(1);
}

const logsRef = { logs: '' };
const server = spawn(process.execPath, [NEXT_BIN, 'start', '-H', '127.0.0.1', '-p', String(PORT)], {
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.on('data', (d) => { logsRef.logs += d.toString(); });
server.stderr.on('data', (d) => { logsRef.logs += d.toString(); });

let browser;
try {
  const initialRes = await waitForServer(logsRef);
  const cspHeader = initialRes.headers.get('content-security-policy') ?? '';
  const scriptSrcDirective =
    cspHeader
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('script-src')) ?? '';
  assert.match(scriptSrcDirective, /^script-src 'self' 'nonce-[^']+' 'strict-dynamic'$/, 'Strict script nonce CSP missing');
  assert.ok(!scriptSrcDirective.includes("'unsafe-inline'"), 'script-src must not allow unsafe-inline');

  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const context = await browser.newContext();
  await context.addInitScript(() => {
    try {
      if (!localStorage.getItem('vayumitra_theme')) {
        localStorage.setItem('vayumitra_theme', 'dark');
      }
    } catch {}
    // Simulate geolocation permission denial cleanly
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition(_ok, err) {
          if (typeof err === 'function') {
            err({ code: 1, PERMISSION_DENIED: 1, message: 'User denied Geolocation' });
          }
        },
      },
    });
  });

  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const cspViolations = [];
  let gpsPlanOffline = false;
  let gpsTelemetryOffline = false;
  let gpsGeocodeUnavailable = false;
  let gpsPlanCalls = 0;
  let pausedGpsPlan;

  page.on('console', (msg) => {
    const expectedServiceError = (gpsPlanOffline || gpsTelemetryOffline) &&
      /^Failed to load resource: the server responded with a status of 503\b/.test(msg.text());
    if (msg.type() === 'error' && !expectedServiceError) consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await page.exposeFunction('__recordCspViolation', (directive) => cspViolations.push(directive));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__recordCspViolation(e.violatedDirective);
    });
  });

  let syncCalls = 0;
  let kolkataPlanCalls = 0;
  await page.route('**/api/recommend', async (route) => {
    const req = route.request();
    const body = req.postDataJSON();
    const city = body?.city || 'Delhi';
    let aqi = city === 'Kolkata' ? 265 : city === 'Mumbai' ? 160 : 340;
    if (city === 'Mumbai') {
      await new Promise((r) => setTimeout(r, 350));
    } else if (city === 'Kolkata') {
      kolkataPlanCalls += 1;
      if (kolkataPlanCalls === 1) {
        await new Promise((r) => setTimeout(r, 20));
      } else {
        // Delayed same-location recommendation returning earlier AQI 160 while Sync writes 420
        aqi = 160;
        await new Promise((r) => setTimeout(r, 450));
      }
    }
    const isGps = Boolean(body?.coordinates);
    if (isGps) {
      gpsPlanCalls += 1;
      if (pausedGpsPlan) await pausedGpsPlan;
      if (gpsPlanOffline) {
        await route.fulfill({ status: 503, json: { error: 'Recommendations temporarily unavailable' } });
        return;
      }
    }
    const label = isGps
      ? `GPS (${body.coordinates.latitude.toFixed(2)}°, ${body.coordinates.longitude.toFixed(2)}°)`
      : city;
    const aq = {
      ...makeMockAirQuality(label, isGps ? 155 : aqi),
      isLiveLocation: isGps,
      requestedLocation: isGps
        ? { mode: 'coordinates', label, coordinates: body.coordinates }
        : { mode: 'city', label },
    };
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, airQuality: aq, plan: makeMockPlan(aq) }),
    });
  });

  await page.route('https://api.bigdatacloud.net/data/reverse-geocode-client**', async (route) => {
    if (gpsGeocodeUnavailable) {
      await route.fulfill({ status: 200, json: {} });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        locality: 'Malviya Nagar',
        city: 'Jaipur',
        principalSubdivision: 'Rajasthan',
        countryName: 'India',
      }),
    });
  });

  await page.route('**/api/aqi**', async (route) => {
    syncCalls += 1;
    const url = new URL(route.request().url());
    const lat = url.searchParams.get('lat');
    const lon = url.searchParams.get('lon');
    if (lat !== null && lon !== null) {
      assert.equal(lat, '26.91');
      assert.equal(lon, '75.79');
      if (gpsTelemetryOffline) {
        await route.fulfill({ status: 503, json: { error: 'Readings temporarily unavailable' } });
      } else {
        const label = `GPS (${lat}°, ${lon}°)`;
        const reading = makeMockAirQuality(label, 195);
        await route.fulfill({
          status: 200,
          json: { ...reading, isLiveLocation: true, requestedLocation: { mode: 'coordinates', label } },
        });
      }
      return;
    }
    const city = url.searchParams.get('city') || 'Kolkata';
    const aq = makeMockAirQuality(city, 420);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(aq),
    });
  });

  // 1. Load home page: verifies dark theme init, CSP nonce hydration, and geolocation denial handling
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  const isDarkOnLoad = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  assert.equal(isDarkOnLoad, true, 'theme-init.js should apply dark class from localStorage');
  await page.getByText(/Location permission was denied/i).waitFor({ timeout: 5000 });
  await page.getByText('Plan for Delhi').waitFor({ timeout: 5000 });

  const skipLink = page.getByRole('link', { name: 'Skip to main content' });
  await skipLink.focus();
  await skipLink.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'dashboard-main');

  const sensitiveGroups = page.getByRole('group', { name: 'Vulnerable population groups' });
  const children = sensitiveGroups.getByRole('radio', { name: 'Children & Infants' });
  const olderAdults = sensitiveGroups.getByRole('radio', { name: 'Elderly Citizens' });
  assert.ok(await children.isChecked());
  await children.focus();
  await children.press('ArrowRight');
  assert.ok(await olderAdults.isChecked());
  await page.getByText(/Older adults face higher cardiopulmonary vulnerability/i).waitFor();

  const actionFilters = page.getByRole('group', { name: 'Filter action recommendations by category' });
  const indoorFilter = actionFilters.getByRole('button', { name: 'Indoor Hacks' });
  const outdoorCard = page.getByRole('heading', { name: 'Outdoor guidance (Delhi)' });
  await indoorFilter.press('Space');
  assert.equal(await indoorFilter.getAttribute('aria-pressed'), 'true');
  assert.equal(await outdoorCard.count(), 0);
  await actionFilters.getByRole('button', { name: /All Actions/ }).press('Enter');
  await outdoorCard.waitFor();

  // Toggle theme to light cleanly
  await page.getByRole('button', { name: /Switch to light mode/i }).click();
  const isDarkAfterToggle = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  assert.equal(isDarkAfterToggle, false, 'Header toggle should switch dark mode off');

  // 2. Rapid location switching (Mumbai delayed 350ms -> Kolkata fast 20ms): Kolkata must win!
  const citySelect = page.locator('#city-select');
  await citySelect.selectOption('Mumbai');
  await citySelect.selectOption('Kolkata');
  await page.getByText('Plan for Kolkata').waitFor({ timeout: 5000 });
  await page.waitForTimeout(450);
  const finalHeading = await page.locator('h2:has-text("Plan for")').textContent();
  assert.equal(finalHeading?.trim(), 'Plan for Kolkata', 'Late Mumbai response must not overwrite Kolkata');

  // 3. Overlapping same-location AQI (420) vs delayed recommendation (160): gauge must keep 420 and mark plan stale
  await page.getByRole('button', { name: /Update Personalized Daily Plan/i }).click();
  await page.waitForTimeout(30);
  await page.getByRole('button', { name: 'Sync' }).click();
  await page.getByRole('img', { name: /420/ }).waitFor({ timeout: 3000 });
  assert.equal(syncCalls, 1, 'Manual Sync should trigger one /api/aqi request');

  // Wait for delayed recommendation (160) to finish and confirm gauge stays at 420 while stale banner renders
  await page.waitForTimeout(550);
  await page.getByRole('img', { name: /420/ }).waitFor({ timeout: 2000 });
  await page.getByRole('button', { name: /Regenerate Plan/i }).waitFor({ timeout: 2000 });

  // 4. Manual Sync cooldown enforcement
  await page.getByRole('button', { name: 'Sync' }).click();
  await page.getByText(/Manual sync cooldown active/i).waitFor({ timeout: 3000 });
  assert.equal(syncCalls, 1, 'Second rapid Sync must be blocked by cooldown');

  // 5. Grant GPS location and verify exact reverse-geocoded place name displays in place of raw GPS label
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition(ok) {
          ok({ coords: { latitude: 26.9125, longitude: 75.7874 } });
        },
      },
    });
  });
  await page.getByRole('button', { name: /Use My Live Location/i }).click();
  await page.getByText('For Malviya Nagar, Jaipur, Rajasthan • Scale Index: 155').waitFor({ timeout: 5000 });
  await page.getByText(/Live GPS active near Malviya Nagar, Jaipur, Rajasthan/i).waitFor({ timeout: 5000 });
  const gpsOptionText = await page.locator('#city-select option[value="__gps__"]').textContent();
  assert.equal(gpsOptionText?.trim(), 'Live GPS: Malviya Nagar, Jaipur, Rajasthan');

  // 6. A failed GPS recommendation falls back to the telemetry endpoint for the same location.
  const locationBar = page.getByRole('region', { name: 'Live location status' });
  const refreshGps = locationBar.getByRole('button', { name: 'Refresh Live GPS' });
  const gpsReading = page.getByRole('img', { name: /195/ });
  gpsPlanOffline = true;
  gpsGeocodeUnavailable = true;
  await refreshGps.click();
  await gpsReading.waitFor();
  await page.getByText('Couldn’t update your action plan. You can retry below.').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Retry air quality' }).count(), 0);
  assert.equal((await locationBar.textContent()).match(/26\.91/g)?.length, 1);
  assert.equal((await page.locator('#city-select option[value="__gps__"]').textContent())?.trim(), 'GPS (26.91°, 75.79°)');

  // 7. If both fail, the main panel retries readings independently of recommendations.
  gpsTelemetryOffline = true;
  await refreshGps.click();
  await page.getByText('Couldn’t load air-quality readings. Retry or choose a city.').waitFor();
  assert.equal(await gpsReading.count(), 0);
  const plansBeforeRetry = gpsPlanCalls;
  gpsTelemetryOffline = false;
  await page.getByRole('button', { name: 'Retry air quality' }).click();
  await gpsReading.waitFor();
  assert.equal(gpsPlanCalls, plansBeforeRetry);

  gpsPlanOffline = false;
  await page.getByRole('button', { name: 'Update Personalized Daily Plan' }).click();
  await page.getByRole('img', { name: /155/ }).waitFor();
  assert.equal(await page.getByText('Couldn’t update your action plan. You can retry below.').count(), 0);

  // 8. Readings also recover while a slow recommendation is still pending.
  let resumeGpsPlan;
  pausedGpsPlan = new Promise((resolve) => { resumeGpsPlan = resolve; });
  try {
    await refreshGps.click();
    await gpsReading.waitFor({ timeout: 8000 });
    assert.equal(await page.getByText('Couldn’t update your action plan. You can retry below.').count(), 0);
  } finally {
    resumeGpsPlan();
    pausedGpsPlan = null;
  }
  await page.getByText('For GPS (26.91°, 75.79°) • Scale Index: 155').waitFor();

  assert.deepEqual(cspViolations, [], `Unexpected CSP violations: ${cspViolations.join(', ')}`);
  assert.deepEqual(pageErrors, [], `Unexpected uncaught page errors: ${pageErrors.join(', ')}`);
  assert.deepEqual(consoleErrors, [], `Unexpected console errors: ${consoleErrors.join(', ')}`);

  console.log('BROWSER_SMOKE_ALL_PASSED');
} finally {
  await browser?.close();
  server.kill();
}
