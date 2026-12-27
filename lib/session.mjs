import { day } from '../kernel.mjs'

export function session(local, at, auth, emit) {
  if (local.until && local.until <= at) {
    emit(at, 'expire', 'Session ended', 'The fixed session end has passed')
    local.until = 0
  }
  if (!local.until) {
    local.until = at + auth.sessionDays * day
    local.version = 1
    local.expires = Math.min(local.until, at + auth.accessDays * day)
    emit(at, 'signin', 'Signed in', 'Start a new session on this device', { version: local.version })
  } else if (local.expires <= at) {
    local.expires = Math.min(local.until, at + auth.accessDays * day)
    emit(at, 'refresh', 'Renewed access', 'Access expired before the session ended', {
      version: ++local.version
    })
  }
}
