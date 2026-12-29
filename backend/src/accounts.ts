import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { getAccountDatabase } from './database.ts'
import { startSession, type Account } from './sessions.ts'
import type { RowDataPacket } from 'mysql2'
import type { Request, Response } from 'express'

const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }

function deriveKey(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, options, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  const key = await deriveKey(password, salt)
  return ['scrypt', options.N, options.r, options.p, salt, key.toString('hex')].join('$')
}

export async function signIn(request: Request, response: Response) {
  const emailInput = request.body?.email
  const email = typeof emailInput === 'string' ? emailInput.trim().toLowerCase() : ''
  const password = request.body?.password
  const invalidCredentials = { error: 'Incorrect email address or password.' }
  if (!email || email.length > 254 || typeof password !== 'string' || !password || Array.from(password).length > 128) {
    response.status(401).json(invalidCredentials)
    return
  }
  try {
    const [rows] = await getAccountDatabase().execute<(RowDataPacket & Account & { password_hash: string | null })[]>(
      'SELECT id, email, first_name AS firstName, last_name AS lastName, password_hash FROM users WHERE email = ?',
      [email],
    )
    const row = rows[0]
    const parts = row?.password_hash?.match(/^scrypt\$32768\$8\$3\$([0-9a-f]{32})\$([0-9a-f]{128})$/)
    // Perform the same password calculation even if the email is unknown.
    const key = await deriveKey(password, parts?.[1] ?? '0'.repeat(32))
    if (!parts || !timingSafeEqual(key, Buffer.from(parts[2], 'hex'))) {
      response.status(401).json(invalidCredentials)
      return
    }
    const { id, firstName, lastName } = row
    const user = { id, email: row.email, firstName, lastName }
    startSession(request, response, user)
    response.json({ user })
  } catch {
    response.status(503).json({ error: 'Sign-in is temporarily unavailable.' })
  }
}

export async function signUp(request: Request, response: Response) {
  const firstNameInput = request.body?.firstName
  const lastNameInput = request.body?.lastName
  const firstName = typeof firstNameInput === 'string' ? firstNameInput.trim() : ''
  const lastName = typeof lastNameInput === 'string' ? lastNameInput.trim() : ''
  if (!firstName || !lastName || firstName.length > 100 || lastName.length > 100) {
    response.status(400).json({ error: 'Enter a first name and a last name of up to 100 characters each.' })
    return
  }
  const emailInput = request.body?.email
  const password = request.body?.password
  const email = typeof emailInput === 'string' ? emailInput.trim().toLowerCase() : ''
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    response.status(400).json({ error: 'Enter a valid email address.' })
    return
  }
  const length = typeof password === 'string' ? Array.from(password).length : 0
  if (length < 15 || length > 128) {
    response.status(400).json({ error: 'Use a password between 15 and 128 characters.' })
    return
  }

  const passwordHash = await hashPassword(password)
  const id = randomUUID()
  try {
    await getAccountDatabase().execute(
      'INSERT INTO users (id, first_name, last_name, email, password_hash) VALUES (?, ?, ?, ?, ?)',
      [id, firstName, lastName, email, passwordHash],
    )
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : 'DATABASE_CONFIG'
    if (code === 'ER_DUP_ENTRY') {
      response.status(409).json({ error: 'An account already uses this email address.' })
      return
    }
    console.error('Account database write failed', code)
    response.status(503).json({ error: 'Account registration is temporarily unavailable.' })
    return
  }
  const user = { id, email, firstName, lastName }
  startSession(request, response, user)
  response.status(201).json({ user })
}
