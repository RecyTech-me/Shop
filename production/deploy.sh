#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ "$DEPLOY_HOST" =~ ^[A-Za-z0-9.-]+$ && "$DEPLOY_PORT" =~ ^[0-9]+$ ]]
[[ "$GITHUB_SHA" =~ ^[a-f0-9]{40}$ && "$GITHUB_REF" = refs/heads/main ]]
keys=$(mktemp -d)
trap 'rm -rf "$keys"' EXIT
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" | tr -d '\r' > "$keys/hosts"
printf '%s\n' "$DEPLOY_SSH_KEY" | tr -d '\r' > "$keys/key"
unset DEPLOY_SSH_KEY
node production/send.cjs "$RUNNER_TEMP/catalogue" "$GITHUB_SHA" |
  ssh -T -i "$keys/key" -p "$DEPLOY_PORT" -o BatchMode=yes -o IdentitiesOnly=yes \
    -o ConnectTimeout=15 -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$keys/hosts" \
    "rtcatalogue@$DEPLOY_HOST" publish-catalogue
