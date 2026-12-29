import { readFile } from 'node:fs/promises'
import { getAccountDatabase } from '../src/database.ts'

const db = getAccountDatabase()
try {
  const [columns] = await db.query("SHOW COLUMNS FROM users LIKE 'google_sub'")
  if (Array.isArray(columns) && !columns.length) {
    await db.query(await readFile(new URL('../sql/003-google.sql', import.meta.url), 'utf8'))
  }
  console.log('Google account storage is ready.')
} finally {
  await db.end()
}
