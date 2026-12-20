#!/usr/bin/env bash
# Executed over SSH from a private temporary directory. No database or application upload.
set -euo pipefail
umask 077
revision=$1
[[ $revision =~ ^[0-9a-f]{40}$ ]]
live=/home/recytech/apps/shopsite
url=https://shop.recytech.me
page=$live/views/home.ejs
assets=catalogue-$revision
backup=$live.catalogue-backups
mkdir -p "$backup"
exec 9>"$backup/lock"
flock -n 9
test -w "$live/views" && test -w "$live/public" || exit 1
test -f "$page" && test ! -L "$page" || exit 1
test -f "$assets/shop.js" && test -s "$assets/shop.css" || exit 1
systemctl is-active --quiet shopsite
sudo -n -l /usr/bin/systemctl restart shopsite >/dev/null
curl -fsS --max-time 10 "$url/healthz" >/dev/null
current=$(sha256sum "$page" | cut -d' ' -f1)
if [[ "$current" != 0552d4e0f90c6a43154cfa47318b5e72dc09cd5799a4b4e8c34d5e038828d5aa ]]; then
  cmp "$page" "$backup/$current.ejs" || { echo "Unexpected live template. Stopping."; exit 1; }
fi
verify() {
  curl -fsS --max-time 8 "$url/healthz" >/dev/null &&
  curl -fsS --max-time 10 "$url/?release=$revision" -o check.html &&
  grep -Fq "data-catalogue-v2=\"$revision\"" check.html &&
  grep -Fq 'href="/cart"' check.html &&
  curl -fsS --max-time 10 "$url/static/$assets/shop.css" -o check.css &&
  cmp "$assets/shop.css" check.css &&
  curl -fsS --max-time 10 "$url/static/$assets/shop.js" -o check.js &&
  cmp "$assets/shop.js" check.js
}
if cmp -s home.ejs "$page"; then
  verify
  echo 'Catalogue already live'
  exit 0
fi
# Retain known-good templates outside the public directory for rollback.
install -m 600 "$page" "$backup/$current.ejs"
next=$(sha256sum home.ejs | cut -d' ' -f1)
install -m 600 home.ejs "$backup/$next.ejs"
if [[ -e "$live/public/$assets" ]]; then
  diff -qr "$assets" "$live/public/$assets"
else
  cp -R "$assets" "$live/public/"
  chmod -R u=rwX,go=rX "$live/public/$assets"
fi
replace() {
  local tmp
  tmp=$(mktemp "$live/views/.catalogue.XXXXXXXX")
  install -m 644 "$1" "$tmp"
  mv -f "$tmp" "$page"
}
rollback() {
  trap - EXIT HUP TERM
  echo 'Restoring previous catalogue'
  replace "$backup/$current.ejs"
  sudo -n /usr/bin/systemctl restart shopsite
  curl -fsS --retry 5 --retry-all-errors --max-time 8 "$url/healthz" >/dev/null
  exit 1
}
trap rollback EXIT HUP TERM
replace home.ejs
sudo -n /usr/bin/systemctl restart shopsite
for attempt in {1..8}; do
  sleep 2
  if verify; then
    trap - EXIT HUP TERM
    echo "Catalogue verified. Previous template: $current"
    exit 0
  fi
done
exit 1
