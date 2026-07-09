import { test, expect } from '@playwright/test';
import { config } from '../helpers/env';
import { getPacketeryOrder, getLatestLog } from '../helpers/db';
import { OrderDetailPage } from '../pages/OrderDetailPage';

/**
 * Záchranný cleanup: zruší zásilku, která zůstala podaná na fixture objednávce
 * (např. když hlavní test spadl mezi submit a cancel). Spouštět ručně:
 *   make e2e ARGS="cleanup"
 */
const orderId = config.fixtureOrderId;

test('zrušit zbylou podanou zásilku na fixture', async ({ page }) => {
  const row = await getPacketeryOrder(orderId);
  test.skip(!row?.tracking_number, 'Fixture nemá podanou zásilku — nic k úklidu.');

  const detail = new OrderDetailPage(page);
  detail.acceptDialogs();
  await detail.goto(orderId);
  await detail.cancelPacket();

  await expect
    .poll(async () => (await getPacketeryOrder(orderId))?.tracking_number, { timeout: 20_000 })
    .toBeNull();
  expect((await getLatestLog(orderId, 'packet-cancelling'))?.status).toBe('success');
});
