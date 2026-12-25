---
name: sync-upstream
description: Sync upstream release tags from mengxi-ream/read-frog into the personal fork (adongchen/read-frog) with tiered conflict handling, semantic seam checks, strict serial validation, and safe rollback. Used by TRAE 宝 persistent cloud workspace when GitHub Actions sync-upstream opens an issue, or for manual upstream syncs.
---

# Upstream Release Sync (`mengxi-ream/read-frog` -> `adongchen/read-frog`)

This skill defines the exact procedure for syncing `main` (pure upstream mirror) and `custom` (personal customization branch) with upstream **stable Release Tags**.

## Division of Labor

- **GitHub Actions (`.github/workflows/sync-upstream.yml`)**: Runs daily at 03:00 Asia/Shanghai (and on demand). Checks for new stable upstream `v*` tags, fast-forwards `main`, runs a trial merge into `custom`, and automatically commits & pushes `custom` when there are **0 conflicts and all checks pass**. If conflicts or validation failures occur, it aborts cleanly, opens/updates an `upstream-sync` Issue, and pushes an exactly-once signal branch `sync-conflict-<tag>`.
- **TRAE 宝 Read-Only Cron Watcher (03:30 Asia/Shanghai)**: Runs `git ls-remote --heads https://github.com/adongchen/read-frog.git 'sync-conflict-*'` with zero credentials. Exits silently if empty; notifies the coordinator to launch a session in the persistent workspace when a `sync-conflict-<tag>` branch exists.
- **Persistent Cloud Agent (TRAE 宝 `/home/trae/repos/read-frog`) or Local Agent**: Resolves the signaled tag following the Three-Tier policy below, and deletes `sync-conflict-<tag>` once handled (either PR opened or severe-conflict plan sent) so the watcher never loops.
- **GitHub Actions (`.github/workflows/build-custom-release.yml`)**: Automatically builds and publishes `custom-latest` Chrome extension zip on every push to `custom`.

## Hard Constraints

1. **Track stable Release Tags only (`v*`)** — never chase unreleased commits on `upstream/main`.
2. **Never use unauthenticated `api.github.com`** — shared cloud egress IPs frequently hit the 60/hr anonymous 403 limit. Discover tags via `git ls-remote --tags --refs upstream 'v*'`.
3. **Never use shallow clones (`--depth=1`)** — always work in a full clone (e.g., `/home/trae/repos/read-frog`) so `git merge` has complete history and `node_modules` stays warm.
4. **Strict serial validation & explicit timeouts**:
   - `pnpm type-check` (`oxlint --type-aware`) peaks around **4.2 GB RAM**; never run it concurrently with `pnpm test` or other heavy builds on 10 GB no-swap cloud VMs.
   - Run `SKIP_FREE_API=true pnpm test -- --maxWorkers=4` (bounding workers avoids the 5s timeout flake in `search-items-coverage.test.tsx` under full parallelism) and set command timeout to **>= 600 seconds (10 minutes)**.
   - After `pnpm type-check` and `SKIP_FREE_API=true pnpm test -- --maxWorkers=4` have **both explicitly passed**, use `HUSKY=0 git push ...` so Husky's pre-push hook does not redundantly re-run the test suite.
   - Ignore pnpm 12's non-blocking `Packages awaiting approval (... skills)` notice; it does not affect build outputs.
5. **Never pollute `custom` with broken or unapproved merges** — always work on an isolated branch `sync/<tag>`.
6. **Never claim upstream schema versions or override upstream defaults** — this is a **single-user personal fork**. Never bump `CONFIG_SCHEMA_VERSION`, add `src/utils/config/migration-scripts/v*-to-v*.ts`, or alter `src/utils/config-sync/setting-defaults.ts` (upstream skills like `migration-scripts` apply to upstream development, not fork customizations; use isolated storage keys per `docs/adr/0001-decoupled-storage-for-fork-customizations.md`).
7. **Keep sync PRs scoped to syncing** — if an upstream release introduces a native switch/feature that supersedes a fork customization, finish the sync cleanly first and propose retiring the duplicate fork code in the PR summary/message rather than bundling invasive default/schema changes. When retiring fork code, prefer deleting fork files without modifying upstream defaults.
8. **File cleanliness** — remove any temporary scratch files before committing or finishing.

