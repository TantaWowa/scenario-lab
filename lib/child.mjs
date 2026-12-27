import { fileURLToPath } from 'node:url'

export const preload = fileURLToPath(new URL('node-clock.cjs', import.meta.url))

export function moveChild(child, offsetMs) {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID()
    const timeout = setTimeout(() => finish(Error('No acknowledgement from child clock')), 4000)
    function finish(error, instant) {
      clearTimeout(timeout)
      child.off('message', receive)
      child.off('exit', closed)
      if (error) reject(error)
      else resolve(instant)
    }
    const closed = () => finish(Error('Clock participant stopped'))
    function receive(reply) {
      if (reply?.type !== 'scenario-clock' || reply.id !== id) return
      if (reply.error) return finish(Error(reply.error))
      if (Math.abs(Date.parse(reply.now) - reply.milliseconds) > 100)
        return finish(Error('Inconsistent child clock'))
      finish(null, reply.now)
    }
    child.on('message', receive)
    child.on('exit', closed)
    child.send({ type: 'scenario-clock', id, offsetMs }, (err) => {
      if (err) finish(err)
    })
  })
}
