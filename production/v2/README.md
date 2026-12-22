# V2 Automated Deployment

The production server polls the public `main` branch every 90 seconds via `shop-v2-update.timer`.

## How It Works

1. `publish.py` (installed at `/usr/local/lib/recytech-v2`, owned by `root`, executed as `recytech`) checks `refs/heads/main`.
2. It only deploys a commit after the `push`-triggered `.github/workflows/ci.yml` workflow and its `verify` job have succeeded.
3. It checks out the commit into a clean release directory, runs `npm ci --prefix backend --omit=dev --ignore-scripts` and `front/build.cjs`, swaps the `server.js` launcher atomically, restarts `shopsite`, and verifies `/healthz`, `/`, `/admin`, and `/api/products`.
4. If verification fails, it marks the release `FAILED` and automatically rolls back to the previous launcher. The last 4 releases are retained.

## Operations

- View logs: `journalctl -u shop-v2-update.service`
- Pause auto-updates: `systemctl disable --now shop-v2-update.timer`
- Database schema changes must remain backward-compatible with the previous release so rollbacks stay safe.