---

## Step 1: Refresh Persistent Clone & Verify Target Tag

1. Ensure working tree is clean (`git status --porcelain`). If dirty, **stop immediately** and report without switching branches.
2. Refresh both remotes and align local `custom` with `origin/custom` (do not rely on stale local refs):
   ```bash
   git fetch origin main custom --prune
   git checkout -B custom origin/custom
   ```
3. Determine target tag (either specified by user / `upstream-sync` Issue, or latest stable semver tag):
   ```bash
   LATEST_TAG=$(git ls-remote --tags --refs upstream 'v*' \
     | awk '{print $2}' \
     | sed 's#refs/tags/##' \
     | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' \
     | sort -V \
     | tail -n 1)
   git fetch upstream "refs/tags/${LATEST_TAG}:refs/tags/${LATEST_TAG}"
   ```
4. Check whether `${LATEST_TAG}` is already an ancestor of `origin/custom`:
   ```bash
   git merge-base --is-ancestor "${LATEST_TAG}^{commit}" origin/custom
   ```
   - If exit code is 0: report already synced and exit.

---

## Step 2: Ensure `main` Mirror Is Up to Date

Only advance `main` when `origin/main` is a strict ancestor of `${LATEST_TAG}^{commit}`:

```bash
if git merge-base --is-ancestor origin/main "${LATEST_TAG}^{commit}" \
  && [ "$(git rev-parse origin/main)" != "$(git rev-parse "${LATEST_TAG}^{commit}")" ]; then
  git checkout -B main origin/main
  git merge --ff-only "${LATEST_TAG}^{commit}"
  HUSKY=0 git push origin main
fi
```

---

## Step 3: Trial Merge on Isolated Branch

```bash
git checkout -B "sync/${LATEST_TAG}" origin/custom
git merge --no-commit --no-ff "${LATEST_TAG}^{commit}"
```

Inspect `git status --short` and conflicted hunks (`git diff --name-only --diff-filter=U`), then apply the **Three-Tier Policy**:

---

## Step 4: Three-Tier Conflict & Approval Policy

### Tier 1 — Clean Merge (0 Git Conflicts)

1. Sync dependencies and generated WXT types:
   ```bash
   pnpm install --frozen-lockfile || pnpm install
   WXT_SKIP_ENV_VALIDATION=true pnpm wxt prepare
   ```
2. Audit the **Custom Seams Checklist** below against `git diff --name-only origin/custom..HEAD`.
3. Run validation **strictly serially**:
   - `pnpm type-check`
   - `SKIP_FREE_API=true pnpm test -- --maxWorkers=4` (timeout `>= 600s`)
4. **If checks pass with 0 manual code fixes needed**:
   - Commit: `git commit -m "chore(upstream): merge upstream ${LATEST_TAG}"`
   - Fast-forward `custom` and push (triggers `build-custom-release.yml` automatically):
     ```bash
     git checkout -B custom origin/custom
     git merge --ff-only "sync/${LATEST_TAG}"
     HUSKY=0 git push origin custom
     git branch -D "sync/${LATEST_TAG}"
     HUSKY=0 git push origin --delete "sync-conflict-${LATEST_TAG}" 2>/dev/null || true
     ```
   - Report concise changelog highlights from `CHANGELOG.md`.
5. **If `type-check`, `test`, or seam audit reveals breakage**: classify into Tier 2 (minor) or Tier 3 (severe).

---

### Tier 2 — Minor / Mechanical Conflicts (Auto-Fix -> Open PR -> Wait for Approval)

Qualifies as **minor** ONLY when conflicts are mechanical and preserve existing personal behavior without design trade-offs (e.g., import order, adjacent registrations in `background/index.ts` / `message.ts`, additive props/type fields, straightforward helper renames, lockfile/locale auto-merges).

