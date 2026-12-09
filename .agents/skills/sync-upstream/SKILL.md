---
name: sync-upstream
description: Sync upstream release tags from mengxi-ream/read-frog into the personal fork (adongchen/read-frog) with tiered conflict handling, semantic seam checks, strict serial validation, and safe rollback. Use for scheduled cloud syncs (e.g., TRAE 宝) or manual upstream syncs.
---

# Upstream Release Sync (`mengxi-ream/read-frog` -> `adongchen/read-frog`)

This skill defines the exact unattended/assisted procedure for keeping `main` (pure upstream mirror) and `custom` (personal customization branch) synced with upstream **stable Release Tags**.

## Hard Constraints (Cloud & Local)

1. **Track stable Release Tags only (`v*`)** — never chase unreleased commits on `upstream/main`.
2. **Never use unauthenticated `api.github.com`** — shared cloud egress IPs frequently hit the 60/hr anonymous 403 limit. Discover tags strictly via `git ls-remote --tags --refs upstream 'v*'`.
3. **Never use shallow clones (`--depth=1`)** — `git merge` requires shared commit history. Maintain a persistent full clone (e.g., `~/repos/read-frog`) so subsequent runs only `git fetch` and reuse `node_modules`.
4. **Strict serial validation & explicit timeouts**:
   - `pnpm type-check` (`oxlint --type-aware`) peaks around **4.2 GB RAM**; never run it concurrently with `pnpm test` or other heavy builds on 10 GB no-swap runners.
   - `SKIP_FREE_API=true pnpm test` takes ~5 minutes (~300s) on 5-vCPU cloud runners — always pass an explicit command timeout of **>= 600 seconds (10 minutes)**.
   - Ignore pnpm 12's non-blocking `Packages awaiting approval (... skills)` notice; it does not affect build outputs.
5. **Never pollute `custom` with broken or unapproved merges** — always perform merges on an isolated branch `sync/<tag>`.
6. **File cleanliness** — remove any temporary scratch files before committing or finishing.

---

## Step 1: Pre-flight & New Release Tag Check

1. Ensure working tree is clean (`git status --porcelain`). If dirty, **stop immediately** and report without switching branches.
2. Ensure both remotes exist:
   - `origin`: `https://github.com/adongchen/read-frog.git`
   - `upstream`: `https://github.com/mengxi-ream/read-frog.git`
3. Find the latest stable semver release tag from upstream (excluding prereleases containing `-`):
   ```bash
   LATEST_TAG=$(git ls-remote --tags --refs upstream 'v*' \
     | awk '{print $2}' \
     | sed 's#refs/tags/##' \
     | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' \
     | sort -V \
     | tail -n 1)
   ```
4. Fetch `origin` (`main`, `custom`) and the target tag from `upstream`:
   ```bash
   git fetch origin main custom
   git fetch upstream "refs/tags/${LATEST_TAG}:refs/tags/${LATEST_TAG}"
   ```
5. Check whether `$LATEST_TAG` is already merged into `origin/custom`:
   ```bash
   git merge-base --is-ancestor "${LATEST_TAG}^{commit}" origin/custom
   ```
   - **If exit code is 0 (already synced)**: exit immediately with a one-line status ("Already synced with `${LATEST_TAG}`, no action taken"). Do not touch any branch.

---

## Step 2: Sync `main` Mirror (Pure Upstream Only)

Only advance `main` when `origin/main` is a strict ancestor of `${LATEST_TAG}^{commit}` (if `main` already includes commits past the tag, leave `main` as-is):

```bash
if git merge-base --is-ancestor origin/main "${LATEST_TAG}^{commit}" \
  && [ "$(git rev-parse origin/main)" != "$(git rev-parse "${LATEST_TAG}^{commit}")" ]; then
  git checkout -B main origin/main
  git merge --ff-only "${LATEST_TAG}^{commit}"
  git push origin main
fi
```

---

## Step 3: Trial Merge on Isolated Branch

```bash
git checkout -B "sync/${LATEST_TAG}" origin/custom
git merge --no-commit --no-ff "${LATEST_TAG}^{commit}"
```

Inspect `git status --short` and classify the run into one of **Three Tiers**:

---

## Step 4: Three-Tier Conflict & Approval Policy

### Tier 1 — Clean Merge (0 Git Conflicts)

1. Sync dependencies and generated WXT types:
   ```bash
   pnpm install --frozen-lockfile || pnpm install
   WXT_SKIP_ENV_VALIDATION=true pnpm wxt prepare
   ```
2. Audit the **Custom Seams Checklist** below against `git diff --name-only origin/custom..HEAD` for semantic breakage (e.g., Simple Mode gating, renamed helpers, spacing/language utilities).
3. Run validation **strictly serially**:
   - `pnpm type-check`
   - `SKIP_FREE_API=true pnpm test` (timeout `>= 600s`)
4. **If checks pass with 0 manual code fixes needed**:
   - Commit the merge: `git commit -m "chore(upstream): merge upstream ${LATEST_TAG}"`
   - Fast-forward `custom` and push (pushing `custom` automatically triggers GitHub Actions `build-custom-release.yml` to build and publish `custom-latest`):
     ```bash
     git checkout -B custom origin/custom
     git merge --ff-only "sync/${LATEST_TAG}"
     git push origin custom
     git branch -D "sync/${LATEST_TAG}"
     ```
   - Report concise changelog highlights from `CHANGELOG.md`.
