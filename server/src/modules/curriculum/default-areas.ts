import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'

export const initialAreas = [
  'Programação geral',
  'Infraestrutura geral',
  'Redes de computadores',
  'Internet das Coisas (IoT)',
  'Cibersegurança',
  'Cloud e DevSecOps',
  'Inteligência Artificial e Dados',
  'Docência e educação tecnológica',
  'Português',
  'Matemática',
  'Física',
  'Química e Biologia',
  'História e Geografia',
  'Economia, Cidadania e Cultura',
  'Inglês',
  'Alemão',
  'Japonês',
  'Formação acadêmica ADS'
] as const

export function seedAreas(db: Database.Database, userId: string) {
  if (db.prepare('SELECT 1 FROM curriculum_initialization WHERE user_id=?').get(userId)) return
  const insert = db.prepare(`INSERT INTO curriculum_items
  (id,user_id,kind,parent_id,title,position,created_at,updated_at) VALUES(?,?,'area',NULL,?,?,?,?)`)
  const date = new Date().toISOString()
  initialAreas.forEach((title, position) =>
    insert.run(randomUUID(), userId, title, position, date, date)
  )
  db.prepare('INSERT INTO curriculum_initialization(user_id) VALUES(?)').run(userId)
}
