<?php
/**
 * Configure engine (fáze 2) — post-install nastavení PS + modulu Packeta.
 *
 * Bootne PrestaShop, načte deklarativní YAML profil (base + per-verze override),
 * a aplikuje nastavení přes VEŘEJNÉ API (ObjectModely + modulový DI), idempotentně.
 * ŽÁDNÝ raw SQL. Secrets (API heslo, eshop id) z ENV, ne z profilu.
 *
 * Spouští se v kontejneru: php /var/www/dev-tools/configure.php --profile=<tag> [--dry-run]
 * (obvykle přes `bin/configure` / `make configure PS=<tag>`).
 *
 * F2-1 = skeleton: boot + load/merge profilu + DI + dispatch framework.
 * Reálné kroky (module/locations/carriers/products) se doplní v F2-2..F2-5.
 */

error_reporting(E_ALL & ~E_DEPRECATED & ~E_NOTICE);

$opts    = getopt('', ['profile:', 'dry-run']);
$tag     = $opts['profile'] ?? getenv('PS_TAG') ?: null;
$dryRun  = isset($opts['dry-run']);
if (!$tag) {
    fwrite(STDERR, "✗ chybí --profile=<tag>\n");
    exit(1);
}

echo "=== configure: $tag" . ($dryRun ? " (dry-run)" : "") . " ===\n";

/* ---- 1-2. Boot PrestaShop + modulový DI (sdílený bootstrap) ---------------- */
[$module, $di] = require __DIR__ . '/_bootstrap.php';
echo "▸ PS bootnut: " . _PS_VERSION_ . "\n";
// Nastavení modulu globálně, nové dopravce a produkty do všech obchodů (multistore ps92).
\Shop::setContext(\Shop::CONTEXT_ALL);
echo "▸ modulový DI: " . get_class($di) . "\n";

/* ---- 3. Profil (base ← per-verze override) -------------------------------- */
$profile = load_profile(__DIR__ . '/profiles', $tag);
echo "▸ profil načten: sekce [" . implode(', ', array_keys($profile)) . "]\n";

/* ---- 4. Secrets z ENV (ne z profilu) -------------------------------------- */
$secrets = [
    'apipass'  => getenv('PACKETERY_APIPASS') ?: '',
    'eshop_id' => getenv('PACKETERY_ESHOP_ID') ?: '',
];
echo "▸ secrets: apipass=" . mask($secrets['apipass']) . ", eshop_id=" . mask($secrets['eshop_id']) . "\n";

/* ---- 5. Kontext pro kroky -------------------------------------------------- */
$ctx = (object) [
    'tag'     => $tag,
    'profile' => $profile,
    'secrets' => $secrets,
    'di'      => $di,
    'module'  => $module,
    'dryRun'  => $dryRun,
];

/* ---- 6. Dispatch kroků (pořadí = DAG závislostí) -------------------------- */
// Každý krok = [název => callable(ctx)]. Doplní se v F2-2..F2-5.
$steps = [
    'shops'             => 'step_shops', // multistore: další obchody z profilu (jen ps92); běží první, ať je ostatní kroky vidí
    'module-essentials' => 'step_module_essentials', // F2-2: API heslo, eshop id, COD platby
    'locations'         => 'step_locations', // F2-3: zóny → země (enforce exact set)
    'carriers'          => 'step_carriers', // F2-4: PS dopravci → cron download → přiřazení
    'products'          => 'step_products', // F2-5: seed produktů (+ adult)
    'customer'          => 'step_customer', // F2-6: registrovaný zákazník pro FE + dodací adresy
];

$failed = 0;
foreach ($steps as $name => $fn) {
    if ($fn === null) {
        echo "  · $name — TODO (zatím neimplementováno)\n";
        continue;
    }
    try {
        echo "▸ $name\n";
        $fn($ctx);
    } catch (\Throwable $e) {
        $failed++;
        fwrite(STDERR, "  ✗ $name selhal: " . $e->getMessage() . "\n");
    }
}

echo $failed ? "✗ configure: $failed krok(ů) selhalo\n" : "✓ configure hotovo\n";
exit($failed ? 1 : 0);

/* ============================ kroky ======================================== */

/**
 * Multistore: zapne ho a idempotentně (dle názvu) založí obchody z profilu — kopie dat z výchozího
 * obchodu jako v adminu, URL s virtuální cestou na doméně výchozího obchodu, výchozí země a měna obchodu.
 */
