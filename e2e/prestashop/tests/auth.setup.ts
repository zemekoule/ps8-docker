import { test as setup, expect } from '@playwright/test';
import path from 'path';
import { config } from '../helpers/env';

// Přihlášený stav uložíme jednou a sdílíme napříč testy (řeší i CSRF token).
export const authFile = path.resolve(__dirname, '../.auth/admin.json');

setup('admin login', async ({ page }) => {
  await page.goto(`/${config.adminFolder}/`);

  await page.fill('#email', config.adminEmail);
  await page.fill('#passwd', config.adminPassword);
  // PS 9 login button = #submit_login (PS ≤8 mělo name="submitLogin").
  await page.click('#submit_login');

  // Po loginu PS přesměruje na dashboard — to je důkaz úspěšného přihlášení.
  // PS 9 = Symfony route /index.php/... (legacy controller=AdminDashboard v PS ≤8).
  await expect(page).toHaveURL(/AdminDashboard|index\.php\/(default|dashboard)/, { timeout: 30_000 });

  await page.context().storageState({ path: authFile });
});