1. Resolve conflicts preserving **both** upstream improvements and all personal customizations (check the Custom Seams Checklist).
2. Run `pnpm install`, `WXT_SKIP_ENV_VALIDATION=true pnpm wxt prepare`, then **serially**:
   - `pnpm type-check`
   - `SKIP_FREE_API=true pnpm test -- --maxWorkers=4` (timeout `>= 600s`)
3. **Stop-loss rule**: maximum **2 fix rounds**. If `type-check` or `test` still fails after 2 rounds, escalate immediately to **Tier 3**.
4. **When all checks pass**:
   - Commit on `sync/${LATEST_TAG}`: `git commit -m "chore(upstream): merge upstream ${LATEST_TAG}"`
   - Push the sync branch ONLY (`HUSKY=0 git push -u origin "sync/${LATEST_TAG}"`) — **DO NOT push directly to `custom`**.
   - Open (or update) a Pull Request targeting **`custom`** (`base: custom`, `head: sync/${LATEST_TAG}`). Include `Closes #<issue>` in the PR body if an open `upstream-sync` Issue exists so merging auto-closes it. Note: if `gh` is not authenticated, read the PAT from `~/.git-credentials` for `GH_TOKEN` / REST API.
   - Consume the signal branch so the cron watcher does not re-trigger while awaiting user review:
     ```bash
     HUSKY=0 git push origin --delete "sync-conflict-${LATEST_TAG}" 2>/dev/null || true
     ```
   - Include in the PR body:
     - Upstream release highlights (`CHANGELOG.md` diff)
     - Resolved conflict files and brief explanation of each
     - Confirmation that `pnpm type-check` and `SKIP_FREE_API=true pnpm test` (including custom seam guard tests) passed
   - **Send a message to the user with the PR link and summary, and wait for user approval before merging.**

---

### Tier 3 — Severe Conflicts / Escalation (Stop -> Propose Plan -> Ask User First)

Trigger Tier 3 immediately if **any** of the following apply:
- Upstream refactored, replaced, or deleted a core module/component that a personal customization mounts onto, requiring design trade-offs or changing personal feature UX;
- More than 10 conflicted source files (excluding lockfiles, `CHANGELOG.md`, and `src/locales/*.yml`);
- Validation still fails after **2 fix rounds** in Tier 2;
- Pushing fails due to branch protection, missing `workflow` scope on PAT, or non-fast-forward `main`.

**Required action:**
1. Inspect the conflicting hunks and upstream diff enough to diagnose the root cause and formulate a concrete resolution plan.
2. Cleanly abort and leave the repository spotless (never push broken code to `custom`):
   ```bash
   git merge --abort || true
   git checkout custom
   git branch -D "sync/${LATEST_TAG}" || true
   HUSKY=0 git push origin --delete "sync-conflict-${LATEST_TAG}" 2>/dev/null || true
   ```
3. **Message the user before editing code**, including:
   - Target upstream tag (`${LATEST_TAG}`)
   - Conflicting files / failing checks and why it is severe
   - Your proposed fix plan (with trade-offs/options) asking for explicit approval to proceed.

---

## Custom Seams Checklist (Must Never Silently Regress)

Every personal customization below MUST survive upstream merges intact. Dedicated guard tests run as part of `pnpm test`:

