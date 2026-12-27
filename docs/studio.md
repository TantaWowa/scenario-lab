# Edit a project in local Studio

Studio lets you edit a journey, preview the same schedule as the CLI and trace a failed check to a recorded value. The walkthrough uses the bundled festival project and its in-memory driver. It requires no device or external service.

## Open the example

Use Node.js 22.15 or later and a POSIX shell. Start in an empty directory. Install a pinned development dependency and copy the project into editable files.

```sh
npm init -y
npm install --save-dev --save-exact @tantawowa/scenario-lab@0.2.8
examples=node_modules/@tantawowa/scenario-lab/examples
cp "$examples/definitions.json" "$examples/capabilities.json" .
lab=./node_modules/.bin/scenario-lab
SCENARIO_LAB_PORT=0 "$lab" --studio --definitions definitions.json --capabilities capabilities.json
```

From a clone, use a fresh workspace under the repository root instead.

```sh
mkdir -p .local && mkdir .local/festival && cd .local/festival
cp ../../examples/definitions.json ../../examples/capabilities.json .
lab=../../lab.mjs
SCENARIO_LAB_PORT=0 node "$lab" --studio --definitions definitions.json --capabilities capabilities.json
```

Open the printed loopback URL. Stop the process with Ctrl+C. Running `--studio` alone opens the simulation templates. Its Import button reads simulation plans. To open your own [editable project](definitions.md), pass its two file paths when starting Studio.

## Try one change

1. In **Opening weekend**, select the 19:00 visit on 28 February. Change **seconds** and the expected **position** to 600. Leave **player** checked. Choose **Apply changes**. The preview updates before anything runs.
2. Choose **Save changes**, then **Reopen**. Run the fixture and expand Jo’s TV visit in **Receipts**. The driver reads back 600 seconds. Edit only the expected position to 500, save and run again. The failed check links to the reading in `run.json`. Restore the desired value before committing.
3. Use the title menu to run a single scenario or a campaign. In **Calendar**, choose a participant, route and decision model. Required steps keep their other participants. For a long campaign, enter a day and press Enter to jump there. Saving a campaign keeps its start, duration and seed. Other preview options stay in the tab.
4. To compare the saved plan, choose **Download plan**. Use the flags under **Compare with CLI** with the same files. For the default campaign, stop Studio and run the following in the same shell.

```sh
node "$lab" --definitions definitions.json --capabilities capabilities.json --campaign festival --print > cli.json
cmp cli.json /path/to/downloaded/plan.json
```

## Build a report

In **Receipts**, choose **Build report**. The timeline and reviewed evidence open in a new tab. Select a day, search for a visit or open **Failed** to compare the first observation with the plan. **Recorded run** switches between runs from this Studio session.

1. Choose **Add section**, give it a name and set its position. In **Add view**, choose a trend, breakdown, total, count, comparison, transition, timeline or evidence list.
2. Select the table and fields. For example, group a breakdown of visits by device. In a transition, match the same actor and item, require a change in device and compare the previous reading with the next one. Use Tab to reach controls, Enter to apply and Escape to cancel. Use **Edit** to move a view to another section or position.
3. **Save layout** downloads a JSON definition. Use **Open layout** to restore it. **Export HTML** downloads a standalone copy with observations and available reviewed media. Check its contents before sharing.

Studio applies session filters to the original session IDs. Keep saved layouts with these IDs private. For journeys with recorded locations, the standalone report replaces session IDs with numbered labels after calculating the results.

To compare existing runs, launch Studio with one [report input](reports.md) per run. The optional definition can include project field declarations and an initial layout. Keep the same declarations when opening saved layouts.

```sh
node "$lab" --studio --report reports/opening --report reports/repeat --report-definition layout.json
node "$lab" --report reports/opening --report-definition layout.json --html > opening.html
```

## Author a case

- In **Personas**, create or duplicate a profile. Choose a goal, interests, devices and a default route. Add routines with UTC times and daily probabilities. **Generate** uses a seed to vary the selected profile’s interests and routine times and chances. Assign the new profile to a participant.
- In **Scenarios**, add participants and required steps. Select an action, device, parameters, earlier prerequisites, comparisons and capture points. The project’s capabilities supply the choices. Use Tab to move, Space to toggle a checkbox, Enter to apply and Escape to cancel.
- In **Campaigns**, schedule scenarios and give shared participants the same ID. Resolve validation errors before saving or running. Review the definitions diff and commit it with the regression. Keep generated reports and private data out of Git.

## Revisit a recorded screen

1. Edit a required step. Under **Screenshot**, choose a **Capture point** such as **paused · player**. Choose **Deferred** to record the destination without taking a picture, **Immediate** for a screenshot during the visit or **Disabled** to skip both. **None** removes the request. A state snapshot is a separate check.
2. Save and run. Choose **Receipts → Build report → Capture points** or expand a timeline visit. Inspect the original source, virtual time and screen. With a [local replay driver](locations.md#connect-studio), Studio also shows permitted route values, observed playback state and compatible devices. The bundled in-memory fixture cannot operate a device.
3. Select the original device or a second one. **Current state** recreates the destination against today's sandbox. **Original checkpoint** is available only when the driver can recover that visit's history. Choose **Reopen only** to verify the destination, or **Reopen and capture** to collect a reviewed image. Choose **Refresh** after reconnecting a device.
4. A later attempt keeps its own time, target device, source visit and provenance. A failed attempt adds no screenshot. It cannot change the original outcome. **Export HTML** includes these supplemental records and reviewed pictures. The file opens offline with no device controls.

## Connect an application

The CLI includes an in-memory driver for the `lantern` fixture. Other projects can edit and preview immediately. Supply a trusted driver factory in your application to enable **Run project**.

```js
import { studio } from '@tantawowa/scenario-lab/studio'
import { createDriver } from './test-driver.mjs'

const server = studio({
  definitions: 'testing/definitions.json',
  capabilities: 'testing/capabilities.json',
  folder: 'reports',
  createDriver
})
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port))
```

`createDriver(plan)` returns a fresh [journey driver](definitions.md#connect-an-existing-driver) or a promise for one. Its input omits expected values. Keep sandbox selection, credentials, action implementations and independent readings in trusted project code. Never turn a configuration value into a command or destination. Declare a new action only after implementing it. Use non-sensitive aliases and redacted observations.

Studio only saves the selected definitions file. Capabilities are read-only. Use regular files and directories without links. If either file changes on disk, review the external edits before reopening and reapplying your changes. Each completed run writes `plan.json` and `run.json` in a fresh subdirectory of `reports` or the folder selected at launch with `--reports`.
