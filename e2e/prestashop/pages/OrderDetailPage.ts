import { Browser, Page, expect } from '@playwright/test';
import { BasePage } from './BasePage';
import { config, authFile } from '../helpers/env';
import { getPacketeryOrder } from '../helpers/db';

/**
 * PS admin detail objednávky + Packeta blok (hook displayAdminOrderMain).
 * Refaktor z původního helpers/flow.ts do POM (plán batch 1a krok 1).
 *
 * POZOR: submit/cancel volají reálné stage Packeta API (createPacket/cancelPacket).
 */
export class OrderDetailPage extends BasePage {
  private readonly submitButton = () => this.page.locator('#process_post_parcel');
  private readonly cancelButton = () => this.page.locator('#process_cancel_packet');

  /**
   * Otevře detail objednávky a ošetří PS CSRF guard u přímého deep-linku.
   */
  async goto(orderId: number): Promise<void> {
    await this.page.goto(`/${config.adminFolder}/index.php/sell/orders/${orderId}/view`);
    await this.confirmCsrfIfPresent(`/sell/orders/${orderId}/view`);
  }

  async expectSubmitVisible(): Promise<void> {
    await expect(this.submitButton()).toBeVisible();
  }

  /**
   * Rozměry vyplní jen když je pole přítomné (carriery s $carrierRequiresSize je vyžadují,
   * výdejní místa ne → krok se přeskočí).
   */
  async fillDimensionsIfRequired(length = '20', width = '15', height = '10'): Promise<void> {
    const lengthInput = this.page.locator('input[name="length"]');
    if (await lengthInput.count()) {
      await lengthInput.fill(length);
      await this.page.fill('input[name="width"]', width);
      await this.page.fill('input[name="height"]', height);
      await this.page.locator('button[name="order_update"]').click();
      await expect(this.page.locator('input[name="length"]')).toHaveValue(length);
    }
  }

  /** Klik na Post parcel → reálný createPacket (JS confirm musí být přijímán, viz acceptDialogs). */
  async submitPacket(): Promise<void> {
    await this.submitButton().click();
  }

  /** Klik na Cancel packet → reálný cancelPacket. */
  async cancelPacket(): Promise<void> {
    await this.cancelButton().click();
  }

  /**
   * Success alert po podání. `:not(#ajax_confirmation)` vyloučí prázdný PS placeholder
   * se stejnou třídou.
   */
  async expectSuccessAlert(): Promise<void> {
    await expect(this.page.locator('.alert-success:not(#ajax_confirmation)')).toBeVisible();
  }

  /**
   * Robustní teardown: pokud na objednávce zůstala podaná (reálná) zásilka, zruší ji přes UI
   * v čerstvém přihlášeném contextu. Volá se i po pádu testu mezi submit a cancel → stage API
   * zůstane čisté.
   */
  static async ensurePacketCancelled(browser: Browser, orderId: number): Promise<void> {
    const row = await getPacketeryOrder(orderId);
    if (!row?.tracking_number) {
      return; // žádná zásilka venku
    }
    const context = await browser.newContext({ storageState: authFile });
    try {
      const page = await context.newPage();
      const detail = new OrderDetailPage(page);
      detail.acceptDialogs();
      await detail.goto(orderId);
      await detail.cancelPacket();
      await expect
        .poll(async () => (await getPacketeryOrder(orderId))?.tracking_number, { timeout: 20_000 })
        .toBeNull();
    } finally {
      await context.close();
    }
  }
}
