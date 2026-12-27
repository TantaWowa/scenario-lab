# Scenario Lab

Run one person through a week or a small cast through a year. Give them goals and devices, decide which moments must happen and let a seeded model choose the rest. Replay a day, inspect one person’s history and compare a planned event with a receipt from the system you tested.

The core runs on Node.js 22.15 or later with no runtime dependencies. The local decision model scores words in each goal against examples you supply. It makes no model API calls. The runner advances in time order so behavior depends on previous visits, state and time. It doesn't measure load capacity.

## Try it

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

## What ran?

| Execution | What the result shows |
| --- | --- |
| Simulation | Decisions, expected session transitions and planned captures. This is what the commands above generate. |
| Server only | Your adapter calls an isolated service, moves its clock and verifies stored effects. |
| Client + server | Your adapter operates a running application and collects both app readings and independent server receipts. |

The latter two need your application’s integration. A simulated refresh gives no evidence that a real token rotated. A capture request becomes evidence only when a driver supplies the image or recording.

## Connect an application

Pin this repository as a development dependency or submodule. Keep project definitions, test accounts, private fixtures and platform drivers in the consuming repository. Importing the library registers no projects and starts no services.

```js
import { registerProject, template, study, scenarioFor } from './tools/scenario-lab/index.mjs'
import project from './testing/project.mjs'

registerProject(project)
const plan = template(project.id)
const result = study({ ...plan, days: 120, seed: 42 })
const script = scenarioFor(result)
console.log(script.events.length)
```

The [integration guide](docs/integration.md) covers session switching, server and database clocks, accelerated duration events, browser isolation, evidence and the preflight checks to run before a long test. The [device example](examples/device.mjs) exercises both restore modes with an in-memory app. Run it with `node examples/device.mjs`.

## Development

Run `npm test` for the clock, drivers, examples, scheduling, report and editor tests. To test the editor in Microsoft Edge, install Playwright in a separate development project. Set `PLAYWRIGHT_ROOT` to that project directory and run `node --import ./examples/register.mjs test/edge.mjs`. Test contexts are disposable.

[MIT licensed](LICENSE) by TantaWowa.
