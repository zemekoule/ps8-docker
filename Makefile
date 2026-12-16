# Multi-verze PS dev stack. Tag verze = ps<major><minor> (ps82, ps91).
# `make up` nahodí primární (DEFAULT_PS z .env), `make up PS=ps91` jinou.
include .env
export

PS ?= $(DEFAULT_PS)

.PHONY: up certs instance-up instance-down instance-list build infra shared shared-down down down-all drop status logs shell shell-root mysql php xdebug check fix test test-coverage translations configure carriers api-stage api-prod dev-on dev-off dev-status au-new-version au-requirements au-modules au-backups ps-upgrade e2e e2e-install e2e-report

# Sdílené dev služby (Traefik na :80 a :443, Adminer, Mailpit) — vlastní projekt `devshared`,
# společný s wp-docker.
SHARED = docker compose -p devshared -f compose-shared.yml

up:         ; bin/up $(PS)
certs:      ; bin/certs                          # HTTPS cert (mkcert) pro všechny PS verze → ~/.dev-certs

# Dočasná instance pro agenta (klon verze FROM, modul z MODULE); nejvýš 2 najednou.
#   make instance-up FROM=ps91 NAME=foo MODULE=<kořen worktree modulového repa>   → tag ps91foo
#   make instance-down NAME=ps91foo
instance-up:   ; bin/instance up $(FROM) $(NAME) $(MODULE)
instance-down: ; bin/instance down $(NAME)
instance-list: ; bin/instance list

configure:  ; bin/configure $(PS) $(ARGS)        # post-install nastavení (fáze 2); ARGS="--dry-run" jen vypíše
carriers:   ; bin/carriers $(PS) $(if $(COUNTRY),--country=$(COUNTRY)) $(if $(REFRESH),--refresh)   # výpis dostupných Zásilkovna dopravců
build:      ; docker compose -p $(PS) -f compose.$(PS).yml build $(PS)   # rebuild image po editaci Dockerfile
infra:      ; $(SHARED) up -d && docker compose up -d mysql
shared:     ; $(SHARED) up -d                     # jen sdílené služby (nahodí je i make up / infra)
shared-down: ; $(SHARED) down                     # shodí Traefik/Adminer/Mailpit — i pro wp-docker!
down:       ; docker compose -p $(PS) -f compose.$(PS).yml down
drop:       ; bin/drop $(PS)
status:     ; bin/status
logs:       ; docker logs -f --tail=100 $(PS)
shell:      ; docker exec -it $(PS) su www-data -s /bin/bash
shell-root: ; docker exec -it $(PS) bash
mysql:      ; docker exec -it dev_db mariadb -u root -pasdf

# php CLI v dané verzi:           make php ARGS="bin/console …"
php:        ; docker exec -it $(PS) su --shell /bin/bash www-data --command "php $(ARGS)"
# php CLI s Xdebug session:       make xdebug ARGS="bin/console …"
xdebug:     ; docker exec -it $(PS) su --shell /bin/bash www-data --command "XDEBUG_SESSION=1 php $(ARGS)"
# QA modulu (composer skripty v dev toolingu):
check:      ; docker exec $(PS) bash -c "cd /var/www/packetery-dev/ && composer check:all"
fix:        ; docker exec $(PS) bash -c "cd /var/www/packetery-dev/ && composer fix:all"
# Unit testy modulu (PHPUnit) — dev tooling vyžaduje PHP 8.3+, takže jen ps91.
# test-coverage vygeneruje HTML report do modules/prestashop/coverage/index.html.
test:          ; docker exec -u www-data $(PS) bash -c "cd /var/www/packetery-dev/ && composer test"
test-coverage: ; docker exec -u www-data $(PS) bash -c "cd /var/www/packetery-dev/ && composer test:coverage"
# Nepřeložené (missing) / osiřelé (orphan) stringy modulu na aktuální větvi (živý working tree):
#   make translations            # proti DEFAULT_PS
#   make translations PS=ps91    # proti jiné verzi
translations: ; docker exec $(PS) php /var/www/dev-tools/extract-missing-translations.php /var/www/packetery-dev/packetery

# Lokální SOAP/WSDL cíl modulu (override _PACKETERY_SOAP_WSDL_URL_, PES-3249). Bez restartu kontejneru.
#   make api-stage              # DEFAULT_PS → stage (URL z .env PACKETERY_SOAP_STAGE_WSDL_URL)
#   make api-prod               # DEFAULT_PS → zpět na výchozí produkční URL
#   make api-stage PS=ps91      # vybraná verze
api-stage:  ; bin/api-target $(PS) stage
api-prod:   ; bin/api-target $(PS) prod

