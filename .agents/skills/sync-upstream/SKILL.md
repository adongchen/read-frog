---
name: sync-upstream
description: Sync upstream release tags from mengxi-ream/read-frog into the personal fork (adongchen/read-frog) locally with tiered conflict handling, semantic seam checks, strict serial validation, direct local build deployment, and safe rollback. Used by local TRAE 宝 (or local agents) in the isolated local sync clone C:\Users\chend\AppData\Local\read-frog-sync for automated or manual upstream syncs.
---

# Upstream Release Sync (`mengxi-ream/read-frog` -> `adongchen/read-frog`)

This skill defines the exact local-first procedure for syncing `main` (pure upstream mirror) and `custom` (personal customization branch) with upstream **stable Release Tags**, deploying directly to the local Chrome unpacked directory, and backing up to GitHub.

## Division of Labor

- **Isolated Local Sync Clone (`%LOCALAPPDATA%\read-frog-sync`, i.e., `C:\Users\chend\AppData\Local\read-frog-sync`)**: Dedicated full clone used exclusively by automated syncs. Never run scheduled branch switches or trial merges inside the user's primary dev workspace (`c:\Users\chend\Documents\VibeCoding\read-frog`).
- **Local Agent Scheduled Check (TRAE 宝)**: Checks for new stable upstream `v*` tags via `git ls-remote --tags --refs upstream 'v*'`, applies the Three-Tier policy below, builds and atomically deploys directly to `%LOCALAPPDATA%\read-frog-custom\chrome-mv3` via `scripts\deploy-local-extension.ps1` (which also sends a Windows toast notification), and pushes `main` & `custom` to `origin` as backup.
- **No cloud sync loop**: There is no GitHub Actions sync workflow, no `sync-conflict-*` signal branch, no `upstream-sync` Issue, and no cloud Release zip round-trip.

## Hard Constraints

1. **Track stable Release Tags only (`v*`)** — never chase unreleased commits on `upstream/main`.
2. **Never touch the user's primary dev directory (`c:\Users\chend\Documents\VibeCoding\read-frog`) during automated runs** — always operate inside `%LOCALAPPDATA%\read-frog-sync`.
3. **Never use shallow clones (`--depth=1`)** — always work in a full clone so `git merge` has complete history and `node_modules` stays warm.
4. **Windows PowerShell 5.1 syntax & strict serial validation**:
   - Use `;` instead of `&&` / `||` and check `$LASTEXITCODE` where needed. Use PowerShell env syntax: `$env:SKIP_FREE_API = "true"`, `$env:WXT_SKIP_ENV_VALIDATION = "true"`, `$env:HUSKY = "0"`.
   - Run `pnpm type-check` and `$env:SKIP_FREE_API = "true"; pnpm test -- --maxWorkers=4` **strictly serially** (bounding workers avoids the 5s timeout flake in `search-items-coverage.test.tsx` under full parallelism). Set command timeout to **>= 600 seconds (10 minutes)** for the test suite.
   - After `pnpm type-check` and `$env:SKIP_FREE_API = "true"; pnpm test -- --maxWorkers=4` have **both explicitly passed**, use `$env:HUSKY = "0"` on `git push` so Husky's pre-push hook does not redundantly re-run the test suite.
   - Ignore pnpm 12's non-blocking `Packages awaiting approval (... skills)` notice; it does not affect build outputs.
5. **Never pollute `custom` with broken or unapproved merges** — always work on an isolated branch `sync/<tag>`.
6. **Never claim upstream schema versions or override upstream defaults** — this is a **single-user personal fork**. Never bump `CONFIG_SCHEMA_VERSION`, add `src/utils/config/migration-scripts/v*-to-v*.ts`, or alter `src/utils/config-sync/setting-defaults.ts` (upstream skills like `migration-scripts` apply to upstream development, not fork customizations; use isolated storage keys per `docs/adr/0001-decoupled-storage-for-fork-customizations.md`).
7. **Keep syncs scoped to syncing** — if an upstream release introduces a native switch/feature that supersedes a fork customization, finish the sync cleanly first and propose retiring the duplicate fork code in the summary/message rather than bundling invasive default/schema changes. When retiring fork code, prefer deleting fork files without modifying upstream defaults.
8. **File cleanliness** — remove any temporary scratch files before committing or finishing, and report any non-essential files created.

