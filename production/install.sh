#!/bin/bash
# Called locally on the host by the operator. No staging files are executed by SSH.
set -euo pipefail
umask 077
app=/home/recytech/apps/shopsite
base=/usr/local/lib/recytech-catalogue
home=/var/lib/rtcatalogue
rule=/etc/sudoers.d/recytech-catalogue
[[ "$(id -u)" = 0 && -f "$app/views/home.ejs" ]]
[[ "$(wc -l < catalogue.pub)" -eq 1 ]]
grep -Eq '^ssh-ed25519 [A-Za-z0-9+/=]+ recytech-catalogue-actions$' catalogue.pub
ssh-keygen -lf catalogue.pub
if getent passwd rtcatalogue >/dev/null; then
  [[ "$(getent passwd rtcatalogue | cut -d: -f6)" == "$home" && -f "$base/receive.py" ]]
else
  test ! -e "$home"
  /usr/sbin/useradd --system --no-create-home --home-dir "$home" --shell /bin/sh rtcatalogue
fi
install -d -m 755 "$base" "$home" "$home/.ssh"
install -m 755 receive.py "$base/receive.py"
install -m 644 promote.sh home.ejs "$base/"
cat > permissions <<'RULES'
rtcatalogue ALL=(recytech) NOPASSWD: /usr/local/lib/recytech-catalogue/receive.py ""
recytech ALL=(root) NOPASSWD: /usr/bin/systemctl restart shopsite
RULES
/usr/sbin/visudo -cf permissions
install -m 440 permissions "$rule"
sudo -u recytech sudo -n -l /usr/bin/systemctl restart shopsite >/dev/null
sudo -u rtcatalogue sudo -n -u recytech -l "$base/receive.py" >/dev/null
printf 'restrict,command="/usr/bin/sudo -n -u recytech -- %s/receive.py" %s\n' "$base" "$(cat catalogue.pub)" > authorized_keys
install -m 644 authorized_keys "$home/.ssh/authorized_keys"
echo 'Catalogue receiver installed.'
