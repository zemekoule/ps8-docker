import { Page } from '@playwright/test';

/**
 * Společný základ Page Objectů. Drží `page` a sdílené admin utility.
 * Záměrně minimální (plán §4: BasePage převzít minimálně) — bez cookies handlingu,
 * na lokálním PS adminu banner není.
 */
export class BasePage {
  constructor(protected readonly page: Page) {}

  /**
   * PS deep-link do adminu občas narazí na CSRF guard ("Neplatný token") a vykreslí
   * mezistránku s odkazem obsahujícím platný `_token`. Pokud je přítomen, potvrdí ho
   * (podle href, ne textu — kvůli lokalizaci).
   */
  protected async confirmCsrfIfPresent(hrefContains: string): Promise<void> {
    const tokenConfirm = this.page.locator(`a[href*="${hrefContains}"][href*="_token="]`);
    if (await tokenConfirm.count()) {
      await tokenConfirm.first().click();
    }
  }

  /**
   * Potvrdí každý JS confirm() dialog (accept). Bez toho by Playwright dialog dismissnul.
   * Idempotentní — víc PO nad stejnou page nesmí registrovat handler vícekrát
   * (jinak druhý accept → "dialog already handled").
   */
  acceptDialogs(): void {
    // flag na page (ne na instanci) — víc PO nad stejnou page nesmí registrovat handler vícekrát
    const p = this.page as unknown as { __packeteryDialogsAccepted?: boolean };
    if (p.__packeteryDialogsAccepted) {
      return;
    }
    p.__packeteryDialogsAccepted = true;
    this.page.on('dialog', (dialog) => dialog.accept());
  }
}