5. **If `type-check`, `test`, or seam audit reveals breakage**: classify the required fix into Tier 2 (minor) or Tier 3 (severe) below.

---

### Tier 2 — Minor / Mechanical Conflicts (Auto-Fix -> Open PR -> Wait for Approval)

Qualifies as **minor** ONLY when conflicts are mechanical and preserve existing personal behavior without design trade-offs (e.g., import order, adjacent registrations in `background/index.ts` / `message.ts`, additive type fields, straightforward helper renames, lockfile/locale auto-merges).

1. Resolve conflicts carefully, keeping **both** upstream improvements and all personal customizations (see Custom Seams Checklist).
2. Run `pnpm install`, `WXT_SKIP_ENV_VALIDATION=true pnpm wxt prepare`, then serially:
   - `pnpm type-check`
   - `SKIP_FREE_API=true pnpm test` (timeout `>= 600s`)
3. **Stop-loss rule**: maximum **2 fix rounds**. If `type-check` or `test` still fails after 2 rounds, escalate immediately to **Tier 3**.
4. **When all checks pass**:
   - Commit on `sync/${LATEST_TAG}`: `git commit -m "chore(upstream): merge upstream ${LATEST_TAG}"`
   - Push the sync branch ONLY (`git push -u origin "sync/${LATEST_TAG}"`) — **DO NOT push directly to `custom`**.
   - Open (or update) a Pull Request from `sync/${LATEST_TAG}` into `custom` with:
     - Upstream release highlights (`CHANGELOG.md` diff)
     - Exact list of resolved conflict files and how each was resolved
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
   ```
3. **Message the user before making edits**, including:
   - Target upstream tag (`${LATEST_TAG}`)
   - Conflicting files / failing checks and why it is severe
   - Your proposed fix plan (with trade-offs/options) asking for explicit approval to proceed.

---

## Custom Seams Checklist (Must Never Silently Regress)

Every personal customization below MUST survive upstream merges intact. Dedicated guard tests run as part of `pnpm test`:

| Custom Feature | Upstream Mount Points | Invariant & Guard Test |
| :--- | :--- | :--- |
| **Personal Notion Notes** | `src/components/custom-action/custom-action-panel.tsx`, `src/entrypoints/background/index.ts`, `src/utils/message.ts`, `src/entrypoints/options/pages/custom-actions/action-config-form/notebase-connection-field.tsx` | `CustomActionPanel.Footer` renders `SaveToNotionButton` (not `SaveToNotebaseButton`). Guarded by `custom-action-panel-notion.test.tsx`. |
| **Mouse Side-Button Hover Translation** | `src/entrypoints/content-runtime/host/translation-control/node-translation-trigger.ts` | Side buttons (`mouseBack`/`mouseForward`) trigger hover translation, suppress `auxclick` navigation, and obey Simple Mode (`isFeatureOn(config, "pageTranslation.hover")`). Guarded by `node-translation-mouse-side-button-guard.test.ts`. |
| **Double-Click Selection Trigger** | `src/entrypoints/content-runtime/selection/selection-toolbar/custom-action-button/provider.tsx`, `src/entrypoints/options/pages/shortcuts/action-shortcuts.tsx`, `shortcut-config-item.tsx` | Uses `getSelectionToolbarItems(config)` so Simple Mode disables double-click actions when `customActions` or `selectionToolbar` is off. Guarded by `double-click-simple-mode.test.tsx`. |
| **Provider Cycling Shortcuts** | `src/entrypoints/background/index.ts`, `src/utils/message.ts`, `src/utils/providers/provider-cycle.ts`, `wxt.config.ts` | Uses current hosted-AI availability helpers (e.g., `isPlanWalledTier`) and keeps `PROVIDER_CYCLE_COMMANDS` registered. Guarded by `provider-cycle.test.ts`. |
| **Gladia AI Subtitles** | `src/utils/subtitles/ai/request-ai-subtitles.ts`, `src/entrypoints/options/pages/video-subtitles/index.tsx` | Delegates to `requestGladiaSubtitles` when configured; `VideoSubtitlesPage` renders `GladiaConfigSection`. Guarded by `request-ai-subtitles.test.ts` and `video-subtitles-gladia-page.test.tsx`. |
| **Custom Subtitle Pipeline & Static Overlay** | `src/utils/subtitles/processor/optimizer.ts`, `pipeline-optimizer.ts`, `scrolling-asr-parser.ts`, `types.ts`, `src/entrypoints/subtitles.content/ui/subtitles-container.tsx` | Keeps `words` timestamps, `getWordSeparator(language)` spacing (including Korean), and wraps `SubtitlesView` in `StaticSubtitleOverlayProvider` while forwarding `StateMessage` props (`requestId`). Guarded by `subtitles-container-custom-overlay.test.tsx` and `youtube-parsers.test.ts`. |
| **Fork Rules** | `AGENTS.md` | Keep upstream `## Comments` / `## Site Rules Notes` alongside personal Fork Architecture & Sync Protocol sections. |
