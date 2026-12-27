function avatar(i) {
  const colour = [
    '#a395ed',
    '#ef9272',
    '#65c9b4',
    '#f1b943',
    '#80b9f2',
    '#ec95be',
    '#bfd356',
    '#9ccef4',
    '#90d5af'
  ][i % 9]
  const type = Math.floor(i / 9)
  const ears = ['M5 19h38v9H5Z', 'M4 16h40v15H4Z', 'M4 21h40v6H4Z'][i % 3]
  const [round, shape, antenna] = [
    [10, 7, 'M24 11V4'],
    [4, 2, 'M15 11 11 5M33 11l4-6'],
    [11, 5, 'M20 11V5h8v6'],
    [6, 8, 'M31 11V4'],
    [8, 5, 'M17 11l-3-8 10 5 10-5-3 8Z']
  ][type % 5]
  const eyes = [
    '<path d="M18 21v4m12-4v4" stroke-width="3.3"/>',
    '<path d="M15 24q3-6 6 0m6 0q3-6 6 0" fill="none"/>',
    '<circle cx="18" cy="23" r="2.2"/><circle cx="30" cy="23" r="2.2" />',
    '<path d="M16 23h4m9-2v4" stroke-width="3"/>'
  ][(i + type) % 4]
  return `<svg class="bot" viewBox="0 0 48 48" aria-hidden="true"><g stroke="#253d36" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">
    <path d="M11 45q0-12 13-12t13 12Z" fill="${colour}"/>
    <path d="M20 38v4h8v-4M17 39v6M31 39v6" fill="#ffffed"/>
    <path d="${antenna}" fill="${colour}"/>
    ${[0, 3].includes(type) ? `<circle cx="${type === 3 ? 31 : 24}" cy="4" r="2.8" fill="${colour}"/>` : ''}
    <path d="${ears}" fill="#f7f3df"/>
    <rect x="8" y="10" width="32" height="26" rx="${round}" fill="${colour}"/>
    <rect x="12" y="16" width="24" height="14" rx="${shape}" fill="#253d36" />
    <g stroke="#f9fce3" fill="#f9fce3" stroke-width="2.4">${eyes}</g>
    <path d="M17 13h8" stroke="#ffffff98" stroke-width="2"/>
    <path d="M21 33h6" opacity=".4"/>
  </g></svg>`
}