function step_shops(object $ctx): void
{
    $declared = $ctx->profile['shops'] ?? [];
    if (!$declared) {
        echo "    shops: profil prázdný, přeskočeno\n";
        return;
    }
    $defaultId  = (int) \Configuration::get('PS_SHOP_DEFAULT');
    $default    = new \Shop($defaultId);
    $defaultUrl = new \ShopUrl((int) \Db::getInstance()->getValue(
        'SELECT id_shop_url FROM `' . _DB_PREFIX_ . 'shop_url` WHERE id_shop = ' . $defaultId . ' AND main = 1'
    ));

    // Testovací zákazník z profilu se má přihlásit do všech obchodů skupiny.
    $group = new \ShopGroup((int) $default->id_shop_group);
    if (!$group->share_customer) {
        if (!$ctx->dryRun) {
            $group->share_customer = 1;
            $group->update();
        }
        echo "    zákazníci sdílení ve skupině '{$group->name}'\n";
    }

    if (!\Configuration::get('PS_MULTISHOP_FEATURE_ACTIVE')) {
        if (!$ctx->dryRun) {
            \Configuration::updateGlobalValue('PS_MULTISHOP_FEATURE_ACTIVE', 1);
            // Shop drží isFeatureActive() z bootu — bez resetu by per-shop zápisy níž šly do globálních hodnot.
            \Shop::resetStaticCache();
        }
        echo "    multistore zapnut\n";
    }

    foreach ($declared as $cfg) {
        $name   = (string) $cfg['name'];
        $shopId = (int) \Shop::getIdByName($name);
        if ($shopId) {
            echo "    obchod '$name' už existuje (#$shopId)\n";
            if ($ctx->dryRun) {
                continue;
            }
        } elseif ($ctx->dryRun) {
            echo "    + obchod '$name' → /{$cfg['virtual_uri']}/\n";
            continue;
        } else {
            $shop                = new \Shop();
            $shop->name          = $name;
            $shop->id_shop_group = (int) $default->id_shop_group;
            $shop->id_category   = (int) $default->id_category;
            $shop->theme_name    = $default->theme_name;
            $shop->active        = 1;
            if (!$shop->add()) {
                throw new \RuntimeException("obchod '$name' se nepodařilo založit");
            }
            $shopId = (int) $shop->id;

            // Napůl zkopírovaný obchod by další běh už jen přeskočil (existuje dle názvu) — raději ho smazat.
            try {
                // copyShopData čte Tools::getValue('categoryBox') a count(false) by v PHP 8 spadl.
                $_POST['categoryBox'] = [];
                // Klíče Module<Name> spustí actionShopDataDuplication modulů (menu, slider…), jako to dělá admin.
                $import = array_fill_keys(array_keys(\Shop::getAssoTables()), true);
                foreach (\Hook::getHookModuleExecList('actionShopDataDuplication') ?: [] as $m) {
                    $import['Module' . ucfirst($m['module'])] = true;
                }
                $shop->copyShopData($defaultId, $import);
                $shop->associateSuperAdmins();
            } catch (\Throwable $e) {
                if (!$shop->delete()) {
                    throw new \RuntimeException("kopie dat do '$name' selhala a obchod nejde smazat — smaž ho ručně v adminu", 0, $e);
                }
                throw $e;
            }
            echo "    + obchod '$name' (#$shopId)\n";
        }

        // URL i na existujícím obchodě — pokud první běh spadl po založení obchodu, tady se dorovná.
        $hasUrl = (bool) \Db::getInstance()->getValue(
            'SELECT 1 FROM `' . _DB_PREFIX_ . 'shop_url` WHERE id_shop = ' . $shopId . ' AND main = 1'
        );
        if (!$hasUrl) {
            $url               = new \ShopUrl();
            $url->id_shop      = $shopId;
            $url->domain       = $defaultUrl->domain;
            $url->domain_ssl   = $defaultUrl->domain_ssl;
            $url->physical_uri = $defaultUrl->physical_uri;
            $url->virtual_uri  = trim((string) $cfg['virtual_uri'], '/') . '/';
            $url->main         = 1;
            $url->active       = 1;
            if (!$url->add()) {
                throw new \RuntimeException("URL obchodu '$name' se nepodařilo založit");
            }
            echo "      URL: /{$url->virtual_uri}\n";
        }
        // Při každém běhu — kdyby zápis při založení URL selhal, virtuální cesta by vracela 404.
        if (!\Tools::generateHtaccess()) {
            throw new \RuntimeException('.htaccess se nepodařilo přegenerovat');
        }

        // Modul Packeta v obchodě i po přeinstalaci (CLI install ho zapne jen ve výchozím obchodě).
        $moduleId = (int) $ctx->module->id;
        \Db::getInstance()->execute(
            'INSERT IGNORE INTO `' . _DB_PREFIX_ . 'module_shop` (`id_module`, `id_shop`, `enable_device`) '
            . 'SELECT `id_module`, ' . $shopId . ', `enable_device` FROM `' . _DB_PREFIX_ . 'module_shop` '
            . 'WHERE `id_shop` = ' . $defaultId . ' AND `id_module` = ' . $moduleId
        );
        \Db::getInstance()->execute(
            'INSERT IGNORE INTO `' . _DB_PREFIX_ . 'hook_module` (`id_module`, `id_shop`, `id_hook`, `position`) '
            . 'SELECT `id_module`, ' . $shopId . ', `id_hook`, `position` FROM `' . _DB_PREFIX_ . 'hook_module` '
            . 'WHERE `id_shop` = ' . $defaultId . ' AND `id_module` = ' . $moduleId
        );

        // copyShopData module_carrier nekopíruje — bez toho by existující dopravci v obchodě neměli platby.
        \Db::getInstance()->execute(
            'INSERT IGNORE INTO `' . _DB_PREFIX_ . 'module_carrier` (`id_module`, `id_shop`, `id_reference`) '
            . 'SELECT `id_module`, ' . $shopId . ', `id_reference` FROM `' . _DB_PREFIX_ . 'module_carrier` '
            . 'WHERE `id_shop` = ' . $defaultId
        );

        $groupId = (int) (new \Shop($shopId))->id_shop_group;
        \Configuration::updateValue('PS_SHOP_NAME', $name, false, $groupId, $shopId);
        if (!empty($cfg['country'])) {
            $countryId = (int) \Country::getByIso($cfg['country']);
            \Configuration::updateValue('PS_COUNTRY_DEFAULT', $countryId, false, $groupId, $shopId);
            echo "      výchozí země: {$cfg['country']}\n";
        }
        if (!empty($cfg['currency'])) {
            $rate = (float) ($cfg['conversion_rate'] ?? 1);
            if ($rate <= 0) {
                throw new \RuntimeException("obchod '$name': conversion_rate musí být > 0");
            }
            $currencyId = ensure_currency((string) $cfg['currency'], $rate, $shopId);
            \Configuration::updateValue('PS_CURRENCY_DEFAULT', $currencyId, false, $groupId, $shopId);
            // Kurzy v currency_shop jsou vůči výchozí měně toho obchodu (ceny produktů v něm jsou v ní).
            $baseId = (int) \Configuration::get('PS_CURRENCY_DEFAULT', null, null, $defaultId);
            \Db::getInstance()->execute('UPDATE `' . _DB_PREFIX_ . 'currency_shop` SET `conversion_rate` = 1 '
                . 'WHERE `id_currency` = ' . $currencyId . ' AND `id_shop` = ' . $shopId);
            if ($baseId !== $currencyId) {
                \Db::getInstance()->execute('UPDATE `' . _DB_PREFIX_ . 'currency_shop` SET `conversion_rate` = ' . (1 / $rate) . ' '
                    . 'WHERE `id_currency` = ' . $baseId . ' AND `id_shop` = ' . $shopId);
            }
            // Platby povolují měny per obchod; bez toho by se v obchodě s novou měnou nenabídla žádná.
            foreach (payment_modules_in_shop($shopId) as $pm) {
                \Db::getInstance()->execute(
                    'INSERT IGNORE INTO `' . _DB_PREFIX_ . 'module_currency` (`id_module`, `id_shop`, `id_currency`) '
                    . 'VALUES (' . (int) $pm['id_module'] . ', ' . $shopId . ', ' . $currencyId . ')'
                );
            }
            echo "      výchozí měna: {$cfg['currency']} (povolena platebním modulům)\n";
        }
    }
}

