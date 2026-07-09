import { FrameLocator, Locator, Page, expect } from '@playwright/test';

/**
 * Packeta widget (v6) v checkoutu — výběr výdejního místa.
 * Oštíhlená adaptace firemního setu (apps/widget/pages/EshopWidgetPage + Map + EshopWidgetBranchDetail),
 * desktop-only, bez jejich BasePage/isMobile/PacketaWebCorePage závislostí. Pokrývá jen pickup flow,
 * který teď potřebujeme (open → mapa → první .green pobočka → detail → Select). Rozšíříme, až přijdou
 * dedikované widget testy (Tier 3: filtr Z-BOX, search, zoom).
 *
 * Widget běží v iframe `#packeta-widget` (viz front.js:456).
 */
export class EshopWidgetPage {
  private readonly ctx: FrameLocator;
  private readonly widgetContainer: Locator;
  private readonly map: Locator;
  private readonly branchListItems: Locator;
  private readonly availableBranches: Locator;
  private readonly branchDetail: Locator;
  private readonly selectBranchBtn: Locator;

  constructor(private readonly page: Page) {
    this.ctx = page.frameLocator('#packeta-widget');
    this.widgetContainer = this.ctx.locator('#widget_main');
    this.map = this.ctx.locator('#widget_main_map').or(this.ctx.locator('#map'));
    this.branchListItems = this.ctx.getByTestId('branch_list_item').or(this.ctx.getByTestId('branch_list_results'));
    // dostupné pobočky = zelené (výdejní místa Zásilkovny)
    this.availableBranches = this.branchListItems.filter({ has: this.ctx.locator('.green') });
    this.branchDetail = this.ctx.getByTestId('branch_detail');
    this.selectBranchBtn = this.branchDetail.getByTestId('branch_detail_select_branch_btn');
  }

  async verifyVisible(): Promise<void> {
    await expect(this.widgetContainer).toBeVisible({ timeout: 20_000 });
  }

  async waitForMapToLoad(): Promise<void> {
    await this.map.waitFor({ state: 'visible', timeout: 25_000 });
  }

  /**
   * Vybere první dostupnou (zelenou) pobočku a potvrdí ji v detailu.
   * Potvrzení spustí modulový `savePickupPointInCart` AJAX (front.js) — počkáme na jeho dokončení,
   * jinak by objednávka vznikla bez výdejního místa (packetery_order se nezaloží).
   */
  async pickFirstAvailableBranch(): Promise<void> {
    await this.availableBranches.first().click();
    await expect(this.branchDetail).toBeVisible();
    const saved = this.page.waitForResponse((r) => r.url().includes('savePickupPointInCart'), { timeout: 20_000 });
    await this.selectBranchBtn.click();
    await saved;
  }
}
