# Record a visit and request a screenshot

A capture point names the moment after an action while the same client session is still active. A project supplies its supported destinations and one driver. A tester selects a point and timing in [the scenario](definitions.md). Older journeys can keep using `captures` for required state snapshots.

## Try a deferred request

From the repository root, copy the festival definitions and request a deferred screenshot of the paused player.

```sh
node --input-type=module <<'JS'
import { readFileSync, writeFileSync } from 'node:fs'
const data = JSON.parse(readFileSync('examples/definitions.json'))
const watch = data.scenarios.premiere.events[1]
delete watch.captures
watch.capture = { point: 'paused', timing: 'deferred' }
writeFileSync('draft.json', JSON.stringify(data, null, 2), { flag: 'wx' })
JS
node lab.mjs --definitions draft.json --capabilities examples/capabilities.json --scenario premiere --print
node lab.mjs --definitions draft.json --capabilities examples/capabilities.json --scenario premiere --id paused
node lab.mjs --report reports/paused
```

The preview matches `reports/paused/plan.json`. The receipt records the fixture’s actual film and position. Choosing `immediate` on this in-memory fixture fails the capture check because it has no screenshot provider. Use a fresh ID for each run. Installed projects can use `npx scenario-lab` and the [packaged sample files](studio.md).

## Declare destinations once

Derive the supported subset from the app’s normal routes. Keep existing navigation, permissions and screens in the app. In [capabilities.json](../examples/capabilities.json), `actions.play.points` maps `paused` to `player`. The destination declaration looks like this.

```json
{
  "destinations": {
    "shelf": { "devices": ["phone", "tv"] },
    "player": {
      "devices": ["phone", "tv"],
      "params": ["film"],
      "state": { "seconds": { "type": "number", "min": 0, "tolerance": 1 } }
    }
  }
}
```

- Omit `devices` to support all project devices. Route parameters reuse the action’s typed inputs and must match exactly. Keep strings to public aliases of up to 128 ASCII letters, digits, hyphens and underscores, starting with a letter or digit.
- Declare only safe dynamic fields. All declared fields must be observed. A state key matching an action parameter also checks that target. Other keys, such as a duration or media revision, establish a baseline on the first reading. Numeric tolerance is absolute and defaults to zero. Use the same units everywhere and measure the smallest useful tolerance on your devices.
- Reject invalid positions and changed or unauthorized content in the project driver. Compare the actual asset, duration and version where available. An unchanged ID and duration alone cannot detect a replaced asset.

| Selection | Client result |
| --- | --- |
| Omit `capture` | Existing behavior, with no location hooks |
| `disabled` | Skip reading and capture |
| `deferred` | Verify the visible destination now and retain its state without a screenshot |
| `immediate` | Verify before and after collecting a reviewed screenshot |

Enabled points use client visits in a hybrid plan. Explicit server-only visits stay on the server and record `server-only`. Neither disabled nor server-only requests earn a successful capture check. A wrong identity, screen, item or position results in `mismatch`. Missing capabilities at runtime, malformed readings and unreviewed media fail as `unavailable`. A capture failure leaves the action’s observations intact.

## Connect the driver

