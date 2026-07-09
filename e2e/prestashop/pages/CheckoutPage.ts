import { expect } from '@playwright/test';
import { BasePage } from './BasePage';
import { EshopWidgetPage } from './widget/EshopWidgetPage';
import { checkoutData } from '../helpers/data';

/**
 * PS classic frontend checkout (PS 9.1). Step checkout: Osobní údaje → Adresy → Doprava → Platba.
 * Selektory role/text-based (robustní vůči verzi/přečíslování); Packeta trigger `.open-packeta-widget`
 * a carrier dle názvu (viz helpers/data). Widget interakce delegována na EshopWidgetPage.
 *
 * POZOR: dokončení objednávky vytvoří reálnou PS objednávku (přes reálný flow — validní, ne DB seed).
 */
export class CheckoutPage extends BasePage {
  /** Frontend login registrovaného zákazníka (fe-test). */
  async login(): Promise<void> {
    await this.page.goto('/prihlaseni');
    await this.page.fill('input[name="email"]', checkoutData.customer.email);
    await this.page.fill('input[name="password"]', checkoutData.customer.password);
    await this.page.click('#submit-login');
    await expect(this.page.getByRole('button', { name: /Zobrazit můj účet/i })).toBeVisible();
  }

  /** Přidá testovací produkt do košíku. */
  async addProductToCart(): Promise<void> {
    await this.page.goto(`/${checkoutData.product.slug}.html`);
    // hlavní tlačítko detailu produktu (ne .product-miniature__add u souvisejících produktů)
    await this.page.locator('button.product__add-to-cart-button').click();
    // po přidání PS otevře cart modal
    await expect(this.page.locator('#blockcart-modal')).toBeVisible({ timeout: 15_000 });
  }

  async gotoCheckout(): Promise<void> {
    await this.page.goto('/objednavka');
  }

  /** Krok Adresy → Doprava (CZ adresa je předvybraná). */
  async continueToDelivery(): Promise<void> {
    await this.page.getByRole('button', { name: /Pokračovat na způsob dopravy/i }).click();
    await expect(this.page.getByRole('radio', { name: checkoutData.carriers.pickupName })).toBeVisible();
  }

  /** Vybere Packeta výdejní místa a přes widget zvolí první dostupnou pobočku. */
  async selectPickupAndChooseBranch(): Promise<void> {
    await this.page.getByRole('radio', { name: checkoutData.carriers.pickupName }).check();
    // Změna delivery option spustí AJAX (PS nastaví carrier na cart + modul načte widget extra-content).
    // Bez počkání by savePickupPointInCart běžel nad cartem bez Packeta carrieru → místo se neuloží.
    await this.page.waitForLoadState('networkidle');

    await this.page.locator('.open-packeta-widget').click();
    const widget = new EshopWidgetPage(this.page);
    await widget.verifyVisible();
    await widget.waitForMapToLoad();
    // potvrzení pobočky počká na savePickupPointInCart AJAX (uloží místo do košíku)
    await widget.pickFirstAvailableBranch();
  }

  /** Vybere Packeta doručení domů (HD). Carrier má address_validation=none → bez widgetu. */
  async selectHomeDelivery(): Promise<void> {
    await this.page.getByRole('radio', { name: checkoutData.carriers.homeDeliveryName }).check();
    // změna delivery option → AJAX (PS nastaví carrier na cart); počkat, než se usadí
    await this.page.waitForLoadState('networkidle');
  }

  /** Krok Doprava → Platba. */
  async continueToPayment(): Promise<void> {
    await this.page.getByRole('button', { name: /Pokračovat na způsob platby/i }).click();
    await expect(this.page.locator('input[name="payment-option"]').first()).toBeVisible();
  }

  /** Vybere první platbu, odsouhlasí podmínky a dokončí objednávku. */
  async placeOrder(): Promise<void> {
    await this.page.locator('input[name="payment-option"]').first().check();
    const terms = this.page.locator('#conditions-to-approve input[type="checkbox"]');
    if (await terms.count()) {
      await terms.first().check();
    }
    await this.page.locator('#payment-confirmation button').click();
  }
}
