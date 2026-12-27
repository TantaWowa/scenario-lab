# Integrating a project

Scenario Lab can run a population through a year of activity on one calendar. Your driver connects that calendar to the application, service and database. It also preserves the session and local state for each combination of person and device.

Start with two people, two devices and one shared change in a local sandbox. For example, let an organiser change a service time on the web. Switch to a volunteer’s phone and read the updated rota. Advance a week, return to the organiser’s saved session and check the next service. Once this works, repeat the routine across the year.

- [Move the clocks together](#move-all-relevant-clocks) so time passes for the client and the service between visits.
- [Switch user and device contexts](#reuse-a-device) so returning users keep their own data and location.
- [Route routine visits through the API](#route-visits) and open the app at milestones to inspect screens and notifications.

Choose the entry point that matches how you define the test.

| Test source | How to execute it |
| --- | --- |
| [JSON definitions and capabilities](definitions.md) | Use `planJourney` to validate the schedule and [`runJourney` with your driver](definitions.md#connect-an-existing-driver) to check observations. For editing and execution in [Studio](studio.md#connect-an-application), supply `createDriver`. |
| Simulation template | Register a project, run `study` and convert the result with `scenarioFor`. Pass input events to [`drive`](#choose-an-execution-mode) and verify the effects separately. |
| Existing ordered script | Give `drive` the actors and input events directly. Use [`visitRoutes`](#route-visits) to choose which actions need a client. |

For a complete example before writing a driver, follow the [quick start](https://scenariolab.tantawowa.com/guide.html#start).

For deferred screenshots, connect the [local replay driver](locations.md#connect-studio) to the same project and session store. A report on its own has no device access.

## Install and link

Use Node.js 22.15 or later. For a released version, replace `VERSION` in `npm install --save-dev --save-exact @tantawowa/scenario-lab@VERSION` with an exact version. Commit both `package.json` and `package-lock.json`. Run `npm ci` in CI. To upgrade, change the version with the same command and review both files. To roll back, restore both files from the earlier commit and run `npm ci`.

Keep an existing Git submodule when you need an audited commit before release. Its relative imports and `node tools/scenario-lab/lab.mjs` still work. The CLI, loopback editor and reports use Node.js and web assets. They need no native installer or mobile runtime dependency.

### Test a checkout before release

In a disposable npm project, run these commands in a POSIX shell. Check the dry run for unexpected files, especially local settings, private fixtures and reports. The local install pins the tarball path and integrity, so keep the archive available for `npm ci` in this project.

```sh
checkout=/absolute/path/to/scenario-lab
npm pack "$checkout" --dry-run
archive=$(npm pack "$checkout" --silent)
npm install --save-dev --save-exact "./$archive"
./node_modules/.bin/scenario-lab --project lantern --id cinema
./node_modules/.bin/scenario-lab --studio
```

Open [the editor](http://127.0.0.1:5191) and choose Reports, or open `reports/cinema/replay.html` directly. Plans and reports resolve from the directory where you run the command. Stop the editor with Ctrl+C.

### Iterate without changing the pin

From the consumer project, use a temporary npm prefix for the checkout link. The command leaves both tracked package files unchanged.

```sh
checkout=/absolute/path/to/scenario-lab
prefix=$(mktemp -d)
mkdir -p "$prefix/lib/node_modules"
npm_config_prefix="$prefix" npm link --no-save --package-lock=false --ignore-scripts "$checkout"
./node_modules/.bin/scenario-lab --project lantern --print
```

After testing, run `npm ci` to reinstall the locked dependencies. You can then remove the temporary prefix.

## Keep the boundary small

| In Scenario Lab | In the application repository |
| --- | --- |
| Seeded turns, intent scoring, calendars, ordered dispatch | User goals, actions, content, feature changes and invariants |
| User and logical device keys, restore modes | Session storage, navigation, cleanup, login and screenshots |
| Time coordination and duration samples | Test clocks, database time, player hooks and telemetry |
| HTML, playback ranges and reports | Redaction, labels, evidence retention and publication |

For a custom simulation template, create a private entry module. Call `registerProject(project)` from `@tantawowa/scenario-lab` before `await import('@tantawowa/scenario-lab/cli')`. For a local editor, import `studio` from `@tantawowa/scenario-lab/studio` and start `studio({ folder, adapter })` on `127.0.0.1`. For a submodule use `./tools/scenario-lab/index.mjs`, `./tools/scenario-lab/lab.mjs` and `./tools/scenario-lab/studio.mjs` respectively. Only the standalone CLI and studio load the bundled examples automatically.

Copy [the small workshop definition](../examples/workshop.mjs) into your project and change its IDs, people, actions and rules. Every routine has a visit chance, local hour expressed in UTC, time budget in seconds and preferred action. Each person needs a stable ID, a name, a persona that references a routine, interests and devices. Activity weights in `available(state, day, person)` restrict choices. The state holds the last day of each action. `afterAction(state, kind, day)` can update additional fields. Use a descriptive `profile` field only when useful. Intent scoring uses each person's stated goal.

Use `kind: 'media'` for playback, downloads, title availability and editorial changes. See [Lantern Cinema](../examples/lantern.mjs). To schedule a required action, add a choice with `day`, `player`, `device`, `action` and optionally a media `title` ID and `seconds`. Set `attendance: 'rest'` to skip a day. A goal checks minimum and maximum counts, optionally within a day range and for one user. A checkpoint selects the first matching event and requests a screenshot, video or note. Capture requests persist separately from evidence.

## Choose an execution mode

Call `study(plan)` for the deterministic simulation and `scenarioFor(ledger)` for ordered events. Only drive events that represent inputs. Derived outcomes such as an expected refresh should become assertions when the system owns the decision. Keep the original seed, dates and actions for comparisons. Never substitute a direct API action for a failed UI action.

Use the same project definition for either scope. For example, a workshop with one starter member can generate three more and run just the starter or the whole group.

```js
import { registerProject, template, generatePeople, study, scenarioFor, drive } from '@tantawowa/scenario-lab'
import workshop from './workshop.mjs'

const plan = template(registerProject(workshop))
plan.seed = 97
plan.scenario.players.push(...generatePeople(plan, 3))
for (const scope of ['v01', 'all']) {
  const script = scenarioFor(study({ ...plan, scope }))
  script.events = script.events.filter(({ action }) => Object.hasOwn(workshop.actions, action.kind))
  const sandbox = await startFreshWorkshop()
  const run = await drive(script, {
    advanceTo: (at) => sandbox.advanceTo(at),
    async confirm({ actor }) {
      await sandbox.selectMember(actor)
      return { actor: await sandbox.currentMember(), at: await sandbox.readTime() }
    },
    async perform({ action }) {
      await sandbox.apply(action)
      const facts = await sandbox.readBooking()
      return { facts, passed: await sandbox.matches(action, facts) }
    }
  }, { requireConfirmation: true })
  console.log(scope, run.coverage, run.passed)
}
```

The application supplies `startFreshWorkshop()` and its sandbox. Keep those hooks outside the serializable plan. Each event has an actor key, zoned `at` and action. Both `confirm(event, actor, id)` and `perform(event, actor, id)` receive the registered actor and dispatch ID alongside the event. Read the active identity and clock from the target after switching, even when consecutive timestamps match. A mismatch stops the run before the action. Set `requireConfirmation: true` to stop even when the hook is missing. Existing adapters that omit both run without this check.

Return a nonempty `facts` object from an independent readback, plus optional `image` or `video`. Return `passed: false` when the observation contradicts the expected result. Use `onStep` in the options to save each step. Keep the original script for comparison.

- `coverage.planned` counts the events supplied to `drive`, including those left after an early stop. Each dispatched step has a zero-based `planIndex` into that input.
- `coverage.attempted` counts calls to `perform`. A failed clock or identity check leaves `step.attempted` false.
- `coverage.observed` counts attempts with a receipt, including failed expectations. Check `step.observed` before using facts. Diagnostic captures from `failureEvidence` do not count. Check `run.passed` and `step.error` for failures.

Optional `react` events carry a `parent` dispatch ID instead of a plan index. Their attempts and observations stay on those steps and never inflate the original plan's coverage.

### Targets

- **Server only** — reset disposable data, authenticate through that service, execute the action and independently read the stored result.
- **Client + server** — reserve a test device, use the actual app, capture a screen reading and correlate the request with a server readback by user, subject, kind and time. Record how the client was operated, including direct calls to app actions, high-level UI input and substituted media samples.
- **Hybrid** — share one sandbox and clock across direct API and app visits. Keep API credentials separate from each device’s session, cache and offline queue. Only the app should update that device’s state.
- **Studio** — supply a local adapter with `{project, name, async run(id, progress)}`. Read the saved plan from the report directory, call `progress(day)`, write actual results with `attachObservations(directory, observation)` and return a boolean. The local editor serializes these checks. Credentials stay outside the plan and report directories.

### Route visits

Use `visitRoutes` with the existing runner. Start a fresh sandbox for each comparison mode, then keep it for the full history. Here `api` and `app` are your drivers for that same service.

```js
import { drive, visitRoutes } from '@tantawowa/scenario-lab'

const route = visitRoutes({ mode: 'hybrid', seed: script.seed, sample: 0.1, client: 'Edge' })
const target = (event) => event.mode === 'server-only' ? api : app
const run = await drive(script, {
  advanceTo: (at) => sandbox.advanceTo(at),
  confirm: (event) => target(event).confirm(event),
  perform: (event) => target(event).perform(event)
}, { route, requireConfirmation: true })
```

- `server-only` and `client+server` keep every visit on the selected path. In `hybrid`, use `force: 'server-only'` or `force: 'client+server'` for a required path. Otherwise `milestone: true` or a nonempty `captures` list selects the app. Add a short `reason` to explain a requirement or milestone.
- Remaining visits use a stable draw per seed, actor, device and instant. The sample fraction defaults to 0.1. Zero leaves only required client visits and milestones. One selects every eligible visit. A stable `visitId` replaces the instant for sampling related actions together. Apply the same requirements to all actions in that visit. Keep random device session IDs separate.
- Call `route(event)` directly for a preview. It returns `{mode, platform, reason}`. For a client the platform comes from `event.platform`, then `client`, then `device` or `action.device`, defaulting to `Client`. Use `server` to rename the default `API` target.
- `drive` passes the selected fields to the adapter and saves them on the step, including failures and reactions. Return observed `mode` and `platform` alongside the identity or facts when available. A mismatch fails the step. Let client errors propagate. The runner never retries them through the API. Check `attempted` and `observed` before counting any route as evidence.

Set `PLAYWRIGHT_ROOT` to a project with Playwright and run `node test/hybrid-edge.mjs`. The loopback journal runs seven visits per mode and compares stored entries after each. Two isolated Edge contexts exercise expired sessions and a queued edit. A phone retains its old cache and draft through a direct server write and a sampled tablet visit. The app reconciles them on reconnect. The server-only control defers the draft until the same point and provides no browser evidence.

## Coordinate independent visits

`drive` uses one runner by default. Set `runners` to a positive integer and declare the resources each visit uses. Only adjacent visits at one instant can overlap. The following group runs on two separate devices and an API connection. The last visit waits for all three.

```js
const at = '2027-03-19T09:00:00Z'
const events = [
  { at, actor: 'jo', device: 'phone', milestone: true, resources: ['phone'], action: 'mark' },
  { at, actor: 'sam', device: 'tablet', milestone: true, resources: ['tablet'], action: 'mark' },
  { at, actor: 'may', force: 'server-only', resources: [], action: 'mark' },
  { at, actor: 'sam', action: 'collect' }
]
const route = visitRoutes({ mode: 'hybrid', seed: 97 })
const run = await drive({ actors, events }, adapter, { route, runners: 3, timeoutMs: 60_000 })
```

- `resources: []` declares independent work. Use the same key on all visits that share a physical device, session, conversation or other mutable state. Give a visit multiple keys when needed. A repeated actor always waits, even across devices. Omit `resources` to run a visit alone, for example a change visible to everyone. The runner never skips past a conflict to fill a slot.
- One calendar advances and verifies the time before dispatch. Each batch waits for all visits and their cleanup. Step IDs, `onStep` calls and reaction insertion follow the plan's time and input order, even if visits finish in reverse. For overlapping activities, use `advanceDuration` with a planning calendar and add its samples as dated events. Only the coordinator should move the live clock.
- `confirm`, `perform`, `react` and `failureEvidence` receive an extra final argument `{runnerId, signal}`. Runner IDs are one-based slots that can change on a later visit. Use isolated drivers, one `deviceSessions` instance per physical device, and logical profiles keyed by actor and device. Keep route and identity checks in place.
- Multi-runner visits have a 30-second wall deadline by default. A single runner has no deadline unless you set `timeoutMs`. Pass `signal` to cancellable operations. Implement `async release(event, id, {runnerId, signal})` to drain or cancel requests, invalidate late replies and free the device, including after partial setup. Cleanup is awaited even when the signal has aborted. Give it its own reliable shutdown path. JavaScript cannot terminate an uncooperative external operation.
- A timeout or failed release stops the run. A failed multi-runner visit lets its current peers settle and blocks the next batch. Only a single runner can opt into `continueAfterFailure` for an action error. A failed client visit stays on its selected route.
- Each step records `runnerId`, monotonic `startMs` and `endMs` relative to the run, and rounded `elapsedMs`. The run's `elapsedMs` includes clock changes, cleanup and callbacks.

Run `node lab.mjs --compare-runners 3` for the [reading club example](../examples/runners.mjs). It writes and reads temporary per-person files, compares the serial and concurrent histories, then delivers a late client acknowledgement. `peak` counts in-flight operations. `overlapMs` measures the common wall time of the first two file operations. The example simulates the devices and API. Wall times vary across runs.

## Move all relevant clocks

Use UTC instants with timezones and a monotonic wall clock for the runner's own deadlines. `calendar({participants,speed})` drains pending work, advances participants, checks optional `readTime()` and waits for `settle()`. A speed of zero advances as soon as dependencies finish. Positive values cap the multiplier. Advancing time never rewinds a live run. Reset the fixture for a fresh timeline.

```js
const clock = calendar({participants:[accounts, api, database, device]})
await clock.advanceTo('2027-03-01T09:00:00.000Z')
```

Each participant implements `advanceTo(iso)`. For clocks that keep ticking, measure skew and enforce a bound in the adapter. Compare the app’s event time and actual database timestamp as well. Log receipt time separately. Quiesce old work before switching identity. Keep shared time still until every active participant acknowledges. If two durations overlap, schedule each sample in timestamp order or serialize the visits.

Use `verifyClock` at the start, at each progress sample and at completion. Supply actual readings for the same event, including an independent read of the saved row. Use zoned times with millisecond precision.

```js
const receipt = verifyClock({
  at: expectedAt,
  readings: { reported: event.at, received: service.receivedAt, stored: row.createdAt },
  toleranceMs: 10
})
```

The receipt contains `at`, a copy of `readings` and `maxDriftMs`, the difference between the earliest and latest instant including the scheduled time. Keep the largest value across the run. The default tolerance is zero. Missing or invalid timestamps and excessive drift throw. Only include clocks the adapter actually observes. A driver cannot verify a clock by echoing its scheduled time.

A Node child can opt into `preload` from `lib/child.mjs` via `fork(entry, [], {execArgv:['--require',preload], env:{...localEnvironment, NODE_ENV:'test', SCENARIO_CLOCK:'isolated-child'}})`. Use `moveChild(child,offsetMs)` with forward offsets. It changes the child's JavaScript date, which continues ticking. It leaves OS clocks, native timers, browser contexts, external authentication and database functions alone. Use a process-local injected clock or isolated database for each remaining dependency. The driver must reject unexpected environments and network destinations, especially external identity, mail, billing and analytics services.

## Reuse a device

`deviceSessions({open,capture,registry})` pairs each actor with a logical device. Call `changeUser({actor,device,at,mode})` on a serialized device. It captures the outgoing profile before opening the next. `checkpoint()` captures the active one and returns a small registry with aliases, opaque profile keys, session presence and location availability. It contains no passwords or tokens. Keep it private. Restoring a registry requires the matching device-side data.

| Mode | App responsibility |
| --- | --- |
| `new` | Open a fresh isolated namespace. A known key cannot be overwritten. |
| `cold` | Relaunch with the existing session or signed-out state. Ignore the prior route. |
| `resume` | Restore both session and a saved location, including domain state such as playhead. |

Stop the old player, drain outstanding writes, detach observers and swap the entire user namespace, including cookies, databases, caches and queued offline data. Each client implements `open({profile,actor,device,mode,at,restart,visitId})` and returns observed `{profile,at,session,restored}`. Implement `capture` to persist local state and return `{profile,session,hasLocation}`. Both hooks can also report `actor`, `device` and `visitId`. A mismatch stops the switch. Release the device in `finally` and reset it after a failed switch.

Keep the `visitId` from `open` or `changeUser` with each request when dispatching it. Before applying a reply, check its independently observed account alias and local profile. The ID expires at checkpoint or switch, even when returning to the same profile at the same time. A profile alone cannot confirm the signed-in account. See the [device example](../examples/device.mjs).

```js
const { visitId } = await pool.changeUser(visit)
const reply = await client.readAccount()
pool.assertCurrent({ visitId, actor: reply.actor, profile: reply.profile })
```

For Playwright, `browserSessions(browser,{origin,capacity:1})` uses one browser and isolated contexts. `await pool.changeUser(actor,device,at)` returns a page. `changeSystemTime(iso)` sets that context’s fixed browser time. Capacity bounds active pages. Parked contexts retain browser storage in memory and need `pool.close()`. Persist navigation separately if required. Use loopback services and disposable profiles. This helper alone does not isolate a network.

## Fast duration events and evidence

```js
await advanceDuration({
  at: startedAt, seconds: 5400, first: 40, interval: 30, thresholds: [60, 120, 4860], maxSamples: 5,
  clock,
  async sample({at, elapsed, final}) {
    await player.advanceTestSample({at, position: start + elapsed, paused: final})
    await receipts.expect({at, position: start + elapsed, final})
  }
})
```

Set `thresholds` to required elapsed seconds in the activity, up to the exact duration. The runner sorts and deduplicates them, preserves the first regular sample and always delivers completion once. A limit of one selects completion alone. If the limit cannot fit the required points, the run fails before advancing. Omit `maxSamples` for regular intervals plus any extra thresholds. Record the start separately.

Run [the clock example](../examples/clock.mjs) with `node examples/clock.mjs`. It compares a synthetic 90-minute activity at 30-second intervals (180 samples) with five samples. Both runs check a short-lived token at expiry, leap-day rollover, 90% progress and completion using an isolated in-memory SQLite database. The output includes actual wall time, maximum drift and matching checkpoints. A third run deliberately freezes the database timestamp and must fail on the first progress write. SQLite uses an injected function here. Built-in database clocks, external identity providers and the host clock stay on real time.

For a quiz, workout or reading interval, send the same samples to the app’s timer. `samples` models playback, pauses, backgrounding, stalls and seeks. Accelerated samples cannot prove decoding, buffering, ad delivery or real-time heartbeat behavior over the entire duration. Decode a short real segment and test a separate real-time control.

### Sampling and observed reports

Use `captures({first:true,days:[30,90],every:20,actions:['finish']})` as a predicate on `{index,day,action,firstVisit,failed,sensitive}`. Indices and days start at one. Capture failures even between milestones. Pass `sensitive:true` for credential screens to suppress screenshots even on failures.

`renderEvidence({title,description,tracks})` returns standalone HTML. Each track has a `platform`, `mode` (`server-only`, `client+server` or `hybrid`), `wallMs` and `steps`. Use `planned: run.coverage.planned` to preserve the original denominator after an early stop. It defaults to the number of steps without a `parent`. Optional `metrics` pairs use `[value, label]`.

| Event fields | What to provide |
| --- | --- |
| `day`, `at`, `actor`, `name`, `status` | Day number, zoned ISO instant, actor alias, display title and result such as `passed` or `failed`. Supply `device` and a short `action` for filtering. |
| `mode`, `platform`, `reason` | Required on each hybrid event. Give the actual route (`server-only` or `client+server`), target and reason. A single-mode track supplies defaults for mode and platform. |
| `attempted`, `observed`, `parent` | Preserve the runner's values, including `false` for missing receipts. A failed check with a receipt is still observed. Without flags, passed and failed steps count as observed. Follow-up actions stay out of the planned denominator and observed numerator. |
| `clockGapMs`, `renewed`, `wallMs` | Peak measured clock difference, boolean renewal result and elapsed event time. Omit unknown measurements. |
| `capture`, `frames`, `clip` | Supply `skipped` for a deliberate omission and `missing` for a capture that failed. Actual frames or a clip imply `captured`. By default, a client attempt without media reads as missing. Server-only steps skip media. |
| `facts`, `proof` | Optional `[label, value]` pairs for the summary and expandable receipts. |

Record the client once. Align its start to the runner's monotonic timer and call `clipRanges(steps,durationMs,{offsetMs})` on the measured `startMs` and `endMs` values. Assign each returned range to the matching event's `clip`. A server-only or sensitive step, an absent interval or a range outside the recording yields `null`. Check the first and last clips in Edge.

Review the **entire** recording before embedding it as `track.movie`. A clip only controls playback. Exclude or redact private entry at the source, and check aliases, labels, receipts and captions. Use embedded MP4 and PNG, JPEG or WebP data URLs. Keep access controlled.

Run `node test/evidence-edge.mjs` with `PLAYWRIGHT_ROOT` pointing to a project with Playwright installed. It generates a local recording and checks mixed routes, filters, mobile widths and playback ranges in Edge.

## Before a long run

1. Sign in, create a second account, start a guest and return to the first. Sign out, restart and verify both other identities. Verify server-side identity on every switch.
2. Resume one item across two profiles. Check the initial position, every requested sample and the final server value. Exercise both restore modes and a token boundary.
3. Run a small server-only control and a small connected run. Check event ordering, duplicate IDs, unexpected extra stops and clock drift. Preserve failing cases.
4. Pin the adapter revision and record which checks passed on each platform. Only enable proven platforms. Reset the sandbox, release devices in cleanup and compare final positions with the plan.
