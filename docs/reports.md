# Report on a recorded journey

Use a saved journey to compare planned visits with recorded observations, investigate failures and export results. Generating a report reads local files without contacting a driver. For a template simulation, open the run's generated `summary.html` or `replay.html` directly.

From a checkout, run the bundled festival fixture with a fresh ID.

```sh
node lab.mjs --definitions examples/definitions.json --capabilities examples/capabilities.json --campaign festival --id opening
node lab.mjs --report reports/opening
node lab.mjs --report reports/opening --report-definition examples/report.json --summary
node lab.mjs --studio --report reports/opening --report-definition examples/report.json
node lab.mjs --report reports/opening --report-definition examples/report.json --html > opening.html
```

In an installed project use `npx scenario-lab` in place of `node lab.mjs`. A directory selects `run.json`. You can also give the receipt filename directly. Both read the adjacent `plan.json`. The CLI writes JSON by default and exits successfully when the report was generated, including for runs with failed checks. Invalid data or definitions exit with an error. `--summary` keeps the totals and grouped results only.

[Build a report in Studio](studio.md#build-a-report) or use `--html` for the same offline export. With no sections, the visual report adds a timeline and evidence to the overview. To control order, define `sections` as a list of objects with a `title` and an ordered `views` list of view IDs. Assign every view exactly once. Studio reads each run once per session. Restart it after replacing recordings.

The offline file contains the selected run’s projected tables, checks, readings and reviewed media, including records outside the visible filters. Review the entire media file before marking it redacted. Clip intervals set playback bounds within the embedded file. Missing files appear as unavailable. Studio and HTML export require regular local files without links and accept up to 100 MB of media per run.

Call `journeyReport(plan, run, definition)` from `@tantawowa/scenario-lab` for the same complete result in memory. The definition is optional. Keep measurements and project files local. Use non-sensitive identifiers. Treat recorded text as untrusted data, render labels as text and review media before sharing.

## Follow people over time

Choose a person in the left column to follow their visits. Drag the calendar to another day, run the whole group at up to 8×, or play a short story. A **Multi** day means one person visited on more than one device. Select a day to see the devices and execution routes. A server visit can have a device profile without launching the app.

After running the festival example above, export the three-day calendar with its opening story.

```sh
node lab.mjs --report reports/opening --html --people examples/highlights.json > people.html
```

The [highlights file](../examples/highlights.json) names the project, participants, actions and devices. The icon keys are `phone`, `tv`, `web`, `admin` and `other`. A story step contains the string visit ID, a heading and a caption. Select the first visit with `first`. The player reads the dates, actors and attachments from the saved run. Captions are editorial. Check them against the recorded actions.

Pass `--report-definition` for a mapped receipt. The optional `fields` section in the highlights file extends its typed projection. For playback, map `from` and `target` to the plan, `first` and `screenStop` to app readings and `before` and `after` to saved progress in seconds. Use `resumed` only for an observed position before seeking. Times are grouped by UTC day, including receipts with offsets. To distinguish a missed start from an unrelated failure, set `openingCheck` to the name of the comparison between `from` and `first`. The default is `opening`. The optional `events` and `responses` collections add details to each visit.

From Node, import `peopleReplay` from `@tantawowa/scenario-lab/people`. Call `peopleReplay(runPath, highlightsPath, reportDefinitionPath)` to get the same HTML. The third path is optional. Keep the highlights, projected fields, fictional names and reviewed attachments safe for everyone who receives the file. This standalone export embeds the data and opens without a server.

## Read the default report

- `summary` counts planned and completed visits. New journeys use `recorded`, `failed` and `missing` for recorded steps, errors and missing attempts. Older receipts can also contain `passed` results. Late counts refer to visits with delayed observations. Retries and duplicates have separate counters.
- `tables.visits.rows` is ordered by scheduled time. Each visit has a stable `visitId`, actor, action, device, timestamp, and session and item where known. `source` distinguishes planned, server, device and fixture activity. A client visit can also contain server readings. Inspect individual sources in `readings`.
- Follow `planEvidence`, attempt `history` and observation `evidence` to relative JSON Pointers in the original files. Older receipts and explicit report comparisons can include `checks`. Report calculations never affect execution.
- The first attempt determines the measured fields. A later successful attempt leaves earlier failures visible. Use positive, one-based `attempt` numbers on each step and corresponding reading for explicit retries. Repeating the same attempt or measurement increments the duplicate count. Conflicting duplicates fail the visit.
- For delayed readings, compare `occurredAt`, `receivedAt` and the actual sample time `at`. When possible, `originVisitId` points back to the last visit for that actor, item and device at or before occurrence. The enclosing visit still identifies delivery.
- `tables.evidence` indexes reviewed screenshots and clips by visit. A step can supply `evidence` entries with `file`, `redacted: true` and an optional `start` and `end` in seconds. Use relative PNG, JPEG, WebP, MP4 or WebM filenames. The report only reads JSON and preserves the reviewed interval. The consumer must verify that any file it serves stays inside the approved media directory.

## Build metrics in JSON

Start with [the festival definition](../examples/report.json). Each table has a `fields` dictionary of available names, types and units. The default table is `visits`. Observation names become fields such as `observed.position` during a run. Older plans may also expose `expected.position`. Declare a numeric `unit` on a project's observation rule to require it on every reading. Otherwise the report checks that the recorded units agree.

Each view needs a unique `id` and a `kind`. It can also name a `table`, `title`, `filters` and `groupBy` fields.

| Kind | Result |
| --- | --- |
| `count` | Number of selected rows. For several tables, use `sources` below. |
| `total` | Sum a numeric `measure`, or choose `aggregate` of `min`, `max`, `average` or `distinct`. Distinct also accepts string and boolean fields. |
| `breakdown` | Count by one or more `groupBy` fields, or supply a measure and aggregate. |
| `trend` | Group by the UTC `period` of `at`. Choose `hour`, `day`, `week` starting Monday, or `month`. Counts and measures work as above. |
| `comparison` | Compare `expected` and `actual` fields on each row. Numeric fields accept an inclusive absolute `tolerance` in their common unit. |
| `transition` | Pair consecutive selected rows for the same actor and item. Add matching keys with `matchBy`. Use `change` to require a field such as `device` to differ. Optional `expected` refers to the previous row and `actual` to the current one. |
| `timeline` | Browse filtered records in `at` order, select a UTC day and expand any visit. |
| `evidence` | Inspect filtered screenshots and clips from the evidence table and their source visits. |

A transition's `sequence` filters run **before** pairing. This keeps unrelated actions out of the sequence. Unattempted visits and rows missing an identity key cannot pair. The ordinary `filters` run **after** pairing. Use `previous.source` and `source` in filters or groups to compare observed transports independently of a device change.

Each filter has a `field`, `op` and, where applicable, a typed `value`. All filters must match. Use `eq`, `ne`, `in`, `notIn`, numeric `gt`, `gte`, `lt`, `lte`, or `contains` for a tag. Membership requires an array. `present` and `missing` take no value. Other filters exclude absent fields. A supplied filter unit must match the field. Units never convert implicitly.

```json
{
  "views": [
    {
      "id": "submitted",
      "kind": "count",
      "sources": [
        { "table": "samples", "filters": [{ "field": "stored", "op": "eq", "value": true }] },
        { "table": "notes", "filters": [{ "field": "sent", "op": "eq", "value": true }] }
      ]
    }
  ]
}
```

Each source selects its own table and filters. Overlaps in the same table count once. In the full output, `views[].groups[]` contains `by`, `value`, `missing` and zero-based row indices in `rows` or `sources[].rows`. A transition pairs each index with the corresponding `previous` index. Comparisons retain each pair of values and count passes, failures and missing data separately. An unavailable total is `null`. A measured zero remains zero.

## Read existing records

The example below pairs a `rounds` array in the plan with a `records` array in the receipt. Each record has an ID and actor matching the plan. The sensor sends a nested reading, repeated samples and an optional note. No preprocessing is needed.

```json
{
  "input": {
    "plan": "rounds", "run": "records", "id": "id", "item": "plant",
    "source": "channel", "server": ["api"], "status": "result", "retry": "retried"
  },
  "fields": {
    "target": { "path": "plan.target", "type": "number", "unit": "ml" },
    "initial": { "path": "step.reading.first", "type": "number", "unit": "ml" },
    "tags": { "path": "plan.labels", "type": "tags" }
  },
  "checks": {
    "firstDose": { "expected": "target", "actual": "initial", "tolerance": 3 }
  },
  "collections": {
    "samples": {
      "path": "step.samples", "key": "id", "at": "at", "receivedAt": "uploaded",
      "fields": { "stored": { "path": "stored", "type": "boolean" } }
    },
    "notes": {
      "path": "step.note",
      "fields": { "sent": { "path": "attempted", "type": "boolean" } }
    }
  },
  "summary": {
    "elapsed": { "path": "run.stats.elapsed", "type": "number", "unit": "ms" }
  }
}
```

- Use `input` only for other receipt formats. Supply `plan` and `run` array paths. The shared ID field defaults to `visitId`. Map `actor`, `action`, `item`, `device`, `session`, `at`, `source`, `attempt`, `attempted`, `retry`, `error` and `evidence` when their names differ. The `status` field defaults to `passed` and accepts boolean results or `passed` and `failed`. The `server` list identifies server source labels. Other source labels denote devices. Keep the original transport in a projected field when needed. If present, project and checksum must match across files.
- In `fields`, read the planned visit under `plan` and its first recorded attempt under `step`. In `summary`, read the complete `plan` and `run` documents to populate the single-row `run` table. Use dotted property names and numeric indices only. Each field requires `path` and `type` of `integer`, `number`, `string`, `boolean` or `tags` for a list of strings. Use `required: true` to reject missing values.
- Named `checks` use the same filters and comparison rules as views. A check's actual value must come from an observed field or recorded step. A failed check changes the visit's status. A missing comparison leaves it unverified. A view only summarizes the results.
- In `collections`, `step` and `event` select nested records under the first attempt or planned visit. Each can be a single optional object or an array. Supply a stable `key` field for duplicate detection within an actor and item. Map optional `actor` and `item` fields to verify that nested records agree. Map `at`, `receivedAt` or a numeric `delayMs` relative to occurrence, and an optional explicit `late` flag.
- Root collections use `plan` or `run` paths for arrays such as participant lists. With `entries: true` a keyed object becomes rows with `key` and `value` available for projection. Only declare fields that are safe to disclose.
