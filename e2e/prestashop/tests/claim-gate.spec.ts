import { test, expect } from '@playwright/test';
import { getPacketeryOrder, getLatestLog } from '../helpers/db';
import { createPickupOrder } from '../helpers/checkout';
import { OrderGridPage } from '../pages/OrderGridPage';

/**
 * E2E: server-side gate vratek (PES-3252 AC5) — akce se NEprovede při přímém vyvolání URL,
 * i když se ikona nezobrazuje. Čerstvá pickup objednávka je NEpodaná (bez tracking/Delivered)
 * → create-return nezpůsobilá; vratku nemá → cancel nemá co zrušit.
 *
 * API-nezávislé: gate vrací generický flash PŘED voláním Packeta API (žádný API log).
 * Objednávku po testu NEmažeme (dohoda).
 */

let orderId: number | null = null;

test('server-side gate: forged create/cancel return se neprovede', async ({ page, browser }) => {
  // čerstvá pickup objednávka, NEpodaná → create-ineligible, bez vratky
  orderId = await createPickupOrder(browser);

  const grid = new OrderGridPage(page);
  await grid.goto();

  // ikona Create return se u nepodané objednávky NEzobrazuje
  expect(await grid.isCreateReturnVisible(orderId), 'Create return skryté (nepodaná)').toBe(false);

  // forged createClaim → generický flash, žádná vratka, žádný API log
  await grid.forgeAction(orderId, 'createClaim');
  await grid.expectFlashContains(/The return could not be created/i);
  expect((await getPacketeryOrder(orderId))?.claim_id, 'žádná vratka nevznikla').toBeNull();
  expect(await getLatestLog(orderId, 'claim-creation'), 'gate nesmí zapsat API log').toBeNull();

  // forged cancelClaim (bez existující vratky) → generický flash, žádný API log
  await grid.forgeAction(orderId, 'cancelClaim');
  await grid.expectFlashContains(/could not be cancelled/i);
  expect(await getLatestLog(orderId, 'claim-cancelling'), 'gate nesmí zapsat API log').toBeNull();
});
