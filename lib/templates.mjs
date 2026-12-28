import { randomStream } from '../kernel.mjs'
export { template, projects, registerProject, descriptions } from './projects.mjs'

export function generatePeople({ project, seed, scenario, role = 'viewer' }, count, source) {
  if (!Number.isInteger(count) || count < 1 || count + scenario.players.length > 200)
    throw Error('Choose a positive number, up to 200 players total')
  const viewers = scenario.players.filter((p) => p.role === role)
  if (!viewers.length) throw Error('Keep one example user')
  const original = source && viewers.find(p => p.id === source)
  if (source && !original) throw Error('Choose a starting persona')
  const ids = new Set(scenario.players.map((p) => p.id))
  let index = 0
  return Array.from({ length: count }, () => {
    let id
    do {
      id = 'v' + String(++index).padStart(2, '0')
    } while (ids.has(id))
    ids.add(id)
    const random = randomStream(seed, project + '/' + id)
    const pick = (values) => values[Math.floor(random() * values.length)]
    const sample = original || pick(viewers)
    const given = [
      'Ali',
      'Bea',
      'Cleo',
      'Dev',
      'Em',
      'Frida',
      'Gabe',
      'Harper',
      'Izzy',
      'Jun',
      'Kira',
      'Lee',
      'Mel',
      'Noor',
      'Omar',
      'Pia',
      'Quinn',
      'Rae',
      'Sol',
      'Tia',
      'Uri',
      'Val',
      'Wes',
      'Yan',
      'Zoe'
    ]
    const surnames = [
      'Cruz',
      'Aziz',
      'Chen',
      'Dean',
      'Elliott',
      'Fox',
      'García',
      'Holt',
      'Ito',
      'Jones',
      'Khan',
      'Le',
      'Moore',
      'Ng',
      'Olsen',
      'Patel',
      'Quinn',
      'Rossi',
      'Sato',
      'Tan',
      'Upton',
      'Vega',
      'Wu',
      'Young',
      'Zhao'
    ]
    const person = {
      ...structuredClone(sample),
      id,
      name:
        given[(index + seed) % given.length] +
        ' ' +
        surnames[(index * 7 + Math.floor(index / 25)) % surnames.length],
      devices: [...(original || pick(viewers)).devices],
      ...(sample.interests?.length && { interests: original ? [pick(original.interests)] : [...(pick(viewers).interests ?? sample.interests)] })
    }
    if (person.hours) {
      const offset = Math.floor(random() * 5) - 2
      person.hours = person.hours.map(h => (h + offset + 24) % 24).sort((a, b) => a - b)
    }
    return person
  })
}
