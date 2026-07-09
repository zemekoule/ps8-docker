import { test, expect } from '@playwright/test';
import { setClaimFixture, resetFixture, getPacketeryOrder, getLatestLog } from '../helpers/db';
import { createPickupOrder } from '../helpers/checkout';
import { OrderGridPage } from '../pages/OrderGridPage';

/**
 * E2E: chyba z API při stornu vratky (PES-3252 F1). Objednávka má uloženou vratku s číslem,
 * které stage API nezná → cancelPacket vrátí fault → error flash + API log „claim-cancelling"/error,
 * vratka se NEsmaže. (F2 create-error = stejný string jako NO_CLAIM_ID, ručně nevyvolatelný → unit test.)
 *
 * POZOR: volá stage Packeta API (cancelPacket na neznámé číslo → fault). Objednávku po testu NEmažeme.
 */

const TRACKING = 'Z8500000001';
const BOGUS_CLAIM = 'Z8500000009'; // stage API nezná → cancel fault

let orderId: number | null = null;

test.afterEach(async () => {
  if (orderId !== null) {
    await resetFixture(orderId); // vyčistí fake vratku z DB (na stage nic nevzniklo)
    orderId = null;
  }
});

test('F1 — storno vratky, kterou API odmítne → error flash + API log error', async ({ page, browser }) => {
  orderId = await createPickupOrder(browser);
  await setClaimFixture(orderId, TRACKING, BOGUS_CLAIM, 'PWD1234567'); // má "vratku" → Cancel dostupné

  const grid = new OrderGridPage(page);
  await grid.goto();
  expect(await grid.isCancelReturnVisible(orderId), 'Cancel return dostupné').toBe(true);
  await grid.cancelReturn(orderId);

  await grid.expectFlashContains(/could not be cancelled\. More information can be found in the log/i);
  expect((await getPacketeryOrder(orderId))?.claim_id, 'po chybě vratka zůstala (nesmazána)').toBe(BOGUS_CLAIM);
  expect((await getLatestLog(orderId, 'claim-cancelling'))?.status, 'API log claim-cancelling / error').toBe('error');
});
