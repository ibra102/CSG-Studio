import { randomUUID } from 'node:crypto'
import { OAuth2Client } from 'google-auth-library'
import type { Request, Response } from 'express'
import type { RowDataPacket } from 'mysql2'
import { getAccountDatabase } from './database.ts'
import { startSession, type Account } from './sessions.ts'

const google = new OAuth2Client()
const clientId = process.env.GOOGLE_CLIENT_ID?.trim()

export function googleConfig(_request: Request, response: Response) {
  response.json({ clientId: clientId || null })
}

export async function googleSignIn(request: Request, response: Response) {
  if (!clientId) {
    response.status(503).json({ error: 'Google sign-in is not configured.' })
    return
  }
  const credential = request.body?.credential
  if (!request.is('application/json') || typeof credential !== 'string' || !credential) {
    response.status(400).json({ error: 'Choose a Google account to continue.' })
    return
  }
  const ticket = await google.verifyIdToken({ idToken: credential, audience: clientId }).catch(() => null)
  const profile = ticket?.getPayload()
  if (!profile?.sub || !profile.email_verified || !profile.email || profile.email.length > 254) {
    response.status(401).json({ error: 'Could not verify your Google account. Try again.' })
    return
  }
  // A returning user is identified by Google's stable subject, even after an email change.
  const findUser = async () => {
    const [rows] = await getAccountDatabase().execute<(RowDataPacket & Account)[]>(
      'SELECT id, email, first_name AS firstName, last_name AS lastName FROM users WHERE google_sub = ?',
      [profile.sub],
    )
    return rows[0]
  }
  try {
    let user = await findUser()
    if (!user) {
      const email = profile.email.trim().toLowerCase()
      try {
        await getAccountDatabase().execute(
          'INSERT INTO users (id, first_name, last_name, email, google_sub) VALUES (?, ?, ?, ?, ?)',
          [randomUUID(), (profile.given_name || profile.name || '').slice(0, 100),
            (profile.family_name || '').slice(0, 100), email, profile.sub],
        )
      } catch (error) {
        if ((error as { code?: string }).code !== 'ER_DUP_ENTRY') throw error
      }
      user = await findUser()
      if (!user) {
        response.status(409).json({ error: 'This email already has an account. Sign in with your password or use Forgot password.' })
        return
      }
    }
    startSession(request, response, user)
    response.json({ user })
  } catch {
    response.status(503).json({ error: 'Google sign-in is temporarily unavailable.' })
  }
}
