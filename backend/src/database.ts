import mysql from 'mysql2/promise'
import { readFileSync } from 'node:fs'

let pool: mysql.Pool | undefined

export function getAccountDatabase() {
  if (pool) return pool
  const password = process.env.MYSQL_PASSWORD
  if (!password) throw new Error('Set MYSQL_PASSWORD in backend/.env')
  pool = mysql.createPool({
    host: process.env.MYSQL_HOST ?? '127.0.0.1',
    port: Number(process.env.MYSQL_PORT ?? 3307),
    ssl: process.env.MYSQL_SSL_CA ? { ca: readFileSync(process.env.MYSQL_SSL_CA) } : undefined,
    user: process.env.MYSQL_USER ?? 'csg_app',
    database: process.env.MYSQL_DATABASE ?? 'csg_studio',
    password,
    connectionLimit: 5,
    connectTimeout: 5000,
  })
  return pool
}
