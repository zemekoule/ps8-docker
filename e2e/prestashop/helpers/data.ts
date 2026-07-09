/**
 * Deterministická checkout test data (bez Fakeru, plán §2). Odpovídá `make configure` profilu
 * (dev-tools/profiles/base.yml): zákazník fe-test, produkty 53–56, Packeta dopravci.
 * Dopravce vybíráme v UI podle názvu (ne id) → robustní vůči přečíslování při configu.
 */
export const checkoutData = {
  customer: {
    id: 3,
    email: 'fe-test@example.com',
    password: 'packeta123',
  },
  product: {
    // "Test lehký" — cena 290, váha 0.5 (nevyžaduje rozměry, výdejní místo)
    slug: '53-test-lehky',
  },
  carriers: {
    pickupName: /výdejní místa/i,
    homeDeliveryName: /doručení domů/i,
  },
};
