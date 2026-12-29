import { readFile } from 'node:fs/promises'
import { getAccountDatabase } from '../src/database.ts'

const sql = await readFile(new URL('../sql/002-designs.sql', import.meta.url), 'utf8')
const pool = getAccountDatabase()
try {
  await pool.query(sql)
  console.log('Design storage is ready.')
} finally {
  await pool.end()
}