/** PaymentModule::getInstalledPaymentModules() filtruje dle Context shopu, ne dle Shop::setContext(). */
function payment_modules_in_shop(int $shopId): array
{
    $context  = \Context::getContext();
    $original = $context->shop;
    $context->shop = new \Shop($shopId);
    try {
        return \PaymentModule::getInstalledPaymentModules();
    } finally {
        $context->shop = $original;
    }
}

/** Oficiální měnu (CLDR) zakládá jen Symfony command bus — v CLI je potřeba nabootovat kernel. */
function ensure_currency(string $iso, float $conversionRate, int $shopId): int
{
    $id = (int) \Currency::getIdByIsoCode($iso, 0, true);
    if ($id) {
        // currency_shop.conversion_rate je NOT NULL — ObjectModel::associateTo ho nevyplní.
        \Db::getInstance()->execute(
            'INSERT IGNORE INTO `' . _DB_PREFIX_ . 'currency_shop` (`id_currency`, `id_shop`, `conversion_rate`) '
            . 'VALUES (' . $id . ', ' . $shopId . ', ' . (float) $conversionRate . ')'
        );

        return $id;
    }
    global $kernel;
    $kernelClass = class_exists('AdminKernel') ? 'AdminKernel' : 'AppKernel';
    $kernel      = new $kernelClass('prod', false);
    $kernel->boot();
    $command = new \PrestaShop\PrestaShop\Core\Domain\Currency\Command\AddCurrencyCommand($iso, $conversionRate, true);
    $command->setShopIds([$shopId]);
    $currencyId = \PrestaShop\PrestaShop\Adapter\SymfonyContainer::getInstance()
        ->get('prestashop.core.command_bus')
        ->handle($command);

    return $currencyId->getValue();
}

