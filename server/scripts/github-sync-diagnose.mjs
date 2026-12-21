// Offline diagnostic: opens only the explicitly supplied SQLite file, readonly.
// Does not load the application database singleton, auth, network or staging.
import Database from 'better-sqlite3'
import { resolve } from 'node:path'
import { diagnoseLibrary } from '../src/modules/github-sync/diagnostics.ts'

const [file, userId] = process.argv.slice(2)
if (!file || !userId) {
  console.error('Usage: node --import tsx server/scripts/github-sync-diagnose.mjs <sqlite-file> <user-id>')
  process.exitCode = 1
} else {
  const database = new Database(resolve(file), { readonly: true, fileMustExist: true })
  try {
    database.pragma('query_only = ON')
    console.log(JSON.stringify(await diagnoseLibrary(database, userId), null, 2))
  } finally { database.close() }
}
