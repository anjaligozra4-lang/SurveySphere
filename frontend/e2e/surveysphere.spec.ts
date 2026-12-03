import { expect, test } from '@playwright/test';

const SHOT_DIR =
  'C:/Users/Hp/.gemini/antigravity/brain/f5572414-f641-4177-84b2-3394f24ce334/screenshots';

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? '';
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? '';

test.describe('SurveySphere Public, Auth, Theme & Responsive UI', () => {
  test('landing page renders thermal hero visual, Simulation Preview badge, and core sections', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Design Smarter Surveys/i })).toBeVisible();
    await expect(page.getByTestId('hero-operations-visual')).toBeVisible();
    await expect(page.getByText('Simulation Preview').first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Get Started \/ Sign In/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Dynamic Survey Studio' })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Consent-Based Workforce Tracking' })
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'AI Smart Questions' })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);
    expect(errors).toEqual([]);

    await page.screenshot({ path: `${SHOT_DIR}/01-landing-desktop.png`, fullPage: true });
  });

  test('theme switches cleanly between light and dark and persists across reload', async ({
    page,
  }) => {
    await page.goto('/');
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'light');

    await page.getByRole('button', { name: 'Switch color theme' }).click();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: `${SHOT_DIR}/07-dark-landing.png`, fullPage: false });

    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'dark');

    await page.getByRole('button', { name: 'Switch color theme' }).click();
    await expect(html).toHaveAttribute('data-theme', 'light');
  });

  test('unauthenticated access to protected route redirects to login', async ({ page }) => {
    await page.goto('/admin/overview');
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('heading', { name: /Welcome back/i })).toBeVisible();
  });

  test('login form validates input and toggles password visibility', async ({ page }) => {
    await page.goto('/login');
    const pwInput = page.getByPlaceholder('Enter your password');
    await expect(pwInput).toHaveAttribute('type', 'password');

    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(pwInput).toHaveAttribute('type', 'text');

    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('Please enter a valid email address')).toBeVisible();

    await page.screenshot({ path: `${SHOT_DIR}/02-login-validation.png`, fullPage: true });
  });

  test('forgot password and invalid reset-link UI handle states cleanly', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page).toHaveURL(/\/forgot-password/);
    await expect(page.getByRole('heading', { name: /Reset your password/i })).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/03-forgot-password.png`, fullPage: true });

    await page.goto('/reset-password');
    await expect(page.getByText(/Reset link invalid or expired/i)).toBeVisible();
  });

  test('public routes stay overflow-free across all 9 target viewports (320px to 1920px)', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const widths = [320, 360, 390, 430, 768, 1024, 1280, 1440, 1920];
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Design Smarter Surveys/i })).toBeVisible();
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      const overflowLanding = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(overflowLanding, `Landing overflow at ${width}px`).toBe(false);
      if (width === 390) {
        await page.screenshot({ path: `${SHOT_DIR}/04-landing-mobile.png` });
      }
    }

    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      const overflowLogin = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(overflowLogin, `Login overflow at ${width}px`).toBe(false);
      if (width === 390) {
        await page.screenshot({ path: `${SHOT_DIR}/05-login-mobile.png` });
      }
    }
  });

  test('simulated browser geolocation triggers WorkerTrackingBanner watchPosition telemetry', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      permissions: ['geolocation'],
      geolocation: { latitude: 30.901, longitude: 75.8573, accuracy: 18 },
    });
    const page = await context.newPage();

    await page.addInitScript(() => {
      localStorage.setItem('surveysphere_access_token', 'sim-worker-token');
      localStorage.setItem('surveysphere_refresh_token', 'sim-worker-refresh');
    });

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      if (url.endsWith('/auth/me')) {
        return route.fulfill({
          json: {
            id: '00000000-0000-0000-0000-000000000010',
            email: 'sim-worker@surveysphere.local',
            full_name: 'Simulated GPS Worker',
            role: 'field_worker',
            is_active: true,
            can_create_survey_drafts: false,
            team_id: null,
          },
        });
      }
      if (url.includes('/tasks')) {
        return route.fulfill({
          json: [
            {
              id: '00000000-0000-0000-0000-000000000101',
              title: 'Ludhiana Ward 14 Survey',
              status: 'in_progress',
              priority: 'high',
              survey_id: '00000000-0000-0000-0000-000000000201',
              survey_title: 'Punjab Civic Pulse',
              due_date: null,
              area_name: 'Model Town Sector 2',
            },
          ],
        });
      }
      if (url.includes('/analytics/worker')) {
        return route.fulfill({
          json: {
            assigned_tasks: 1,
            completed_tasks: 0,
            pending_tasks: 1,
            submitted_responses: 0,
            approved_responses: 0,
            correction_requests: 0,
            personal_completion_rate: 0,
          },
        });
      }
      if (url.includes('/responses')) return route.fulfill({ json: [] });
      if (url.includes('/notifications')) {
        return route.fulfill({ json: { items: [], unread_count: 0 } });
      }
      if (url.endsWith('/tracking/sessions/start')) {
        return route.fulfill({ status: 201, json: { id: 'sim-session-1' } });
      }
      if (url.includes('/tracking/sessions/sim-session-1/ping')) {
        return route.fulfill({ status: 201, json: { status: 'recorded', outside_geofence: false } });
      }
      if (url.includes('/tracking/sessions/sim-session-1/stop')) {
        return route.fulfill({ json: { status: 'stopped' } });
      }
      return route.fulfill({ json: {} });
    });

    await page.goto('/worker/overview');
    await expect(page.getByText('Location Tracking Paused')).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: /Start Work Tracking/i }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: /Confirm & Start Tracking/i }).click();

    await expect(page.getByText('Work Location Tracking Active')).toBeVisible();
    await expect(page.getByText(/30\.90100, 75\.85730/)).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/±18 m/)).toBeVisible();

    await page.screenshot({ path: `${SHOT_DIR}/15-worker-tracking-simulated-gps.png`, fullPage: true });
    await page.getByRole('button', { name: /Stop Tracking/i }).click();
    await expect(page.getByText('Location Tracking Paused')).toBeVisible();
    await context.close();
  });

  test('admin assigns pending task in-place and worker sees it in My Field Tasks while unpermitted supervisor cannot assign', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    const workerId = 'worker-01-uuid';
    const taskId = 'task-gps-test-uuid';
    const deadlineIso = '2026-12-25T15:00:00Z';

    let currentRole: 'admin' | 'supervisor' | 'field_worker' = 'admin';
    const taskRecord: {
      id: string;
      survey_id: string;
      survey_title: string;
      survey_version_id: string;
      team_id: string;
      team_name: string;
      assigned_to_id: string | null;
      assigned_to_name: string | null;
      location_id: string | null;
      location_name: string | null;
      location_latitude: number | null;
      location_longitude: number | null;
      location_radius_meters: number | null;
      title: string;
      instructions: string | null;
      priority: 'high';
      status: string;
      deadline: string;
      is_overdue: boolean;
      completed_at: string | null;
      created_at: string;
      updated_at: string;
    } = {
      id: taskId,
      survey_id: 'survey-punjab-uuid',
      survey_title: 'Punjab Public Opinion Survey',
      survey_version_id: 'version-1-uuid',
      team_id: 'team-punjab-uuid',
      team_name: 'Punjab Regional Team',
      assigned_to_id: null,
      assigned_to_name: null,
      location_id: null,
      location_name: null,
      location_latitude: null,
      location_longitude: null,
      location_radius_meters: null,
      title: 'Punjab Public Opinion Survey - GPS Tracking Test',
      instructions: null,
      priority: 'high',
      status: 'pending',
      deadline: deadlineIso,
      is_overdue: false,
      completed_at: null,
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-01T10:00:00Z',
    };

    const userMap = {
      admin: {
        id: 'admin-uuid',
        email: 'admin@surveysphere.local',
        full_name: 'Organization Admin',
        role: 'admin',
        is_active: true,
        can_create_survey_drafts: true,
      },
      supervisor: {
        id: 'sup-uuid',
        email: 'supervisor@surveysphere.local',
        full_name: 'Punjab Supervisor',
        role: 'supervisor',
        is_active: true,
        can_create_survey_drafts: false,
      },
      field_worker: {
        id: workerId,
        email: 'worker@surveysphere.local',
        full_name: 'Punjab Field Worker 01',
        role: 'field_worker',
        is_active: true,
        can_create_survey_drafts: false,
      },
    };

    await page.addInitScript(() => {
      window.localStorage.setItem('surveysphere_access_token', 'test-access-token');
      window.localStorage.setItem('surveysphere_refresh_token', 'test-refresh-token');
    });

    await page.route('**/api/v1/**', async (route) => {
      const req = route.request();
      const url = req.url();
      if (url.endsWith('/auth/me')) {
        return route.fulfill({ json: userMap[currentRole] });
      }
      if (url.endsWith('/tasks/permissions')) {
        return route.fulfill({ json: { can_assign_tasks: currentRole === 'admin' } });
      }
      if (url.includes('/users?role=field_worker')) {
        return route.fulfill({
          json: {
            items: [userMap.field_worker],
            total: 1,
          },
        });
      }
      if (url.includes(`/tasks/${taskId}/assign`) && req.method() === 'POST') {
        const body = req.postDataJSON() as { assigned_to_id?: string };
        expect(body.assigned_to_id).toBe(workerId);
        taskRecord.assigned_to_id = workerId;
        taskRecord.assigned_to_name = 'Punjab Field Worker 01';
        taskRecord.status = 'assigned';
        return route.fulfill({ json: { ...taskRecord, history: [] } });
      }
      if (url.endsWith('/tasks') || url.includes('/tasks?')) {
        if (currentRole === 'field_worker') {
          return route.fulfill({
            json: taskRecord.assigned_to_id === workerId ? [taskRecord] : [],
          });
        }
        return route.fulfill({ json: [taskRecord] });
      }
      if (url.includes('/surveys?status=published')) return route.fulfill({ json: [] });
      if (url.endsWith('/teams')) return route.fulfill({ json: [] });
      if (url.includes('/notifications')) {
        return route.fulfill({ json: { items: [], unread_count: 0 } });
      }
      return route.fulfill({ json: {} });
    });

    // 1. Supervisor without explicit permission sees task but NO Assign Worker button
    currentRole = 'supervisor';
    await page.goto('/supervisor/tasks');
    await expect(page.getByText('Punjab Public Opinion Survey - GPS Tracking Test')).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByRole('button', { name: /Assign Worker/i })).toHaveCount(0);

    // 2. Admin assigns the existing pending task in-place to Punjab Field Worker 01
    currentRole = 'admin';
    await page.goto('/admin/tasks');
    await expect(page.getByText('Punjab Public Opinion Survey - GPS Tracking Test')).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByText(/Assignee: Unassigned/)).toBeVisible();
    await page.getByRole('button', { name: 'Assign Worker' }).click();
    await page.getByLabel('Select Field Worker').selectOption(workerId);
    await page.getByRole('button', { name: 'Save Assignment' }).click();

    await expect(page.getByText('Task assigned to field worker successfully.')).toBeVisible();
    await expect(page.getByText(/Assignee: Punjab Field Worker 01/)).toBeVisible();
    await expect(page.getByText('high').first()).toBeVisible();
    await expect(page.getByText(/Survey: Punjab Public Opinion Survey · Assignee:/)).toBeVisible();

    // 3. Field Worker immediately sees the assigned task in My Field Tasks
    currentRole = 'field_worker';
    await page.goto('/worker/tasks');
    await expect(page.getByRole('heading', { name: 'My Field Tasks' })).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByText('Punjab Public Opinion Survey - GPS Tracking Test')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Accept Task' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Conduct Survey' })).toBeVisible();

    await context.close();
  });
});

test.describe('SurveySphere Full-Stack Authenticated Flow (Live API + DB)', () => {
  test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, 'Requires E2E_ADMIN_EMAIL & E2E_ADMIN_PASSWORD');

  test('admin login, themes, overview, 3-panel Studio, Live Tracking & Analytics', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const pageErrors: string[] = [];
    const serverErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.url().includes('/api/v1/auth/login') && res.status() === 422) {
        serverErrors.push(`Login returned 422`);
      }
      if (res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto('/login');
    await page.getByLabel('Email Address').fill(ADMIN_EMAIL);
    await page.getByPlaceholder('Enter your password').fill(ADMIN_PASSWORD);
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page).toHaveURL(/\/admin\/overview/, { timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'Organization Overview' })).toBeVisible({
      timeout: 15000,
    });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOT_DIR}/14-admin-overview-light.png`, fullPage: true });

    // Settings Light -> Dark -> Light persistence
    await page.goto('/admin/settings');
    await expect(page.getByRole('heading', { name: 'Appearance & Theme' })).toBeVisible({
      timeout: 10000,
    });
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${SHOT_DIR}/08-admin-settings-light.png`, fullPage: true });

    await page.getByRole('button', { name: /Mineral Charcoal Dark/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('heading', { name: 'Appearance & Theme' })).toBeVisible({
      timeout: 10000,
    });
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${SHOT_DIR}/08b-admin-settings-dark.png`, fullPage: true });

    await page.getByRole('button', { name: /Warm Mineral Light/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Live Tracking Map: Layers, Heatmap, Areas & Geofences
    await page.goto('/admin/tracking');
    await expect(
      page.getByRole('heading', { name: /Live Workforce & Geospatial Tracking/i })
    ).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.leaflet-container')).toBeVisible({ timeout: 10000 });
    await expect(page.getByPlaceholder('Search worker name...')).toBeVisible();
    await page.getByLabel('Base map layer').selectOption('carto_light');
    await page.getByRole('button', { name: /Heatmap/i }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOT_DIR}/06-admin-tracking-map.png`, fullPage: true });

    await page.getByRole('button', { name: /Areas & Geofences/i }).click();
    await page.getByRole('button', { name: /Add Survey Area/i }).click();
    await expect(page.getByRole('button', { name: /Generate Box Around Center/i })).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOT_DIR}/09-admin-areas-punjab.png`, fullPage: true });

    // 3-Panel Survey Studio (inspect existing survey without mutating DB)
    await page.goto('/admin/surveys');
    const studioBtn = page.getByRole('button', { name: /Open Studio/i }).first();
    await expect(studioBtn).toBeVisible({ timeout: 10000 });
    await studioBtn.click();
    await expect(page.getByRole('heading', { name: /Question Types Palette/i })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByRole('button', { name: /Preview/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /AI Studio/i })).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOT_DIR}/13-survey-studio.png`, fullPage: true });

    // Organization Analytics (verify clean UI & charts without removed AI block)
    await page.goto('/admin/analytics');
    await expect(page.getByRole('heading', { name: 'Organization Analytics' })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByRole('heading', { name: 'Response Collection Trend' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Team Task Completion' })).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOT_DIR}/12-admin-analytics.png`, fullPage: true });

    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });

  test('admin assigns and unassigns a supervisor on an existing team and stays responsive', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/login');
    await page.getByLabel('Email Address').fill(ADMIN_EMAIL);
    await page.getByPlaceholder('Enter your password').fill(ADMIN_PASSWORD);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page).toHaveURL(/\/admin\/overview/, { timeout: 15000 });

    await page.goto('/admin/teams');
    await expect(page.getByRole('heading', { name: 'Team Management' })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByRole('heading', { name: 'Punjab Regional Team' })).toBeVisible({
      timeout: 15000,
    });

    const initialTeamCards = await page.getByText(/members$/).count();
    const editSelect = page.getByLabel('Edit team supervisor');
    const wasInitiallyAssigned = (await editSelect.inputValue()) !== '';

    if (wasInitiallyAssigned) {
      await page.getByRole('button', { name: 'Unassign' }).click();
      await expect(page.getByText('Supervisor unassigned from team.')).toBeVisible();
      await page.reload();
      await expect(page.getByText(/Supervisor: Unassigned/).first()).toBeVisible({ timeout: 15000 });

      await page
        .getByLabel('Edit team supervisor')
        .selectOption({ label: 'Punjab Supervisor (supervisor@surveysphere.local)' });
      await page.getByRole('button', { name: 'Save Supervisor' }).click();
      await expect(page.getByText('Supervisor updated to Punjab Supervisor.')).toBeVisible();
      await page.reload();
      await expect(page.getByText(/Supervisor: Punjab Supervisor/).first()).toBeVisible({
        timeout: 15000,
      });
    } else {
      await editSelect.selectOption({ label: 'Punjab Supervisor (supervisor@surveysphere.local)' });
      await page.getByRole('button', { name: 'Save Supervisor' }).click();
      await expect(page.getByText('Supervisor updated to Punjab Supervisor.')).toBeVisible();
      await page.reload();
      await expect(page.getByText(/Supervisor: Punjab Supervisor/).first()).toBeVisible({
        timeout: 15000,
      });
      await page.getByRole('button', { name: 'Unassign' }).click();
      await expect(page.getByText('Supervisor unassigned from team.')).toBeVisible();
    }
    expect(await page.getByText(/members$/).count()).toBe(initialTeamCards);
    await page.screenshot({ path: `${SHOT_DIR}/10-admin-teams-supervisor-assigned.png`, fullPage: true });

    for (const width of [1440, 1024, 768, 375]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(overflow, `Teams overflow at ${width}px`).toBe(false);
      await page.screenshot({ path: `${SHOT_DIR}/11-teams-${width}px.png`, fullPage: true });
      if (width === 375) {
        await page.getByRole('button', { name: 'Open navigation' }).click();
        await expect(page.getByRole('button', { name: 'Close navigation' })).toBeVisible();
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${SHOT_DIR}/16-mobile-drawer.png` });
        await page.getByRole('button', { name: 'Close navigation' }).click();
      }
    }

    expect(pageErrors).toEqual([]);
  });
});