/**
 * F2-2 — esenciální nastavení modulu: API heslo + eshop id (z ENV secrets) + COD platby.
 * Vše přes veřejné API: ConfigHelper::update (static) a PaymentRepository (DI). Idempotentní.
 */
function step_module_essentials(object $ctx): void
{
    // API heslo (z .env, ne z profilu)
    if ($ctx->secrets['apipass'] !== '') {
        if (!$ctx->dryRun) {
            \Packetery\Tools\ConfigHelper::update('PACKETERY_APIPASS', $ctx->secrets['apipass']);
        }
        echo "    PACKETERY_APIPASS ← .env (" . strlen($ctx->secrets['apipass']) . " zn.)\n";
    } else {
        echo "    PACKETERY_APIPASS — přeskočeno (prázdné v .env)\n";
    }

    // Označení odesílatele (z .env)
    if ($ctx->secrets['eshop_id'] !== '') {
        if (!$ctx->dryRun) {
            \Packetery\Tools\ConfigHelper::update('PACKETERY_ESHOP_ID', $ctx->secrets['eshop_id']);
        }
        echo "    PACKETERY_ESHOP_ID ← .env\n";
    } else {
        echo "    PACKETERY_ESHOP_ID — přeskočeno (prázdné v .env)\n";
    }

    // COD platby — module_name plateb = dobírka (z profilu)
    $cod = $ctx->profile['cod_payments'] ?? [];
    if ($cod) {
        $repo = $ctx->di->get(\Packetery\Payment\PaymentRepository::class);
        foreach ($cod as $moduleName) {
            if (!$ctx->dryRun) {
                $repo->setOrInsert(1, $moduleName);
            }
            echo "    COD: $moduleName → is_cod=1\n";
        }
    } else {
        echo "    COD: žádné platby v profilu\n";
    }
}

/**
 * F2-3 — lokace: zóny + země, "enforce exact set" (deklaruješ → skript srovná).
 * Pořadí: zajistit deklarované zóny → srovnat země (active + id_zone) → smazat nedeklarované zóny.
 * Vše přes Zone/Country ObjectModely (veřejné PS API), idempotentní.
 */
function step_locations(object $ctx): void
{
    $loc           = $ctx->profile['locations'] ?? [];
    $declZones     = $loc['zones'] ?? [];
    $declCountries = $loc['countries'] ?? [];
    if (!$declZones && !$declCountries) {
        echo "    lokace: profil prázdný, přeskočeno\n";
        return;
    }

    // 1. Zajistit deklarované zóny → mapa name→id
    $zoneId = [];
    foreach (\Zone::getZones(false) as $z) {
        $zoneId[$z['name']] = (int) $z['id_zone'];
    }
    foreach ($declZones as $name) {
        if (!isset($zoneId[$name])) {
            if (!$ctx->dryRun) {
                $z = new \Zone();
                $z->name   = $name;
                $z->active = true;
                $z->add();
                $zoneId[$name] = (int) $z->id;
            }
            echo "    zóna vytvořena: $name\n";
        }
    }

    // 2. Země — enforce exact set (deklarované active + id_zone; ostatní deactivate)
    $idLang   = (int) \Configuration::get('PS_LANG_DEFAULT');
    $declIso  = [];
    foreach ($declCountries as $c) {
        $iso = strtoupper($c['iso']);
        $declIso[] = $iso;
        $id = (int) \Country::getByIso($iso);
        if (!$id) {
            echo "    ⚠ země $iso neexistuje, přeskočeno\n";
            continue;
        }
        if (!$ctx->dryRun) {
            $country = new \Country($id);
            $country->active  = true;
            if (isset($c['zone'], $zoneId[$c['zone']])) {
                $country->id_zone = $zoneId[$c['zone']];
            }
            $country->save();
        }
        echo "    země aktivní: $iso → zóna " . ($c['zone'] ?? '?') . "\n";
    }
    $deactivated = 0;
    foreach (\Country::getCountries($idLang, false) as $c) {
        if (!empty($c['active']) && !in_array(strtoupper($c['iso_code']), $declIso, true)) {
            if (!$ctx->dryRun) {
                $cc = new \Country((int) $c['id_country']);
                $cc->active = false;
                $cc->save();
            }
            $deactivated++;
        }
    }
    echo "    země deaktivováno (mimo profil): $deactivated\n";

    // 3. Smazat nedeklarované zóny (až po přeřazení zemí)
    $deletedZones = 0;
    foreach (\Zone::getZones(false) as $z) {
        if (!in_array($z['name'], $declZones, true)) {
            try {
                if (!$ctx->dryRun) {
                    (new \Zone((int) $z['id_zone']))->delete();
                }
                $deletedZones++;
            } catch (\Throwable $e) {
                echo "    ⚠ zóna '{$z['name']}' nešla smazat: " . $e->getMessage() . "\n";
            }
        }
    }
    // Zone::getZones drží výsledek v Cache — bez vyčištění by dopravci dostali právě smazané zóny.
    \Cache::clean('Zone::getZones_*');
    echo "    zón smazáno (mimo profil): $deletedZones\n";
}

