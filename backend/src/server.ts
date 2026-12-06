import express from 'express'

const app = express()
const port = 3000

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok' })
})

app.post('/api/chat', express.json(), (request, response) => {
  const message = request.body?.message
  if (typeof message !== 'string' || message.trim() === '') {
    response.status(400).json({ error: 'Enter a design request.' })
    return
  }

  if (message.trim().toLowerCase() === 'describe my box') {
    response.json({ status: 'received', action: 'describeBox' })
    return
  }

  response.json({ status: 'received' })
})

app.listen(port, '127.0.0.1', (error) => {
  if (error) throw error
  console.log(`Backend ready at http://127.0.0.1:${port}/api/health`)
})
