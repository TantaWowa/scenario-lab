const paths = {
  play: 'M7 4l13 8-13 8Z',
  pause: 'M8 5v14M16 5v14',
  prev: 'M6 5v14M19 5L9 12l10 7Z',
  next: 'M18 5v14M5 5l10 7-10 7Z',
  restart: 'M4 4v6h6M4 10a8.5 8.5 0 1 1 .7 6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  close: 'M5 5l14 14M5 19 19 5',
  check: 'M21 12A9 9 0 1 1 3 12a9 9 0 0 1 18 0M8 12l3 3 5-6',
  flask: 'M8 3h8M10 3v6L4 19q0 2 2 2h12q2 0 2-2L14 9V3M8 14h8',
  other: 'M4 5h16v14H4ZM4 9h16M9 9v10',
  visit: 'M19 20a7 7 0 0 0-14 0m11-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  visits: 'M16 20a6 6 0 0 0-12 0M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 4q5 3 0 7M18 15q4 1 4 5',
  admin: 'M4 7h6m5 0h5M4 17h10m5 0h1M10 4h5v6h-5ZM14 14h5v6h-5Z',
  social: 'M4 4h16v13H9l-5 4ZM8 9h8M8 13h5',
  library: 'M6 4h12v17l-6-4-6 4Z',
  session: 'M20 10A8 8 0 0 0 6 6L3 9M3 4v5h5M4 14a8 8 0 0 0 14 4l3-3m0 5v-5h-5',
  watch: 'M21 12A9 9 0 1 1 3 12a9 9 0 0 1 18 0M10 8l6 4-6 4Z',
  phone: 'M7 2h10v20H7Zm4 17h2',
  tv: 'M2 4h20v13H2ZM9 20h6',
  sync: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  photo: 'M3 4h18v16H3ZM3 16l6-5 4 3 4-6 4 5M9 8h.1',
  warn: 'M12 3 2 21h20ZM12 9v5m0 3v.3'
}
function icon(id) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" class="icon" fill="${id === 'play' ? 'currentColor' : 'none'}" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${id === 'pause' ? 4 : 1.9}"><path d="${paths[id] || paths.other}"/></svg>`
}
