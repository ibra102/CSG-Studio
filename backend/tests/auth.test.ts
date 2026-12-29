import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import express from 'express'
import { OAuth2Client } from 'google-auth-library'
import nodemailer from 'nodemailer'
import { getAccountDatabase } from '../src/database.ts'
import { signIn, signUp } from '../src/accounts.ts'
import { getSession } from '../src/sessions.ts'

test('Google and password recovery share account sessions without linking by email', async t => {
  const pool = getAccountDatabase()
  t.after(() => pool.end())
  const connection = await pool.getConnection()
  t.after(() => connection.destroy())
  // A connection-local temporary table shadows the real users table for this test only.
  const schema = await readFile(new URL('../sql/001-users.sql', import.meta.url), 'utf8')
  const temporarySchema = schema.replace('CREATE TABLE IF NOT EXISTS users', 'CREATE TEMPORARY TABLE users')
  assert.match(temporarySchema, /^CREATE TEMPORARY TABLE users/)
  await connection.query(temporarySchema)
  await connection.query(await readFile(new URL('../sql/003-google.sql', import.meta.url), 'utf8'))
  t.mock.method(pool, 'execute', connection.execute.bind(connection))

  Object.assign(process.env, {
    GOOGLE_CLIENT_ID: 'test-client', SMTP_HOST: 'example.invalid', SMTP_FROM: 'sender@example.invalid',
    SMTP_USER: 'test', SMTP_PASSWORD: 'test',
  })
  const sent: string[] = []
  t.mock.method(nodemailer, 'createTransport', () => ({
    async sendMail(message: { text: string }) { sent.push(message.text) },
  }))
  const { forgotPassword, resetPassword } = await import('../src/recovery.ts')
  const { googleSignIn } = await import('../src/google.ts')
  const app = express()
  app.use(express.json())
  app.post('/signup', signUp)
  app.post('/signin', signIn)
  app.post('/google', googleSignIn)
  app.post('/forgot', forgotPassword)
  app.post('/reset', resetPassword)
  app.get('/session', getSession)
  const server = app.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const base = 'http://127.0.0.1:' + address.port
  const post = (path: string, data: object) => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  })
  const email = 'studio@example.test'
  const password = 'A local sample password'
  const signup = await post('/signup', { firstName: 'Test', lastName: 'Studio', email, password })
  assert.equal(signup.status, 201)
  const cookie = signup.headers.get('set-cookie')!.split(';')[0]
  const session = async () => (await (await fetch(base + '/session', { headers: { cookie } })).json()).user
  assert.ok((await session()).id)
  assert.equal((await post('/google', { credential: 'invalid' })).status, 401)
  const profile = { sub: 'test-subject', email_verified: true, email }
  t.mock.method(OAuth2Client.prototype, 'verifyIdToken', async ({ audience }) => {
    assert.equal(audience, 'test-client')
    return { getPayload: () => profile }
  })
  const google = () => post('/google', { credential: 'mock' })
  assert.equal((await google()).status, 409)
  profile.email = 'google@example.test'
  const first = await google()
  assert.equal(first.status, 200)
  const user = (await first.json()).user
  assert.ok(user.id)
  assert.deepEqual((await (await google()).json()).user, user)
  assert.equal((await post('/signin', { email: profile.email, password })).status, 401)
  for (const address of ['unknown@example.test', profile.email, email, email]) {
    assert.equal((await post('/forgot', { email: address })).status, 202)
  }
  for (let attempt = 0; attempt < 50 && !sent.length; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  assert.equal(sent.length, 1)
  const code = sent[0].match(/\b\d{6}\b/)![0]
  const reset = { email, code, password: 'A new local sample password' }
  assert.equal((await post('/reset', { ...reset, code: code === '000000' ? '111111' : '000000' })).status, 400)
  assert.equal((await post('/reset', reset)).status, 204)
  assert.equal((await post('/reset', reset)).status, 400)
  assert.equal(await session(), null)
  assert.equal((await post('/signin', { email, password })).status, 401)
  assert.equal((await post('/signin', { email, password: reset.password })).status, 200)
})