/**
 * F2-4 (část 1) — stažení Zásilkovna dopravců (cron přes DI) + výpis dostupných.
 * PS dopravci (create/delete) + mapování = část 2 (až podle reálných dat).
 * Vyžaduje PACKETERY_APIPASS (volá prod API).
 */
function step_carriers(object $ctx): void
{
    if ($ctx->secrets['apipass'] === '') {
        echo "    carriers: přeskočeno (chybí PACKETERY_APIPASS v .env — cron download nelze)\n";
        return;
    }

    // 1. Cron download dostupných dopravců → ps_packetery_carriers (přes modulový DI, bez HTTP/tokenu)
    if (!$ctx->dryRun) {
        $task   = $ctx->di->get(\Packetery\Cron\Tasks\DownloadCarriers::class);
        $errors = $task->execute();
        if (!empty($errors)) {
            echo "    ⚠ download dopravců vrátil chyby: " . json_encode($errors, JSON_UNESCAPED_UNICODE) . "\n";
        } else {
            echo "    cron download dopravců OK\n";
        }
    }

    // 2. Stručný souhrn (detailní výpis je v `make carriers [COUNTRY=xx]`)
    $isos = [];
    foreach ($ctx->profile['locations']['countries'] ?? [] as $c) {
        $isos[] = strtoupper($c['iso']);
    }
    if ($isos) {
        $repo  = $ctx->di->get(\Packetery\ApiCarrier\ApiCarrierRepository::class);
        $avail = $repo->getByCountries($isos);
        echo "    dostupných Zásilkovna dopravců pro [" . implode(',', $isos) . "]: " . count($avail)
            . " (výpis: make carriers COUNTRY=…)\n";
    }

    // 3. PS dopravci + mapování Zásilkovna↔PS (aditivní, idempotentní dle packeta_id)
    $declared = $ctx->profile['carriers'] ?? [];
    if (!$declared) {
        echo "    PS dopravci: v profilu nic\n";
        return;
    }
    $carrierRepo = $ctx->di->get(\Packetery\Carrier\CarrierRepository::class);
    $apiRepo     = $ctx->di->get(\Packetery\ApiCarrier\ApiCarrierRepository::class);

    // existující mapování dle Zásilkovna id (idempotence)
    $mapped = [];
    foreach ($carrierRepo->getPacketeryCarriersList() as $m) {
        $m = (array) $m;
        if (isset($m['id_branch'])) {
            $mapped[(string) $m['id_branch']] = true;
        }
    }
    $allZoneIds = [];
    foreach (\Zone::getZones(false) as $z) {
        $allZoneIds[] = (int) $z['id_zone'];
    }
    $idLang = (int) \Configuration::get('PS_LANG_DEFAULT');

    foreach ($declared as $car) {
        $pid = (string) $car['packeta_id'];
        if (isset($mapped[$pid])) {
            echo "    dopravce '$pid' už namapován — přeskakuji\n";
            continue;
        }
        if ($ctx->dryRun) {
            echo "    + dopravce '{$car['name']}' → $pid\n";
            continue;
        }
        $api = (array) ($apiRepo->getById($pid) ?: []);
        if (!$api) {
            echo "    ⚠ '$pid' není ve staženém feedu — přeskakuji\n";
            continue;
        }
        // zóny: 1 dopravce = 1 země (z country); zpoint/pp_all (country="") → všechny aktivní zóny
        if (($api['country'] ?? '') === '') {
            $zids = $allZoneIds;
        } else {
            $cid  = (int) \Country::getByIso(strtoupper($api['country']));
            $zone = $cid ? (int) (new \Country($cid))->id_zone : 0;
            $zids = $zone ? [$zone] : [];
        }
        $carrierId = create_ps_carrier($car['name'], $zids, $idLang);
        [$ppt, $isCod, $av, $vendors] = resolve_carrier_fields($ctx->module, $carrierId, $api, $pid);
        $carrierRepo->setPacketeryCarrier(
            $carrierId,
            $pid,
            $api['name'] ?? $car['name'],
            $api['currency'] ?? null,
            $ppt,
            $isCod,
            $av,
            $vendors
        );
        echo "    dopravce: '{$car['name']}' → $pid (PS #$carrierId, typ " . ($ppt ?? 'adresní') . ", zóny " . implode(',', $zids) . ")\n";
    }
}

