# Editable scenario definitions

A project declares what its drivers can do in [capabilities.json](../examples/capabilities.json).
A tester describes who participates, what must happen and what to check in
[definitions.json](../examples/definitions.json). Both files are plain JSON. Use aliases and
synthetic data only. Keep actual accounts, credentials, driver code and network destinations in
the consuming project, outside both files.

## Try the festival example

From the repository root, edit a copy in memory and validate it before saving.

```sh
node --input-type=module <<'JS'
import { readFile } from 'node:fs/promises'
import { parseDefinitions, validateDefinitions } from './index.mjs'

const capabilities = JSON.parse(await readFile('examples/capabilities.json', 'utf8'))
const definitions = parseDefinitions(await readFile('examples/definitions.json', 'utf8'), capabilities)
const watch = definitions.scenarios.premiere.events[1]
watch.params.seconds = 600
watch.expect.position.equals = 600
validateDefinitions(definitions, capabilities)
const edited = JSON.stringify(definitions, null, 2)
const reopened = parseDefinitions(edited, capabilities)
console.log(reopened.scenarios.premiere.events[1])
JS
```

Both functions return the validated definitions, leaving the input unchanged. They throw
on the first invalid field, for example `scenarios.premiere.events[1].params.seconds must be at least 1`.
The validator does no file I/O, registers no projects and runs no actions. Existing
`registerProject`, `template` and `study` calls work independently.

## Describe the driver

The capability document has a `project` ID, lists of allowed `roles` and logical `devices`,
and an `actions` object keyed by action ID. Each action can declare the following fields.

| Field | Meaning |
| --- | --- |
| `roles`, `devices` | Restrict the action to subsets of the project lists. Omit either to inherit that whole list. |
| `routes` | Supported execution paths from `server-only` and `client+server`. Defaults to both. |
| `parameters` | Named inputs. Set `required: true` on each mandatory field. |
| `observations` | Named facts a driver can independently read back after this action. |
| `captures` | Names of supported capture points, such as `player` and `shelf`. |
| `points` | Named screenshot points mapped to [supported destinations](locations.md) in the project. |

Each parameter or observation declares a `type` of `string`, `boolean`, `integer` or
`number`. Strings need nonblank text. Numbers must be finite and integers must be safe.
Use `choices` for a list of permitted values and inclusive `min` or `max` for numbers.
Numeric observations can declare a `unit` such as `s`. Each reading must then provide
that same unit. [Saved reports](reports.md) also check unit compatibility across readings.
For example, a paused readback may allow `seconds` of zero while playback requires at least one.
Omitted parameters, observations and captures allow no corresponding fields on a step.
A new action or observation needs an actual driver implementation before the project advertises it.

## Describe participants and required events

Use `version: 1`, the matching `project` ID and three objects keyed by ID — `personas`,
`scenarios` and `campaigns`. Use ASCII letters, digits, underscores and hyphens for IDs and
field names. Start with a letter and avoid names from the JavaScript object prototype.

- A persona gives a `goal`, `interests`, one or more `devices`, a default `route` and a
  `habits` list. Use an empty list for a participant who only follows explicit steps.
  A habit has an `action`, `device`, UTC `time`, a daily `chance` from 0 to 1 and optionally
  a `weekendChance`, `params` and `route`.
- A scenario has a `title`, named `actors` and a list of required `events`. An actor links a
  `persona` and a `role`, with an optional display `name`. Multiple actors may share a persona.
- Each event has a unique `id`, `actor`, relative `day` starting at 1, UTC `time` in `HH:mm`,
  `device` and `action`. Add `params` and a `route` override as needed. A `dependsOn` list
  names earlier events in this scenario. Put each prerequisite first in the file and at an
  earlier instant. To check a delayed effect, schedule a separate readback event after the write.
- A device identifies the logical session. The route controls execution. Use `server-only`,
  `client+server` or `hybrid` for seeded routing. A single-path action needs that concrete
  route on the persona or step. Keep failed client attempts on their selected path.
- An event's optional `expect` object maps observation names to exact values, a negative
  comparison like `{"not": false}` or a numeric comparison like `{"equals": 300, "tolerance": 1}`.
  Tolerance is an inclusive, nonnegative absolute difference. A missing observation fails all
  comparisons, including negative ones. An optional `captures` list requests named evidence.
  Expectations and capture requests are plans. Only a driver can supply observations and media.
- To verify a screen after an action, select one [named point and timing](locations.md) with
  `"capture": { "point": "paused", "timing": "deferred" }`. Leave it out for older projects.

## Assemble a campaign

