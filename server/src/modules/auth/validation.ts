import { AppError } from '../../http/errors.js'

export function credentials(input: unknown, setup = false) {
  const data = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const username = typeof data.username === 'string' ? data.username.trim() : ''
  const password = typeof data.password === 'string' ? data.password : ''
  if (setup && (username.length < 3 || username.length > 40 || !/^[-\w.]+$/.test(username))) {
    throw new AppError('Usuário precisa ter 3 a 40 caracteres: letras, números, _ . -', 400)
  }
  if (setup && (password.length < 12 || password.length > 200)) {
    throw new AppError('Escolha uma senha com pelo menos 12 caracteres', 400)
  }
  return { username, password }
}
