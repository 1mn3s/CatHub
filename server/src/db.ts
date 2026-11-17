// Fachada de compatibilidade V1. Novos módulos importam suas dependências diretamente.
export { PROJECT_DIR, DATA_DIR, UPLOAD_DIR } from './config.js'
export { db } from './persistence/connection.js'
export * from './modules/library/repository.js'
export { seedPages } from './modules/library/service.js'
export { hashToken, passwordHash, verifyPassword } from './modules/auth/passwords.js'
export { createSession, getSession } from './modules/auth/repository.js'