---

## Step 1: Refresh Sync Clone & Verify Target Tag

Run inside `C:\Users\chend\AppData\Local\read-frog-sync` (`powershell.exe`):

1. Ensure working tree is clean (`git status --porcelain`). If dirty, **stop immediately** and report without switching branches.
2. Refresh both remotes and align local `custom` with `origin/custom`:
   ```powershell
   git fetch origin main custom --prune
   git checkout -B custom origin/custom
   ```
3. Discover the target tag (either specified by user, or latest stable semver tag from `upstream`):
   ```powershell
   $LATEST_TAG = git ls-remote --tags --refs upstream 'v*' |
     ForEach-Object { ($_ -split "`t")[1] -replace '^refs/tags/', '' } |
     Where-Object { $_ -match '^v\d+\.\d+\.\d+$' } |
     Sort-Object { [version]($_ -replace '^v', '') } |
     Select-Object -Last 1
   if (-not $LATEST_TAG) { throw "Failed to discover any stable upstream release tag." }
   git fetch upstream "refs/tags/${LATEST_TAG}:refs/tags/${LATEST_TAG}"
   ```
4. Check whether `${LATEST_TAG}` is already an ancestor of `origin/custom`:
   ```powershell
   git merge-base --is-ancestor "${LATEST_TAG}^{commit}" origin/custom
   if ($LASTEXITCODE -eq 0) {
     Write-Host "Already synced with $LATEST_TAG — exiting."
     exit 0
   }
   ```
5. **Pending-approval guard**: check whether local branch `sync/$LATEST_TAG` already exists AND already contains `${LATEST_TAG}^{commit}`:
   ```powershell
   git rev-parse --verify --quiet "refs/heads/sync/$LATEST_TAG" | Out-Null
   if ($LASTEXITCODE -eq 0) {
     git merge-base --is-ancestor "${LATEST_TAG}^{commit}" "sync/$LATEST_TAG"
     if ($LASTEXITCODE -eq 0) {
       Write-Host "Local branch sync/$LATEST_TAG already contains $LATEST_TAG and awaits user confirmation — exiting."
       exit 0
     }
   }
   ```

---

## Step 2: Ensure `main` Mirror Is Up to Date

Only advance `main` when `origin/main` is a strict ancestor of `${LATEST_TAG}^{commit}`:

```powershell
$originMainSha = (git rev-parse origin/main).Trim()
$targetSha = (git rev-parse "${LATEST_TAG}^{commit}").Trim()
if ($originMainSha -ne $targetSha) {
  git merge-base --is-ancestor origin/main "${LATEST_TAG}^{commit}"
  if ($LASTEXITCODE -eq 0) {
    git checkout -B main origin/main
    git merge --ff-only $targetSha
    $env:HUSKY = "0"; git push origin main; Remove-Item Env:HUSKY -ErrorAction SilentlyContinue
  }
}
```

---

## Step 3: Trial Merge on Isolated Branch

```powershell
git checkout -B "sync/$LATEST_TAG" origin/custom
git merge --no-commit --no-ff "${LATEST_TAG}^{commit}"
```

Inspect `git status --short` and conflicted files (`git diff --name-only --diff-filter=U`), then apply the **Three-Tier Policy**:

---

## Step 4: Three-Tier Conflict & Local Approval Policy

### Tier 1 — Clean Merge (0 Git Conflicts)

1. Sync dependencies and generated WXT types:
   ```powershell
   pnpm install --frozen-lockfile
   if ($LASTEXITCODE -ne 0) { pnpm install }
   $env:WXT_SKIP_ENV_VALIDATION = "true"; pnpm wxt prepare
   ```
2. Audit the **Custom Seams Checklist** below against `git diff --name-only origin/custom..HEAD`.
3. Run validation **strictly serially**:
   - `pnpm type-check`
   - `$env:SKIP_FREE_API = "true"; pnpm test -- --maxWorkers=4` (timeout `>= 600s`)
4. **If checks pass with 0 manual code fixes needed**:
   - Commit: `git commit -m "chore(upstream): merge upstream $LATEST_TAG"`
   - Fast-forward `custom` and delete the temporary sync branch:
     ```powershell
     git checkout -B custom origin/custom
     git merge --ff-only "sync/$LATEST_TAG"
     git branch -D "sync/$LATEST_TAG"
     ```
   - Build and deploy directly to `%LOCALAPPDATA%\read-frog-custom\chrome-mv3` (also pops a Windows toast):
     ```powershell
     powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\deploy-local-extension.ps1
     ```
   - Back up to GitHub:
     ```powershell
     $env:HUSKY = "0"; git push origin custom; Remove-Item Env:HUSKY -ErrorAction SilentlyContinue
     ```
   - Report concise changelog highlights from `CHANGELOG.md` and remind the user to refresh Chrome if it is open.
5. **If `type-check`, `test`, or seam audit reveals breakage**: classify into Tier 2 (minor) or Tier 3 (severe).

---

### Tier 2 — Minor / Mechanical Conflicts (Local Branch Confirmation -> Approve -> Merge & Deploy)

Qualifies as **minor** ONLY when conflicts are mechanical and preserve existing personal behavior without design trade-offs (e.g., import order, adjacent registrations in `background/index.ts` / `message.ts`, additive props/type fields, straightforward helper renames, lockfile/locale auto-merges).

1. Resolve conflicts preserving **both** upstream improvements and all personal customizations (check the Custom Seams Checklist).
2. Run `pnpm install`, `$env:WXT_SKIP_ENV_VALIDATION = "true"; pnpm wxt prepare`, then **serially**:
   - `pnpm type-check`
   - `$env:SKIP_FREE_API = "true"; pnpm test -- --maxWorkers=4` (timeout `>= 600s`)
3. **Stop-loss rule**: maximum **2 fix rounds**. If `type-check` or `test` still fails after 2 rounds, escalate immediately to **Tier 3**.
4. **When all checks pass**:
   - Commit on the local branch `sync/$LATEST_TAG`: `git commit -m "chore(upstream): merge upstream $LATEST_TAG"`
   - **Do NOT modify `custom`, do NOT deploy yet, do NOT open a GitHub PR, and do NOT push `sync/$LATEST_TAG`.**
   - Send the user a concise message containing:
     - Target upstream tag (`$LATEST_TAG`) and release highlights (`CHANGELOG.md` diff)
     - Resolved conflict files and brief explanation of each
     - Confirmation that `pnpm type-check` and `SKIP_FREE_API=true pnpm test -- --maxWorkers=4` (including custom seam guard tests) passed
     - Explicit request for approval to merge `sync/$LATEST_TAG` into `custom`, deploy locally, and push.
5. **Once the user approves**:
   ```powershell
   git checkout -B custom origin/custom
   git merge --ff-only "sync/$LATEST_TAG"
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\deploy-local-extension.ps1
   git branch -D "sync/$LATEST_TAG"
   $env:HUSKY = "0"; git push origin custom; Remove-Item Env:HUSKY -ErrorAction SilentlyContinue
   ```

---

### Tier 3 — Severe Conflicts / Escalation (Stop -> Propose Plan -> Ask User First)

Trigger Tier 3 immediately if **any** of the following apply:
- Upstream refactored, replaced, or deleted a core module/component that a personal customization mounts onto, requiring design trade-offs or changing personal feature UX;
- More than 10 conflicted source files (excluding lockfiles, `CHANGELOG.md`, and `src/locales/*.yml`);
- Validation still fails after **2 fix rounds** in Tier 2;
- Pushing fails due to branch protection, missing `workflow` scope on credentials, or non-fast-forward `main`.

**Required action:**
1. Inspect the conflicting hunks and upstream diff enough to diagnose the root cause and formulate a concrete resolution plan.
2. Cleanly abort and leave the sync clone spotless (never pollute `custom`):
   ```powershell
   git merge --abort
   git checkout custom
   git branch -D "sync/$LATEST_TAG"
   ```
3. **Message the user before editing code**, including:
   - Target upstream tag (`$LATEST_TAG`)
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
