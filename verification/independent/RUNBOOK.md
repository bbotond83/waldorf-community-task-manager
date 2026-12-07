# Independent QA environment

The dedicated environment runs the frozen application SHA in `config.json`. It does not reuse the developer stack, credentials, data, ports or `.next` build. The current setup prepares testing; it does not certify the business workflows.

## Commands

From the repository root, with Node 24, npm 11, Docker and locked dependencies installed:

```bash
npm run qa:test
npm run qa:context
npm run qa:prepare
npm run qa:status
npm run qa:smoke
npm run qa:evidence
```

The first preparation exports the specified commit, checks the shared dependency installation's lockfile, creates an owned Docker network whose default published address is 127.0.0.1, starts a separate Supabase project and inspects its actual port bindings. It applies the frozen migrations only to the new database, seeds its `worker_1` with invented data and builds the application with the repository's normal `next build` command in its own directory. A supervisor keeps the QA app running independently of the terminal.

On Codex/macOS, starting the stack and launching browsers may need execution outside the process sandbox. This is a tooling permission; do not lower AI-DLC guards or disable browser sandboxing.

| Surface         | Address                |
| --------------- | ---------------------- |
| QA application  | http://127.0.0.1:3200  |
| QA API          | http://127.0.0.1:55321 |
| QA database     | 127.0.0.1:55322        |
| QA mail catcher | http://127.0.0.1:55324 |
| QA SMTP         | 127.0.0.1:55325        |

Fictitious actors and local keys live in `.qa/runtime/actors.json` and `environment.json`, accessible only to the owner. Never copy those files into reports. All mail stays in the dedicated mail catcher. Preparation does not import any original or anonymised workbook.

Run only Chromium with `npm run qa:smoke -- --project=qa-chromium`, or run all three configured browsers by omitting the selector. Firefox uses the same documented macOS launch workaround as the development test harness. No automatic retries or healing are enabled.

`qa:evidence` records source SHA/tree, dependency lock, readiness and actual smoke counts under the active intent's `qa-setup/`. The general acceptance report is not overwritten. Raw logs and screenshots stay ignored under `.qa/runtime/`; inspect and redact them before sharing. A successful smoke is environment evidence, not business acceptance.

## Stop, resume and changing the source

```bash
npm run qa:stop
npm run qa:prepare
```

Stop addresses only the owned QA server and the QA Supabase project; QA data is retained. Preparation is repeatable and refuses a runtime belonging to another workspace or source SHA. It never kills an unrelated process to free a port.

To move to a different application commit, first stop QA, retain the previous evidence, then deliberately remove only this workspace's ignored `.qa/runtime/` and the dedicated project's data after reviewing what to discard. Update `config.json` to a full commit SHA and prepare again. Do not point the runtime at a branch name, hosted endpoint or developer port. This reset is intentionally not an automatic setup action.

The source snapshot exports product, test and build inputs, excluding historical lifecycle records and screenshots. It symlinks the installed `node_modules`; if the root lockfile changes, preparation refuses until a matching installation is supplied. No production module is changed to support testing.

## Skills

Start a QA request with `$waldorf-qa`. Its companion skills are `$waldorf-qa-domain`, `$waldorf-qa-explore` and `$waldorf-qa-evidence`. Standalone TEA commands include `$bmad-tea-test-design`, `$bmad-tea-test-review`, `$bmad-tea-trace`, `$bmad-tea-nfr` and `$bmad-tea-automate`.

All TEA workflows load `CHARTER.md` and bind output to the active intent. Their project overrides disable healing and optional Playwright/Pact utility installation. Playwright planner/generator definitions use the independent configuration; no healer is installed. Installed skill sources and revisions are recorded in `_bmad/skill-sources.json`.

The setup uses the existing completed intent only as the currently selected record destination. It does not reopen that workflow, edit its diaries or claim that a separate QA campaign has run. Select a new QA intent through AI-DLC when beginning the business campaign, then run `qa:context` again.
