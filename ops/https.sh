#!/bin/sh
# Switches on HTTPS, with a free certificate that renews itself. Run it once on the server:
#   sh ops/https.sh example.com
# The domain and its www must already point at this server, and ports 80 and 443 must be open.
# It is safe to run again.
set -eu
umask 077
cd "$(dirname "$0")/.."

domain=${1:-}
case "$domain" in
  ""|www.*|*[!a-z0-9.-]*) echo "Give the domain in small letters, without https:// or www. For example: sh ops/https.sh example.com"; exit 1 ;;
esac
[ -f .env ] || { echo "There is no .env file here."; exit 1; }

both() { docker compose -f docker-compose.yml -f docker-compose.https.yml "$@"; }
have_certificate() {
  both run --rm --no-deps --entrypoint test certbot -f /etc/letsencrypt/live/dodogwu/fullchain.pem
}
setting() {   # replaces the line in .env, or adds it
  grep -v "^$1=" .env > .env.new || true
  echo "$1=$2" >> .env.new
  cat .env.new > .env && rm .env.new   # keeps the file's own permissions
}

echo "1 of 3: starting the app"
if have_certificate; then
  both up -d --build
else   # nginx can't start on HTTPS without one, so begin on plain HTTP
  docker compose -f docker-compose.yml up -d --build
fi

echo "2 of 3: getting the certificate for $domain and www.$domain"
both run --rm --no-deps --entrypoint certbot certbot certonly --webroot -w /var/www/acme \
  --cert-name dodogwu -d "$domain" -d "www.$domain" \
  --non-interactive --agree-tos --register-unsafely-without-email --keep-until-expiring --renew-with-new-domains
have_certificate || { echo "The certificate was not saved where nginx looks for it. The site stays on plain HTTP."; exit 1; }

echo "3 of 3: switching to HTTPS"
setting COMPOSE_FILE docker-compose.yml:docker-compose.https.yml
setting APP_URL "https://$domain"
setting CORS_ORIGINS "https://$domain"
docker compose up -d --build

if curl -fsS --retry 20 --retry-delay 3 --retry-all-errors "https://$domain/api/health"; then
  echo; echo "Done. Open https://$domain"
else
  echo "HTTPS is on, but the app did not answer. Look at: docker compose logs --tail=50 nginx"; exit 1
fi
