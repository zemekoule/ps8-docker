import { Locator, expect } from '@playwright/test';
import { BasePage } from './BasePage';
import { config } from '../helpers/env';

/**
 * Admin grid "Objednávky Zásilkovna" (legacy PacketeryOrderGridController) — surface vratek.
 * Akce Create/Cancel return jsou row-ikony (a[data-confirm] href s action=createClaim|cancelClaim);
 * klik spustí JS confirm() → navigace na action URL → redirect zpět na grid s flash hláškou.
 *
 * POZOR: create/cancel return volají reálné stage Packeta API.
 */
export class OrderGridPage extends BasePage {
  private createReturnLink = (orderId: number): Locator =>
    this.page.locator(`a[href*="action=createClaim"][href*="id_order=${orderId}"]`);
  private cancelReturnLink = (orderId: number): Locator =>
    this.page.locator(`a[href*="action=cancelClaim"][href*="id_order=${orderId}"]`);

  /**
   * Otevře grid přes menu odkaz (nese platný token — bez ruční správy CSRF).
   * Href vytáhneme a navigujeme přímo (menu položka může být skrytá v collapsed submenu).
   */
  async goto(): Promise<void> {
    await this.page.goto(`/${config.adminFolder}/`);
    const href = await this.page.locator('a[href*="controller=PacketeryOrderGrid"]').first().getAttribute('href');
    if (!href) {
      throw new Error('Menu odkaz na PacketeryOrderGrid nenalezen.');
    }
    await this.page.goto(href);
    await this.page.waitForURL(/controller=PacketeryOrderGrid/, { timeout: 20_000 });
  }

  async isCreateReturnVisible(orderId: number): Promise<boolean> {
    return (await this.createReturnLink(orderId).count()) > 0;
  }

  async isCancelReturnVisible(orderId: number): Promise<boolean> {
    return (await this.cancelReturnLink(orderId).count()) > 0;
  }

  /** Je řádek objednávky v aktuálním výpisu gridu? (podle odkazu s id_order) */
  async isOrderRowVisible(orderId: number): Promise<boolean> {
    return (await this.page.locator(`a[href*="id_order=${orderId}"]`).count()) > 0;
  }

  /**
   * Přímé vyvolání akce URL (obchází skrytou ikonu i JS confirm) — pro test server-side gate (AC5).
   * Znovupoužije token z aktuální grid URL, jen přepíše id_order + action.
   */
  async forgeAction(orderId: number, action: 'createClaim' | 'cancelClaim'): Promise<void> {
    const url = new URL(this.page.url());
    url.searchParams.set('id_order', String(orderId));
    url.searchParams.set('action', action);
    await this.page.goto(url.toString());
    await this.page.waitForURL(/controller=PacketeryOrderGrid/, { timeout: 20_000 });
  }

  async createReturn(orderId: number): Promise<void> {
    this.acceptDialogs();
    await this.createReturnLink(orderId).first().click();
    await this.page.waitForURL(/controller=PacketeryOrderGrid/, { timeout: 20_000 });
  }

  async cancelReturn(orderId: number): Promise<void> {
    this.acceptDialogs();
    await this.cancelReturnLink(orderId).first().click();
    await this.page.waitForURL(/controller=PacketeryOrderGrid/, { timeout: 20_000 });
  }

  /**
   * Klikne row-akci, **zamítne** JS confirm() dialog a vrátí jeho text. Akce se NEprovede
   * (back.js: dismiss → preventDefault). Pro test potvrzovacích dialogů (AC4 / B1, B2).
   * NEregistrovat acceptDialogs na téže page.
   */
  async dismissActionDialog(orderId: number, action: 'createClaim' | 'cancelClaim'): Promise<string> {
    const link = action === 'createClaim' ? this.createReturnLink(orderId) : this.cancelReturnLink(orderId);
    let message = '';
    this.page.once('dialog', (dialog) => {
      message = dialog.message();
      void dialog.dismiss();
    });
    await link.first().click();
    await expect.poll(() => message, { timeout: 5_000 }).not.toBe('');
    return message;
  }

  /**
   * Klikne row-akci, zamítne **každý** confirm() dialog a vrátí jejich počet. Zamítnutí prvního
   * nezastaví další handlery, takže dvakrát navázaný handler dá počet 2. Akce se neprovede.
   */
  async countActionDialogs(orderId: number, action: 'createClaim' | 'cancelClaim'): Promise<number> {
    const link = action === 'createClaim' ? this.createReturnLink(orderId) : this.cancelReturnLink(orderId);
    let dialogs = 0;
    this.page.on('dialog', (dialog) => {
      dialogs += 1;
      void dialog.dismiss();
    });
    await link.first().click();
    await expect.poll(() => dialogs, { timeout: 5_000 }).toBeGreaterThan(0);
    // Další dialog by přišel hned po zamítnutí prvního (stejný synchronní klik) — na "už žádný
    // nepřijde" žádná událost není, takže krátké doběhnutí.
    await this.page.waitForTimeout(1_000);

    return dialogs;
  }

  /** Ověří flash hlášku (info/success/danger) obsahující daný text. */
  async expectFlashContains(text: string | RegExp): Promise<void> {
    await expect(this.page.locator('.alert', { hasText: text }).first()).toBeVisible();
  }

  /**
   * Ověří "Return: <claimNumber>" řádek ve sloupci Tracking number (span.packetery-claim-line
   * z trackingLink.tpl) — klikací odkaz na trasování vratky.
   */
  async expectReturnLineVisible(): Promise<void> {
    const line = this.page.locator('.packetery-claim-line').first();
    await expect(line).toBeVisible();
    await expect(line).toContainText('Return:');
    await expect(line.locator('a')).toHaveAttribute('href', /.+/); // klikací odkaz
  }

  /** Vyhledá v filtru sloupce Tracking number. */
  async searchTracking(value: string): Promise<void> {
    const input = this.page.locator('input[name$="tracking_search"], input[name*="tracking_search"]').first();
    await input.fill(value);
    await input.press('Enter');
    await this.page.waitForURL(/controller=PacketeryOrderGrid/, { timeout: 20_000 });
  }
}