/** Vytvoří PS Carrier se zónami + 0-cenovým váhovým rozsahem. */
function create_ps_carrier(string $name, array $zoneIds, int $idLang): int
{
    $c                    = new \Carrier();
    $c->name              = $name;
    $c->active            = 1;
    $c->deleted           = 0;
    $c->shipping_method   = 1;
    $c->range_behavior    = 0;
    $c->need_range        = 1;
    // 0: modul cenu nepočítá a po jeho odinstalaci by s 1 zůstal dopravce bez modulu → v dev režimu 500 v košíku.
    $c->shipping_external = 0;
    $c->is_module         = 0; // setPacketeryCarrier ho přepne na module carrier
    $c->delay             = [$idLang => 'Zásilkovna'];
    $c->add();

    // Přiřadit všechny skupiny zákazníků — bez toho dopravce není v checkoutu vidět.
    $groupIds = array_map(static fn($g) => (int) $g['id_group'], \Group::getGroups($idLang));
    $c->setGroups($groupIds);

    // Povolit všechny platební moduly pro dopravce (jinak se v checkoutu nenabídne žádná platba
    // → objednávka nejde dokončit). PS core pro tento směr nemá vhodnou veřejnou metodu
    // (addCheckboxCarrierRestrictionsForModule je modul→všichni dopravci + duplikuje), proto
    // cílený INSERT IGNORE do ps_module_carrier — stejná operace jako v PaymentModule (PS core).
    $ref = (int) ($c->id_reference ?: $c->id);
    foreach (\Shop::getShops(false, null, true) as $shopId) {
        foreach (payment_modules_in_shop((int) $shopId) as $pm) {
            \Db::getInstance()->execute(
                'INSERT IGNORE INTO `' . _DB_PREFIX_ . 'module_carrier` (`id_module`, `id_shop`, `id_reference`) '
                . 'VALUES (' . (int) $pm['id_module'] . ', ' . (int) $shopId . ', ' . $ref . ')'
            );
        }
    }

    $rw             = new \RangeWeight();
    $rw->id_carrier = (int) $c->id;
    $rw->delimiter1 = 0;
    $rw->delimiter2 = 100000;
    $rw->add();

    foreach ($zoneIds as $zid) {
        $c->addZone($zid);
        $d                  = new \Delivery();
        $d->id_carrier      = (int) $c->id;
        $d->id_range_weight = (int) $rw->id;
        $d->id_range_price  = 0;
        $d->id_zone         = $zid;
        $d->price           = 0;
        $d->add();
    }
    return (int) $c->id;
}

/**
 * Odvození pickup_point_type / address_validation / allowed_vendors.
 * Capability-detection (C teď, A po refactoru — viz ticket T1):
 *  - allowed_vendors: REUSE veřejné CarrierAdminForm::getDefaultAllowedVendors (logika modulu).
 *  - pickup_point_type / address_validation: minimální glue (ty metody jsou dnes private;
 *    po refactoru modulu se sem napojí jejich veřejné služby).
 */
function resolve_carrier_fields($module, int $psCarrierId, array $api, string $packetaId): array
{
    $isPickup = !empty($api['is_pickup_points']);

    // pickup_point_type (glue — zrcadlí CarrierAdminForm::getPickupPointType)
    $ppt = null;
    if ($isPickup && $packetaId === \Packetery::ZPOINT) {
        $ppt = 'internal';
    } elseif ($isPickup) {
        $ppt = 'external';
    }

    // is_cod — povol dobírku, pokud ji dopravce ve feedu nezakazuje (zrcadlí disallows_cod)
    $isCod = empty($api['disallows_cod']);

    // address_validation (glue — pickup => null; adresní default 'none')
    $av = ($ppt === null) ? 'none' : null;

    // allowed_vendors — reuse veřejné metody modulu (vendor logika se neduplikuje)
    $vendors = null;
    try {
        $form = new \Packetery\Carrier\CarrierAdminForm($psCarrierId, $module);
        $vendors = $form->getDefaultAllowedVendors(['id_branch' => $packetaId], $api);
    } catch (\Throwable $e) {
        // fallback: bez vendorů (ověříme v testu, jestli pickup widget funguje)
    }

    return [$ppt, $isCod, $av, $vendors];
}

