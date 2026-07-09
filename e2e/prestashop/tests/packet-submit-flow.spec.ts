import { test, expect } from '@playwright/test';
import { config } from '../helpers/env';
import { resetFixture, getPacketeryOrder, getLatestLog } from '../helpers/db';
import { OrderDetailPage } from '../pages/OrderDetailPage';

/**
 * E2E: podání a zrušení zásilky (Packeta widget v detailu objednávky).
 *
 * Flow dokumentace (co/proč/edge cases):
 *   modules/prestashop/packetery/.notes/e2e/feature-catalog/packeta-prestashop/packet-submit-flow.md
 *
 * POZOR: volá stage Packeta API — Post parcel vytvoří REÁLNOU zásilku, Cancel ji reálně zruší.
 * Test je submit+cancel v jednom běhu; navíc afterEach (ensurePacketCancelled) zruší zásilku
 * i kdyby test spadl mezi submit a cancel. Fixture = objednávka #7 (výdejní místa).
 */

const orderId = config.fixtureOrderId;

test.beforeEach(async () => {
  await resetFixture(orderId);
});

test.afterEach(async ({ browser }) => {
  // 1) zruš reálnou zásilku, pokud zůstala podaná; 2) vyčisti lokální DB stav.
  await OrderDetailPage.ensurePacketCancelled(browser, orderId);
  await resetFixture(orderId);
});

test('podání a zrušení zásilky', async ({ page }) => {
  const detail = new OrderDetailPage(page);
  detail.acceptDialogs();

  // 1. Detail objednávky
  await detail.goto(orderId);
  await detail.expectSubmitVisible();

  // 2. Rozměry jen u carrierů, co je vyžadují (fixture #7 = výdejní místa → přeskočí se).
  await detail.fillDimensionsIfRequired();

  // 3. Post parcel → reálný createPacket
  await detail.submitPacket();

  // 4. Assert submit — DB tracking_number vyplněn + log packet-sending success
  await expect
    .poll(async () => (await getPacketeryOrder(orderId))?.tracking_number, { timeout: 20_000 })
    .toBeTruthy();
  expect((await getLatestLog(orderId, 'packet-sending'))?.status).toBe('success');

  // 5. Assert DOM — success alert
  await detail.expectSuccessAlert();

  // 6. Cancel packet → reálný cancelPacket (cleanup)
  await detail.cancelPacket();

  // 7. Assert cancel — DB tracking_number zpět NULL + log packet-cancelling success
  await expect
    .poll(async () => (await getPacketeryOrder(orderId))?.tracking_number, { timeout: 20_000 })
    .toBeNull();
  expect((await getLatestLog(orderId, 'packet-cancelling'))?.status).toBe('success');
});
