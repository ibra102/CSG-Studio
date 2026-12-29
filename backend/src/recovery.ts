import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import type { Request, Response } from 'express'
import type { RowDataPacket, ResultSetHeader } from 'mysql2'
import nodemailer from 'nodemailer'
import { hashPassword } from './accounts.ts'
import { getAccountDatabase } from './database.ts'
import { revokeUserSessions } from './sessions.ts'

const { SMTP_HOST, SMTP_USER, SMTP_PASSWORD, SMTP_FROM } = process.env
const port = Number(process.env.SMTP_PORT || 587)
const mail = SMTP_HOST && SMTP_USER && SMTP_PASSWORD && SMTP_FROM && Number.isInteger(port)
  ? nodemailer.createTransport({
      host: SMTP_HOST, port, secure: port === 465, requireTLS: true,
      auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    })
  : null

const minute = 60_000
const secret = randomBytes(32)
type Challenge = { digest: Buffer; expires: number; attempts: number; userId: string; previousHash: string }
const challenges = new Map<string, Challenge>()
const limits = new Map<string, { count: number; until: number }>()

setInterval(() => {
  const now = Date.now()
  for (const [key, value] of limits) if (value.until <= now) limits.delete(key)
  for (const [email, item] of challenges) if (item.expires <= now) challenges.delete(email)
}, minute).unref()

function allowed(key: string, maximum: number, duration: number) {
  const entry = limits.get(key)
  if (!entry || entry.until <= Date.now()) {
    limits.set(key, { count: 1, until: Date.now() + duration })
    return true
  }
  return ++entry.count <= maximum
}

function emailOf(request: Request) {
  const input = request.body?.email
  const email = typeof input === 'string' ? input.trim().toLowerCase() : ''
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : ''
}

function digest(email: string, code: string) {
  return createHmac('sha256', secret).update(email + ':' + code).digest()
}

async function sendCode(email: string) {
  const [rows] = await getAccountDatabase().execute<RowDataPacket[]>(
    'SELECT id, email, password_hash FROM users WHERE email = ? AND password_hash IS NOT NULL', [email],
  )
  const user = rows[0]
  if (!user || !mail) return
  const code = randomInt(1_000_000).toString().padStart(6, '0')
  const item = {
    digest: digest(email, code), expires: Date.now() + 10 * minute,
    attempts: 5, userId: user.id, previousHash: user.password_hash,
  }
  challenges.set(email, item)
  try {
    await mail.sendMail({
      from: SMTP_FROM, to: { name: '', address: user.email },
      subject: 'Reset your CSG Studio password',
      text: `Your CSG Studio reset code is ${code}. It expires in 10 minutes. Never share this code. If you did not request it, you can ignore this email.`,
    })
  } catch (error) {
    if (challenges.get(email) === item) challenges.delete(email)
    throw error
  }
}

export function forgotPassword(request: Request, response: Response) {
  const email = emailOf(request)
  if (!mail) {
    response.status(503).json({ error: 'Email delivery is not configured. Please contact the site owner.' })
    return
  }
  if (!email) {
    response.status(400).json({ error: 'Enter a valid email address.' })
    return
  }
  if (!allowed('send:' + request.ip, 20, 10 * minute)) {
    response.status(429).json({ error: 'Too many requests. Try again in 10 minutes.' })
    return
  }
  // Return the same response before lookup and delivery for every address.
  if (allowed('resend:' + email, 1, minute) && allowed('email:' + email, 5, 30 * minute)) {
    void sendCode(email).catch(() => console.error('Password reset email could not be sent. Check MySQL and SMTP settings.'))
  }
  response.sendStatus(202)
}

export async function resetPassword(request: Request, response: Response) {
  const email = emailOf(request)
  const { code, password } = request.body ?? {}
  const invalid = { error: 'Invalid or expired code. Check the code or request a new one.' }
  if (!allowed('verify:' + request.ip, 30, 10 * minute)) {
    response.status(429).json({ error: 'Too many attempts. Try again in 10 minutes.' })
    return
  }
  if (typeof password !== 'string' || Array.from(password).length < 15 || Array.from(password).length > 128) {
    response.status(400).json({ error: 'Use a password between 15 and 128 characters.' })
    return
  }
  const item = challenges.get(email)
  if (!item || item.expires <= Date.now() || typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    response.status(400).json(invalid)
    return
  }
  if (!timingSafeEqual(digest(email, code), item.digest)) {
    if (--item.attempts === 0) challenges.delete(email)
    response.status(400).json(invalid)
    return
  }
  // Consume before awaiting. A concurrent request cannot reuse the same code.
  challenges.delete(email)
  try {
    const hash = await hashPassword(password)
    const [result] = await getAccountDatabase().execute<ResultSetHeader>(
      'UPDATE users SET password_hash = ? WHERE id = ? AND BINARY password_hash = BINARY ?',
      [hash, item.userId, item.previousHash],
    )
    if (result.affectedRows !== 1) {
      response.status(400).json(invalid)
      return
    }
    revokeUserSessions(item.userId)
    response.sendStatus(204)
    void mail?.sendMail({
      from: SMTP_FROM, to: { name: '', address: email }, subject: 'CSG Studio password changed',
      text: 'Your CSG Studio password was changed. If this was unexpected, reset your password immediately.',
    }).catch(() => console.error('Password change notification failed.'))
  } catch {
    response.status(503).json({ error: 'Could not update your password. Request a new code and try again.' })
  }
}
