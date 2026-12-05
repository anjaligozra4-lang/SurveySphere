import { expect, test } from '@playwright/test';

test.describe('Three-Language Support (English, Hindi, Punjabi) & Support Chatbot', () => {
  test('Language selector offers exactly English, Hindi, Punjabi and translates UI cleanly', async ({
    page,
  }) => {
    await page.goto('/');

    const selector = page.getByTestId('language-selector').first();
    await expect(selector).toBeVisible();

    const options = await selector.locator('option').allTextContents();
    expect(options).toEqual(['English', 'हिंदी', 'ਪੰਜਾਬੀ']);

    // Switch to Hindi
    await selector.selectOption('hi');
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await expect(
      page.getByText('स्मार्ट सर्वे डिज़ाइन करें। फील्ड टीमों को रीयल टाइम में समन्वित करें।')
    ).toBeVisible();

    // Switch to Punjabi (Gurmukhi)
    await selector.selectOption('pa');
    await expect(page.locator('html')).toHaveAttribute('lang', 'pa');
    await expect(
      page.getByText('ਸਮਾਰਟ ਸਰਵੇ ਡਿਜ਼ਾਈਨ ਕਰੋ। ਫੀਲਡ ਟੀਮਾਂ ਦਾ ਰੀਅਲ ਟਾਈਮ ਵਿੱਚ ਤਾਲਮੇਲ ਕਰੋ।')
    ).toBeVisible();

    // Persists across reload and translates Login page
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'pa');
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: "ਵਾਪਸੀ 'ਤੇ ਜੀ ਆਇਆਂ ਨੂੰ" })).toBeVisible();

    // Switch back to English
    await page.getByTestId('language-selector').first().selectOption('en');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  });

  test('SupportChatbot responds in English, Hindi, Punjabi and preserves conversation on switch', async ({
    page,
  }) => {
    await page.route('**/api/v1/ai/support-chat', async (route) => {
      const body = route.request().postDataJSON() as {
        message: string;
        language: 'en' | 'hi' | 'pa';
        history: Array<{ role: string; content: string }>;
      };
      const replies = {
        en: 'Explicit worker consent is required before GPS tracking starts.',
        hi: 'GPS ट्रैकिंग शुरू करने से पहले फील्ड वर्कर की स्पष्ट सहमति आवश्यक है।',
        pa: 'GPS ਟਰੈਕਿੰਗ ਸ਼ੁਰੂ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਫੀਲਡ ਵਰਕਰ ਦੀ ਸਪਸ਼ਟ ਸਹਿਮਤੀ ਲਾਜ਼ਮੀ ਹੈ।',
      };
      return route.fulfill({
        json: {
          reply: replies[body.language],
          language: body.language,
          source: 'knowledge_base',
        },
      });
    });

    await page.goto('/');
    await page.getByTestId('support-chatbot-toggle').click();
    const panel = page.getByTestId('support-chatbot-panel');
    await expect(panel).toBeVisible();

    const input = panel.locator('input[type="text"]');
    await input.fill('How does GPS consent work?');
    await panel.locator('button[type="submit"]').click();
    await expect(
      panel.getByText('Explicit worker consent is required before GPS tracking starts.')
    ).toBeVisible();

    // Switch chatbot language to Hindi and verify previous message remains in history
    await panel.getByTestId('language-selector').selectOption('hi');
    await expect(
      panel.getByText('Explicit worker consent is required before GPS tracking starts.')
    ).toBeVisible();
    await input.fill('कृपया हिंदी में बताएं');
    await panel.locator('button[type="submit"]').click();
    await expect(
      panel.getByText('GPS ट्रैकिंग शुरू करने से पहले फील्ड वर्कर की स्पष्ट सहमति आवश्यक है।')
    ).toBeVisible();

    // Switch chatbot language to Punjabi (Gurmukhi)
    await panel.getByTestId('language-selector').selectOption('pa');
    await input.fill('ਪੰਜਾਬੀ ਵਿੱਚ ਦੱਸੋ');
    await panel.locator('button[type="submit"]').click();
    await expect(
      panel.getByText('GPS ਟਰੈਕਿੰਗ ਸ਼ੁਰੂ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਫੀਲਡ ਵਰਕਰ ਦੀ ਸਪਸ਼ਟ ਸਹਿਮਤੀ ਲਾਜ਼ਮੀ ਹੈ।')
    ).toBeVisible();
  });
});
