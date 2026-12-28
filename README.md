# Scenario Lab

**Simulate a year in the life of your app.** Give people goals, routines and devices, then follow them as they sign up, switch screens and come back weeks later. Scenario Lab runs everyone on a shared calendar. Connect your app and services to that calendar to advance time together and switch quickly between saved sessions.

[Explore a year of activity](https://scenariolab.tantawowa.com/#demo) · [Integration guide](https://scenariolab.tantawowa.com/guide.html) · [CLI reference](https://scenariolab.tantawowa.com/cli.html)

## What people have used it for

- **AI messaging.** Replay conversations to find gaps in how an AI system processes incoming texts.
- **Fitness and nutrition.** Run a year of sign-ups, workouts and food logs. Check each person’s screens and notifications against their history.
- **Church operations.** Start with the first members, build out a church and organise a year of services and volunteer rotas.
- **Streaming.** Follow viewers signing in on TV, phone and web. See what happens when a phone reconnects after the viewer has continued watching elsewhere.

## How it works

1. **Build a population.** Define people, routines and required events in JSON or Studio. Combine scenarios on a calendar and keep the seed to repeat the same schedule.
2. **Advance time across the system.** Connect your [client, server and database clocks](docs/integration.md#move-all-relevant-clocks). Skip the wait between visits.
3. **Switch context.** [Reuse a device](docs/integration.md#reuse-a-device) or a browser. Keep sessions and offline work separate for each person and device. Run routine actions through the API and open the app at key moments.
4. **Observe and continue.** Record the attempted action, time, device and any available facts. Move on even when an action fails. Keep the structured records for later analysis.

The core requires Node.js 22.15 or later and has no runtime dependencies. It can choose actions by weight or score words in a goal against local examples. Neither policy makes model API calls. Use a separate load test for capacity measurement.

## Run the year locally

The bundled streaming simulation follows 20 people for 365 days. The separate SQLite example checks how the service handles a delayed update. Both run from a checkout without an application server or credentials.

```sh
git clone https://github.com/TantaWowa/scenario-lab.git
cd scenario-lab
node lab.mjs --project lantern --add-users 15 --days 365 --id year
npm run build:site
```

1. Open `reports/year/replay.html`. Find Jo Vale on March 11. Her web player picks up at 7:11 from Apple TV. Jump to December 31 to see her switch from iPhone to Apple TV.
2. Rewind to day 4 and inspect Jo's phone reconnect. The simulation predicts that a position of 1:40 recorded offline on day 2 will leave the newer web position of 5:00 intact.
3. Open `dist/evidence.html`. The site build submits four updates to an in-memory SQLite database. Inspect the day 4 timestamps. The delayed write submitted 100 seconds and the database retained 300. This checks the storage rule. The devices are simulated.

To change the population or calendar, run `npm start` and open [Studio](http://127.0.0.1:5191). Choose a template, edit a user profile, generate additional users or schedule a required action. Set `SCENARIO_LAB_PORT` to change the port.

| Simulation template | Behavior to check |
| --- | --- |
| [Lantern Cinema](examples/lantern.mjs) | Resume playback on a phone and a TV after an offline update. |
| [Open Workshop](examples/workshop.mjs) | Allow attendance only after an earlier booking. |
| [Pocket Atlas](examples/atlas.mjs) | Make a weekly quiz available after a lesson. |

Use a fresh ID for each run. Print a plan to edit or repeat it.

```sh
node lab.mjs --project lantern --user v01 --days 7 --id solo
node lab.mjs --project atlas --add-users 19 --days 120 --id term
node lab.mjs --project workshop --print > plan.json
node lab.mjs --plan plan.json --id edited
```

Each simulation folder includes an HTML replay, the input plan, event log, CSV files and summary.

## Run a journey

A journey schedules visits and records the facts a driver returns. The bundled example uses an in-memory driver. Run it from the checkout or [install the npm package and edit a copy in Studio](docs/studio.md).

```sh
node lab.mjs --definitions examples/definitions.json \
  --capabilities examples/capabilities.json --campaign festival --id opening
node lab.mjs --report reports/opening --summary
node lab.mjs --report reports/opening --html > opening.html
```

Compare the planned actions in `reports/opening/plan.json` with the attempts and observations in `run.json`. Open [live activity](docs/integration.md#live-activity) to follow a connected driver during a run.

- [Define a journey](docs/definitions.md) with personas, scenarios and campaigns. Preview a schedule, select one participant or trace a failure to its source.
- [Verify a screen](docs/locations.md) during a client visit. Request a screenshot immediately or retain the observed state for a later capture.
- [Analyze saved journeys](docs/reports.md) with JSON metrics, comparisons and offline HTML. [Replay the people and their shared calendar](docs/reports.md#follow-people-over-time). [Build a reusable report layout](docs/studio.md#build-a-report) in Studio.

## What ran?

| Execution | What the result shows |
| --- | --- |
| Simulation | Generated decisions, expected session transitions and planned captures. |
| Server only | A driver calls an isolated service, advances its clock and reads back stored effects. |
| Client + server | A driver operates a test build. Record what the client naturally receives. |
| Hybrid | One ordered run combines direct API visits with app milestones and a seeded sample. Each step records the target and routing reason. |

Use an application driver for connected runs. Captures are optional. Keep server analysis separate from simulation.

## Connect an application

Use [an exact npm development dependency](docs/integration.md#install-and-link) for a released version. The guide also covers a local tarball, an isolated npm link and existing submodules. Keep project definitions, test accounts, private fixtures and platform drivers in the consuming repository. Importing the library registers no projects and starts no services.

For an editable journey, [supply a driver to `runJourney`](docs/definitions.md#connect-an-existing-driver). To generate a script from a simulation instead, register a project module like [Open Workshop](examples/workshop.mjs).

```js
import { registerProject, template, study, scenarioFor } from '@tantawowa/scenario-lab'
import project from './testing/project.mjs'

registerProject(project)
const plan = template(project.id)
const result = study({ ...plan, days: 120, seed: 42 })
const script = scenarioFor(result)
console.log(script.events.length)
```

Pass only the input actions to `drive`. Check derived results independently. The [adapter reference](docs/integration.md) covers session switching, server and database clocks, accelerated duration events, browser isolation, captures and live activity. The [device example](examples/device.mjs) exercises both restore modes with an in-memory app. Run it with `node examples/device.mjs`.

## Compare local activity choices

An optional experiment compares the seeded weighted and intent policies with a local llama.cpp model on ten fixed test visits. Each policy faces the same goals, dates, prior actions and available choices from Open Workshop and Pocket Atlas. Only the goal and menu go into the prompt. The experiment refuses application plans, extra CLI flags, remote addresses and redirects.

Start a local offline server with a model you already have. In this example, use a Qwen3 0.6B Q8_0 file and a free loopback port. Set `SCENARIO_LAB_LOCAL_KEY` in the client shell if your server requires a bearer key.

```sh
llama-server --offline --no-ui --host 127.0.0.1 --port 8091 --parallel 1 --reasoning off \
  --alias Qwen3-0.6B-Q8_0 -m Qwen3-0.6B-Q8_0.gguf
```

Run the comparison in another shell. Stop the server after the first command. Replay uses the recorded choices and the simulator's normal action constraints.

```sh
node lab.mjs --compare-decisions 8091 > comparison.json
node lab.mjs --replay-decisions comparison.json
```

- The cap is ten planning requests, one per visit, with at most eight generated tokens each and no retries. A reply must be exactly one available key after trimming whitespace. Failed requests and invalid replies count as failed visits. Replay preserves those failures.
- `validActions` counts allowed choices. `completedObjectives` counts visits that met the stated goal. The simulation drives choices deterministically with zero model calls. The experiment runs entirely in simulation.
- `latencyMs` totals the timed simulations for each baseline and the HTTP round trips for the local model. It excludes model loading and includes cold calls. Input tokens include cached tokens. Missing usage totals, electricity costs and separate development usage are `null`. The offline provider charge is zero. Cost per success is undefined when no visit succeeds.
- Prefer scripted actions for routine controls and local intent scoring for free-text goals. Consider a model at planning time only when it improves objective completion on representative visits. Save its choices for reuse.

## Build the public demo

Run `npm run build:site` and open `dist/index.html`. The static site includes the integration guide, CLI reference, 20-user simulation and four SQLite results. The [hosting instructions](docs/hosting.md) cover preview, checks and manual publication. The demo works without an editor process or an application server.

## Development

Run `npm test` for the clock, drivers, examples, scheduling, report and editor tests. To test the editor in Microsoft Edge, install Playwright in a separate development project. Set `PLAYWRIGHT_ROOT` to that project directory and run `node --import ./examples/register.mjs test/edge.mjs`. Use the same setup with `node test/journey-edge.mjs` for project editing and receipts. Test contexts are disposable.

See [releasing Scenario Lab](docs/releases.md) for automated publishing, recovery and consumer upgrades.

[MIT licensed](LICENSE) by TantaWowa.
