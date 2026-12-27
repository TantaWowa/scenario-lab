import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { mediaData } from '../export-replay.mjs'

const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
function table({ title, headings, rows, collapsed }) {
  const cells = rows.map((row) => `<tr>${row.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')
  const body = `<div class="table"><table><thead><tr>${headings.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${cells}</tbody></table></div>`
  return collapsed
    ? `<details><summary>${esc(title)} · ${rows.length}</summary>${body}</details>`
    : `<h3>${esc(title)}</h3>${body}`
}
async function capture({ file, title, caption }) {
  const data = await mediaData(file)
  const tag = data.startsWith('data:video/')
    ? `<video controls preload="metadata" aria-label="${esc(title)}" src="${data}"></video>`
    : `<a href="${data}" download="capture"><img alt="${esc(title)}" src="${data}"></a>`
  return `<figure>${tag}<figcaption><b>${esc(title)}</b><p>${esc(caption)}</p></figcaption></figure>`
}
async function section(
  { label, description, metrics = [], findings = [], notes = [], tables = [], captures = [] },
  index
) {
  const frames = await Promise.all(captures.map(capture))
  return `<section id="part-${index + 1}"><h2>${esc(label)}</h2><p>${esc(description)}</p>
    <div class="grid">${metrics.map(([key, v]) => `<div><b>${esc(v)}</b><span>${esc(key)}</span></div>`).join('')}</div>
    ${findings.map(({ passed, name, detail }) => `<article class="${passed ? 'pass' : 'fail'}"><strong>${passed ? 'Passed' : 'Failed'} &nbsp;·&nbsp; ${esc(name)}</strong><p>${esc(detail)}</p></article>`).join('')}
    ${tables.map(table).join('')}
    ${notes.map((n) => `<p>${esc(n)}</p>`).join('')}
    <div class="gallery">${frames.join('')}</div>
    <a class="up" href="#top">Back to top ↑</a></section>`
}
export async function observedReport({ title, scope, sections }) {
  const css = await readFile(new URL('../replay/proof.css', import.meta.url), 'utf8')
  const body = await Promise.all(sections.map(section))
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src data:; base-uri 'none'; form-action 'none'">
    <title>${esc(title)} · Scenario Lab</title><style>${css}</style></head>
    <body id="top"><header><div class="top"><b>Scenario Lab</b><a href="replay.html">Simulation replay →</a></div>
      <div class="banner"><span>Local observations</span><h1>${esc(title)}</h1><p>${esc(scope)}</p></div></header>
    <nav>${sections.map((s, i) => `<a href="#part-${i + 1}">${i + 1} &nbsp; ${esc(s.label)}</a>`).join('')}</nav>
    <main>${body.join('')}</main></body></html>`
}
export async function attachObservations(directory, observations) {
  const summary = JSON.parse(await readFile(join(directory, 'summary.json'), 'utf8'))
  const html = await observedReport(observations)
  await writeFile(join(directory, 'observed.html'), html, { mode: 0o600 })
  summary.observed = observations.title
  const checks = observations.sections.flatMap((section) => section.findings ?? [])
  summary.observedState = checks.some((item) => !item.passed) ? 'review' : checks.length ? 'passed' : 'recorded'
  await linkObservations(directory, summary)
}

export async function linkObservations(directory, summary) {
  const review = summary.observedState === 'review'
  const label = review ? 'Review differences in the local app' : 'Open local app results'
  const style =
    'display:block;margin:0 0 14px;padding:10px 14px;border-radius:10px;font:600 14px/1.4 system-ui;color:' +
    (review ? '#852814;background:#ffeadf' : '#17583f;background:#dcf1e0')
  const link = `<a id="app-evidence" style="${style}" href="observed.html">${label} →</a>`
  for (const file of ['replay.html', 'summary.html']) {
    const dest = join(directory, file)
    const before = await readFile(dest, 'utf8')
    const clean = before.replace(/<main><a id="app-evidence"[^>]*>[^<]*<\/a>/, '<main>')
    await writeFile(dest, clean.replace('<main>', '<main>' + link), { mode: 0o600 })
  }
  await writeFile(join(directory, 'summary.json'), JSON.stringify(summary, null, 2) + '\n')
}
