# AGENTS.md

## Comments

Nothing checks a comment, so a wrong one stays wrong, and agents act on it.

- Comment only what the code cannot say: why it is done this way and not the
  obvious way, a fact from outside the code (an API's quirk, a provider's
  limit, an incident), or an order or invariant that a refactor could break.
- Do not restate the code. A clearer name, a type or a smaller function is
  better than a comment that explains one.
- Put an invariant that matters in a test, a type or a lint rule. The comment
  can then point to it in a few words, or go.
- When a change makes a comment wrong, fix or delete it in the same change.
  Leave other comments alone: a drive-by cleanup conflicts with every open
  branch.
- Add a rule to this file only when agents get it wrong without one and the
  code cannot show it. A check that fails is better than a rule.

## Repository Architecture & Fork Strategy

This repository is a downstream personal customization fork of [`mengxi-ream/read-frog`](https://github.com/mengxi-ream/read-frog).

- **`main`**: Pure upstream mirror. Strictly tracks `upstream/main`. Never commit personal modifications directly to `main`.
- **`custom`**: The primary working branch containing all personal customizations, builds, and features.
- **`upstream` remote**: Points to `https://github.com/mengxi-ream/read-frog.git`.
- Before editing code, check the current branch. Use `custom` or a task branch based on it for personal changes; use a branch based on `main` for upstream contributions.

## Site Rules Notes

- `src/utils/site-rules/built-in/rules.json` is also published to installed extensions on every merge to `main` that changes it (`.github/workflows/publish-site-rules.yml`), and they pick it up within about six hours. Code still only ships with a release.
- If a rule depends on code in the same PR, set `"minExtensionVersion"` on it to the version that code will ship in: the current `package.json` version with the patch number bumped. Older versions keep their bundled copy of the rule, or skip a new one. A rule using a field that older versions don't know gets the same treatment from them automatically.
- Deleting a rule removes it from every installed version within about six hours. If new code makes a rule unnecessary, keep the rule until that code is released and delete it in a follow-up PR.
- Rule CSS can't load anything (`url(`, `image-set(`, `image(`, `src(`, `@import`), and no CSS string may end in a hex escape such as `\75`, with or without a carriage return after it, or installed extensions refuse the rule.

## Customization & Decoupling Conventions (Plug-in Pattern)

Keep personal customizations isolated to reduce conflicts when syncing upstream updates:

1. **Isolate Custom Implementations**:
   - Place substantial custom features and algorithms in dedicated files (e.g., `src/utils/subtitles/processor/pipeline-optimizer.ts`). For small fixes, prefer a direct edit when an adapter would add more complexity than it removes.
   - Keep upstream source files as close to original as possible.
   - When overriding upstream behavior, use the upstream file as a lightweight mount point/adapter (e.g., `optimizer.ts` delegates to `pipeline-optimizer.ts` while preserving original author implementations).
   - Keep custom constants, patterns, and types inside custom files rather than polluting upstream shared tables (e.g., keep `src/utils/constants/subtitles.ts` untouched).
   - This is a **single-user personal fork**: when upstream adds a native setting or switch that covers a fork feature, retire the duplicate fork code rather than overriding upstream defaults across upstream files (toggle the setting once in the UI instead).
   - **Never bump `CONFIG_SCHEMA_VERSION`, add `src/utils/config/migration-scripts/v*-to-v*.ts`, or modify `src/utils/config-sync/setting-defaults.ts`** on `custom`. Sequential schema versions belong to upstream; claiming one collides on the next sync, causes installed browsers to skip upstream's real migration permanently, and breaks config export/rollback (`ConfigVersionTooNewError`). Store fork-only state in isolated storage keys per `docs/adr/0001-decoupled-storage-for-fork-customizations.md`. When upstream skills (such as `migration-scripts`) conflict with fork isolation rules, `AGENTS.md`, `docs/adr/`, and `.agents/skills/sync-upstream/SKILL.md` take precedence.

2. **Upstream Sync Protocol**:
   - Start with a clean working tree. If there are uncommitted changes, preserve them and defer branch switching until they are handled.
   - Fetch upstream: `git fetch upstream`.
   - Update main: `git checkout main && git merge upstream/main --ff-only && git push origin main`.
   - Integrate into custom: `git checkout custom && git merge --no-commit main` so a new merge commit waits for validation. A fast-forward creates no new commit.
   - Resolve any conflicts and apply the pre-commit checks below before completing the merge commit.

## Testing & Quality Gates

- For bug fixes, new features, refactors, and upstream integrations that change code, run `pnpm type-check` and `pnpm test` only after the implementation is complete and immediately before committing. During editing, review the diff; if no commit is being prepared, defer these checks.
- Documentation-only, comment-only, and formatting-only changes require diff review, without type-checking or tests.
- Set `SKIP_FREE_API=true` for local test runs. `src/utils/host/translate/api/__tests__/free-api.test.ts` uses live translation services and is intentionally skipped with this setting. In PowerShell: `$env:SKIP_FREE_API = "true"; pnpm test`.
- If checks fail, fix the failures and rerun the affected checks before committing. After a successful check, rerun it only if subsequent edits affect what it validated.
- **Delivery**: On completing any feature or fix, run `pnpm build` when a local build is needed, and do **not** automatically reload `.output/chrome-mv3` via `chrome-devtools-mcp` (`install_extension`) — browser debugging authorization prompts are intrusive; let the user reload or pull the built extension themselves.

## Commit & PR Conventions

- Commit messages must follow conventional commit format: `feat(...)`, `fix(...)`, `refactor(...)`, `chore(...)`. Avoid tool-specific prefixes like `[codex]`.
- User-facing fixes and features intended for release must include a `.changeset/*.md` file for `@read-frog/extension`.
- To contribute bug fixes upstream: branch from pure `main` (or `git cherry-pick` the isolated fix commit from `custom`), verify against clean upstream, and submit a PR to `mengxi-ream/read-frog`.

## Agent skills

### Issue tracker

GitHub Issues via `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Canonical five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context (`CONTEXT.md` at root, ADRs in `docs/adr/`). See `docs/agents/domain.md`.
