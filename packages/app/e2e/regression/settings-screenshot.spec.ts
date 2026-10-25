import { test, expect } from '@playwright/test';

const viewports = [
  { width: 640, height: 900, name: '640' },
  { width: 768, height: 900, name: '768' },
  { width: 1024, height: 900, name: '1024' },
  { width: 1280, height: 900, name: '1280' },
  { width: 1440, height: 900, name: '1440' },
  { width: 1920, height: 1080, name: '1920' },
];

test('capture settings light and dark phase B across viewports', async ({ page }) => {
  // Start at 1440
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.keyboard.press('Control+,');
  await page.waitForSelector('.settings-screen', { timeout: 15000 });
  await page.waitForTimeout(1000);

  // Dark mode capture (default theme or explicit dark)
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-color-scheme', 'dark');
  });
  await page.waitForTimeout(500);

  const darkStyles = await page.evaluate(() => {
    const screen = document.querySelector('.settings-screen');
    const cs = screen ? getComputedStyle(screen) : null;
    const card = document.querySelector('[data-component="settings-list"][data-layout="cards"] > [data-component="settings-row"]');
    const cards = card ? getComputedStyle(card) : null;
    const cautionCard = document.querySelector('[data-variant="caution"]');
    const cautions = cautionCard ? getComputedStyle(cautionCard) : null;
    const segmented = document.querySelector('[data-slot="segmented-control-v2"]');
    const segs = segmented ? getComputedStyle(segmented) : null;

    return {
      screenBg: cs?.backgroundColor,
      screenColor: cs?.color,
      cardBg: cards?.backgroundColor,
      cardBorder: cards?.borderWidth,
      cautionBorderLeft: cautions?.borderLeftWidth,
      segmentedBg: segs?.backgroundColor,
    };
  });
  console.log('DARK_PHASE_B_STYLES:', JSON.stringify(darkStyles));
  await page.screenshot({ path: '../../doc/settings_dark_phase_b.png' });

  // Light mode capture
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-color-scheme', 'light');
  });
  await page.waitForTimeout(500);

  const lightStyles = await page.evaluate(() => {
    const screen = document.querySelector('.settings-screen');
    const cs = screen ? getComputedStyle(screen) : null;
    const card = document.querySelector('[data-component="settings-list"][data-layout="cards"] > [data-component="settings-row"]');
    const cards = card ? getComputedStyle(card) : null;
    return {
      screenBg: cs?.backgroundColor,
      screenColor: cs?.color,
      cardBg: cards?.backgroundColor,
    };
  });
  console.log('LIGHT_PHASE_B_STYLES:', JSON.stringify(lightStyles));
  await page.screenshot({ path: '../../doc/settings_light_phase_b.png' });

  // Responsive verification
  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(300);
    const layout = await page.evaluate(() => {
      const list = document.querySelector('[data-component="settings-list"][data-layout="cards"]');
      if (!list) return null;
      const cs = getComputedStyle(list);
      return {
        columns: cs.gridTemplateColumns.split(' ').length,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      };
    });
    console.log(`VIEWPORT_${vp.name}:`, JSON.stringify(layout));
    expect(layout?.scrollWidth).toBeLessThanOrEqual(layout?.clientWidth ?? 0 + 2);
  }
});
