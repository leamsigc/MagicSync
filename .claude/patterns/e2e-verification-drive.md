# E2E verification drive

| Field | Value |
|---|---|
| Use when | Proving a user-facing surface works end to end against the live dev server, or writing/maintaining a `verify-*.spec.ts` under `packages/site/tests/e2e/` |
| Canonical workflow | `.cursor/skills/verify-magicsync/SKILL.md` (harness rules) + `.cursor/skills/verify-magicsync/features/README.md` (coverage map) |
| Task-type skill | `packages/doc/skills/platform-surface-verification/SKILL.md` |
| Pattern siblings | `route-screenshots.md` (capture conventions), `playwright-golden-oracles.md` (deterministic goldens) |

## The loop

1. **Read the map first.** `features/README.md` says what is already Proven.
   Never re-drive a Proven surface as part of another task, and never copy a
   status from a PRD into the map — drive, then write down what happened.
2. **Adopt the running server.** Never restart or kill a dev server another
   process owns; the doctor script (`scripts/doctor.sh`) proves the instance on
   :3000 is this checkout before any drive.
3. **One spec, serial, locked, 300s timeout.**
   `flock /tmp/opencode/playwright.lock -c '… playwright test <file>
   --reporter=list --workers=1'`.
4. **Real fixtures only.** `createTestUser` / `createActiveBusiness` /
   `loginWith` / `waitForHydration` from `tests/e2e/helpers/e2e-utils.ts`.
   API calls authenticate with `headers: authHeaders(user)` — the per-request
   `cookies` option is silently ignored by `APIRequestContext`.
5. **Every proof gets a second view.** UI state, then reload or API re-read.
   Two list shapes exist (`{ success, data, pagination }` vs bare bodies);
   read the route before writing the parser.
6. **Evidence to the skill's evidence dir,** numbered `NN-<step>.png`. Never
   `packages/site/test-results/` — wiped every run.
7. **Triage failures to a side before editing:** product bug (fix source,
   re-drive), harness bug (fix spec, record the trap), or stale expectation
   (prove it with `git log`/`git diff`, then fix the constant).
8. **Growth.** New surface driven → write its feature file from the
   `platform-*.md` template, add a coverage-table row, and add any trap to
   `verify-magicsync/SKILL.md` only if it is workflow-level, not feature-level.

## Hard constraints for destructive-adjacent surfaces

- Publishing and live drives are inspect-only: no connection, no job, nothing
  published to a connected platform.
- Billing drives stop at the safe state; an enabled plan CTA means a gateway is
  configured and the drive ends without clicking.
- Wizard step one's URL field calls an LLM: take the **Skip AI Extraction**
  route in automated drives.