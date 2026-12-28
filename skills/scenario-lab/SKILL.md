---
name: scenario-lab
description: Run a connected app in Scenario Lab Studio, replay a saved calendar, fast-forward through the API, pause on a leased simulator for investigation or human control, resume or stop, and explain what the actors and app actually did. Use for scenario reproduction, device takeover, session history and evidence requests.
---

# Scenario Lab

Use the app repository's connected Studio, local sandbox and installed SDK.
Keep project actions, state names, routes and device access in the app bridge.

## Find the project

Read the app's local instructions and search for `scenario-lab`, `capabilities.json`,
`SCENARIO_LAB_PORT` and its Studio launch command. Reuse a running local
Studio. Otherwise start the app's adapter using its documented environment.
Use the app checkout and its port for the following commands.

```sh
lab=./node_modules/.bin/scenario-lab
export SCENARIO_LAB_PORT=5191
"$lab" --control status
"$lab" --control describe
"$lab" --control reports
```

Confirm the project, scenario, supported role, logical device and route.
Read `manualDevices`, `manualActions` and `manualBefore` for takeover support.
Leave another operator's active run alone. Keep private output local.

## Choose a visit

Preview a current scenario with `--scenario NAME` or use `--id SAVED_RUN`
for an archived plan. Add `--print` to inspect the entire preview. Find
the visit by actor, virtual date, device and intended action. Use its
`visitId`, which can differ from the day number.

```sh
"$lab" --control preview --id "$saved" --after "$visit" --operator agent
"$lab" --control start --preview "$previewId"
"$lab" --control status
```

Use the returned preview ID. A newer preview replaces it. For a known
schedule, `--control run` previews and starts it in one command with the
same arguments. A rerun starts a fresh sandbox. Fast-forward by choosing
an app-supported API or hybrid schedule. A device label on an API call
does not mean the app ran. Keep the same actor and logical device for
continuity. Avoid editing the original plan or forcing a login.

In Studio, open **Preview** or a saved **Report**, select the visit and
set a breakpoint in the details panel. Choose **Agent** or **Human**.
**Before** pauses after entry and before the pending action. **After**
pauses once that visit's work has been attempted. Use **Run**, then
**Live**. A visit breakpoint is independent of the result.

## Work on the paused device

Look for `job.manual`. Check the run ID, visit, phase, operator, actor,
virtual time, device name, simulator ID and local cutoff. Use only that
active lease. The local `leaseFile` points to Device Deck credentials.
Pass the file privately to the project's existing device tooling. Never
print, copy or export it. Do not take a second lease, restart the app,
advance the clock or restore snapshots. Respect the cutoff.

For a read-only investigation inspect the existing screen, local app
readings, recorded traffic and sanitized client/server logs. Match the
run, actor and device. Distinguish wall time, simulator time and server
time. Note changes the app makes while the schedule is paused. Avoid
navigation, input, additional app requests, authentication probes,
assertions, polling for outcomes and repairs.

For human control point out the named simulator, pending action and
cutoff. Use the ordinary visible app UI when asked to act in this role.
Keep interactions separate from the observations you made on arrival.

## Hand over a paused visit

Use **Hand to human** or **Hand to agent** in Live, or use the active run
ID in the CLI. Only change the operator when requested.

```sh
"$lab" --control transfer --id "$active" --operator human
"$lab" --control status
```

The same visit, app, sandbox, device lease and cutoff stay in place.
Use `--operator agent` to hand control back. Keep the schedule paused.
When preserving a failure, record the current screen and time without
input. Report any change made by the app itself. Let the new operator
choose the next interaction or resume. For a recorded handoff, capture
only the relevant windows, sanitize logs and hide credential entry.

## Return control

Use **Resume scenario** in Live or one of the following with the active
run ID. Resume performs a pending action once or proceeds from a completed
visit. Stop ends the run with the facts collected so far.

```sh
"$lab" --control resume --id "$active"
"$lab" --control stop --id "$active"
```

Follow the job through cleanup. Check the runner's release receipts for
the simulator and sandbox. Do not leave an unattended device held.
Report the seed, plan, visit, operator actions, naturally observed state
and errors, missing evidence and uncertainties. Link the Studio preview
and exported report. Exclude credentials, device lease details, raw
tokens, personal information and private local paths from shared assets.
