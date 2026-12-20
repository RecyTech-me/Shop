#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ "$DEPLOY_HOST" =~ ^[A-Za-z0-9.-]+$ && "$DEPLOY_USER" =~ ^[a-z_][a-z0-9_-]*$ && "$DEPLOY_PORT" =~ ^[0-9]+$ ]]
[[ "$GITHUB_SHA" =~ ^[a-f0-9]{40}$ && "$GITHUB_REF" = refs/heads/main ]]
keys=$(mktemp -d)
trap 'rm -rf "$keys"' EXIT
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" | tr -d '\r' > "$keys/hosts"
printf '%s\n' "$DEPLOY_SSH_KEY" | tr -d '\r' > "$keys/key"
unset DEPLOY_SSH_KEY
# Send only the versioned static assets, template and promotion script.
cp production/promote.sh "$RUNNER_TEMP/catalogue/"
tar -C "$RUNNER_TEMP/catalogue" -cf - home.ejs promote.sh "catalogue-$GITHUB_SHA" |
  ssh -i "$keys/key" -p "$DEPLOY_PORT" -o BatchMode=yes -o IdentitiesOnly=yes \
    -o ConnectTimeout=15 -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$keys/hosts" \
    "$DEPLOY_USER@$DEPLOY_HOST" 'set -eu; umask 077; tmp=$(mktemp -d); trap '\''rm -rf "$tmp"'\'' EXIT; cd "$tmp"; tar -xf -; bash promote.sh '"$GITHUB_SHA"
