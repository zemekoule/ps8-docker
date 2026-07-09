import { test, expect } from '@playwright/test';
import { getMaxOrderId, getPacketeryOrder } from '../helpers/db';
import { CheckoutPage } from '../pages/CheckoutPage';
import { OrderConfirmationPage } from '../pages/OrderConfirmationPage';

/**
 * E2E: checkout CZ výdejní místo (Packeta widget) → vytvoření validní objednávky.
 * Základ pro testy vratek (PES-3252) — objednávku vytváříme reálným flow, ne DB seedem.
 *
 * Frontend (bez admin storageState); geolokace CZ pro widget mapu.
 */
test.use({
  storageState: { cookies: [], origins: [] },
  locale: 'cs-CZ',
  permissions: ['geolocation'],
  geolocation: { latitude: 50.0755, longitude: 14.4378 }, // Praha
});

test('checkout CZ výdejní místo vytvoří Packeta objednávku', async ({ page }) => {
  const checkout = new CheckoutPage(page);
  const confirmation = new OrderConfirmationPage(page);

  const maxOrderBefore = await getMaxOrderId();

  await checkout.login();
  await checkout.addProductToCart();
  await checkout.gotoCheckout();
  await checkout.continueToDelivery();
  await checkout.selectPickupAndChooseBranch();
  await checkout.continueToPayment();
  await checkout.placeOrder();

  await confirmation.verifyPlaced();

  // Ověření na KONKRÉTNÍ nově vzniklé objednávce (ne "nejnovější" — to by četlo stará data).
  const newOrderId = await getMaxOrderId();
  expect(newOrderId, 'vznikla nová objednávka').toBeGreaterThan(maxOrderBefore);

  const po = await getPacketeryOrder(newOrderId);
  expect(po, `packetery_order řádek pro objednávku ${newOrderId}`).not.toBeNull();
  expect(po?.id_branch, 'vybrané výdejní místo (id_branch)').toBeTruthy();
});
