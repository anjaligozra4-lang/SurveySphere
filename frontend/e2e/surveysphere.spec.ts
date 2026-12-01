import { expect, test } from '@playwright/test';

const SHOT_DIR =
  'C:/Users/Hp/.gemini/antigravity/brain/f5572414-f641-4177-84b2-3394f24ce334/screenshots';

test.describe('SurveySphere Public, Auth & Responsive UI', () => {
  test('landing page renders core sections and CTA', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Design Smarter Surveys/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Dynamic Survey Studio' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Consent-Based Workforce Tracking' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'AI Smart Questions' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'How SurveySphere Works' })).toBeVisible();

    await page.screenshot({ path: `${SHOT_DIR}/01-landing-desktop.png`, fullPage: true });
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

  test('forgot password page renders and links back to login', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page).toHaveURL(/\/forgot-password/);
    await expect(page.getByRole('heading', { name: /Reset your password/i })).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/03-forgot-password.png`, fullPage: true });
  });

  test('mobile viewport renders landing and login cleanly', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Design Smarter Surveys/i })).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/04-landing-mobile.png` });

    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/05-login-mobile.png` });
  });
});
