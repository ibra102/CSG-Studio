import type { Request, Response } from 'express'
import { getAccountDatabase } from './database.ts'
import { sessionUser } from './sessions.ts'

export async function saveDesign(request: Request, response: Response) {
  const user = sessionUser(request)
  if (!user) {
    response.status(401).json({ error: 'Sign in to save your design.' })
    return
  }
  const id = request.params.id
  const name = typeof request.body?.name === 'string' ? request.body.name.trim() : ''
  const document = request.body?.document
  if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ||
      !name || name.length > 120 || document?.version !== 1 || !Array.isArray(document.commands) ||
      !document.commands.every((command: unknown) => command !== null && typeof command === 'object' &&
        'type' in command && typeof command.type === 'string')) {
    response.status(400).json({ error: 'Invalid design name or document.' })
    return
  }
  try {
    await getAccountDatabase().execute(
      `INSERT INTO designs (user_id, id, name, document) VALUES (?, ?, ?, ?) AS incoming
       ON DUPLICATE KEY UPDATE name = incoming.name, document = incoming.document`,
      [user.id, id, name, JSON.stringify({ version: 1, commands: document.commands })],
    )
    response.sendStatus(204)
  } catch {
    response.status(503).json({ error: 'Design storage is unavailable. Try saving again.' })
  }
}
