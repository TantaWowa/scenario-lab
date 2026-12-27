# Scenario Lab

Run one person through a week or a small cast through a year. Give them goals and devices, decide which moments must happen and let a seeded model choose the rest. Replay a day, inspect one person’s history and compare a planned event with a receipt from the system you tested.

The core runs on Node.js 22.15 or later with no runtime dependencies. The local decision model scores words in each goal against examples you supply. It makes no model API calls. The runner advances in time order so behavior depends on previous visits, state and time. It doesn't measure load capacity.

## Try it

[Install and edit locally](docs/studio.md) to open a project’s personas, scenarios and campaigns in Studio. Preview the same calendar as the CLI, save a change and inspect a fictional run’s receipts. The guide includes npm and clone instructions.

To try the simulation templates, clone the project and run the local server.

```sh
git clone https://github.com/TantaWowa/scenario-lab.git
cd scenario-lab
npm test
npm start
```

Open [the local editor](http://127.0.0.1:5191). Choose a starter project, edit a person or generate more people, schedule a required action and run the calendar. Set `SCENARIO_LAB_PORT` to use another port.

| Example | A useful check |
| --- | --- |
| [Lantern Cinema](examples/lantern.mjs) | Can a commuter watch offline, return on a second device and pick up on a TV? |
| [Open Workshop](examples/workshop.mjs) | Can someone attend a class only after an earlier booking? |
| [Pocket Atlas](examples/atlas.mjs) | Does a weekly quiz become available after a lesson? |

For a repeatable command-line run, use a fresh ID for each result.

```sh
node lab.mjs --project lantern --user v01 --days 7 --id solo
node lab.mjs --project atlas --add-users 19 --days 120 --id term
node lab.mjs --project workshop --print > plan.json
node lab.mjs --plan plan.json --id edited
```

Open `reports/<id>/replay.html`. Each folder also has the input plan, event log, CSV, summary and check results. A short run can leave goals unmet. The CLI reports failed expectations, including scripted actions outside a selected date range when their goals remain active.

[Editable definitions](docs/definitions.md) describe personas, required events and campaigns in JSON. [Preview and run the festival](docs/definitions.md#preview-and-run-a-journey) to check actual readings against expectations, focus on one participant and follow failed checks back to their evidence.

[Report on a saved journey](docs/reports.md) with `scenario-lab --report reports/opening`. Use `--studio` to [build a reusable layout](docs/studio.md#build-a-report), `--summary` for compact JSON or `--html` for an offline report.

[Record a location](docs/locations.md) to check a visible destination during a client visit and request a screenshot now or later.

## What ran?

| Execution | What the result shows |
| --- | --- |
| Simulation | Decisions, expected session transitions and planned captures. This is what the commands above generate. |
| Server only | Your adapter calls an isolated service, moves its clock and verifies stored effects. |
| Client + server | Your adapter operates a running application and collects both app readings and independent server receipts. |
| Hybrid | One ordered run combines direct API visits with app milestones and a seeded sample. Each step records the target and routing reason. |

The three observed modes need your application’s integration. A simulated refresh gives no evidence that a real token rotated. A capture request becomes evidence only when a driver supplies the image or recording. See [routing visits](docs/integration.md#route-visits) for a working local Edge example.

## Connect an application

Use [an exact npm development dependency](docs/integration.md#install-and-link) for a released version. The guide also covers a local tarball, an isolated npm link and existing submodules. Keep project definitions, test accounts, private fixtures and platform drivers in the consuming repository. Importing the library registers no projects and starts no services.

```js
import { registerProject, template, study, scenarioFor } from '@tantawowa/scenario-lab'
import project from './testing/project.mjs'

registerProject(project)
const plan = template(project.id)
const result = study({ ...plan, days: 120, seed: 42 })
const script = scenarioFor(result)
console.log(script.events.length)
```

The [integration guide](docs/integration.md) covers session switching, server and database clocks, accelerated duration events, browser isolation, evidence and the preflight checks to run before a long test. The [device example](examples/device.mjs) exercises both restore modes with an in-memory app. Run it with `node examples/device.mjs`.

## Compare local activity choices

An optional experiment compares the seeded weighted and intent policies with a local llama.cpp model on ten fictional visits. Each policy faces the same goals, dates, prior actions and available choices from Open Workshop and Pocket Atlas. Only the goal and menu go into the prompt. The experiment refuses application plans, extra CLI flags, remote addresses and redirects.

Start a local offline server with a model you already have. In this example, use a Qwen3 0.6B Q8_0 file and a free loopback port. Set `SCENARIO_LAB_LOCAL_KEY` in the client shell if your server requires a bearer key.

```sh
llama-server --offline --no-ui --host 127.0.0.1 --port 8091 --parallel 1 --reasoning off \
  --alias Qwen3-0.6B-Q8_0 -m Qwen3-0.6B-Q8_0.gguf
```

Run the comparison in another shell. Stop the server after the first command. Replay uses the recorded choices and the simulator's normal action constraints and goal checks.

```sh
node lab.mjs --compare-decisions 8091 > comparison.json
node lab.mjs --replay-decisions comparison.json
```

- The cap is ten planning requests, one per visit, with at most eight generated tokens each and no retries. A reply must be exactly one available key after trimming whitespace. Failed requests and invalid replies count as failed visits. Replay preserves those failures.
- `validActions` counts allowed choices. `completedObjectives` counts visits that met the stated goal. The simulation drives choices deterministically with zero model calls. It doesn't operate a real client.
- `latencyMs` totals the timed simulations for each baseline and the HTTP round trips for the local model. It excludes model loading and includes cold calls. Input tokens include cached tokens. Missing usage totals, electricity costs and separate development usage are `null`. The offline provider charge is zero. Cost per success is undefined when no visit succeeds.
- Prefer scripted actions for routine controls and local intent scoring for free-text goals. Consider a model at planning time only when it improves objective completion on representative visits. Save its choices for reuse.

## Build the public demo

Run `npm run build:site` and open `dist/index.html`. Explore 120 days with 20 fictional people, inspect a phone handoff and compare four updates with actual local SQLite readbacks. The [hosting instructions](docs/hosting.md) cover preview, checks and manual publication. The demo works without an editor process or an application server.

## Development

Run `npm test` for the clock, drivers, examples, scheduling, report and editor tests. To test the editor in Microsoft Edge, install Playwright in a separate development project. Set `PLAYWRIGHT_ROOT` to that project directory and run `node --import ./examples/register.mjs test/edge.mjs`. Use the same setup with `node test/journey-edge.mjs` for project editing and receipts. Test contexts are disposable.

See [releasing Scenario Lab](docs/releases.md) for automated publishing, recovery and consumer upgrades.

[MIT licensed](LICENSE) by TantaWowa.
