import { test, expect } from '@playwright/test';
import { markSubmitted, injectDeliveredStatus, resetFixture, clearPacketStatus, getPacketeryOrder } from '../helpers/db';
import { createHomeDeliveryOrder } from '../helpers/checkout';
import { OrderGridPage } from '../pages/OrderGridPage';

/**
 * E2E: create-return je způsobilé i u objednávky doručené DOMŮ (HD), ne jen výdejní místo
 * (PES-3252 — "bez ohledu na typ původního doručení"; gate je jen na zemi).
 *
 * API-free: dummy podaná zásilka + inject Delivered (create-eligible), ověří se jen viditelnost
 * ikony Create return (samotné create/cancel = shodná code path jako pickup, pokryto claim-flow).
 * Objednávku po testu NEmažeme (dohoda).
 */

const TRACKING = 'Z8200000001';

let orderId: number | null = null;

test.afterEach(async () => {
  if (orderId !== null) {
    await clearPacketStatus(orderId);
    await resetFixture(orderId);
    orderId = null;
  }
});

test('HD objednávka je způsobilá k vratce (bez ohledu na typ doručení)', async ({ page, browser }) => {
  orderId = await createHomeDeliveryOrder(browser); // CZ
  expect((await getPacketeryOrder(orderId))?.is_ad, 'objednávka je doručení domů (is_ad=1)').toBe(1);
  await markSubmitted(orderId, TRACKING);
  await injectDeliveredStatus(orderId, TRACKING);

  const grid = new OrderGridPage(page);
  await grid.goto();

  expect(await grid.isCreateReturnVisible(orderId), 'Create return u HD objednávky').toBe(true);
});
