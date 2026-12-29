import express from 'express'
import { signIn, signUp } from './accounts.ts'
import { googleConfig, googleSignIn } from './google.ts'
import { forgotPassword, resetPassword } from './recovery.ts'
import { saveDesign } from './designs.ts'
import { getSession, signOut } from './sessions.ts'
import { interpretDesignRequest } from './interpretDesignRequest.ts'

const app = express()
const port = Number(process.env.PORT ?? 3000)

app.use('/api/auth', express.json({ limit: '8kb' }), (request, response, next) => {
  response.set('Cache-Control', 'no-store')
  if (request.method === 'POST' && request.get('Sec-Fetch-Site') === 'cross-site') {
    response.sendStatus(403)
    return
  }
  next()
})
app.get('/api/auth/google', googleConfig)
app.post('/api/auth/google', googleSignIn)
app.post('/api/auth/forgot-password', forgotPassword)
app.post('/api/auth/reset-password', resetPassword)
app.post('/api/auth/signup', signUp)
app.post('/api/auth/signin', signIn)
app.get('/api/auth/session', getSession)
app.post('/api/auth/signout', signOut)
app.put('/api/designs/:id', express.json({ limit: '1mb' }), saveDesign)

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok' })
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

app.listen(port, '127.0.0.1', (error) => {
  if (error) throw error
  console.log(`Backend ready at http://127.0.0.1:${port}/api/health`)
})
