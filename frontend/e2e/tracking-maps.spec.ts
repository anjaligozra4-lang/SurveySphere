import { expect, test } from '@playwright/test';

const WORKER_USER = {
  id: '11111111-1111-1111-1111-111111111111',
  email: 'worker@surveysphere.local',
  full_name: 'Punjab Field Worker 01',
  role: 'field_worker',
  is_active: true,
};

const ADMIN_USER = {
  id: '22222222-2222-2222-2222-222222222222',
  email: 'admin@surveysphere.local',
  full_name: 'SurveySphere Admin',
  role: 'admin',
  is_active: true,
};

async function mockLeafletTiles(page: import('@playwright/test').Page) {
  await page.route('https://*.tile.openstreetmap.org/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('') })
  );
  await page.route('https://*.basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('') })
  );
}

test.describe('Field Companion & Admin Live Tracking Maps', () => {
  test('Field Companion: consent gating, live map rendering, marker ping update, recenter/zoom, and stop', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 30.901, longitude: 75.857, accuracy: 18 });
    await mockLeafletTiles(page);

    let pingCount = 0;
    await page.addInitScript(() => {
      localStorage.setItem('surveysphere_access_token', 'test-worker-token');
      localStorage.setItem('surveysphere_refresh_token', 'test-worker-refresh');
    });

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      if (url.endsWith('/auth/me')) {
        return route.fulfill({ json: WORKER_USER });
      }
      if (url.includes('/tasks')) {
        return route.fulfill({
          json: [
            {
              id: 'task-worker-1',
              title: 'Ward 5 Household Survey',
              status: 'in_progress',
              survey_title: 'Household Questionnaire',
            },
          ],
        });
      }
      if (url.includes('/tracking/sessions/start')) {
        return route.fulfill({ json: { id: 'sess-worker-1' } });
      }
      if (url.includes('/tracking/sessions/sess-worker-1/ping')) {
        pingCount += 1;
        return route.fulfill({ json: { ok: true } });
      }
      if (url.includes('/tracking/sessions/sess-worker-1/stop')) {
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({ json: [] });
    });

    await page.goto('/worker/tasks');

    // Paused state: never tracks or renders live map before consent
    await expect(page.getByText('Location Tracking Paused')).toBeVisible();
    await expect(page.getByTestId('worker-live-map')).toHaveCount(0);

    // Open consent panel: Confirm button disabled until consent checked
    await page.getByRole('button', { name: /Start Work Tracking/i }).click();
    const confirmBtn = page.getByRole('button', { name: /Confirm & Start Tracking/i });
    await expect(confirmBtn).toBeDisabled();

    await page.getByRole('checkbox').check();
    await expect(confirmBtn).toBeEnabled();
    await confirmBtn.click();

    // Active section + Leaflet map + telemetry rendered with real GPS coordinates
    await expect(page.getByText('Work Location Tracking Active')).toBeVisible();
    await expect(page.getByTestId('worker-live-map')).toBeVisible();
    await expect(page.getByTestId('worker-live-map')).toHaveClass(/leaflet-container/);
    await expect(page.getByTestId('worker-live-map').locator('svg.leaflet-zoom-animated')).toBeVisible();
    await expect(page.getByText('30.90100')).toBeVisible();
    await expect(page.getByText('75.85700')).toBeVisible();
    await expect(page.getByText('±18 m')).toBeVisible();
    await expect(
      page.getByTestId('worker-tracking-active-section').getByText('Last Sync', { exact: true })
    ).toBeVisible();
    expect(pingCount).toBeGreaterThanOrEqual(1);

    // Recenter & zoom controls
    await page.getByTestId('worker-map-zoom-in').click();
    await page.getByTestId('worker-map-zoom-out').click();
    await page.getByTestId('worker-map-recenter').click();

    // New GPS ping updates coordinates & marker
    await context.setGeolocation({ latitude: 30.9125, longitude: 75.8691, accuracy: 12 });
    await expect(page.getByText('30.91250')).toBeVisible();
    await expect(page.getByText('75.86910')).toBeVisible();

    // Stop tracking removes live map and returns to paused state
    await page.getByRole('button', { name: /Stop Tracking/i }).click();
    await expect(page.getByText('Location Tracking Paused')).toBeVisible();
    await expect(page.getByTestId('worker-live-map')).toHaveCount(0);
  });

  test('Field Companion: handles GPS permission denied without rendering fake coordinates', async ({
    page,
  }) => {
    await mockLeafletTiles(page);
    await page.addInitScript(() => {
      localStorage.setItem('surveysphere_access_token', 'test-worker-token');
      localStorage.setItem('surveysphere_refresh_token', 'test-worker-refresh');
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          watchPosition: (_ok: unknown, err: (e: { code: number; PERMISSION_DENIED: number }) => void) => {
            err({ code: 1, PERMISSION_DENIED: 1 });
            return 1;
          },
          clearWatch: () => {},
        },
      });
    });

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      if (url.endsWith('/auth/me')) return route.fulfill({ json: WORKER_USER });
      if (url.includes('/tasks')) {
        return route.fulfill({
          json: [
            {
              id: 'task-worker-denied',
              title: 'Ward 5 Household Survey',
              status: 'in_progress',
              survey_title: 'Household Questionnaire',
            },
          ],
        });
      }
      if (url.includes('/tracking/sessions/start')) return route.fulfill({ json: { id: 'sess-denied' } });
      return route.fulfill({ json: [] });
    });

    await page.goto('/worker/tasks');
    await page.getByRole('button', { name: /Start Work Tracking/i }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: /Confirm & Start Tracking/i }).click();

    await expect(page.getByTestId('worker-map-waiting')).toBeVisible();
    await expect(page.getByTestId('worker-live-map')).toHaveCount(0);
    await expect(page.getByText(/Location permission denied/i)).toBeVisible();
  });

  test('Admin Live Tracking: renders consented active workers, filters unconsented, and shows details on selection', async ({
    page,
  }) => {
    await mockLeafletTiles(page);
    await page.addInitScript(() => {
      localStorage.setItem('surveysphere_access_token', 'test-admin-token');
      localStorage.setItem('surveysphere_refresh_token', 'test-admin-refresh');
    });

    const nowIso = new Date().toISOString();
    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      if (url.endsWith('/auth/me')) return route.fulfill({ json: ADMIN_USER });
      if (url.includes('/tracking/live')) {
        return route.fulfill({
          json: [
            {
              id: 'live-1',
              worker_id: 'w-1',
              worker_name: 'Consented Worker',
              worker_email: 'consented@surveysphere.local',
              team_name: 'Punjab Regional Team',
              task_id: 't-1',
              task_title: 'Ward 5 Household Survey',
              task_status: 'in_progress',
              survey_id: 's-child',
              survey_title: 'Household Questionnaire',
              parent_campaign_id: 's-main',
              parent_campaign_title: 'Punjab Main Campaign',
              area_name: 'Ward 5',
              district: 'Ludhiana',
              constituency: 'Ludhiana West',
              state: 'Punjab',
              status: 'active',
              location_status: 'live',
              consent_given: true,
              consent_timestamp: nowIso,
              started_at: nowIso,
              ended_at: null,
              latest_latitude: 30.901,
              latest_longitude: 75.857,
              latest_accuracy_meters: 12,
              latest_speed_mps: 2.5,
              latest_heading_deg: 90,
              last_updated_at: nowIso,
              outside_geofence: false,
              completed_surveys_count: 4,
              active_tasks_count: 1,
            },
            {
              id: 'live-2',
              worker_id: 'w-2',
              worker_name: 'Unconsented Worker',
              worker_email: 'unconsented@surveysphere.local',
              team_name: 'Punjab Regional Team',
              task_id: null,
              task_title: null,
              task_status: null,
              survey_id: null,
              survey_title: null,
              parent_campaign_id: null,
              parent_campaign_title: null,
              area_name: null,
              district: null,
              constituency: null,
              state: null,
              status: 'active',
              location_status: 'live',
              consent_given: false,
              consent_timestamp: null,
              started_at: nowIso,
              ended_at: null,
              latest_latitude: 31.1,
              latest_longitude: 75.3,
              latest_accuracy_meters: 20,
              latest_speed_mps: null,
              latest_heading_deg: null,
              last_updated_at: nowIso,
              outside_geofence: false,
              completed_surveys_count: 0,
              active_tasks_count: 0,
            },
          ],
        });
      }
      if (url.includes('/tracking/workers/')) return route.fulfill({ json: [] });
      return route.fulfill({ json: [] });
    });

    await page.goto('/admin/tracking');

    await expect(page.getByText('Consented Worker')).toBeVisible();
    await expect(page.getByText('Unconsented Worker')).toHaveCount(0);
    await expect(page.getByText('Punjab Main Campaign')).toBeVisible();
    await expect(page.getByTestId('admin-map-recenter')).toBeVisible();

    // Select worker to inspect full telemetry details
    await page.getByRole('button', { name: /Consented Worker/i }).click();
    await expect(page.getByText('Consented Worker — Field Telemetry')).toBeVisible();
    await expect(page.locator('section').getByText('Ward 5 Household Survey', { exact: true })).toBeVisible();
    await expect(page.getByText('Main Campaign: Punjab Main Campaign', { exact: true })).toBeVisible();
    await expect(page.getByText(/Ludhiana · Ludhiana West/)).toBeVisible();
    await expect(page.getByText('±12 m')).toBeVisible();
    await page.getByTestId('admin-map-recenter').click();
  });
});
