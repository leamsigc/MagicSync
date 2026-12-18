---
name: changelog-maintenance
description: Keep MagicSync's CHANGELOG.md and docs changelog page accurate after feature, fix, or release work.
---

# Changelog Maintenance

Use this when a task adds, changes, fixes, or removes user-visible behavior in MagicSync.

1. Update `/CHANGELOG.md` under `## [Unreleased]` using Keep a Changelog sections: `Added`, `Changed`, `Fixed`, `Security`, and `Documentation and tooling` (plus `Upgrade notes` when setup or env vars change).
2. Describe behavior from the user's point of view. Include exact env var names, supported routes/tools, and migration steps when relevant; avoid file-by-file implementation lists.
3. Check `git diff` and any session summaries for new routes, screens, env vars, dependency upgrades, and known limitations; do not invent dates, versions, or behavior.
4. Keep `/packages/doc/changelog.md` in sync with `/CHANGELOG.md` (same body plus VitePress frontmatter).
5. Run the docs build (or at minimum check VitePress config/link syntax) when changing the changelog page or sidebar.
6. Keep upgrade notes current for breaking changes: required env renames, `pnpm install`, Docker/Coolify migration behavior, and known alpha compatibility limitations.
