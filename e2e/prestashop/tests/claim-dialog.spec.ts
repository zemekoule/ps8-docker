import { test, expect } from '@playwright/test';
import {
  markSubmitted, injectDeliveredStatus, setClaimFixture, clearPacketStatus, resetFixture, getPacketeryOrder,
} from '../helpers/db';
import { createPickupOrder } from '../helpers/checkout';
import { OrderGridPage } from '../pages/OrderGridPage';

/**
 * E2E: potvrzovací dialogy vratky (PES-3252 AC4 / B1, B2) — správný text + „Zrušit → akce se neprovede".
 * API-free (dialog zamítnut → back.js preventDefault → žádná akce). Objednávku po testu NEmažeme.
 */

const TRACKING = 'Z8400000001';
const CLAIM = 'Z8499999999';

let orderId: number | null = null;

test.afterEach(async () => {
  if (orderId !== null) {
    await clearPacketStatus(orderId);
    await resetFixture(orderId);
    orderId = null;
  }
});

test('B1 — dialog u Create return; Zrušit → vratka nevznikne', async ({ page, browser }) => {
  orderId = await createPickupOrder(browser);
  await markSubmitted(orderId, TRACKING);
  await injectDeliveredStatus(orderId, TRACKING); // create-eligible

  const grid = new OrderGridPage(page);
  await grid.goto();
  const message = await grid.dismissActionDialog(orderId, 'createClaim');

  expect(message).toBe('Do you really wish to create the return? The customer will be notified by email.');
  expect((await getPacketeryOrder(orderId))?.claim_id, 'po Zrušit vratka nevznikla').toBeNull();
});

test('B2 — dialog u Cancel return; Zrušit → vratka zůstane', async ({ page, browser }) => {
  orderId = await createPickupOrder(browser);
  await setClaimFixture(orderId, TRACKING, CLAIM, 'PWD1234567'); // má vratku → Cancel dostupné

  const grid = new OrderGridPage(page);
  await grid.goto();
  const message = await grid.dismissActionDialog(orderId, 'cancelClaim');

  expect(message).toBe('Do you really wish to cancel the return?');
  expect((await getPacketeryOrder(orderId))?.claim_id, 'po Zrušit vratka zůstala').toBe(CLAIM);
});
