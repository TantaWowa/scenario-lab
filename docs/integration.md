# Integrating a project

Scenario Lab can run a population through a year of activity on one calendar. Your driver connects that calendar to the application, service and database. It also preserves the session and local state for each combination of person and device.

Start with two people, two devices and one shared change in a local sandbox. For example, let an organiser change a service time on the web. Switch to a volunteer’s phone and read the updated rota. Advance a week, return to the organiser’s saved session and check the next service. Once this works, repeat the routine across the year.

- [Move the clocks together](#move-all-relevant-clocks) so time passes for the client and the service between visits.
- [Switch user and device contexts](#reuse-a-device) so returning users keep their own data and location.
- [Route routine visits through the API](#route-visits) and open the app at milestones to inspect screens and notifications.

Choose the entry point that matches how you define the test.

| Test source | How to execute it |
| --- | --- |
| [JSON definitions and capabilities](definitions.md) | Use `planJourney` to validate the schedule and [`runJourney` with your driver](definitions.md#connect-an-existing-driver) to record observations. For editing and execution in [Studio](studio.md#connect-an-application), supply `createDriver`. |
| Simulation template | Register a project, run `study` and convert the result with `scenarioFor`. Pass input events to [`drive`](#choose-an-execution-mode) and verify the effects separately. |
| Existing ordered script | Give `drive` the actors and input events directly. Use [`visitRoutes`](#route-visits) to choose which actions need a client. |

For a complete example before writing a driver, follow the [quick start](https://scenariolab.tantawowa.com/guide.html#start).

For deferred screenshots, connect the [local replay driver](locations.md#connect-studio) to the same project and session store. A report on its own has no device access.

## One project entry point

Keep the development dependency, scenario data and drivers in the project’s tooling. A useful layout is `tools/scenarios/` with a local entry point, editable definitions and the driver. Use `tools/scenarios/manual/` for project-specific debugging, such as handing a real screen to an operator at a breakpoint. Keep native helpers in debug, simulator or instrumentation targets. Product builds need no Lab dependency.

Use `studio({ definitions, capabilities, createDriver })` from `@tantawowa/scenario-lab/studio`. For a custom calendar add a synchronous `plan(definitions, capabilities, options)` that returns the same structure as `planJourney`. Planning runs without devices. Studio holds the latest preview in memory. A client can pass the preview response’s `X-Scenario-Preview` header back as `previewId` when running. Studio rejects a stale choice. It opens a fresh driver for each run and calls its optional `close()` even on errors.

A headless tool can pass the same plan and driver to `runJourney`. Return facts and media from `perform`. An optional `react(event, result, actor, context)` can return later visits with their own IDs, devices, routes and times. Their parent is recorded in the run. The original plan stays unchanged. Use `failureEvidence(event, stepId, error, context)` for a local screenshot on an action error. Project code decides whether to stop via an abort signal and how to interpret observations.

For a local timeline, `journeyActivity(plan, run, { labels, people })` joins planned visits with steps. Use distinct run folders for independent calendars. Put media beside the report. Pass the snapshot to `liveReport`, or use `livePublisher(folder, snapshot, { intervalMs, onError })` during a long run. Its snapshot callback receives `{ running }`. Await `stop()` in a finally block before publishing the last snapshot with `publish({ running: false })`. Keep custom comparisons and reports in project tools.

For a separate worker process, import `launchWorker` from the Studio entry point. Pass the prepared plan and `{ directory, signal, progress, pause, spawn }`. The project spawns its command with the supplied private plan and stop paths. The worker prints `Report <folder>`, `Manual <json>` and `Released`. It watches the stop file and its `.resume` and `.transfers` siblings. Studio cleans these files up on exit. The optional [manual control helpers](#manual-control-helpers) handle visit selection and the worker side of this protocol.

## Manual control helpers

Use either helper independently with your existing script or a Journey. During planning, call `selectManualVisit` only when the operator requests a breakpoint.

```js
import { selectManualVisit } from '@tantawowa/scenario-lab'

if (settings.manual) {
  const visit = selectManualVisit(plan.events, settings.manual, controls)
  const { phase, operator } = settings.manual
  visit.manual = { phase, operator }
}
```

The helper returns the original visit without editing the schedule. It rejects missing or duplicate IDs and mismatched actors, devices or timestamps. Pass `visitId` and `action` on each event, or `id` and `kind` on custom steps. Studio’s `manual.id` matches a nonempty string or a safe integer by its string form. The device and action must appear in `controls.manualDevices` and `controls.manualActions`. Choose `after`, or `before` for an action in `manualBefore`, and an `agent` or `human` operator. Apply project rules such as route eligibility before marking the visit.

In the worker, use the private `stop` path from `launchWorker` and the device cutoff in epoch milliseconds. Keep the live device details separate from the report.

```js
import { holdManualVisit } from '@tantawowa/scenario-lab'

const { visitId, actor, at, device, manual } = visit
try {
  await holdManualVisit(manual, { visitId, actor, at, device, name, until }, { stop, signal })
  if (manual.outcome !== 'resumed') controller.abort()
} finally {
  await releaseDevice()
}
```

The helper updates and returns `manual` with wall times `startedAt` and `endedAt`, an `outcome` and any `transfers`. The initial operator stays intact. Stop or signal cancellation wins over resume. A resume written before the cutoff counts even if read later. Otherwise the hold expires. The outcomes are `stopped`, `resumed` and `expired`. A worker hook or invalid transfer can interrupt the hold. The helper records `interrupted`, reports release once and rethrows the error.

The default worker prints `Manual <json>` and `Released`. To supply your own transport, pass `announce(details)` in the options. It receives no argument on release. Only send the live details Studio needs, including an optional private lease path when required. Keep credentials out of both arguments and save only the report. Your worker owns the device, commands, session checks and cleanup.

For commands during the pause, pass an optional `onPoll(read)` hook. Call the synchronous `read()` before and after asynchronous work to check the current `operator`, `transfers` array and `outcome`. Reject pending commands if control has ended or the operator or transfer count changed. Keep the hook short and observe the signal during device operations.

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

Use `kind: 'media'` for playback, downloads, title availability and editorial changes. See [Lantern Cinema](../examples/lantern.mjs). To schedule a required action, add a choice with `day`, `player`, `device`, `action` and optionally a media `title` ID and `seconds`. Set `attendance: 'rest'` to skip a day. A checkpoint selects the first matching event and requests a screenshot, video or note. Capture requests persist separately from evidence.

## Choose an execution mode

Decide, act, observe and continue. `drive` dispatches each scheduled action. Only await the mechanics needed to operate the next input. A sign-in form needs to exist before typing. A pause never needs a progress readback before the viewer switches devices.

```js
const run = await drive({ actors, events }, {
  advanceTo: at => clock.advanceTo(at),
  async perform(event, actor, id, { signal }) {
    const facts = await app.act(event, signal)
    return { facts }
  }
})
```

The engine records the actor, time, device, action, timing, available facts and any error. Optional `onStep` observers run without blocking dispatch. A failure leaves the next event in place. Use `react` for actor decisions and `release` for resource cleanup. Keep tokens, credentials and private user data out of events and observations.

### Route visits

`visitRoutes({mode, seed, sample, client, server})` selects a route for each visit. Choose `server-only`, `client+server` or a seeded `hybrid` sample. Pass the returned function as the `route` option to `drive`. Captures do not affect routing.

## Coordinate independent visits

Pass `{runners: 3}` to overlap actions at the same instant with disjoint actors and named `resources`. Unspecified resources serialize the visit. Keep the client session separate for every logical device. A runner ID describes a dispatch slot, never an account.

## Move all relevant clocks

Connect `advanceTo(iso)` to the virtual clocks needed to drive the app. `calendar({participants})` moves them together. The default speed skips idle time. Use a shared virtual timestamp for each batch. The clock never waits for a delivery receipt, an analytics queue or a server readback.

## Live activity

Start `studio({ folder, adapter })` on `127.0.0.1` and open `/live`.
The adapter supplies `project`, `name`, `controls`, `plan`, `preview` and
`launch`. An app with its own planner can skip template registration and
the separate saved-simulation `run` hook. The project supplies saved scenarios,
personas and editor choices through `controls`. Its `save(settings)` writes the
project files and returns updated controls. For each seed Studio calls
`plan(settings)` once and keeps the resulting plan in memory.
`preview(plan, settings)` presents the calendar as activity. The Run button
sends the preview ID. Studio passes the same plan to
`launch(plan, settings, signal, progress)`. Call `progress(id)` when the
report directory exists. Stopping signals cancellation and ends the batch.

For a replayable calendar, keep the plan in `plan.json` alongside
`activity.json`. Advertise `replay: true` in the controls. The adapter's
`replay(plan, activity, manual)` returns a prepared run from that schedule.
The bridge starts with fresh sandbox data and makes decisions at runtime.
Keep credentials and device storage out of both files.

If the bridge supports manual control, supply `manualDevices` and
`manualActions` in the controls. Studio sends the selected visit in
`settings.manual` with its ID, actor, timestamp and device. The app planner
selects the client route and marks the visit with `manual` in the preview.
For actions in `manualBefore`, pause after entry and before dispatch
when requested. Otherwise pause after the visit. The fifth argument to
`launch` is a callback. Call
`pause({visitId, actor, device, name, at, until, phase, operator}, resume, transfer)`
with a string visit ID, a lease cutoff in epoch milliseconds and the
initial operator (`agent` or `human`). Studio keeps the same pause
during a transfer. The optional `transfer` callback receives a list of
`{operator, at}` changes with wall timestamps. Save them as
`manual.transfers` alongside the original operator. Never export the
private device lease. Studio calls `resume` when the operator returns
control to the schedule. Handle cancellation and release the device even
if nobody returns. Call `pause()` when manual control ends.

Send `liveReport(runFolder, {labels, people, visits, summary, run, log})`
snapshots off the action path. Use the people replay format with visit
IDs, dates, actors, devices, action types and attempted flags. Refer to
optional local captures in `evidence` by filename. Set `run.running`
during execution and supply elapsed milliseconds in `run.elapsed`.
The final snapshot saves `activity.json` and `report.html` alongside local
media. **Reports** exports an interactive `index.html`, activity and referenced
files in a ZIP. Export uses the local `zip` command. Serve the unzipped
directory from any static host.

The app supplies its action catalogue with `roles`, `devices`, `routes` and
`parameters`. Studio offers the choices available to the selected person.
Combine the requested captures on the routine and person, then use
`requestedCaptures(steps, preferences, moments)` to map explicit moments
to planned visits. Each rule selects the first match unless `every` is true.
Capture work runs independently of the next input. If media is unavailable,
record that fact and leave the plan alone.

### Device capture

Create one `deviceCaptures(folder, guard)` per run. Keep the same device
object for each session. Supply a unique filename stem per capture and a
mutable visit record. The SDK attaches files to `visit.evidence` and records
unavailable media with `captureError` and a safe `captureNote`.

In a connected Journey editor, `createDriver(plan, { folder })` receives a
private staging folder. Pass it to `deviceCaptures`. Use the fourth argument
of `perform(event, actor, id, { step })` for the visit record and call
`media.stop(step)` in `release(event, id, { step })`. Return `close: media.finish`
so pending media and notes reach the receipt after the last action. Studio
keeps referenced files with the run and discards unused files. Only files
explicitly reviewed and marked `redacted: true` appear in shareable reports.

```js
import { deviceCaptures } from '@tantawowa/scenario-lab'

const media = deviceCaptures(folder, device => {
  const changes = device.ownerChanges
  return () => changes !== device.ownerChanges ? 'Device changed users' : undefined
})

for (const visit of visits) {
  const name = 'visit-' + visit.visitId
  if (visit.video) media.record(device, visit, name, { continuous: visit.video === 'recording' })
  media.mark(device, visit, visit.action, visit.at)
  await act(visit)
  if (visit.photo) media.screenshot(device, visit, name, 'after')
  media.stop(visit)
}
await media.finish()
```

The device supplies `screenshot(path, moment)` for PNG files and
`startRecording()` for video. Return a recording with a monotonic
`startMs` from `performance.now()` and `stop()` that hands over a temporary,
silent MP4. The optional `videoFrames` encoder uses FFmpeg and supplies
the encoded `durationMs`. Continuous recordings without a duration use
`ffprobe`. Protect sensitive screens in the device hook. The guard runs
at capture start and returns a function that can withhold the file by
returning a safe reason. It receives the screenshot result for stills.
For video it runs just before and after the device stops recording. Track
changes with a counter if a device can switch away and back to the same
user. Never include credentials or private paths.

`stop(visit)` schedules a short clip to finish after at least five seconds
of wall time. Continuous recording stays active until `finish()` after the
last action. Each `mark` uses the device recording clock and carries the
action and simulated date into the clickable table of contents. To use an
earlier measured attempt time, pass it as the fifth argument in milliseconds.
Clip windows can overlap without moving the chapter links.

## Respond to an app state

Publish labeled `sessionStates` and `sessionActions` in the app capabilities
and connected controls. Studio lets a persona choose one action and one
or more states that prompt it. A persona can omit the rule.

```json
{"whenStateAction":{"states":["locked","new"],"action":"usePasskey"}}
```

The JSON journey planner carries the rule onto the visit. Custom planners
should copy it too. Create one session handler per run and share it across
routes. Keep the same actor and logical device when switching routes.

```js
import { sessionActions } from '@tantawowa/scenario-lab'

const enterSession = sessionActions()

async function open(visit, record, app) {
  const opening = await app.open(visit)
  return enterSession(visit, record, {
    readState: () => app.state(opening),
    act: async action => app.state(await app.act(action))
  })
}
```

Use the current screen, local state or an ordinary response. The SDK records
the previous state, entry state, selected action, attempt time and returned
state on `record.session`. A thrown action leaves its attempt visible. Set
`initialAction` to an explicit entry action that takes precedence, or to
`null` for an entry with no automatic action. Omit it to use the persona
rule. If the app observes a new state later in the visit, update
`record.session.state` before the next visit. Supply `labels.sessionStates`
and `labels.sessionActions` to the report. The app can identify a loss or
recovery with `session.lost` or `session.recovered`. Keep missing states
unknown. Skip additional probes, retries and waits for evidence.

## Reuse a device

`deviceSessions({open,capture,registry})` pairs each actor with a logical device. Call `changeUser({actor,device,at,mode})` on a serialized device. It captures the outgoing profile before opening the next. `checkpoint()` captures the active one and returns a small registry with aliases, opaque profile keys, session presence and location availability. It contains no passwords or tokens. Keep it private. Restoring a registry requires the matching device-side data.

| Mode | App responsibility |
| --- | --- |
| `new` | Open a fresh isolated namespace. A known key cannot be overwritten. |
| `cold` | Relaunch with the existing session or signed-out state. Ignore the prior route. |
| `resume` | Restore both session and a saved location, including domain state such as playhead. |

Switch the entire user namespace, including cookies, caches and offline data. Keep late requests associated with the profile that issued them. Return the active profile from `open` and the profile, session presence and location availability from `capture`. Keep secrets on the device.

For Playwright, `browserSessions(browser,{origin,capacity:1})` uses one browser and isolated contexts. `await pool.changeUser(actor,device,at)` returns a page. `changeSystemTime(iso)` sets that context’s fixed browser time. Capacity bounds active pages. Parked contexts retain browser storage in memory and need `pool.close()`. Persist navigation separately if required. Use loopback services and disposable profiles. This helper alone does not isolate a network.

## Fast duration events and evidence

```js
await advanceDuration({
  at: startedAt, seconds: 5400, first: 40, interval: 30, thresholds: [60, 120, 4860], maxSamples: 5,
  clock,
  async sample({at, elapsed, final}) {
    await player.advanceTestSample({at, position: start + elapsed, paused: final})
  }
})
```

Set `thresholds` to required elapsed seconds in the activity, up to the exact duration. The runner sorts and deduplicates them, preserves the first regular sample and always delivers completion once. A limit of one selects completion alone. If the limit cannot fit the required points, the run fails before advancing. Omit `maxSamples` for regular intervals plus any extra thresholds. Record the start separately.

### Sampling and observed reports

Select a small number of moments for screenshots or video. Protect credential entry and keep raw media local. Use `attachObservations` to add metrics, notes, tables or selected captures to a saved simulation.
