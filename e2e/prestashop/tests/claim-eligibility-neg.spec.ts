import { test, expect, Browser } from '@playwright/test';
import {
  markSubmitted, injectDeliveredStatus, clearPacketStatus, resetFixture,
  getPacketeryOrder, getLatestLog, getOrderContact,
  setAddressCountry, setAddressPhones, setCustomerEmail, OrderContact,
} from '../helpers/db';
import { createPickupOrder } from '../helpers/checkout';
import { OrderGridPage } from '../pages/OrderGridPage';

/**
 * E2E: negativní eligibilita / pre-API validace vratky (PES-3252) — A2 gate na zemi, E1/E2 chybí kontakt.
 * API-free (gate / pre-API fault, žádné volání stage). Dočasně mutuje sdílená fe-test data
 * (země/kontakt delivery adresy), afterEach obnoví. Běh sériový → bezpečné.
 */

const TRACKING = 'Z8300000001';
const DE_COUNTRY_ID = 1; // neeligible (mimo CZ/SK/HU/RO)

let orderId: number | null = null;
let original: OrderContact | null = null;

/** Čerstvá CZ pickup objednávka, dummy podaná + Delivered → create-eligible (bez reálného API). */
async function eligibleOrder(browser: Browser): Promise<void> {
  orderId = await createPickupOrder(browser);
  original = await getOrderContact(orderId); // pro obnovu sdílených dat
  await markSubmitted(orderId, TRACKING);
  await injectDeliveredStatus(orderId, TRACKING);
}

test.afterEach(async () => {
  if (orderId === null) {
    return;
  }
  if (original) {
    await setAddressCountry(original.id_address, original.id_country);
    await setAddressPhones(original.id_address, original.phone, original.phone_mobile);
    await setCustomerEmail(original.id_customer, original.email);
    original = null;
  }
  await clearPacketStatus(orderId);
  await resetFixture(orderId);
  orderId = null;
});

test('A2 — doručeno mimo eligible země → Create return se nezobrazí', async ({ page, browser }) => {
  await eligibleOrder(browser);
  await setAddressCountry(original!.id_address, DE_COUNTRY_ID); // DE = mimo CZ/SK/HU/RO

  const grid = new OrderGridPage(page);
  await grid.goto();
  expect(await grid.isCreateReturnVisible(orderId!), 'Create return skryté (gate na zemi)').toBe(false);
});

test('E1 — chybí e-mail zákazníka → konkrétní flash, žádný API log', async ({ page, browser }) => {
  await eligibleOrder(browser);
  await setCustomerEmail(original!.id_customer, '');

  const grid = new OrderGridPage(page);
  await grid.goto();
  expect(await grid.isCreateReturnVisible(orderId!), 'eligible → Create visible').toBe(true);
  await grid.createReturn(orderId!);

  await grid.expectFlashContains(/Customer email is missing\. Add it to the order and try again/i);
  expect((await getPacketeryOrder(orderId!))?.claim_id, 'vratka nevznikla').toBeNull();
  expect(await getLatestLog(orderId!, 'claim-creation'), 'pre-API fault → žádný API log').toBeNull();
});

test('E2 — chybí telefon i mobil → konkrétní flash, žádný API log', async ({ page, browser }) => {
  await eligibleOrder(browser);
  await setAddressPhones(original!.id_address, '', '');

  const grid = new OrderGridPage(page);
  await grid.goto();
  await grid.createReturn(orderId!);

  await grid.expectFlashContains(/Customer phone is missing\. Add it to the order and try again/i);
  expect((await getPacketeryOrder(orderId!))?.claim_id, 'vratka nevznikla').toBeNull();
  expect(await getLatestLog(orderId!, 'claim-creation'), 'pre-API fault → žádný API log').toBeNull();
});