# PS dev režim (_PS_MODE_DEV_) — přepínatelný (přes tento make i admin UI; bez restartu).
#   make dev-on PS=ps82 / make dev-off PS=ps82 / make dev-status PS=ps82
dev-on:     ; bin/dev $(PS) on
dev-off:    ; bin/dev $(PS) off
dev-status: ; bin/dev $(PS) status

# Upgrade modul (autoupgrade) CLI — ad-hoc dotazy k upgradu PS (vyžaduje běžící kontejner;
# modul je v src/<tag>/modules/autoupgrade pro PS8/9). Admin dir = PS_FOLDER_ADMIN z .env.
#   make au-new-version                 # dostupné PS updaty pro DEFAULT_PS
#   make au-requirements PS=ps82 ARGS="--channel=local --zip=… --xml=…"
#   make au-modules PS=ps82
au-new-version:  ; docker exec -w /var/www/html/modules/autoupgrade $(PS) su www-data -s /bin/bash -c "php bin/console update:check-new-version $(PS_FOLDER_ADMIN) $(ARGS)"
au-requirements: ; docker exec -w /var/www/html/modules/autoupgrade $(PS) su www-data -s /bin/bash -c "php bin/console update:check-requirements $(PS_FOLDER_ADMIN) $(ARGS)"
au-modules:      ; docker exec -w /var/www/html/modules/autoupgrade $(PS) su www-data -s /bin/bash -c "php bin/console update:check-modules $(PS_FOLDER_ADMIN) $(ARGS)"
# Zálohy autoupgrade (rollback body z ps-upgrade): make au-backups PS=ps82
au-backups:      ; docker exec -w /var/www/html/modules/autoupgrade $(PS) su www-data -s /bin/bash -c "php bin/console backup:list $(PS_FOLDER_ADMIN) $(ARGS)"

# Upgrade PS na nejnovější verzi v rámci majoru (in-place, data zůstávají). Interaktivní:
# vypíše aktuální + nabízené verze (major nenabízí), po výběru zazálohuje a provede upgrade.
#   make ps-upgrade               # DEFAULT_PS
#   make ps-upgrade PS=ps82
ps-upgrade: ; bin/ps-upgrade $(PS)

# E2E testy (Playwright) modulu Packeta — běží na hostu pod Node z .nvmrc.
#   make e2e                      # všechny testy proti DEFAULT_PS
#   make e2e PS=ps91              # proti jiné verzi
#   make e2e ARGS="packet-submit-flow --headed"   # konkrétní test / přepínače
# Plán + známá omezení: e2e/prestashop/README.md
e2e:
	@cd e2e/prestashop && export NVM_DIR="$$HOME/.nvm" && . "$$NVM_DIR/nvm.sh" && nvm use >/dev/null && \
	  PS=$(PS) npx playwright test $(ARGS)

# Jednorázová příprava prostředí (Node deps + prohlížeč). Spusť po klonu / změně deps.
e2e-install:
	@cd e2e/prestashop && export NVM_DIR="$$HOME/.nvm" && . "$$NVM_DIR/nvm.sh" && nvm install >/dev/null && nvm use >/dev/null && \
	  npm install && npx playwright install chromium

# Otevře HTML report z posledního běhu v prohlížeči.
e2e-report:
	@cd e2e/prestashop && export NVM_DIR="$$HOME/.nvm" && . "$$NVM_DIR/nvm.sh" && nvm use >/dev/null && \
	  npx playwright show-report playwright-report/$(PS)

# Shodí všechny běžící verze (každá vlastní projekt) + infra; instance agentů nechá a s nimi i DB. Sdílené služby shodí taky, ale
# jen když v síti dev_shared nezbyl kontejner jiného stacku (jinak by odstřihly wp-docker).
down-all:
	@for f in compose.*.yml; do \
	  [ "$$f" = "compose.base-ps.yml" ] && continue; \
	  tag="$${f#compose.}"; tag="$${tag%.yml}"; \
	  [ -z "$$(docker ps -aq --filter label=com.docker.compose.project=$$tag)" ] && continue; \
	  docker compose -p "$$tag" -f "$$f" down; \
	done
	@running=""; for d in instances/*/; do \
	  [ -d "$$d" ] || continue; tag="$$(basename "$$d")"; \
	  [ -n "$$(docker ps -q --filter "name=^$$tag\$$")" ] && running="$$running $$tag"; \
	done; \
	if [ -n "$$running" ]; then \
	  echo "▸ DB běží dál — používají ji instance agentů:$$running (make instance-list)"; \
	else \
	  docker compose down; \
	fi
	@if [ -z "$$(docker ps --filter network=dev_shared \
	              --format '{{.Label "com.docker.compose.project"}}' | grep -v '^devshared$$')" ]; then \
	  $(SHARED) down; \
	else \
	  echo "▸ sdílené služby běží dál — visí v nich jiný stack"; \
	fi
