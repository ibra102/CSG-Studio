import mysql from 'mysql2/promise'
import { readFileSync } from 'node:fs'

let database: { pool: mysql.Pool; ca: Buffer | undefined } | undefined

export function getAccountDatabase() {
  const caPath = process.env.MYSQL_SSL_CA
  const ca = caPath ? readFileSync(caPath) : undefined
  if (database && (ca ? database.ca?.equals(ca) : database.ca === undefined)) return database.pool

  const password = process.env.MYSQL_PASSWORD
  if (!password) throw new Error('Set MYSQL_PASSWORD')
  const verifyIdentity = process.env.MYSQL_SSL_VERIFY_IDENTITY === 'true'
  if (verifyIdentity && !ca) throw new Error('Set MYSQL_SSL_CA for MySQL hostname verification')
  const pool = mysql.createPool({
    host: process.env.MYSQL_HOST ?? '127.0.0.1',
    port: Number(process.env.MYSQL_PORT ?? 3307),
    ssl: ca ? { ca, rejectUnauthorized: true, verifyIdentity } : undefined,
    user: process.env.MYSQL_USER ?? 'csg_app',
    database: process.env.MYSQL_DATABASE ?? 'csg_studio',
    password,
    connectionLimit: 5,
    connectTimeout: 5000,
  })
  // A MySQL restart publishes a new CA. New requests switch to the new pool.
  const previous = database?.pool
  database = { pool, ca }
  if (previous) void previous.end().catch((error) => console.error('MySQL pool cleanup failed', error.code))
  return pool
}
