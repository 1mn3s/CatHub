import { AppError } from '../../http/errors.js'
import type { FolderOperation } from '../sync/folder-model.js'

export class SyncError extends AppError {
  constructor(message: string, public code: string, status: AppError['status'] = 409, public retryAt = 0) {
    super(message, status, { code })
  }
}
export const fail = (code: string, message: string, status: AppError['status'] = 409): never => { throw new SyncError(message, code, status) }
export type Policy = 'inherit' | 'include' | 'local-only'
export type SyncConfig = {
  autoSync: boolean; intervalMinutes: number; syncOnStartup: boolean; syncImages: boolean
  maxImageMb: number; maxAttachmentsTotalMb: number; excludedFolderIds: string[]
}
export const defaults: SyncConfig = { autoSync: false, intervalMinutes: 5, syncOnStartup: true,
  syncImages: true, maxImageMb: 10, maxAttachmentsTotalMb: 250, excludedFolderIds: [] }
export type AttachmentRef = { id: string; kind: 'upload' | 'asset'; video: boolean }
export type Entry = { hash: string; path: string; revision: string; deleted: boolean; parentId: string | null; attachments: AttachmentRef[] }
export type Attachment = { id: string; kind: 'upload' | 'asset'; name: string; mime: string; size: number; hash: string; path: string }
export type LocalFile = Pick<Attachment, 'id' | 'kind' | 'name' | 'mime' | 'size'>
export type Manifest = {
  format: 'cathub-github-sync'; schemaVersion: 1; workspaceId: string
  notes: Record<string, Entry>; attachments: Record<string, Attachment>
  localFiles?: Record<string, LocalFile>
}
export type Remote = { head: string | null; tree: string | null; manifest: Manifest | null; files: Map<string, { sha: string; size: number }> }
export type Operation = FolderOperation
export type ConfigRow = {
  user_id: string; provider: 'none' | 'github'; repository: string | null; branch: string | null
  workspace_id: string | null; device_id: string; config_json: string; baseline_json: string
  last_sync_at: string | null; confirmed_head: string | null
  github_account_id: string | null; repository_id: string | null
}
export const safeId = /^[a-zA-Z0-9_-]{4,100}$/
export const sha256 = /^[a-f0-9]{64}$/
export const gitSha = /^[a-f0-9]{40}$/
export const MANIFEST_PATH = 'cathub/manifest.json'
export const MAX_NOTE_BYTES = 8 * 1024 * 1024
// Local input and wire payload have different budgets. Keep input below the
// 26 MiB staging/rollback envelope, including vault overhead.
export const MAX_LOCAL_NOTE_BYTES = 24 * 1024 * 1024
export const MAX_SCAN_BYTES = 512 * 1024 * 1024
export type NoteIssue = { id: string; state: 'TOO_LARGE' | 'FAILED' | 'PENDING'; code: string; message: string }
export const MAX_MANIFEST_BYTES = 8 * 1024 * 1024
