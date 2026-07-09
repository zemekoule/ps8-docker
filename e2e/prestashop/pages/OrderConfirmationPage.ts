import { expect } from '@playwright/test';
import { BasePage } from './BasePage';

/**
 * PS classic "objednávka potvrzena" stránka (order confirmation).
 */
export class OrderConfirmationPage extends BasePage {
  async verifyPlaced(): Promise<void> {
    await expect(
      this.page.getByRole('heading', { name: /Vaše objednávka je potvrzena|potvrzena|confirmed/i }),
    ).toBeVisible({ timeout: 20_000 });
  }
}