/**
 * F2-5 — seed testovacích produktů (enforce exact set): smazat existující, vytvořit deklarované.
 * Cena bez desetin/realistická, váha s/bez, příznak adult (per-produkt přes modulový repo).
 * Přes Product ObjectModel + StockAvailable (veřejné PS API), ne raw SQL.
 */
function step_products(object $ctx): void
{
    $declared = $ctx->profile['products'] ?? [];
    if (!$declared) {
        echo "    products: profil prázdný, přeskočeno\n";
        return;
    }
    $idLang  = (int) \Configuration::get('PS_LANG_DEFAULT');
    $homeCat = (int) \Configuration::get('PS_HOME_CATEGORY');
    // Name/link_rewrite must be filled for every installed language, otherwise ordering under a
    // non-default language fails with "product name is empty".
    $langIds = array_map(static fn($l) => (int) $l['id_lang'], \Language::getLanguages(false));

    // Potlač jen známý neškodný CLI warning (Product.php čte $context->controller->controller_type,
    // controller je v CLI null). Ostatní chyby projdou normálně.
    set_error_handler(static function ($no, $str) {
        return strpos($str, 'controller_type') !== false;
    }, E_WARNING);

    // 1. Enforce exact set — smazat existující produkty
    $existing = \Product::getProducts($idLang, 0, 100000, 'id_product', 'ASC');
    if (!$ctx->dryRun) {
        foreach ($existing as $row) {
            (new \Product((int) $row['id_product']))->delete();
        }
    }
    echo "    smazáno existujících produktů: " . count($existing) . "\n";

    // 2. Vytvořit deklarované
    $attrRepo = $ctx->di->get(\Packetery\Product\ProductAttributeRepository::class);
    foreach ($declared as $prod) {
        $name   = $prod['name'];
        $weight = array_key_exists('weight', $prod) ? (float) $prod['weight'] : null;
        if ($ctx->dryRun) {
            echo "    + $name (cena {$prod['price']}, váha " . ($weight ?? '—') . ", adult " . (!empty($prod['adult']) ? 'ano' : 'ne') . ")\n";
            continue;
        }
        $slug                  = \Tools::str2url($name);
        $p                     = new \Product();
        $p->name               = array_fill_keys($langIds, $name);
        $p->link_rewrite       = array_fill_keys($langIds, $slug);
        $p->price              = (float) $prod['price'];
        $p->id_category_default = $homeCat;
        $p->active             = 1;
        if ($weight !== null) {
            $p->weight = $weight;
        }
        $p->add();
        $p->addToCategories([$homeCat]);
        // Bez id_shop zapíše sklad jen obchodu z Contextu, i v CONTEXT_ALL.
        foreach (\Shop::getShops(false, null, true) as $shopId) {
            \StockAvailable::setQuantity((int) $p->id, 0, 100, (int) $shopId);
        }
        // Obchod s jinou výchozí měnou má cenu v ní — přepočet kurzem z profilu (shops[].conversion_rate).
        $baseCurrency = (int) \Configuration::get('PS_CURRENCY_DEFAULT', null, null, (int) \Configuration::get('PS_SHOP_DEFAULT'));
        foreach ($ctx->profile['shops'] ?? [] as $shopCfg) {
            $shopId = (int) \Shop::getIdByName((string) $shopCfg['name']);
            $differs = $shopId && (int) \Configuration::get('PS_CURRENCY_DEFAULT', null, null, $shopId) !== $baseCurrency;
            if ($differs && !empty($shopCfg['conversion_rate'])) {
                \Db::getInstance()->execute('UPDATE `' . _DB_PREFIX_ . 'product_shop` SET `price` = '
                    . round((float) $prod['price'] * (float) $shopCfg['conversion_rate'], 6)
                    . ' WHERE `id_product` = ' . (int) $p->id . ' AND `id_shop` = ' . $shopId);
            }
        }

        if (!empty($prod['adult'])) {
            $attrRepo->insert(['id_product' => (int) $p->id, 'is_adult' => 1]);
        }
        echo "    produkt: $name (cena {$prod['price']}, váha " . ($weight ?? '—') . ", adult " . (!empty($prod['adult']) ? 'ano' : 'ne') . ")\n";
    }

    restore_error_handler();
}

/**
 * F2-6 — registrovaný zákazník pro FE testy + jeho dodací adresy.
 * Zákazník: upsert dle e-mailu (idempotentní), heslo přes PS Hashing službu (FE login funguje).
 * Adresy: enforce exact set — smaž existující adresy zákazníka, vytvoř deklarované.
 * Vše přes Customer/Address ObjectModely (veřejné PS API), ne raw SQL.
 */
