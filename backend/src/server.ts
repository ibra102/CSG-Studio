import express from 'express'
import { signIn, signUp } from './accounts.ts'
import { getAccountDatabase } from './database.ts'
import { getSession, signOut } from './sessions.ts'
import { interpretDesignRequest } from './interpretDesignRequest.ts'

const app = express()
const port = Number(process.env.PORT ?? 3000)
const host = process.env.CSG_BACKEND_HOST ?? '127.0.0.1'

app.use('/api/auth', express.json({ limit: '8kb' }), (_request, response, next) => {
  response.set('Cache-Control', 'no-store')
  next()
})
app.post('/api/auth/signup', signUp)
app.post('/api/auth/signin', signIn)
app.get('/api/auth/session', getSession)
app.post('/api/auth/signout', signOut)

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok' })
})

app.get('/api/ready', async (_request, response) => {
  response.set('Cache-Control', 'no-store')
  try {
    await getAccountDatabase().query({
      sql: 'SELECT id, first_name, last_name, email, password_hash FROM users LIMIT 0',
      timeout: 5000,
    })
    response.json({ status: 'ok' })
  } catch {
    response.status(503).json({ status: 'unavailable' })
  }
})

app.post('/api/chat', express.json(), (request, response) => {
  const message = request.body?.message
  if (typeof message !== 'string' || message.trim() === '') {
    response.status(400).json({ error: 'Enter a design request.' })
    return
  }

  const result = interpretDesignRequest(message)
  response.json(result)
})

app.listen(port, host, (error) => {
  if (error) throw error
  console.log(`Backend listening at http://${host}:${port}/api/health`)
})
