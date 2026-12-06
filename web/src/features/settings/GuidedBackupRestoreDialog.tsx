import { useEffect, useState } from 'react'
import { AlertTriangle, FileArchive, FileText, Lock, ShieldCheck, Upload } from 'lucide-react'
import { Dialog } from '../../components/Dialog'

export type BackupPreviewSummary = {
  kind: 'notes-json' | 'encrypted-vault'
  fileName: string
  fileSize: number
  exportedAt: string | null
  version: number | null
  pagesCount: number
  sampleTitles: string[]
  curriculumCount: number
  flashcardsCount: number
  exercisesCount: number
  financeAccountsCount: number
  calendarFeedsCount: number
  pluginsCount: number
  imagesCount: number
  rawText: string
}

function fmtBytes(size: number) {
  return size < 1024 * 1024
    ? `${(size / 1024).toFixed(1)} KB`
    : `${(size / 1024 / 1024).toFixed(2)} MB`
}

function fmtDate(iso: string | null) {
  if (!iso) return 'Não informada'
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

export function inspectBackupFileText(file: File, text: string): BackupPreviewSummary {
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(text) as Record<string, unknown>
  } catch {
    throw new Error('O arquivo selecionado não é um JSON válido.')
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Formato de backup não reconhecido.')
  }

  // Encrypted offline vault envelope
  if (
    parsed.format === 'cathub-offline-encrypted' ||
    parsed.format === 'cathub-offline-vault-backup' ||
    (parsed.alg === 'aes-256-gcm' && typeof parsed.data === 'string') ||
    (parsed.v === 1 && typeof parsed.ciphertext === 'string' && typeof parsed.salt === 'string')
  ) {
    return {
      kind: 'encrypted-vault',
      fileName: file.name,
      fileSize: file.size,
      exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
      version: typeof parsed.version === 'number' ? parsed.version : typeof parsed.v === 'number' ? parsed.v : 1,
      pagesCount: 0,
      sampleTitles: [],
      curriculumCount: 0,
      flashcardsCount: 0,
      exercisesCount: 0,
      financeAccountsCount: 0,
      calendarFeedsCount: 0,
      pluginsCount: 0,
      imagesCount: 0,
      rawText: text
    }
  }

  if (parsed.format !== 'lm-study-hub-backup' || !Array.isArray(parsed.pages)) {
    throw new Error(
      'Este arquivo não parece ser um backup do CatHub (formato esperado: lm-study-hub-backup ou cofre criptografado).'
    )
  }

  const pages = parsed.pages as Array<{ title?: string }>
  const curriculum = Array.isArray(parsed.curriculum) ? parsed.curriculum : []
  const exercises = Array.isArray(parsed.exercises) ? parsed.exercises : []
  const uploads = Array.isArray(parsed.uploads) ? parsed.uploads : []
  const flashcardsObj = parsed.flashcards as { cards?: unknown[] } | unknown[] | undefined
  const flashcardsCount = Array.isArray(flashcardsObj)
    ? flashcardsObj.length
    : Array.isArray(flashcardsObj?.cards)
      ? flashcardsObj.cards.length
      : 0
  const financeObj = parsed.finance as { accounts?: unknown[] } | undefined
  const financeAccountsCount = Array.isArray(financeObj?.accounts) ? financeObj.accounts.length : 0
  const calendarObj = parsed.calendar as { feeds?: unknown[] } | unknown[] | undefined
  const calendarFeedsCount = Array.isArray(calendarObj)
    ? calendarObj.length
    : Array.isArray(calendarObj?.feeds)
      ? calendarObj.feeds.length
      : 0
  const pluginsObj = parsed.plugins as { plugins?: unknown[] } | unknown[] | undefined
  const pluginsCount = Array.isArray(pluginsObj)
    ? pluginsObj.length
    : Array.isArray(pluginsObj?.plugins)
      ? pluginsObj.plugins.length
      : 0

  return {
    kind: 'notes-json',
    fileName: file.name,
    fileSize: file.size,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
    version: typeof parsed.version === 'number' ? parsed.version : null,
    pagesCount: pages.length,
    sampleTitles: pages
      .slice(0, 8)
      .map((p) => (typeof p?.title === 'string' && p.title.trim() ? p.title.trim() : 'Sem título')),
    curriculumCount: curriculum.length,
    flashcardsCount,
    exercisesCount: exercises.length,
    financeAccountsCount,
    calendarFeedsCount,
    pluginsCount,
    imagesCount: uploads.length,
    rawText: text
  }
}