Use `campaigns: {}` for standalone cases. A campaign specifies a `title`, UTC `startDate`
in `YYYY-MM-DD`, `days` from 1 to 3660, a positive 32-bit `seed` and a `scenarios` list.
Each entry names a `scenario` and its first `day`. An event falls on campaign day
`entry.day + event.day - 1`. All required events must fit.

By default an actor's alias identifies the participant throughout the campaign. An entry's
`bind` object maps local aliases to campaign identities. In the festival example,
`guest` and `reader` both bind to `jo`, who watches on TV and checks the phone the next day.
Reuse requires the same persona and role. Give two different people distinct identities,
even when their personas match.

## Preview and run a journey

Use the same definitions with either a standalone scenario or a campaign. These commands
use the in-memory festival driver. They make no network or model calls.

```sh
festival() {
  node lab.mjs --definitions examples/definitions.json --capabilities examples/capabilities.json "$@"
}
festival --campaign festival --user jo --print
festival --campaign festival --user jo --id opening --runners 2
festival --scenario premiere --id solo
```

The preview is the exact JSON saved as `reports/opening/plan.json`. Inspect the attempts,
typed observations and checks in `reports/opening/run.json`. Every attempted check links
to its step, reading or snapshot with a relative JSON Pointer such as
`run.json#/steps/2/facts/position`. A skipped action has no receipt. The CLI returns
exit code 1 when a check fails. For example, change only the premiere’s expected position
to 500 and use a new run ID. The player still reads 300 seconds. The failed check links to
that value. The driver never sees the expectation.

- The campaign supplies the start, days and seed. Standalone cases default to 2027-01-01,
  their last required day and seed 316. Override these with `--start`, `--days` and `--seed`.
  Shortening a run past a required event is an error.
- `--user` selects a bound participant. Each selected scenario retains all required participants
  and steps. Only the selected person runs daily habits. The preview explains omissions.
- `--model weighted` uses daily probabilities. With `--model intent`, the local scorer
  biases those odds using the goal, interests and habit descriptions. Each participant has an
  independent random sequence. When a habit overlaps a required step, the step wins.
  Conflicting required steps for one person at the same instant must be rescheduled.
- `--route` overrides the persona default. Explicit routes and actions with a single
  supported route take precedence. Hybrid routing uses the existing seeded sampler.
  Multiple runners can overlap visits at the same instant on independent resources.
  A shared client screen stays serial. Each actor and logical device keeps its own session.

## Connect an existing driver

Use `--print` for any project. The standalone CLI only executes the bundled festival fixture.
Supply your own trusted driver in the consuming project to run a connected journey.
Keep file loading and driver selection outside configuration.

```js
import { planJourney, runJourney, saveJourney } from '@tantawowa/scenario-lab'

const plan = planJourney(definitions, capabilities, {
  campaign: 'festival', user: 'jo', seed: 316, model: 'weighted'
})
const run = await runJourney(plan, adapter, { runners: 2 })
await saveJourney('reports', 'opening', plan, run)
if (!run.passed) process.exitCode = 1
```

Use the [clock and driver hooks](integration.md) including `advanceTo`, `confirm` and
`perform`. Confirm the active `actor` and `at` before each action. Return an optional
session alias from confirmation when it differs from the planned logical key. Use
`deviceSessions` to preserve profiles and queued work. Keep tokens and private accounts
out of receipts. Inspect [the fixture](../examples/festival.mjs) for a small working driver.

A performer returns the actual `mode`, a nonempty `facts` object and optional
`snapshots`, `image`, `video` or `passed`. Use a declared observation name for each
measurement. A named capture requires a nonempty snapshot, for example a readback or
a reference to a recorded artifact. The fixture uses state snapshots only.

```js
const receipt = {
  mode: 'client+server',
  facts: {
    position: {
      value: 300, source: 'device', at: '2028-02-28T19:05:00Z',
      item: 'comet', unit: 's', session: 'screen-1'
    }
  },
  snapshots: { player: { file: 'player.png' } }
}
```

Read values back from the system. A client visit with observations needs a device
reading, even if additional fields come from the server. Server visits take server
readings. The festival labels its simulated source `fixture`. A failed client action
stays failed. If a prerequisite check fails, its dependent action cannot run.

Use the actual sample time in `at`. It must be between dispatch and the post-action
clock read by `adapter.readTime()`, or exactly at dispatch without this hook. For a
queued update, include the original `occurredAt` and later `receivedAt` on the reading.
An earlier occurrence can be verified by a new readback at reconnect. A stale sample
cannot satisfy a new check. Supply optional `actor`, `device`, `visitId` or `session`
only for the confirmed identity. Use non-sensitive aliases for items and sessions.