| Custom Feature | Upstream Mount Points | Invariant & Guard Test |
| :--- | :--- | :--- |
| **Personal Notion Notes** | `src/types/config/connected-apps.ts` (`SAVE_DESTINATIONS`), `src/components/custom-action/custom-action-panel.tsx`, `src/components/custom-action/save-note-button.tsx`, `src/components/custom-action/use-save-note.ts`, `src/components/custom-action/use-save-to-notion.ts`, `src/components/custom-action/use-notion-connection.ts`, `src/utils/notion/save-destination.ts`, `src/entrypoints/options/pages/custom-actions/action-config-form/save-to-tab.tsx`, `src/entrypoints/background/notion-notes.ts`, `src/entrypoints/background/index.ts`, `src/utils/message.ts` | Notion is a native save destination alongside Notebase/Anki/Maimemo, not a separate footer button: `CustomActionPanel.Footer` renders upstream's `EditNoteButton` + `SaveNoteButton` (`save-to-notion-button.tsx`, `custom-action-panel-notion.test.tsx`, and any Notion block in `notebase-connection-field.tsx` stay retired; upstream's `custom-action-panel-note-edit.test.tsx` is restored). `SaveToTab` mounts `NotionDestinationCard` (`NotionSettings`) rather than `notebase-connection-field.tsx`. `useSaveNote.save` routes both explicit `destination: "notion"` and an action's `saveDestination: "notion"` (even when `destination` is omitted) to `useSaveToNotion`, never silently falling back to Notebase. Partial Notion batch saves return `"failed"` (the caller's card/editor is not locked as saved), state saved/unsaved counts, and retry only the unsaved notes from the toast. Notion connection state is shared per Jotai store in `use-notion-connection.ts`, so the options default-destination radio becomes selectable immediately after connecting. Guarded by `use-save-note.test.tsx`, `use-save-to-notion.test.tsx`, `save-note-button-notion.test.tsx`, `src/utils/notion/__tests__/save-destination.test.ts`, `save-to-tab-notion.test.tsx`, `note-suggestion-card.test.tsx`, and the restored `custom-action-panel-note-edit.test.tsx`. |
| **Mouse Side-Button Hover Translation** | `src/entrypoints/content-runtime/host/translation-control/node-translation-trigger.ts` | Side buttons (`mouseBack`/`mouseForward`) trigger hover translation, suppress `auxclick` navigation, and obey Simple Mode (`isFeatureOn(config, "pageTranslation.hover")`). Guarded by `node-translation-mouse-side-button-guard.test.ts`. |
| **Double-Click Selection Trigger** | `src/entrypoints/content-runtime/selection/selection-toolbar/custom-action-button/provider.tsx`, `src/entrypoints/options/pages/shortcuts/action-shortcuts.tsx`, `shortcut-config-item.tsx` | Uses `getSelectionToolbarItems(config)` so Simple Mode disables double-click actions when `customActions` or `selectionToolbar` is off. Guarded by `double-click-simple-mode.test.tsx`. |
| **Provider Cycling Shortcuts** | `src/entrypoints/background/index.ts`, `src/utils/message.ts`, `src/utils/providers/provider-cycle.ts`, `wxt.config.ts` | Uses current hosted-AI availability helpers (e.g., `isPlanWalledTier`) and keeps `PROVIDER_CYCLE_COMMANDS` registered. Guarded by `provider-cycle.test.ts`. |
| **Gladia AI Subtitles** | `src/utils/subtitles/ai/request-ai-subtitles.ts`, `src/entrypoints/options/pages/video-subtitles/index.tsx` | Delegates to `requestGladiaSubtitles` when configured; `VideoSubtitlesPage` renders `GladiaConfigSection`. Guarded by `request-ai-subtitles.test.ts` and `video-subtitles-gladia-page.test.tsx`. |
| **Custom Subtitle Pipeline** | `src/utils/subtitles/processor/optimizer.ts`, `pipeline-optimizer.ts`, `scrolling-asr-parser.ts`, `types.ts`, `src/entrypoints/subtitles.content/ui/subtitles-container.tsx` | Keeps `words` timestamps, `getWordSeparator(language)` spacing (including Korean), and forwards `StateMessage` props (`requestId`) to the container's state message. Static subtitle positioning uses upstream's native `videoSubtitles.style.keepStillWhenControlsAppear` switch (without overriding upstream defaults or `CONFIG_SCHEMA_VERSION`); the fork's `StaticSubtitleOverlayProvider` is gone. Guarded by `subtitles-container-request-id.test.tsx` and `youtube-parsers.test.ts`. |
| **Fork Rules** | `AGENTS.md` | Keep upstream `## Comments` / `## Site Rules Notes` alongside personal Fork Architecture & Sync Protocol sections. |