Use [runJourney](definitions.md#connect-an-existing-driver). Keep the project’s driver and checkpoint store local. No routing framework is required. Each hook receives a request and the runner context, including an abort signal when available.

1. In `confirm`, return the active actor, device, session alias and simulated time. Include a stable private `instance` if the process can change independently of the session. The driver must detect profile or process changes during each read.
2. Implement `readLocation({ runId, visitId, actor, device, session }, context)`. Correlate the response with this request. Return those IDs, the independently observed actor, device and session, the same private instance when provided, the simulated `at`, the visible `screen`, and the declared `params` and `state`. Read the frontmost destination and active item after navigation settles. Do not infer them from a tab selection, last command or planned target.
3. Keep private context in a project store keyed by the generated `runId` **and** `visitId`. The same visit ID can recur across runs. Bind each entry to its original actor, device, session, property, asset and virtual instant. Report `hasCheckpoint: true` only for an available sandbox snapshot. Never overwrite it with a later read. The IDs grant no access. Keep resolver inputs, signed URLs, credentials and history out of public links, plan fields, readings and media.
4. Implement `captureScreen(identity, context)` for immediate or later collection. Return a reviewed relative reference such as `{ file: 'stills/paused.png', redacted: true }`. Stage files privately until validation succeeds. After `saveJourney`, place only accepted files under the saved run directory. The [report](reports.md) reads PNG, JPEG and WebP screenshots from there.

The step carries its source visit, actor, device, session and scheduled `at`. Its `location` carries the measured virtual `at`, real UTC `observedAt`, status, screen, safe parameters, state and checkpoint availability. In the default report use `capture.point`, `capture.timing`, `location.status`, `location.screen`, `location.at` and `location.observedAt`. The offline export has no driver or restoration controls.

## Collect later from a trusted local project

Choose an authorized target and open its session first. Use the original, unmodified plan and receipt and the project’s current trusted capabilities. Never take capabilities or a driver from a report.

```js
import { reopenCapture } from '@tantawowa/scenario-lab'

const later = await reopenCapture({
  capabilities, plan, run, visitId, device: 'phone', session: 'reader-phone'
}, driver)
```

The driver’s `openLocation({ runId, visitId, actor, device, session, screen, params, state }, context)` uses normal routing and returns `true` once settled. The runner reads the target identity before opening and compares the new destination against the original observation before and after taking the screenshot. A successful later receipt identifies the target and source visit with `provenance: 'recreated'`.

Request `restore: true` only when the project can restore that visit’s sandbox. Supply `restoreCheckpoint(identity, context)` and `verifyCheckpoint(identity, context)` returning `true` on confirmed success, plus `readTime()` for the service clock. Verification runs before and after capture. Both clocks must match the original virtual instant. Only this path can report `restored`. Missing history returns `checkpoint-unavailable` without falling back to recreation. Failed attempts have `unverified` provenance and no evidence. Keep the new receipt and media separate from the original outcome.

Pass `capture: false` to confirm the reopened screen without collecting an image. A verified result has `location.status: 'reopened'`.

## Connect Studio

Add one trusted replay driver to the [local editor](studio.md#revisit-a-recorded-screen). For a saved journey, use the following entry point in the project that owns the device sessions.

```js
import { studio } from '@tantawowa/scenario-lab/studio'
import { replayDriver } from './local-driver.mjs'

const server = studio({
  runs: ['reports/paused'],
  capabilities: 'testing/capabilities.json',
  folder: 'reports',
  replayDriver
})
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port))
```

For a new run, supply `definitions` and `createDriver` alongside these options. The report opens at `/report`. For immediate screenshots, `createDriver(plan, { folder })` receives a staging directory for that run. Use a unique relative name per image. Studio copies only accepted screenshots and removes the staging directory.

- Implement `replayDriver.targets({ runId, visitId, actor, sourceDevice })` as a read-only lookup. Check access to this original visit, app, user, property and media in your own store. Return one entry per authorized logical device, for example `[{ device: 'phone', session: 'guest-phone', hasCheckpoint: false }]`. Omitted or duplicate devices are unavailable. To explain a failure, return `{ device, issue }` with `device-unavailable`, `session-expired` or `content-unavailable`. Studio checks the list again before opening and keeps target session values on the server.
- Reuse the location hooks above. Each Studio `readLocation(identity, { sampleId })` must return the fresh `sampleId`, a stable nonempty string `instance` for the active app process, independently observed identity, `at`, `screen`, `params` and `state`. Bind the ID to a new read on the target. Never reuse a cached reading or copy the requested route as the observation. Provide `readTime()` for the sandbox clock. Verify the asset and active profile again when collecting the screenshot.
- In `captureScreen(identity, { folder })`, write the reviewed image under this attempt's temporary directory and return e.g. `{ file: 'screen.png', redacted: true }`. The driver owns any private routing state, checkpoint material, device reservation and cleanup. Store those outside the output folder.
- Studio saves supplemental attempts beneath `folder/.replays`, separated by run ID and the original plan and receipt contents. Reuse the same output folder and run when restarting Studio. Export from that report to include later images. A plain CLI report of the original files only includes evidence collected during the run. Keep the output folder local and review all media before sharing.
