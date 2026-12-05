import { expect, test } from '@playwright/test';

function makeUser(role: 'admin' | 'supervisor' | 'field_worker') {
  return {
    id: `user-${role}`,
    email: `${role}@surveysphere.local`,
    full_name: `QA ${role}`,
    role,
    is_active: true,
    can_create_survey_drafts: role !== 'field_worker',
    created_at: new Date().toISOString(),
  };
}

test.describe('Login Role Selection & Forgot Password QA', () => {
  test('Role selection buttons, dynamic button label, mismatch rejection, and dashboard redirects', async ({
    page,
  }) => {
    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      if (url.endsWith('/auth/login')) {
        const body = route.request().postDataJSON() as {
          email: string;
          password: string;
          expected_role?: 'admin' | 'supervisor' | 'field_worker';
        };
        const actualRole: 'admin' | 'supervisor' | 'field_worker' = body.email.includes('supervisor')
          ? 'supervisor'
          : body.email.includes('worker')
            ? 'field_worker'
            : 'admin';

        if (body.expected_role && body.expected_role !== actualRole) {
          return route.fulfill({
            status: 403,
            json: { detail: `Role mismatch: account is ${actualRole}, not ${body.expected_role}.` },
          });
        }
        return route.fulfill({
          json: {
            access_token: `tok-${actualRole}`,
            refresh_token: `ref-${actualRole}`,
            token_type: 'bearer',
            expires_in: 1200,
            user: makeUser(actualRole),
          },
        });
      }
      if (url.endsWith('/auth/me')) {
        const auth = route.request().headers()['authorization'] || '';
        const role = auth.includes('supervisor')
          ? 'supervisor'
          : auth.includes('field_worker')
            ? 'field_worker'
            : 'admin';
        return route.fulfill({ json: makeUser(role) });
      }
      return route.fulfill({ json: {} });
    });

    await page.goto('/login');

    const adminBtn = page.getByRole('radio', { name: /Admin/i });
    const supBtn = page.getByRole('radio', { name: /Supervisor/i });
    const workerBtn = page.getByRole('radio', { name: /Field Worker/i });

    // Default selection: Admin
    await expect(adminBtn).toHaveAttribute('aria-checked', 'true');
    await expect(supBtn).toHaveAttribute('aria-checked', 'false');
    await expect(workerBtn).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('button', { name: 'Login as Admin' })).toBeVisible();

    // Selecting Supervisor updates highlight & submit label
    await supBtn.click();
    await expect(adminBtn).toHaveAttribute('aria-checked', 'false');
    await expect(supBtn).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('button', { name: 'Login as Supervisor' })).toBeVisible();

    // Selecting Field Worker updates highlight & submit label
    await workerBtn.click();
    await expect(supBtn).toHaveAttribute('aria-checked', 'false');
    await expect(workerBtn).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('button', { name: 'Login as Field Worker' })).toBeVisible();

    // Password visibility toggle & validation
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(page.locator('#password')).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Hide password' }).click();
    await expect(page.locator('#password')).toHaveAttribute('type', 'password');

    // Role mismatch rejected: Field Worker selected, Admin email submitted
    await page.locator('#email').fill('admin@surveysphere.local');
    await page.locator('#password').fill('TestPass!2026');
    await page.getByRole('button', { name: 'Login as Field Worker' }).click();
    await expect(page.getByRole('alert')).toContainText(/Role mismatch/i);
    await expect(page).toHaveURL(/\/login/);

    // Correct Admin login redirects to /admin/overview
    await adminBtn.click();
    await page.getByRole('button', { name: 'Login as Admin' }).click();
    await expect(page).toHaveURL(/\/admin\/overview/);

    // Correct Supervisor login redirects to /supervisor/overview
    await page.evaluate(() => localStorage.clear());
    await page.goto('/login');
    await supBtn.click();
    await page.locator('#email').fill('supervisor@surveysphere.local');
    await page.locator('#password').fill('TestPass!2026');
    await page.getByRole('button', { name: 'Login as Supervisor' }).click();
    await expect(page).toHaveURL(/\/supervisor\/overview/);

    // Correct Field Worker login redirects to /worker/overview and blocks /admin/overview
    await page.evaluate(() => localStorage.clear());
    await page.goto('/login');
    await workerBtn.click();
    await page.locator('#email').fill('worker@surveysphere.local');
    await page.locator('#password').fill('TestPass!2026');
    await page.getByRole('button', { name: 'Login as Field Worker' }).click();
    await expect(page).toHaveURL(/\/worker\/overview/);

    await page.goto('/admin/overview');
    await expect(page).not.toHaveURL(/\/admin\/overview/);
  });

  test('Forgot Password and Reset Password flow on mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      if (url.endsWith('/auth/forgot-password')) {
        return route.fulfill({
          json: {
            message:
              'If an active account matches that email, password reset instructions have been processed.',
          },
        });
      }
      if (url.endsWith('/auth/reset-password')) {
        const body = route.request().postDataJSON() as { token: string; new_password: string };
        if (body.token === 'expired-token') {
          return route.fulfill({
            status: 400,
            json: { detail: 'Reset token is invalid or has expired' },
          });
        }
        return route.fulfill({ json: { message: 'Password has been reset successfully.' } });
      }
      return route.fulfill({ json: {} });
    });

    await page.goto('/login');
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page).toHaveURL(/\/forgot-password/);

    await page.locator('#reset-email').fill('worker@surveysphere.local');
    await page.getByRole('button', { name: 'Send Reset Link' }).click();
    await expect(page.getByText(/password reset instructions have been processed/i)).toBeVisible();

    // Expired token shows error
    await page.goto('/reset-password?token=expired-token');
    await page.locator('input[name="new_password"]').fill('NewSecurePass!2026');
    await page.locator('input[name="confirm_password"]').fill('NewSecurePass!2026');
    await page.getByRole('button', { name: 'Reset Password' }).click();
    await expect(page.getByText(/invalid or has expired/i)).toBeVisible();

    // Valid token resets password
    await page.goto('/reset-password?token=valid-token-123');
    await page.locator('input[name="new_password"]').fill('NewSecurePass!2026');
    await page.locator('input[name="confirm_password"]').fill('NewSecurePass!2026');
    await page.getByRole('button', { name: 'Reset Password' }).click();
    await expect(page.getByText('Password has been reset successfully.')).toBeVisible();
  });

  test('Create Account link, Registration role rules, and Email Verification page', async ({
    page,
  }) => {
    let verifyCalls = 0;
    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      if (url.endsWith('/auth/register')) {
        const body = route.request().postDataJSON() as { role: string; email: string };
        if (body.role !== 'field_worker') {
          return route.fulfill({
            status: 403,
            json: { detail: 'Public Admin/Supervisor registration is disabled.' },
          });
        }
        return route.fulfill({
          status: 201,
          json: {
            message: 'Field Worker account created. You can now sign in.',
            email: body.email,
            role: 'field_worker',
            requires_email_verification: false,
            email_sent: false,
          },
        });
      }
      if (url.endsWith('/auth/login')) {
        return route.fulfill({
          json: {
            access_token: 'tok-field_worker',
            refresh_token: 'ref-field_worker',
            token_type: 'bearer',
            expires_in: 1200,
            user: makeUser('field_worker'),
          },
        });
      }
      if (url.endsWith('/auth/me')) {
        return route.fulfill({ json: makeUser('field_worker') });
      }
      if (url.endsWith('/auth/verify-email')) {
        verifyCalls += 1;
        if (verifyCalls > 1) {
          return route.fulfill({
            status: 400,
            json: { detail: 'Verification link is invalid or has expired' },
          });
        }
        return route.fulfill({
          json: {
            message: 'Email verified! Your Field Worker account is now active. You can sign in.',
          },
        });
      }
      return route.fulfill({ json: {} });
    });

    await page.goto('/login');
    await expect(page.getByRole('link', { name: 'Create Account' })).toBeVisible();
    await page.getByRole('link', { name: 'Create Account' }).click();
    await expect(page).toHaveURL(/\/register/);

    // Admin role shows restriction notice
    await page.getByRole('radio', { name: /^Admin/i }).click();
    await expect(page.getByRole('note')).toContainText(/Admin accounts cannot be self-registered/i);

    // Supervisor role shows approval notice
    await page.getByRole('radio', { name: /^Supervisor/i }).click();
    await expect(page.getByRole('note')).toContainText(/Supervisor accounts require an Administrator/i);

    // Field Worker registration redirects directly to /login and allows immediate login
    await page.getByRole('radio', { name: /^Field Worker/i }).click();
    await page.locator('#reg-full-name').fill('Gurpreet Singh');
    await page.locator('#reg-email').fill('gurpreet.qa@gmail.com');
    await page.locator('#reg-phone').fill('+919876543210');
    await page.locator('#reg-password').fill('WorkerPass!2026');
    await page.locator('#reg-confirm-password').fill('WorkerPass!2026');
    await page.getByRole('button', { name: 'Create Field Worker Account' }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText('Field Worker account created. You can now sign in.')).toBeVisible();
    await page.locator('#password').fill('WorkerPass!2026');
    await page.getByRole('button', { name: 'Login as Field Worker' }).click();
    await expect(page).toHaveURL(/\/worker\/overview/);

    // Email verification page activates account
    await page.goto('/verify-email?token=verify-token-123456');
    await expect(page.getByText(/Your Field Worker account is now active/i)).toBeVisible();
  });
});
