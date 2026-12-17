# Changelog — PrestaShop multi-verze dev stack

Změny **dev stacku** (ps8-docker), novější nahoře. Stack se neverzuje, záznamy jsou
chronologické. Modul Packeta má vlastní `CHANGE_LOG.txt` ve svém repu — sem nepatří.

## 2026-12-17
- **ps92 = PS 9.2.1 jako multistore** — obchody `ps92` (CZ, CZK) a `ps92 SK` (`/sk/`, SK, EUR). Druhý obchod
  zakládá `make configure` z profilu (nový krok `shops`).
- `make configure` nainstaluje modul, když chybí, a běží v kontextu všech obchodů. Oprava: na čerstvé instalaci
  dostával dopravce „výdejní místa“ právě smazané zóny (cache `Zone::getZones`), takže nebyl nikde dostupný.
- `make up` dokončí instalaci PS 9.2 (padá na `assets:install admin-dev` → admin bez `bundles/`, zůstane
  `install/`), název obchodu zapisuje jen do globální hodnoty.

## 2026-12-16
- **Dočasné instance** — `make instance-up FROM=… NAME=… MODULE=…` naklonuje verzi pod vlastním tagem
  s modulem z worktree, `make instance-down` ji smaže, `make instance-list` je vypíše. Nejvýš 2 najednou;
  `make down-all` je nechá běžet (i s `dev_db`).
  Pro agenty, aby nesahali na hlavní verze. E2E má přihlášení i výstupy per verze (`.auth/admin-<PS>.json`,
  `test-results/<PS>`, `playwright-report/<PS>`), aby si souběžné běhy nepřekážely.
- **HTTPS** — PS verze běží na `https://<tag>.localhost`, http přesměruje PrestaShop. TLS ukončuje
  sdílený Traefik (nový entrypoint `:443`) certifikátem z `mkcert`; vystaví ho nové `make certs`
  do `~/.dev-certs/` (`bin/setup` ho udělá sám). `make up` zapíná SSL v konfiguraci PS i na existujících
  instalacích. Adminer, Mailpit a `wp-docker` zůstávají na http.

## 2026-08-04 (2)
- **Sdílené dev služby** — Traefik, Adminer a Mailpit vyndané z infra do `compose-shared.yml`
  (projekt `devshared`, síť `dev_shared`), takže stack může běžet **současně s `wp-docker`**:
  port 80 má jediného vlastníka a Adminer i Mailpit obsluhují oba projekty.
- Adminer a Mailpit jsou nově na **`adminer.localhost`** / **`mailpit.localhost`** (přes Traefik) —
  žádné host porty `8081` / `8025`. V Admineru se projekt vybírá polem *server* (`dev_db` / `wp_db`).
  Mailpit ukládá data do pojmenovaného volume `mailpit_data` (dosavadní `./mailpit` už se nepoužívá).
- Per-stack zůstává jen MariaDB (`dev_db` na `3308`, jen pro PhpStorm); visí i v `dev_shared`,
  aby na ni dosáhl sdílený Adminer.
- Nové `make shared` / `make shared-down`; `make down-all` sdílené služby shodí, jen když
  v `dev_shared` nezbyl kontejner jiného stacku.

## 2026-08-04
- **`make status`** ukazuje u každé verze i SOAP/WSDL cíl modulu (STAGE / PROD).
- E2E: vratky čtou tabulku `ps_packetery_return` (modul v3.6+), přidán smoke test admin
  stránek migrovaných na Symfony a guard na dvojitý confirm dialog na PS 9.

## 2026-07-09
- **ps91 (PS 9.1) běží na PHP 8.5** — nový per-verze image `images/php85` (Xdebug 3.5.0).
  PS 9.1 tuhle verzi doporučuje a unit testy modulu (PHPUnit 12) vyžadují PHP 8.3+.

## 2026-06-30
- **`make ps-upgrade`** — in-place upgrade PS na nejnovější verzi v rámci majoru (přes
  autoupgrade modul). Data zůstávají, major se nenabízí, automatická záloha + rollback.
- **Přepínatelný dev režim** — `make dev-on` / `dev-off` / `dev-status` (i admin UI).
  `PS_DEV_MODE=0` v `.env`; čerstvá instalace dostane dev zapnutý automaticky.
- **Diagnostika autoupgrade** — `make au-new-version` / `au-requirements` / `au-modules` /
  `au-backups`.
- Autoupgrade modul je nově součástí instalace PS8/9 (doplňuje `bin/download`).
- Fix `make configure`: `tools/configure.php` volal `setPacketeryCarrier()` se 7 argumenty
  místo 8 (chybějící `is_cod`); nově se odvozuje z `disallows_cod` ve feedu. (#13)

## 2026-06-29
- Výchozí verze `make up` přepnuta na **ps91** (PS 9.1) přes `DEFAULT_PS`. (#12)

## 2026-06-23
- **`make translations`** — detekce chybějících / osiřelých i18n stringů modulu. (#11)

## 2026-06-22
- **`make api-stage` / `make api-prod`** — přepínání SOAP/WSDL cíle modulu (stage / prod). (#10)

## 2026-06-18
- Osobní vrstva (`.notes`, `CLAUDE.md`, skilly) přesunuta do `.private/` overlay; public repo
  ji gitignoruje. (#9)

## 2026-06-02
- **Multi-verze dev stack**: tag-per-verze (`compose.<tag>.yml`), sdílená infra (Traefik,
  MariaDB, Adminer, Mailpit), `make up/down/drop/status`, `make configure` / `carriers`
  (post-install nastavení). (#8)

## 2026-05-29
- PhpStorm + Xdebug setup. (#7)
