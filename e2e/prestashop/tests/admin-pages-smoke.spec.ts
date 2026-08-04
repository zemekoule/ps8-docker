import { test, expect } from '@playwright/test';
import { config } from '../helpers/env';

/**
 * Smoke: modulový admin hook běží na KAŽDÉ stránce administrace, takže musí přežít i stránky
 * migrované do Symfony — tam PrestaShop 9 dává do kontextu LegacyControllerContext, ne AdminController.
 * Chytá regresi typu „type hint v hooku → TypeError → rozbitý layout celé stránky".
 *
 * Na stránky se chodí přes odkaz z menu, protože PS 9 URL bez `_token` odkloní na /security/compromised.
 */
const PAGES: Array<[string, string]> = [
  ['seznam objednávek', '/sell/orders'],
  ['detail zaměstnance', '/configure/advanced/employees'],
  ['výkon (mazání cache)', '/configure/advanced/performance'],
];

for (const [label, hrefNeedle] of PAGES) {
  test(`admin stránka bez chyby: ${label}`, async ({ page }) => {
    await page.goto(`/${config.adminFolder}/`);
    const href = await page.locator(`a[href*="${hrefNeedle}"]`).first().getAttribute('href');
    if (!href) {
      throw new Error(`Odkaz v menu na ${hrefNeedle} nenalezen.`);
    }

    const response = await page.goto(href);

    expect(page.url(), 'neskončili jsme na mezistránce neplatného tokenu').not.toContain('/security/compromised');
    expect(response?.status(), `${label} vrátila HTTP 200`).toBe(200);
    await expect(page.locator('body')).not.toContainText('An exception has been thrown');
  });
}
