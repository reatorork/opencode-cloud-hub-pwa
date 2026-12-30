# OpenCode Cloud Hub — PWA control deck (public docs-only mirror)

This repository contains **only** the static PWA control deck for OpenCode Cloud Hub.
It intentionally has **no secrets, no environment backup, no backend code**.

- Live PWA: https://reatorork.github.io/opencode-cloud-hub-pwa/
- Private source repository (environment backup, Codespace backend, devcontainer): https://github.com/reatorork/opencode-cloud-hub

## Why a separate public repository?

The main repository `opencode-cloud-hub` is private and holds credentials. GitHub Pages on private
repositories requires GitHub Pro/Team/Enterprise; this account is on the free plan, so the static
`docs/` directory is mirrored here and published from GitHub Actions. The private repository keeps
the canonical copy of `docs/`.

## What the PWA does

- Starts/stops your `opencode-cloud-hub` Codespace via the GitHub REST API (token stays in your
  browser `localStorage`, never sent anywhere except `api.github.com`).
- Shows real Codespace state and a 240-minute session countdown from `last_used_at`.
- Sends manual/automatic 15-minute pings to the helper on port 8080.
- Requests a fresh `opencode pair --remote` link and copies it in one tap.
- Installable as a PWA on Android; the same static files are ready to wrap as an arm64 APK/TWA.

Never commit real tokens, backups, or credentials to this repository.
