# Per-PHP runtime image pro PHP 8.5 (PS 9.x — doporučená verze dle system requirements).
# Stejný princip jako php81: PrestaShop core se ZÁMĚRNĚ NEpeče do image — instaluje se přes
# CLI proti pre-populovanému src/<tag> (R4-a). Používá ps91 (PS 9.1) pro dev + unit testy
# (PHPUnit 12 vyžaduje PHP 8.3+).
ARG PHP_BASE_TAG=8.5-apache
FROM prestashop/base:${PHP_BASE_TAG}
LABEL maintainer="Packeta dev"

# Xdebug 3.5 — první řada s podporou PHP 8.5 (3.4.x jede max 8.4). Segfault 3.5.x v PS adminu
# byl specificky na PHP 8.1; na 8.5 neplatí.
ARG XDEBUG_VERSION=3.5.0

RUN pecl install xdebug-${XDEBUG_VERSION}
# Aktivace + konfigurace Xdebugu řeší mountnutý ./xdebug.ini (zend_extension + nastavení).

RUN curl -sS https://getcomposer.org/installer | php -- --install-dir=/usr/local/bin --filename=composer

# Úklid build závislostí kvůli velikosti image.
RUN apt-get purge -y --auto-remove autoconf gcc make && \
    rm -rf /var/lib/apt/lists/*

# Entrypoint (CMD ["/tmp/docker_run.sh"]) se dědí z prestashop/base — provede
# CLI install proti /var/www/html, když chybí parameters.php (idempotence built-in).
