# PrestaShop multi-verze dev stack

Dev prostředí pro vývoj modulu **Packeta** proti více verzím PrestaShopu současně
(PS 1.7.8, 8.2.x, 9.1.x a 9.2.x jako multistore). Jeden checkout modulu sdílený do všech verzí,
vlastní MariaDB se schématem per verze.

Traefik, Adminer a Mailpit jsou **sdílené se sousedními dev stacky** (`wp-docker`) — proto může
tenhle stack běžet současně s nimi, viz [Souběh s dalšími dev stacky](#souběh-s-dalšími-dev-stacky).

## Prerekvizity
- Docker + `docker compose`
- přístup ke `git@github.com:Zasilkovna/prestashop.git` (modul)
- `mkcert` s nainstalovanou lokální CA (`brew install mkcert && mkcert -install`) — kvůli HTTPS

## Rychlý start
```bash
bin/setup        # naklonuje modul, připraví .env, nahodí primární verzi
make status      # přehled verzí + URL
```
Po dokončení: https://ps91.localhost (storefront), `/admin1234` (back office).

## Každodenní práce (start / stop / restart)
Scénáře, jak to ovládat. Data (`db/`, `src/`) se stop/startem **neztrácí** — maže je jen `make drop`.

**Co teď běží?**
```
make status
```

**Končím práci — dvě varianty:**
- *Nejjednodušší:* prostě zavři Docker Desktop. Kontejnery mají `restart: unless-stopped`,
  takže po dalším spuštění Dockeru **naběhnou samy** — nemusíš nic spouštět.
- *Explicitní stop (uvolní RAM hned):* `make down-all` (zastaví všechny verze + infra; běžící instance agentů a jejich DB nechá).

**Spouštím:**
- *Po restartu Dockeru, když jsi nedělal `down`:* nic — naběhlo samo, ověř `make status`.
- *Po `make down-all` (nebo poprvé):*
  ```
  make up              # infra + primární verze (ps91)
  make up PS=ps82      # přidá 8.2.x souběžně
  ```
  Neinstaluje se znovu (data jsou) → jen rychlý start.

**Jen jedna verze:** `make down PS=ps91` (stop) · `make up PS=ps91` (start).

> `make up` vždy nejdřív zvedne i sdílené služby a MariaDB, takže stačí jeden příkaz.
> `make up` bez argumentu zvedne **jen primární** verzi — ostatní si nahoď ručně.

## Verze
Verze = krátký tag `ps<major><minor>` (`ps82` = PS 8.2.x, `ps91` = PS 9.1.x classic, `ps92` = PS 9.2.x
classic jako **multistore** — viz [Multistore (ps92)](#multistore-ps92)).
Každá verze je jeden soubor `compose.<tag>.yml` (plná verze + ZIP URL + doména jsou data v něm).
Primární verze je v `.env` (`DEFAULT_PS`).

| příkaz | co dělá |
|---|---|
| `make up` | nahodí **primární** verzi (`DEFAULT_PS`) |
| `make up PS=ps91` | nahodí jinou verzi (běží **souběžně**) |
| `make status` | definované vs. běžící verze + URL |
| `make down PS=ps91` | shodí verzi (data zůstanou) |
| `make drop PS=ps82` | **nevratně** smaže verzi (schéma + `src/` + image); primární odmítne |
| `make logs PS=ps91` | logy verze |
| `make shell PS=ps91` | bash v kontejneru (www-data) |
| `make php PS=ps91 ARGS="bin/console …"` | php CLI |
| `make xdebug PS=ps91 ARGS="…"` | php CLI s Xdebug session |
| `make check` / `make fix` | QA modulu (`composer check:all` / `fix:all`) |
| `make test` / `make test-coverage` | unit testy modulu (PHPUnit) + HTML report pokrytí — viz níže |
| `make translations` | nepřeložené (missing) + osiřelé (orphan) CZ/SK stringy modulu na aktuální větvi |
| `make api-stage` / `make api-prod` | přepne SOAP/WSDL cíl modulu na Packeta stage / zpět na prod (per verze přes `PS=`) |
| `make dev-on` / `make dev-off` / `make dev-status` | přepne/zjistí PS dev režim (per verze přes `PS=`) — viz níže |
| `make ps-upgrade` | upgrade verze PS v rámci majoru (in-place, data zůstanou) — viz níže |
| `make shared` / `make shared-down` | sdílené služby (Traefik, Adminer, Mailpit) — společné s `wp-docker`, viz níže |

### Přidání nové verze
1. zkopíruj existující `compose.<tag>.yml` → nový tag, uprav `PS_VERSION`, `PS_ZIP_URL`,
   `DB_NAME`, `PS_DOMAIN`, Traefik labely a `src/<tag>` mount.
2. potřebuje-li verze jiné PHP než šablona, přepiš i `build` (viz `compose.ps91.yml`).
3. `make up PS=<tag>`.

## Dev režim (`make dev-on` / `dev-off`)
PS dev režim (`_PS_MODE_DEV_`: detailní chyby + debug lišta) je **přepínatelný** — přes make
i admin (**Pokročilé parametry → Výkon → Debug režim**); obojí sahá na stejné místo
(`config/defines_custom.inc.php`), takže se navzájem „vidí". Bez restartu (čte se per-request).
```bash
make dev-status PS=ps82      # on / off
make dev-off PS=ps82
make dev-on PS=ps82
```
Čerstvá instalace dostane dev **zapnutý** automaticky (`bin/up` zavolá `bin/dev on`).

> Proč ne přes `PS_DEV_MODE` v `.env`: ta proměnná dev režim **forcuje** (a tím rozbije
> přepínání v adminu). Proto je v `.env` schválně `PS_DEV_MODE=0` a režim řídí výhradně
> přepínač výše.

## Upgrade verze PS (`make ps-upgrade`)
Aktualizace běžící instalace na **nejnovější verzi v rámci téhož majoru** (PS8 zůstane PS8,
PS9 zůstane PS9) — **in-place migrace souborů + DB, data zůstávají** (žádný reinstall).
Stojí na oficiálním modulu **autoupgrade** (Update Assistant), který je součástí instalace
(doplňuje ho `bin/download` pro PS8/9; **PS 1.7 / ps178 není podporováno**).

**Postup:**
```bash
make ps-upgrade PS=ps82      # nebo bez PS= proti DEFAULT_PS
```
Příkaz je interaktivní:
1. vypíše **aktuální verzi** a **nabízené aktualizace**;
2. k výběru dá **jen same-major** (např. `8.2.6 → 8.2.7`); případnou **major** verzi (9.x)
   zobrazí, ale **nenabídne** ji — uvidíš, že existuje, ale nikdy ji omylem nespustíš;
3. po výběru ověří prerekvizity, **udělá zálohu**, dočasně **vypne dev režim** (jinak autoupgrade
   padá na čištění cache) a spustí upgrade; nemarketplace moduly (vč. `packetery`) nechá
   zapnuté (`--disable-non-native-modules=0`). Na konci vypíše novou verzi a vrátí původní dev stav.

```
Aktuální verze (ps82): 8.2.6
Nabízené aktualizace:
  [1]  8.2.7     patch   (online_recommended)
       9.1.4     major   ← přeskok majoru, nenabízím
Vyber verzi k upgradu [1-1], Enter = konec:
```
> Předpoklad: cílová verze **běží** (`make up PS=<tag>`). Když není co upgradovat, příkaz to
> oznámí a skončí. Enter (prázdná volba) = nic se nezmění.

### Záloha a rollback
Před upgradem se automaticky vytvoří záloha (soubory + DB) v adresáři
`src/<tag>/<admin>/autoupgrade/backup/`. **Po upgradu zůstává** (rollback bod; autoupgrade ji
nemaže — ~90 M na upgrade, mizí až s `make drop`). Seznam záloh:
```bash
make au-backups PS=ps82
```
**Obnova se dělá podle názvu zálohy přes CLI** (ne ručním rozbalováním):
```bash
docker exec -w /var/www/html/modules/autoupgrade ps82 su www-data -s /bin/bash -c \
  "php bin/console backup:restore admin1234 --backup=<NÁZEV>"
```
Logy běhu: `src/<tag>/<admin>/autoupgrade/logs/`. Nouzový reset: `make drop <tag>` + `make up PS=<tag>`.

### Diagnostika (autoupgrade CLI napřímo)
Read-only dotazy mimo `ps-upgrade` (vyžadují běžící kontejner):
```bash
make au-new-version PS=ps82                            # dostupné updaty (Version/Channel/Type)
make au-requirements PS=ps82 ARGS="--channel=online_recommended"   # prerekvizity
make au-modules      PS=ps82 ARGS="--channel=online_recommended"   # kompatibilita modulů
make au-backups      PS=ps82                                       # seznam záloh (rollback body)
```

## Modul
Žije v `modules/prestashop/packetery` (vlastní git repo `Zasilkovna/prestashop`),
bind-mountnutý do **všech** verzí — edituješ jednou, projeví se ve všech běžících
instancích. **Změny modulu commituješ do modulového repa**, ne sem.

### Unit testy (`make test` / `make test-coverage`)
Testy žijí v **kořeni modulového repa** (`modules/prestashop/tests/`), ne uvnitř `packetery/`.

```
make test                 # PHPUnit, celá suite
make test-coverage        # totéž + HTML report pokrytí
open modules/prestashop/coverage/index.html
```

Obojí běží proti `DEFAULT_PS` (ps91). Jinou verzi přes `PS=` nezadávej — dev tooling modulu
(PHPUnit 12) vyžaduje **PHP 8.3+**, takže na ps82 (PHP 8.1) composer odmítne i start.

Report měří jen `packetery/libs` (`<source>` v `phpunit.xml.dist`). Zbytek modulu
(`packetery.php`, `controllers/`, `upgrade/`) dědí z tříd jádra PrestaShopu a bez běžící
instance ho nelze instancovat — v reportu by jen visel na nule.

Coverage driver je Xdebug, který má ve stacku natvrdo `xdebug.mode=debug`; `composer test:coverage`
si proto sám předřazuje `XDEBUG_MODE=coverage` (přepíše to jen pro ten jeden běh). Výstupní
složka `coverage/` je v modulovém repu gitignorovaná.

### Kontrola překladů (`make translations`)
Modul používá starý hashovaný systém překladů (`$_MODULE`). `make translations`
projde `l()` volání v PHP i `{l s=…}` v šablonách, spočítá klíče stejně jako jádro
PrestaShopu a porovná je s `cs.php`/`sk.php`:

- **missing** — string v kódu bez záznamu v překladu → na frontu/v adminu svítí anglicky;
- **orphan** — záznam v překladu, který žádný `l()` negeneruje → typicky přejmenovaný
  nebo překlepnutý `source` argument (osiřelý překlad se přestane trefovat).

Scan čte **živý working tree**, takže výsledek vždy odpovídá větvi, na které zrovna jsi
(`make translations` proti `DEFAULT_PS`, `make translations PS=ps91` proti jiné verzi —
verze PS na výsledek nemá vliv, kontejner je jen interpreter).

## SOAP/WSDL cíl modulu (`make api-stage` / `api-prod`)
Modul standardně volá Packeta SOAP API na **produkční** WSDL URL (natvrdo v kódu modulu).
Pro testování proti **stage** prostředí ho lze lokálně přepnout bez editace zdrojáku — přes
override konstantu `_PACKETERY_SOAP_WSDL_URL_` v `config/defines_custom.inc.php` dané verze
(PES-3249; PS hook mimo modul, mimo distribuci).

**1. Doplň stage URL do `.env`** (jednorázově):
```
PACKETERY_SOAP_STAGE_WSDL_URL=…   # WSDL URL stage prostředí
```
> ⚠️ Stage je za **VPN** — bez ní se na URL nedostaneš (modul při volání spadne na timeout).

**2. Přepínej** (per verze přes `PS=`, default `DEFAULT_PS`; bez restartu kontejneru):
```
make api-stage            # ps91 → stage
make api-prod             # ps91 → zpět na prod (override se odstraní)
make api-stage PS=ps82    # jiná verze
```
Platí pro **veškerou** SOAP komunikaci modulu naráz. `api-prod` jen smaže override blok — soubor se
vrátí do původního stavu.

## Konfigurace modulu (`make configure`)
Čerstvě nainstalovaná verze má modul aktivní (když chybí, `make configure` ho nainstaluje), ale **nenastavený** — chybí Packeta
API přihlášení (heslo, eshop id) i dopravci, a shop nese **demo data z instalace**
(spousta zemí/zón, ukázkové produkty). `make configure` to srovná do stavu vhodného
pro testování modulu — idempotentně, přes veřejné API PrestaShopu (žádný raw SQL),
opakovaně spustitelné.

**1. Doplň secrets do `.env`** (jednorázově, z Packeta účtu):
```
PACKETERY_APIPASS=…        # API heslo
PACKETERY_ESHOP_ID=…       # eshop id
```
> ⚠️ Dev env volá **produkční** Packeta API — používej reálné dev credentials.

**2. Spusť konfiguraci** proti běžící verzi:
```
make configure PS=ps82
make configure PS=ps82 ARGS="--dry-run"   # jen vypíše, co by udělal (nic nezmění)
```

Co engine nastaví (pořadí = závislosti; vše v kontextu „všechny obchody“):
- **shops** — jen když je v profilu (ps92): zapne multistore a založí další obchody, viz níže
- **module-essentials** — API heslo, eshop id, povolené COD platby
- **locations** — sřízne zóny/země na profil (CZ, SK); ostatní demo země deaktivuje *(enforce exact set)*
- **carriers** — stáhne dostupné Zásilkovna dopravce (cron) + přidá PS dopravce s mapováním *(aditivní dle `packeta_id`)*
- **products** — nahradí demo produkty vlastními testovacími *(enforce exact set — smaže existující, vytvoří deklarované)*

### Profil (co se nastaví)
Cílový stav je deklarativní YAML v `tools/profiles/`:
- `base.yml` — sdílený profil (zóny, dopravci, produkty, COD platby)
- `ps<tag>.yml` — per-verze override nad base

Listy zón/zemí/produktů jsou **„enforce exact set"** (co je v profilu = cílový stav,
zbytek se srovná). **Dopravci jsou výjimka — aditivní** (přidáváš postupně dle `packeta_id`).

### Multistore (ps92)
`tools/profiles/ps92.yml` deklaruje druhý obchod `ps92 SK` — `https://ps92.localhost/sk/` (stejná doména,
virtuální cesta), výchozí země SK, měna EUR. Krok **shops** ho založí kopií dat z výchozího obchodu (jako
admin), přidá EUR a povolí ji platebním modulům. Idempotentní dle názvu obchodu. Nastavení modulu, dopravci
a produkty jsou globální / v obou obchodech; per-shop odchylky profil zatím neumí.
```
make up PS=ps92 && make configure PS=ps92
```
- PS 9.2 instaluje téma **hummingbird** a jeho checkout má jiné popisky tlačítek než 9.1 — e2e suite
  (psaná na ps91) na ps92 zatím neprojde.
- Admin: přepínač obchodu vlevo nahoře (výchozí obchod se v něm jmenuje „PrestaShop“).

### `make carriers` — discovery dopravců
Vypíše dostupné Zásilkovna dopravce (read-only) — odsud bereš `packeta_id` do profilu:
```
make carriers PS=ps82
make carriers PS=ps82 COUNTRY=cz
make carriers PS=ps82 REFRESH=1     # čerstvý feed
```

## Služby
| služba | URL |
|---|---|
| storefront | https://`<tag>`.localhost |
| back office | https://`<tag>`.localhost/`<PS_FOLDER_ADMIN>` |
| Adminer | http://adminer.localhost (server `dev_db`; vidí všechna schémata `prestashop_<tag>`) |
| Mailpit | http://mailpit.localhost |
| MariaDB | localhost:3308 (root / asdf) |

## HTTPS
PS verze běží na **https** (http přesměruje PrestaShop sám). TLS ukončuje sdílený Traefik na `:443`
certifikátem z `mkcert`; PS kontejnery dál mluví HTTP a o HTTPS ví z hlavičky `X-Forwarded-Proto`
(vlastní vhost `apache-vhost.conf`: z hlavičky nastaví `HTTPS=on`, bez toho admin PS 9 odmítne login,
a přesměrování, která skládá sám Apache — např. `/admin1234` → `/admin1234/` — posílá na https).
- `make certs` vystaví cert pro domény všech verzí (`PS_DOMAIN` z `compose.<tag>.yml`) do
  `~/.dev-certs/` — mimo repo, protože Traefik může nahodit i `wp-docker`. `bin/setup` ho udělá sám,
  `make up` bez něj skončí s hláškou.
- **Nová verze** = po přidání `compose.<tag>.yml` znovu `make certs`.
- `make up` zapne v PS `PS_SSL_ENABLED` (a v 1.7/8 `PS_SSL_ENABLED_EVERYWHERE`) — i na už existující instalaci.
- Adminer a Mailpit zůstávají na http (sdílené s `wp-docker`).

## Dočasné instance pro agenty (`make instance-up`)
Agent (nebo kdokoli, kdo nechce sahat na hlavní verze) si naklonuje verzi pod vlastním tagem
`<FROM><NAME>` — kontejner, doména `<tag>.localhost` i schéma `prestashop_<tag>` mají to jméno, takže
`make test|php|shell|logs|e2e PS=<tag>` fungují beze změny.
```
make instance-up FROM=ps91 NAME=foo MODULE=<kořen worktree modulového repa>   # → ps91foo
make instance-list
make instance-down NAME=ps91foo
```
- **Klon:** `src/<FROM>` jako APFS klon (okamžitě, bez místa navíc) do `instances/<tag>/`, DB dumpem;
  přepíše doménu (`ps_shop_url`, `PS_SHOP_DOMAIN*`, `.htaccess`) a `database_name`. Data, dopravci i fixture
  jsou z FROM. Hlavní verze se při tom jen čte.
- **Modul** se mountuje z `MODULE` — v čerstvém worktree modulu je pro `make test` potřeba nejdřív
  `docker exec -u www-data <tag> bash -c "cd /var/www/packetery-dev && composer install"`.
- **Nejvýš 2 instance najednou** (RAM); třetí `instance-up` odmítne (dva souběžné starty o poslední místo
  odmítne oba — stačí zkusit znovu). Selhání uprostřed `instance-up` rozpracovanou instanci uklidí.
- **E2E** drží přihlášení i výstupy per verze (`.auth/admin-<PS>.json`, `test-results/<PS>`,
  `playwright-report/<PS>`), takže běhy proti různým instancím si nepřekáží.
- `instance-down` smaže kontejner, schéma, `instances/<tag>` i cert; na hlavní verzi odmítne sáhnout.
- `make down-all` instance nechá běžet a s nimi i `dev_db` — agentovi práci neutne.
- `make configure|carriers|api-stage|dev` s instancemi nefungují (hledají `compose.<tag>.yml`) — konfigurace se dědí z FROM.

## Souběh s dalšími dev stacky
Traefik, Adminer a Mailpit nežijí v `docker-compose.yml` tohoto stacku, ale v
**`compose-shared.yml`** — vlastní compose projekt `devshared`, jediný vlastník hostových portů 80 a 443.
Nahodí ho `make up` i `make infra` kteréhokoli stacku, druhé spuštění je no-op. Kontejnery verzí
jsou proto ve dvou sítích: `prestashop_network` (k MariaDB) a `dev_shared` (přes ni na ně routuje
Traefik — proto label `traefik.docker.network`).

Sdílený je i **Adminer** (`adminer.localhost` — projekt vybereš polem *server*: `dev_db` /
`wp_db`) a **Mailpit** (`mailpit.localhost`, jedna schránka pro všechno). Proto do sdílené sítě
patří i `mysql` — jinak by na ni Adminer nedosáhl.

Per-stack zůstává jen **MariaDB**: vlastní data, vlastní verze. Host port má každá jiný
(`3308` tady, `3309` ve `wp-docker`), ale ten potřebuje jen PhpStorm.

- `compose-shared.yml` je v obou repech **identický** — když ho měníš, uprav oba.
- `make down-all` sdílené služby shodí taky, ale **jen když v `dev_shared` nezbyl kontejner jiného
  stacku** — běžícímu `wp-docker` nic neodstřihne. Ručně (a bez ohledu na sousedy): `make shared-down`.

## E-maily (Mailpit)
Mailpit je **sdílený SMTP sink** pro všechny verze i sousední stacky — vše odeslané skončí
v http://mailpit.localhost (žádné maily neodejdou ven). Nastav v adminu každé verze, kterou chceš testovat:

Admin → **Pokročilé parametry → E-mail** (v PS 9 pod **Nástroje → E-maily**):
- zvol **„Nastavit vlastní parametry SMTP"**
- **SMTP server:** `mailpit`  ← container name ve sdílené síti, **ne** `localhost`
- **Port:** `1025`
- **Šifrování:** žádné
- **uživatel / heslo:** prázdné (Mailpit přijme cokoliv)

Pak „Poslat testovací e-mail" → dorazí do Mailpit UI.
Pozn.: maily ze všech verzí padají do **jedné** schránky — verze poznáš podle
názvu obchodu v subjektu i odesílateli (`[ps82]` vs `[ps91]`). Název nastaví
`bin/up` z `PS_SHOP_NAME` ve fragmentu verze.

## PhpStorm + Xdebug
Cíl: breakpoint v modulu se zastaví při načtení stránky. Stack-side je Xdebug hotový
(`xdebug.ini`: mode=debug, client_host=host.docker.internal, port 9003, trigger). V PhpStormu:

**1. Debug port** — Settings → PHP → Debug → Xdebug → **Debug port `9003`**, ✓ „Can accept external connections".

**2. Server (jeden per verze)** — Settings → PHP → Servers → „+":
- **Name:** `ps82.local` / `ps91.local` ← musí **přesně** sedět s `PHP_IDE_CONFIG` v `compose.<tag>.yml` (jinak se nespáruje mapping)
- **Host:** `ps82.localhost` / `ps91.localhost` · **Port:** `80` · Debugger: Xdebug
- ✓ **Use path mappings** (dvě):
  - `src/<tag>` → `/var/www/html`
  - `modules/prestashop/packetery` → `/var/www/html/modules/packetery`

**3.** V toolbaru zapni **„Start Listening for PHP Debug Connections"** (chytá všechny verze naráz).

**4. Breakpoint + trigger** — dej breakpoint do modulu. Máme `start_with_request=trigger`, takže
Xdebug se **musí vyvolat** (jinak se nic nestane — nejčastější chyba):
- browser extension **„Xdebug helper"** → Debug (IDE key PHPSTORM), nebo
- přidej do URL **`?XDEBUG_TRIGGER=1`** (např. `https://ps82.localhost/?XDEBUG_TRIGGER=1`)

Načti stránku → PhpStorm skočí na breakpoint. (CLI: `make xdebug PS=… ARGS="…"` posílá trigger sám.)

### Indexace / výkon (důležité)
PrestaShop v dev módu pořád přegenerovává `var/cache` (tisíce souborů) — když je `src/<tag>`
na bind mountu, PhpStorm to vidí a **neustále reindexuje** (pomalé IDE i načítání stránek).

➜ V PhpStormu označ **`src/<tag>/var`** každé verze jako **Excluded**
(pravý klik na složku → *Mark Directory as → Excluded*).

`src/<tag>` (PS core) **nech indexovaný** — autocomplete a navigace do PS API
(`Cart`, `Order`, `Module`, `Db`…) je pro vývoj modulu důležitá. Excluduj jen `var`.

## E2E testy (Playwright)
Proklikávají reálný admin flow modulu Packeta a ověří výsledek v UI i v DB.
Běží na hostu proti běžícímu stacku.

```bash
make e2e-install                          # jednorázově: Node 22 (nvm), deps, prohlížeč
make e2e                                  # všechny testy proti primární verzi
make e2e PS=ps91                          # proti jiné verzi
make e2e ARGS="packet-submit-flow --headed"   # konkrétní test, viditelný prohlížeč
make e2e-report                           # HTML report z posledního běhu
```

> ⚠️ **Volá PRODUKČNÍ Packeta API** — každý běh vytvoří a zruší reálnou zásilku.
> Testy běží sériově a po sobě uklízejí.

Detail (fixture, teardown, struktura, známá omezení): [`e2e/prestashop/README.md`](e2e/prestashop/README.md).

## Architektura (proč takhle)
Image = jen PHP runtime (`images/php<xy>/Dockerfile`), PrestaShop core se **nepeče** —
instaluje se přes CLI proti `src/<tag>` (přidání verze na stejném PHP = bez `docker build`).
PHP runtime je per-verze: `php74` (ps178), `php81` (výchozí ze šablony, ps82), `php85` (ps91).
Jinou verzi si tag vybere přepsáním `build` ve svém `compose.<tag>.yml`.
