import { AppError } from '../../http/errors.js'
import { db } from '../../persistence/connection.js'
import { offlineVault } from '../../persistence/vault-crypto.js'
import { getOrCreateSyncConfig, saveSyncConfig } from './repository.js'
import { unsealClientPassword, verifySyncPassword } from './crypto.js'

export const VAULT_POLICY_ID = 'cathub-local-vault-policy-v1'
export function assertUnifiedPassword(password: string) {
  if (offlineVault.enabled && !offlineVault.matchesPassword(password))
    throw new AppError(
      'Use exatamente a mesma senha mestra do cofre para sincronizar, incluindo espaços. Nenhuma nota foi transferida.',
      409
    )
}
export function assertVaultActivationPassword(userId: string, password: string) {
  const cfg = getOrCreateSyncConfig(userId)
  if (cfg.role === 'off') return
  const matches =
    cfg.role === 'client'
      ? unsealClientPassword(cfg.client_password_enc, userId, cfg.device_id) === password
      : cfg.server_password_hash
        ? verifySyncPassword(password, cfg.server_password_hash)
        : process.env.CATSTUDY_SYNC_PASSWORD === password
  if (!matches)
    throw new AppError(
      'Este dispositivo já sincroniza notas. Ative o cofre com a mesma senha do sincronizador. Para trocar essa senha, desative a sincronização e atualize todos os dispositivos de forma coordenada.',
      409
    )
}
export function enforceVaultSyncConfig(userId: string) {
  if (!offlineVault.enabled) return
  const cfg = getOrCreateSyncConfig(userId)
  if (cfg.role !== 'off') saveSyncConfig({ ...cfg, e2e_enabled: 1, last_sync_at: null })
}
export function assertCoordinatedPasswordChange(userId: string, password: string) {
  if (
    db.prepare('SELECT 1 FROM folder_sync_config WHERE user_id=?').get(userId) &&
    !offlineVault.matchesPassword(password)
  )
    throw new AppError(
      'Desconecte a pasta protegida e coordene a troca de senha nos outros computadores antes de alterar a senha do cofre.',
      409
    )
  if (getOrCreateSyncConfig(userId).role !== 'off' && !offlineVault.matchesPassword(password))
    throw new AppError(
      'A senha mestra também é a senha de sincronização. Desative a sincronização antes de trocá-la e configure a mesma nova senha em todos os dispositivos e no servidor. As notas existentes permanecem protegidas.',
      409
    )
}