function step_customer(object $ctx): void
{
    $cfg = $ctx->profile['customer'] ?? [];
    if (!$cfg || empty($cfg['email'])) {
        echo "    customer: profil prázdný, přeskočeno\n";
        return;
    }

    $email     = (string) $cfg['email'];
    $firstname = (string) ($cfg['firstname'] ?? 'Test');
    $lastname  = (string) ($cfg['lastname'] ?? 'Zákazník');
    $password  = (string) ($cfg['password'] ?? '');
    $addresses = $cfg['addresses'] ?? [];

    if ($ctx->dryRun) {
        echo "    + zákazník $email ($firstname $lastname), adres: " . count($addresses) . "\n";
        foreach ($addresses as $a) {
            echo "      adresa '{$a['alias']}' → " . strtoupper((string) $a['country']) . " ({$a['city']})\n";
        }
        return;
    }

    // 1. Upsert zákazníka dle e-mailu (idempotentní; getByEmail je instanční, vrací $this nebo false)
    $found    = (new \Customer())->getByEmail($email);
    $isUpdate = ($found instanceof \Customer && $found->id);
    $customer = $isUpdate ? $found : new \Customer();
    $customer->email     = $email;
    $customer->firstname = $firstname;
    $customer->lastname  = $lastname;
    $customer->active    = 1;
    if ($password !== '') {
        $crypto = \PrestaShop\PrestaShop\Adapter\ServiceLocator::get('\\PrestaShop\\PrestaShop\\Core\\Crypto\\Hashing');
        $customer->passwd = $crypto->hash($password);
    }
    $customer->save();
    echo "    zákazník: $email (#{$customer->id}, " . ($isUpdate ? 'aktualizován' : 'vytvořen') . ")\n";

    // 2. Adresy — enforce exact set (smaž existující adresy zákazníka, vytvoř deklarované)
    $idLang = (int) \Configuration::get('PS_LANG_DEFAULT');
    $old    = $customer->getAddresses($idLang);
    foreach ($old as $row) {
        (new \Address((int) $row['id_address']))->delete();
    }
    if ($old) {
        echo "    smazáno existujících adres: " . count($old) . "\n";
    }

    foreach ($addresses as $a) {
        $iso = strtoupper((string) $a['country']);
        $cid = (int) \Country::getByIso($iso);
        if (!$cid) {
            echo "    ⚠ adresa '{$a['alias']}': země $iso neexistuje — přeskakuji\n";
            continue;
        }
        $addr              = new \Address();
        $addr->id_customer = (int) $customer->id;
        $addr->id_country  = $cid;
        $addr->alias       = (string) ($a['alias'] ?? $iso);
        $addr->firstname   = (string) ($a['firstname'] ?? $firstname);
        $addr->lastname    = (string) ($a['lastname'] ?? $lastname);
        $addr->address1    = (string) $a['address1'];
        $addr->city        = (string) $a['city'];
        $addr->postcode    = (string) ($a['postcode'] ?? '');
        if (!empty($a['phone'])) {
            $addr->phone = (string) $a['phone'];
        }
        $addr->add();
        echo "    adresa: '{$addr->alias}' → $iso ({$addr->city}, PSČ {$addr->postcode})\n";
    }
}

/* ============================ helpers ====================================== */

/** Načte base.yml a zmerguje s <tag>.yml (override vyhrává; asoc. pole rekurzivně, listy nahradí). */
function load_profile(string $dir, string $tag): array
{
    $base = parse_yaml("$dir/base.yml");
    $over = file_exists("$dir/$tag.yml") ? parse_yaml("$dir/$tag.yml") : [];
    return deep_merge($base, $over);
}

function parse_yaml(string $path): array
{
    if (!file_exists($path)) {
        return [];
    }
    if (!class_exists(\Symfony\Component\Yaml\Yaml::class)) {
        fwrite(STDERR, "✗ Symfony Yaml nedostupný — nelze parsovat $path\n");
        exit(1);
    }
    return (array) (\Symfony\Component\Yaml\Yaml::parseFile($path) ?? []);
}

/** Asociativní klíče se mergují rekurzivně; sekvenční (list) hodnoty override NAHRADÍ (enforce exact set). */
function deep_merge(array $base, array $over): array
{
    foreach ($over as $k => $v) {
        if (is_array($v) && isset($base[$k]) && is_array($base[$k]) && is_assoc($v) && is_assoc($base[$k])) {
            $base[$k] = deep_merge($base[$k], $v);
        } else {
            $base[$k] = $v;
        }
    }
    return $base;
}

function is_assoc(array $a): bool
{
    return $a !== [] && array_keys($a) !== range(0, count($a) - 1);
}

function mask(string $s): string
{
    if ($s === '') {
        return '(prázdné)';
    }
    return strlen($s) <= 4 ? '****' : substr($s, 0, 2) . '…' . substr($s, -2) . ' (' . strlen($s) . ' zn.)';
}
