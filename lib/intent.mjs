const tokens = (s) =>
  s
    .toLowerCase()
    .match(/[a-z]+/g)
    ?.filter((w) => w.length > 2 && !['the', 'and', 'for', 'with', 'off', 'new', 'something'].includes(w)) || []
export function train(documents = {}) {
  const entries = Object.entries(documents)
  const vocab = new Set(entries.flatMap(([, s]) => tokens(s)))
  const model = new Map(
    entries.map(([key, text]) => {
      const words = tokens(text)
      return [key, { total: words.length, counts: Object.groupBy(words, (w) => w) }]
    })
  )
  return (goal) => {
    const features = tokens(goal || '').filter((token) => vocab.has(token))
    if (!features.length) return {}
    const scores = Array.from(model, ([key, m]) => [
      key,
      features.reduce(
        (sum, word) => sum + Math.log(((m.counts[word]?.length ?? 0) + 0.3) / (m.total + 0.3 * vocab.size)),
        0
      )
    ])
    const max = Math.max(...scores.map(([, score]) => score))
    const probs = scores.map(([label, score]) => [label, Math.exp(score - max)])
    const total = probs.reduce((sum, [, p]) => sum + p, 0)
    return Object.fromEntries(probs.map(([label, p]) => [label, p / total]))
  }
}

export function intents(scenario, training) {
  const predict = train(training)
  return new Map(scenario.players.map((person) => [person.id, predict(person.goal)]))
}

export function bias(weights, scores) {
  if (!scores) return
  for (const key of Object.keys(weights)) weights[key] *= 1 + Math.min(6, (scores[key] ?? 0) * 8)
}
