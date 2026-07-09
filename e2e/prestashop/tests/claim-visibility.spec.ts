import { test, expect } from '@playwright/test';
import { setClaimFixture, resetFixture } from '../helpers/db';
import { createPickupOrder } from '../helpers/checkout';
import { OrderGridPage } from '../pages/OrderGridPage';

/**
 * E2E: objednávka s existující vratkou (PES-3252 AC6, AC9) — viditelnost akcí + vyhledávání.
 * Dummy podaná zásilka + vratka nastavené přímo v DB (žádné stage API). Cleanup = resetFixture.
 * Objednávku po testu NEmažeme (dohoda).
 */

const TRACKING = 'Z8100000001';
const CLAIM = 'Z8199999999';

let orderId: number | null = null;

test.afterEach(async () => {
  if (orderId !== null) {
    await resetFixture(orderId);
    orderId = null;
  }
});

test('objednávka s vratkou: Cancel místo Create + hledání dle čísla vratky', async ({ page, browser }) => {
  orderId = await createPickupOrder(browser);
  await setClaimFixture(orderId, TRACKING, CLAIM, 'PWD1234567');

  const grid = new OrderGridPage(page);
  await grid.goto();

  // AC6: má vratku → Cancel return dostupné, Create return skryté
  expect(await grid.isCancelReturnVisible(orderId), 'Cancel return dostupné').toBe(true);
  expect(await grid.isCreateReturnVisible(orderId), 'Create return skryté').toBe(false);

  // AC9 / H1: hledání dle čísla podané zásilky najde objednávku
  await grid.searchTracking(TRACKING);
  expect(await grid.isOrderRowVisible(orderId), 'nalezena dle čísla zásilky').toBe(true);

  // AC9 / H2: hledání dle čísla vratky najde tutéž objednávku
  await grid.searchTracking(CLAIM);
  expect(await grid.isOrderRowVisible(orderId), 'nalezena dle čísla vratky').toBe(true);

  // kontrola, že filtr reálně filtruje (jinak by pozitivní asserty prošly triviálně)
  await grid.searchTracking('NONEXISTENT-XYZ-000');
  expect(await grid.isOrderRowVisible(orderId), 'nesmysl → objednávka není ve výpisu').toBe(false);
});
