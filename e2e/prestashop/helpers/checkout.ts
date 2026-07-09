import { Browser, expect } from '@playwright/test';
import { getMaxOrderId } from './db';
import { CheckoutPage } from '../pages/CheckoutPage';
import { OrderConfirmationPage } from '../pages/OrderConfirmationPage';

/** Frontend context (bez admin storageState) + geolokace CZ pro widget mapu. */
export const FRONTEND_CTX = {
  storageState: { cookies: [], origins: [] },
  locale: 'cs-CZ',
  permissions: ['geolocation'] as const,
  geolocation: { latitude: 50.0755, longitude: 14.4378 }, // Praha
};

/**
 * Vytvoří čerstvou objednávku přes reálný frontend checkout (CZ výdejní místo), vrátí id_order.
 * Objednávka je pickup (is_ad=0), NEpodaná (bez tracking/Delivered) — způsobilost k vratce
 * si dodá volající (submit + inject Delivered), nebo ji nechá ne-eligible pro gate testy.
 */
export async function createPickupOrder(browser: Browser): Promise<number> {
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
