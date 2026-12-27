const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const n = (v) => v.toLocaleString('en-US')
const duration = (s) => Math.floor(s / 3600) + 'h ' + (Math.floor(s / 60) % 60) + 'm ' + (s % 60) + 's'
function table(headers, rows) {
  if (!rows.length) return '<p>No entries in this period.</p>'
  return `<div class="table"><table><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>
    ${rows.map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>`
}

export function printable(s, run) {
  const t = s.totals
  const media = s.kind === 'media'
  const stats = [
    ['Visits', t.visits],
    ['Active users', s.active],
    ['On 2+ days', s.returning],
    ['On 2+ devices', s.multiDevice],
    ...(media
      ? [
          ['Time watched', duration(t.seconds)],
          ['Completions', t.completions],
          ['Handoffs', t.handoffs],
          ['Stale syncs', s.stale]
        ]
      : []),
    ['Sign-ins', t.signins],
    ['Refreshes', t.refreshes],
    ['Session ends', t.expired],
    ['Events', s.events]
  ]
  const max = Math.max(1, ...s.daily.map((d) => d.active))
  const changes = run.events.filter((e) => run.players.find((p) => p.id === e.player)?.role === 'admin')
  const names = new Map(run.players.map((p) => [p.id, p.name]))
  const count = s.checks.filter((c) => c.passed).length
  const admin = changes.length
    ? `<h2>Admin changes</h2>${table(
        ['Day', 'Admin', 'Change', 'Reason'],
        changes.map((e) => [e.day, names.get(e.player), e.summary, e.reason])
      )}`
    : ''
  const requirements = s.checks.filter((c) => c.actual != null)
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
<title>${esc(s.title)} · Scenario Lab</title><style>
*{box-sizing:border-box}body{background:#f3f5f1;color:#19362e;font:15px/1.5 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;margin:0}
main{max-width:1010px;margin:auto;padding:32px 4% 64px}h1,h2{line-height:1.18;letter-spacing:-.035em;margin:32px 0 10px}
h1{font-size:clamp(32px,5vw,48px);overflow-wrap:anywhere}h2{font-size:23px}p{color:#546a62}strong,b{font-weight:650}a{color:#106748;font-weight:600}
.head,.range{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}small,.range{font-size:12px}
.head{padding-bottom:14px;border-bottom:1px solid #bbc9bf}section{background:#18342d;color:white;border-radius:16px;padding:18px 20px;margin:25px 0}
section h2{font-size:14px;margin:0 0 8px;letter-spacing:0}figure{display:flex;align-items:end;gap:min(.38vw,4px);height:80px;margin:4px 0 10px}
i{flex:1;background:#c1ec82;border-radius:2px}.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.stats div{background:white;border-radius:10px;padding:13px 16px}.stats b{font-size:22px;letter-spacing:-.03em;display:block}
.table{overflow:auto}table{width:100%;border-collapse:collapse;font-size:14px}tr{border-bottom:1px solid #d3ded6;break-inside:avoid}td,th{padding:9px 12px 9px 0;text-align:left;vertical-align:top;overflow-wrap:anywhere}
th{font-size:12px;color:#527064}td:first-child{font-weight:600}.counts{display:flex;gap:8px;flex-wrap:wrap}
.counts span{border:1px solid #d4ded6;padding:4px 10px;border-radius:8px}time{color:#207053}
@media(max-width:650px){.stats{grid-template-columns:repeat(2,1fr)}td,th{padding-right:7px;font-size:12px}.stats b{font-size:19px}}
@media print{body{font-size:11px;background:white;-webkit-print-color-adjust:exact}main{padding:0}a{display:none}section,h2{break-after:avoid}td,th{font-size:11px;padding:5px}.table{overflow:visible}}
</style><main><div class="head"><strong>Scenario Lab &nbsp; / &nbsp; ${esc(s.app)}</strong><a href="replay.html">Open interactive replay →</a></div>
<h1>${esc(s.title)}</h1><time>${s.startDate} – ${s.endDate} UTC</time> &nbsp; · &nbsp; ${s.players} ${s.players === 1 ? 'person' : 'people'} &nbsp; · &nbsp; Seed ${s.seed} &nbsp; · &nbsp; ${s.model === 'intent' ? 'Local intent model' : 'Weighted rules'}
<p>Simulated behavior over ${s.days} day${s.days === 1 ? '' : 's'}. Each turn spans ${s.turnDays} day${s.turnDays === 1 ? '' : 's'}. Access lasts ${s.auth.accessDays} day${s.auth.accessDays === 1 ? '' : 's'} within a fixed ${s.auth.sessionDays}-day session. These counts describe the model. Live app captures are separate evidence.</p>
${s.omitted.length ? `<p>${esc(s.omitted.join(' · '))}</p>` : ''}
<section><h2>Daily active users</h2><figure>${s.daily.map((d) => `<i title="${d.date} · ${d.active} active" style="height:${Math.max(1, (d.active / max) * 100)}%"></i>`).join('')}</figure>
<div class="range"><span>${s.startDate}</span><span>Peak ${Math.max(...s.daily.map((d) => d.active))}</span><span>${s.endDate}</span></div></section>
<div class="stats">${stats.map(([label, value]) => `<div><small>${label}</small><b>${n(value)}</b></div>`).join('')}</div>
<h2>${count} of ${s.checks.length} checks passed</h2>
${table(
  ['Expectation', 'Result', 'Evidence'],
  s.checks
    .filter((c) => c.actual != null || !c.passed)
    .map((c) => [c.name, c.passed ? 'Passed' : 'Failed', c.detail])
)}
<p>${s.checks.length - requirements.length} consistency checks. See the replay for individual results.</p>
<h2>Event counts</h2><div class="counts">${Object.entries(s.counts)
    .toSorted((a, b) => b[1] - a[1])
    .map(([key, v]) => `<span>${esc(key)} &nbsp;<b>${n(v)}</b></span>`)
    .join('')}</div>
${admin}
<h2>Capture plan</h2>${table(
    ['Day', 'Person', 'Checkpoint', 'Format', 'Status'],
    s.checkpoints.map((c) => [c.day ?? '—', names.get(c.player) || 'Any', c.title, c.format, c.status])
  )}
<p>Planned captures need an app adapter. A note records the matched event.</p>
<h2>People</h2>${table(
    [
      'Player',
      'Days',
      'Devices',
      'Visits',
      'Refreshes',
      ...(media ? ['Watched', 'Saved', 'Likes', 'Follows'] : ['Events'])
    ],
    s.people
      .filter((p) => p.role === 'viewer')
      .map((p) => [
        p.name,
        p.days,
        p.devices,
        p.visit || 0,
        p.refresh || 0,
        ...(media ? [duration(p.seconds), p.saved, p.liked, p.followed] : [p.events])
      ])
  )}
<p>${media ? 'Saved, liked and followed counts reflect the final library. Watch time excludes position changes. ' : ''}All identities are synthetic.</p></main></html>`
}