export function GuidedBackupRestoreDialog({
  file,
  busy,
  onCancel,
  onConfirm
}: {
  file: File | null
  busy: boolean
  onCancel: () => void
  onConfirm: (payload: { rawText: string; kind: BackupPreviewSummary['kind']; secret?: string }) => Promise<void>
}) {
  const [summary, setSummary] = useState<BackupPreviewSummary | null>(null)
  const [parseError, setParseError] = useState('')
  const [secret, setSecret] = useState('')

  useEffect(() => {
    if (!file) {
      setSummary(null)
      setParseError('')
      setSecret('')
      return
    }
    let cancelled = false
    setSummary(null)
    setParseError('')
    setSecret('')
    void file
      .text()
      .then((text) => {
        if (cancelled) return
        setSummary(inspectBackupFileText(file, text))
      })
      .catch((err) => {
        if (cancelled) return
        setParseError(err instanceof Error ? err.message : 'Não foi possível ler o arquivo de backup.')
      })
    return () => {
      cancelled = true
    }
  }, [file])

  if (!file) return null

  const includedModules = summary
    ? [
        summary.pagesCount > 0 && `${summary.pagesCount} nota(s)`,
        summary.curriculumCount > 0 && `${summary.curriculumCount} item(ns) do currículo`,
        summary.flashcardsCount > 0 && `${summary.flashcardsCount} flashcard(s)`,
        summary.exercisesCount > 0 && `${summary.exercisesCount} exercício(s)`,
        summary.financeAccountsCount > 0 && `${summary.financeAccountsCount} conta(s) financeiras`,
        summary.calendarFeedsCount > 0 && `${summary.calendarFeedsCount} agenda(s)`,
        summary.pluginsCount > 0 && `${summary.pluginsCount} configuração(ões) de plugins`,
        summary.imagesCount > 0 && `${summary.imagesCount} imagem(ns) incorporada(s)`
      ].filter(Boolean)
    : []

  return (
    <Dialog
      className="confirm-dialog guided-restore-dialog"
      labelledBy="guided-restore-title"
      onClose={onCancel}
    >
      <div className="guided-restore-header">
        <h3 id="guided-restore-title" style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0 }}>
          {summary?.kind === 'encrypted-vault' ? <Lock size={18} /> : <FileArchive size={18} />}
          Restauração guiada de backup
        </h3>
      </div>

      {parseError ? (
        <div role="alert" className="guided-restore-alert">
          <AlertTriangle size={16} />
          <span>{parseError}</span>
        </div>
      ) : !summary ? (
        <p role="status">Analisando conteúdo do backup…</p>
      ) : (
        <div className="guided-restore-body">
          <div className="guided-restore-type">
            <span className={`hub-badge ${summary.kind === 'encrypted-vault' ? 'ok' : ''}`}>
              {summary.kind === 'encrypted-vault'
                ? 'Cópia criptografada do cofre'
                : 'Backup de notas e módulos (JSON)'}
            </span>
            <small>
              {summary.fileName} · {fmtBytes(summary.fileSize)}
              {summary.version ? ` · formato v${summary.version}` : ''}
            </small>
          </div>

          <dl className="guided-restore-meta">
            <div>
              <dt>Data de exportação</dt>
              <dd>{fmtDate(summary.exportedAt)}</dd>
            </div>
            {summary.kind === 'notes-json' && (
              <div>
                <dt>Quantidade de notas</dt>
                <dd>{summary.pagesCount}</dd>
              </div>
            )}
          </dl>

          {summary.kind === 'notes-json' ? (
            <>
              <div className="guided-restore-section">
                <strong>Conteúdo incluído</strong>
                <p>
                  {includedModules.length
                    ? includedModules.join(' · ')
                    : 'Nenhuma nota ou módulo detectado neste arquivo.'}
                </p>
              </div>

              {summary.sampleTitles.length > 0 && (
                <div className="guided-restore-section">
                  <strong>Prévia das notas ({summary.sampleTitles.length} de {summary.pagesCount})</strong>
                  <ul className="guided-restore-preview-list">
                    {summary.sampleTitles.map((title, idx) => (
                      <li key={`${idx}-${title}`}>
                        <FileText size={13} aria-hidden="true" /> {title}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="usm-hint">
                <ShieldCheck size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                Os links internos entre notas serão remapeados automaticamente. Arquivos da galeria
                não estão incluídos neste backup JSON.
              </p>
            </>
          ) : (
            <div className="guided-restore-section">
              <p>
                Este arquivo está criptografado com AES-256-GCM. Se o cofre atual já estiver aberto
                com a mesma senha mestra, deixe o campo abaixo em branco; caso contrário, informe a
                senha mestra ou a chave de recuperação de 64 caracteres da época em que o backup foi
                gerado.
              </p>
              <label style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                <span>Senha mestra ou chave de recuperação (opcional)</span>
                <input
                  type="password"
                  placeholder="Deixe vazio para usar o cofre aberto atual"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                />
              </label>
            </div>
          )}
        </div>
      )}

      <div className="guided-restore-actions">
        <button type="button" className="btn secondary" disabled={busy} onClick={onCancel}>
          Cancelar
        </button>
        {summary && !parseError && (
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() =>
              void onConfirm({
                rawText: summary.rawText,
                kind: summary.kind,
                secret: secret.trim() || undefined
              })
            }
          >
            <Upload size={15} /> {busy ? 'Restaurando…' : 'Confirmar e restaurar'}
          </button>
        )}
      </div>
    </Dialog>
  )
}
