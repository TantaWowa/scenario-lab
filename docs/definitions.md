# Editable scenario definitions

A project declares what its drivers can do in [capabilities.json](../examples/capabilities.json).
A tester describes who participates, what must happen and what to check in
[definitions.json](../examples/definitions.json). Both files are plain JSON. Use aliases and
fictional data only. Keep actual accounts, credentials, driver code and network destinations in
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

Each parameter or observation declares a `type` of `string`, `boolean`, `integer` or
`number`. Strings need nonblank text. Numbers must be finite and integers must be safe.
Use `choices` for a list of permitted values and inclusive `min` or `max` for numbers.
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
