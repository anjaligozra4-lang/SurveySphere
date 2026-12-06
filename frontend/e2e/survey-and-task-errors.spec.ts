import { expect, test } from '@playwright/test';

const ADMIN_USER = {
  id: '22222222-2222-2222-2222-222222222222',
  email: 'admin@surveysphere.local',
  full_name: 'SurveySphere Admin',
  role: 'admin',
  is_active: true,
};

test.describe('Survey Studio & Task Management API Error Surfacing', () => {
  test('SurveysListPage surfaces backend errors instead of showing No surveys found', async ({
    page,
  }) => {
    let failSurveys = true;
    await page.addInitScript(() => {
      localStorage.setItem('surveysphere_access_token', 'test-admin-token');
      localStorage.setItem('surveysphere_refresh_token', 'test-admin-refresh');
    });

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      if (url.endsWith('/auth/me')) {
        return route.fulfill({ json: ADMIN_USER });
      }
      if (url.includes('/surveys')) {
        if (failSurveys) {
          return route.fulfill({
            status: 500,
            json: { detail: 'Schema mismatch: column surveys.parent_survey_id does not exist' },
          });
        }
        return route.fulfill({
          json: [
            {
              id: 'surv-1',
              title: 'Punjab Public Opinion Survey',
              status: 'published',
              latest_version_number: 1,
              question_count: 7,
              locations_count: 1,
              updated_at: new Date().toISOString(),
            },
          ],
        });
      }
      return route.fulfill({ json: [] });
    });

    await page.goto('/admin/surveys');
    await expect(
      page.getByText(/Schema mismatch: column surveys.parent_survey_id does not exist/i)
    ).toBeVisible();
    await expect(page.getByText('No surveys found.')).toHaveCount(0);

    failSurveys = false;
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByText('Punjab Public Opinion Survey')).toBeVisible();
  });

  test('TasksManagementPage surfaces published survey API error and populates dropdown when healthy', async ({
    page,
  }) => {
    let failPublished = true;
    await page.addInitScript(() => {
      localStorage.setItem('surveysphere_access_token', 'test-admin-token');
      localStorage.setItem('surveysphere_refresh_token', 'test-admin-refresh');
    });

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      if (url.endsWith('/auth/me')) {
        return route.fulfill({ json: ADMIN_USER });
      }
      if (url.includes('/tasks/permissions')) {
        return route.fulfill({ json: { can_assign_tasks: true } });
      }
      if (url.includes('/surveys?status=published')) {
        if (failPublished) {
          return route.fulfill({
            status: 500,
            json: { detail: 'Published surveys failed to load' },
          });
        }
        return route.fulfill({
          json: [
            {
              id: 'surv-1',
              title: 'Punjab Public Opinion Survey',
              status: 'published',
              parent_survey_id: null,
              latest_version_number: 1,
              question_count: 7,
              locations_count: 1,
              updated_at: new Date().toISOString(),
            },
          ],
        });
      }
      if (url.includes('/users?')) {
        return route.fulfill({ json: { items: [] } });
      }
      return route.fulfill({ json: [] });
    });

    await page.goto('/admin/tasks');
    await page.getByRole('button', { name: /New Task/i }).click();
    await expect(page.getByText(/Published surveys: Published surveys failed to load/i)).toBeVisible();

    failPublished = false;
    await page.getByRole('button', { name: 'Retry' }).first().click();
    await expect(
      page.locator('option', { hasText: 'Punjab Public Opinion Survey' }).first()
    ).toBeAttached();
  });
});
