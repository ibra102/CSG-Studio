import { randomBytes } from 'node:crypto'
import type { Request, Response } from 'express'

export type Account = {
  id: string
  email: string
  firstName: string | null
  lastName: string | null
}

const cookieName = 'csg_session'
const lifetime = 24 * 60 * 60 * 1000
const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
}
const sessions = new Map<string, { user: Account; expiresAt: number }>()

function sessionToken(request: Request) {
  return request.headers.cookie?.match(/(?:^|;\s*)csg_session=([a-f0-9]{64})(?:;|$)/)?.[1] ?? ''
}

setInterval(() => {
  for (const [token, session] of sessions) {
    if (session.expiresAt <= Date.now()) sessions.delete(token)
  }
}, 60 * 60 * 1000).unref()

export function startSession(request: Request, response: Response, user: Account) {
  sessions.delete(sessionToken(request))
  const token = randomBytes(32).toString('hex')
  sessions.set(token, { user, expiresAt: Date.now() + lifetime })
  response.cookie(cookieName, token, { ...cookieOptions, maxAge: lifetime })
}

export function sessionUser(request: Request) {
  const session = sessions.get(sessionToken(request))
  return session && session.expiresAt > Date.now() ? session.user : null
}

export function getSession(request: Request, response: Response) {
  response.json({ user: sessionUser(request) })
}

export function revokeUserSessions(userId: string) {
  for (const [token, session] of sessions) {
    if (session.user.id === userId) sessions.delete(token)
  }
}

export function signOut(request: Request, response: Response) {
  sessions.delete(sessionToken(request))
  response.clearCookie(cookieName, cookieOptions).sendStatus(204)
}
