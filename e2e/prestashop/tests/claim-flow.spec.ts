import { test, expect, Browser } from '@playwright/test';
import { getMaxOrderId, getPacketeryOrder, getLatestLog, injectDeliveredStatus, clearPacketStatus } from '../helpers/db';
import { authFile } from '../helpers/env';
import { CheckoutPage } from '../pages/CheckoutPage';
import { OrderConfirmationPage } from '../pages/OrderConfirmationPage';
import { OrderDetailPage } from '../pages/OrderDetailPage';
import { OrderGridPage } from '../pages/OrderGridPage';

/**
 * E2E: vytvoření a storno vratky (PES-3252) nad ČERSTVOU objednávkou z reálného checkoutu.
 *
 * Lifecycle: checkout (frontend) → submit packetu (admin) → inject Delivered(7) [jediný DB zásah,
 * reálný Delivered ze stage nedostaneme] → Create return (grid) → Cancel return (grid).
 *
 * POZOR: volá stage Packeta API — submit vytvoří reálnou zásilku, create/cancel return reálnou vratku.
 * Objednávku po testu NEmažeme (dohoda); cleanup jen zruší reálnou vratku + zásilku ve stage.
 */

// geolokace CZ pro widget mapu ve frontend contextu
const FRONTEND_CTX = { storageState: { cookies: [], origins: [] }, locale: 'cs-CZ', permissions: ['geolocation'] as const, geolocation: { latitude: 50.0755, longitude: 14.4378 } };

/** Vytvoří objednávku přes reálný frontend checkout (CZ výdejní místo), vrátí id_order. */
async function createPickupOrder(browser: Browser): Promise<number> {
  const context = await browser.newContext(FRONTEND_CTX);
  try {
    const page = await context.newPage();
    const checkout = new CheckoutPage(page);
    const confirmation = new OrderConfirmationPage(page);
    const before = await getMaxOrderId();
    await checkout.login();
    await checkout.addProductToCart();
    await checkout.gotoCheckout();
    await checkout.continueToDelivery();
    await checkout.selectPickupAndChooseBranch();
    await checkout.continueToPayment();
    await checkout.placeOrder();
    await confirmation.verifyPlaced();
    const orderId = await getMaxOrderId();
    expect(orderId, 'vznikla nová objednávka').toBeGreaterThan(before);
    return orderId;
  } finally {
    await context.close();
  }
}

let orderId: number | null = null;

test.afterEach(async ({ browser }) => {
  if (orderId === null) {
    return;
  }
  const row = await getPacketeryOrder(orderId);
  const needClaimCancel = !!row?.claim_id;
  const needPacketCancel = !!row?.tracking_number;
  if (needClaimCancel) {
    const ctx = await browser.newContext({ storageState: authFile });
    try {
      const grid = new OrderGridPage(await ctx.newPage());
      await grid.goto();
      if (await grid.isCancelReturnVisible(orderId)) {
        await grid.cancelReturn(orderId);
      }
    } finally {
      await ctx.close();
    }
  }
  if (needPacketCancel) {
    // injektnutý Delivered blokuje UI storno zásilky → nejdřív smazat, pak zrušit přes UI
    await clearPacketStatus(orderId);
    await OrderDetailPage.ensurePacketCancelled(browser, orderId);
  }
  orderId = null;
});

test('vytvoření a storno vratky v přehledu objednávek', async ({ page, browser }) => {
  // 1) čerstvá CZ pickup objednávka přes reálný checkout
  orderId = await createPickupOrder(browser);

  // 2) admin submit packetu → reálný tracking_number
  const detail = new OrderDetailPage(page);
  detail.acceptDialogs();
  await detail.goto(orderId);
  await detail.submitPacket();
  await expect
    .poll(async () => (await getPacketeryOrder(orderId!))?.tracking_number, { timeout: 20_000 })
    .toBeTruthy();
  const tracking = (await getPacketeryOrder(orderId))!.tracking_number!;

  // 3) inject Delivered(7) — create-return eligibilita
  await injectDeliveredStatus(orderId, tracking);

  // 4) Create return
  const grid = new OrderGridPage(page);
  await grid.goto();
  expect(await grid.isCreateReturnVisible(orderId), 'ikona Create return').toBe(true);
  await grid.createReturn(orderId);
  await grid.expectFlashContains(/The return was successfully created|successfully created/i);

  // číslo vratky uloženo + zobrazeno, heslo uloženo, tracking netknutý; API log success
  const afterCreate = (await getPacketeryOrder(orderId))!;
  expect(afterCreate.claim_id, 'claim_id uložen').toBeTruthy();
  expect(afterCreate.claim_password, 'claim_password uložen').toBeTruthy();
  expect(afterCreate.tracking_number, 'tracking netknutý').toBe(tracking);
  expect((await getLatestLog(orderId, 'claim-creation'))?.status).toBe('success');
  await grid.expectReturnLineVisible();

  // 5) Cancel return
  expect(await grid.isCancelReturnVisible(orderId), 'ikona Cancel return').toBe(true);
  await grid.cancelReturn(orderId);
  await grid.expectFlashContains(/was successfully cancelled|successfully cancelled/i);

  const afterCancel = (await getPacketeryOrder(orderId))!;
  expect(afterCancel.claim_id, 'claim_id smazán').toBeNull();
  expect(afterCancel.claim_password, 'claim_password smazán').toBeNull();
  expect(afterCancel.tracking_number, 'tracking stále netknutý (AC8)').toBe(tracking);
  expect((await getLatestLog(orderId, 'claim-cancelling'))?.status).toBe('success');
});
