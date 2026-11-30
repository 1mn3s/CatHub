import { AppError } from '../../http/errors.js'

// O formato V1 continua aceito. Os itens são sanitizados pelo serviço antes de persistir.
export type LegacyBackup = {
  format: 'lm-study-hub-backup'
  version: 1 | 2 | 3 | 4 | 5 | 6
  pages: any[]
  uploads: any[]
  curriculum?: unknown[]
  exercises?: unknown[]
  learning?: unknown
  dashboard?: unknown
  curriculumImport?: unknown
  flashcards?: unknown[]
  finance?: unknown
  calendar?: unknown
  plugins?: unknown
}
export function validateBackup(input: unknown): asserts input is LegacyBackup {
  const data = input as Partial<LegacyBackup> | null
  if (
    (data?.version === 6 &&
      (!data.curriculumImport || typeof data.curriculumImport !== 'object')) ||
    (Number(data?.version) >= 5 && (!data?.dashboard || typeof data?.dashboard !== 'object')) ||
    (Number(data?.version) >= 4 && (!data?.learning || typeof data?.learning !== 'object')) ||
    data?.format !== 'lm-study-hub-backup' ||
    ![1, 2, 3, 4, 5, 6].includes(data?.version as number) ||
    !Array.isArray(data.pages) ||
    !Array.isArray(data.uploads) ||
    data.pages.length > 10_000 ||
    data.uploads.length > 500 ||
    (Number(data.version) >= 2 &&
      (!Array.isArray(data.curriculum) || data.curriculum.length > 10000))
  ) {
    throw new AppError('Formato de backup incompatível', 400)
  }
}
