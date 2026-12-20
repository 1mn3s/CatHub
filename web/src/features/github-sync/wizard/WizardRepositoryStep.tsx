import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck
} from 'lucide-react'
import { githubSyncAdapter } from '../adapter'
import { getAvailableConnectModes } from '../GitHubRepositoryPicker'
import { splitRepositoryFullName } from '../helpers'
import type { GitHubConnectMode, GitHubPreviewResponse, GitHubRepository } from '../types'

export type WizardRepositorySelection = {
  repository: GitHubRepository
  preview: GitHubPreviewResponse
  mode: GitHubConnectMode
  syncImages: boolean
  remoteReviewed: boolean
}

type Props = {
  selection: WizardRepositorySelection | null
  defaultSyncImages: boolean
  maxImageMb: number
  installationUrl: string | null
  onSelectChange: (next: WizardRepositorySelection | null) => void
  onGoToStep: (step: number) => void
}

function formatPermissionsLabel(repo: GitHubRepository): string {
  const contents = repo.permissions?.contents || 'write'
  const metadata = repo.permissions?.metadata || 'read'
  const contentsText = contents === 'write' ? 'Contents: leitura e escrita' : `Contents: ${contents}`
  const metadataText = metadata === 'read' ? 'Metadata: leitura' : `Metadata: ${metadata}`
  return `${contentsText} · ${metadataText}`
}

export function WizardRepositoryStep({
  selection,
  defaultSyncImages,
  maxImageMb,
  installationUrl,
  onSelectChange,
  onGoToStep
}: Props) {
  const [repos, setRepos] = useState<GitHubRepository[]>([])
  const [loadingRepos, setLoadingRepos] = useState(true)
  const [repoError, setRepoError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')

  const [selectedRepo, setSelectedRepo] = useState<GitHubRepository | null>(
    selection?.repository ?? null
  )
  const [preview, setPreview] = useState<GitHubPreviewResponse | null>(selection?.preview ?? null)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)

  const [mode, setMode] = useState<GitHubConnectMode | null>(selection?.mode ?? null)
  const [syncImages, setSyncImages] = useState<boolean>(
    selection?.syncImages ?? defaultSyncImages
  )
  const [remoteReviewed, setRemoteReviewed] = useState<boolean>(selection?.remoteReviewed ?? false)

  const previewAbortRef = useRef<AbortController | null>(null)

  const loadRepos = useCallback(async () => {
    setLoadingRepos(true)
    setRepoError(null)
    try {
      const res = await githubSyncAdapter.listRepositories()
      setRepos(res.repositories)
    } catch (err) {
      setRepoError(
        err instanceof Error
          ? err.message
          : 'Não foi possível listar os repositórios autorizados.'
      )
    } finally {
      setLoadingRepos(false)
    }
  }, [])

  useEffect(() => {
    void loadRepos()
    return () => {
      previewAbortRef.current?.abort()
    }
  }, [loadRepos])

  const emitSelection = useCallback(
    (
      nextRepo: GitHubRepository | null,
      nextPreview: GitHubPreviewResponse | null,
      nextMode: GitHubConnectMode | null,
      nextSyncImages: boolean,
      nextReviewed: boolean
    ) => {
      if (nextRepo && nextRepo.private && nextPreview && nextPreview.compatible && nextMode) {
        onSelectChange({
          repository: nextRepo,
          preview: nextPreview,
          mode: nextMode,
          syncImages: nextSyncImages,
          remoteReviewed: nextPreview.empty ? true : nextReviewed
        })
      } else {
        onSelectChange(null)
      }
    },
    [onSelectChange]
  )

  const handleSelectRepo = useCallback(
    async (repo: GitHubRepository) => {
      // Strictly prevent selecting public repositories
      if (!repo.private) return

      previewAbortRef.current?.abort()
      const ctrl = new AbortController()
      previewAbortRef.current = ctrl

      setSelectedRepo(repo)
      setPreview(null)
      setPreviewError(null)
      setMode(null)
      setRemoteReviewed(false)
      setLoadingPreview(true)
      onSelectChange(null)

      try {
        const res = await githubSyncAdapter.previewRepository(
          repo.fullName,
          repo.defaultBranch || 'main',
          ctrl.signal
        )
        if (ctrl.signal.aborted) return
        setPreview(res)
        const modes = getAvailableConnectModes(res)
        const chosenMode = modes[0] ?? null
        setMode(chosenMode)
        const autoReviewed = res.empty
        setRemoteReviewed(autoReviewed)
        emitSelection(repo, res, chosenMode, syncImages, autoReviewed)
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        setPreviewError(
          err instanceof Error
            ? err.message
            : 'Não foi possível analisar o repositório selecionado.'
        )
      } finally {
        if (!ctrl.signal.aborted) setLoadingPreview(false)
      }
    },
    [emitSelection, onSelectChange, syncImages]
  )

  const filteredRepos = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return repos
    return repos.filter((r) => r.fullName.toLowerCase().includes(q))
  }, [repos, filter])

  const availableModes = useMemo(() => getAvailableConnectModes(preview), [preview])
  const hasRemoteContent = Boolean(preview && !preview.empty && preview.compatible)

  return (
    <div className="ghs-wizard-stack">
      <p className="ghs-subtitle">
        Apenas repositórios <strong>privados</strong> autorizados na instalação do seu GitHub App
        podem ser selecionados. Repositórios públicos são bloqueados automaticamente.
      </p>

      <div className="ghs-inline-row">
        <input
          type="search"
          className="input"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filtrar repositórios privados…"
          aria-label="Filtrar repositórios privados"
        />
        <button
          type="button"
          className="btn secondary sm"
          disabled={loadingRepos}
          onClick={() => void loadRepos()}
        >
          <RefreshCw size={13} className={loadingRepos ? 'spin' : ''} aria-hidden="true" />
          <span>Atualizar</span>
        </button>
      </div>

      {repoError && (
        <div className="ghs-callout is-error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <strong>Não foi possível carregar os repositórios</strong>
            <p>{repoError}</p>
          </div>
        </div>
      )}

      {loadingRepos ? (
        <div className="ghs-inline-status" role="status">
          <Loader2 size={15} className="spin" aria-hidden="true" />
          <span>Consultando repositórios autorizados pelo backend…</span>
        </div>
      ) : filteredRepos.length === 0 ? (
        <div className="ghs-callout">
          <Lock size={16} aria-hidden="true" />
          <div>
            <strong>Nenhum repositório privado autorizado encontrado</strong>
            <p>
              Verifique se você criou um repositório privado e o selecionou em{' '}
              <strong>Only select repositories</strong> na instalação do seu GitHub App.
            </p>
            <div className="ghs-actions" style={{ marginTop: 8 }}>
              <button type="button" className="btn secondary sm" onClick={() => onGoToStep(5)}>
                Voltar à instalação
              </button>
              {installationUrl && (
                <a
                  className="btn secondary sm"
                  href={installationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={13} aria-hidden="true" />
                  Ajustar no GitHub
                </a>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="ghs-repo-list" role="listbox" aria-label="Repositórios disponíveis">
          {filteredRepos.map((repo) => {
            const { owner, name } = splitRepositoryFullName(repo.fullName)
            const isSelected = selectedRepo?.fullName === repo.fullName
            const isPublicBlocked = !repo.private
            return (
              <button
                key={repo.fullName}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={isPublicBlocked}
                className={`ghs-repo-row ghs-repo-card ${isSelected ? 'selected' : ''} ${
                  isPublicBlocked ? 'is-disabled' : ''
                }`}
                onClick={() => void handleSelectRepo(repo)}
              >
                <div className="ghs-repo-main">
                  <div className="ghs-repo-title-line">
                    <span className="ghs-repo-name">{name}</span>
                    <span className={`ghs-privacy-tag ${isPublicBlocked ? 'is-blocked' : ''}`}>
                      {isPublicBlocked ? (
                        <>
                          <Globe size={11} aria-hidden="true" />
                          Público (bloqueado)
                        </>
                      ) : (
                        <>
                          <Lock size={11} aria-hidden="true" />
                          Privado
                        </>
                      )}
                    </span>
                    {repo.state && <span className="ghs-repo-state-tag">{repo.state}</span>}
                  </div>
                  <div className="ghs-repo-subline">
                    <span>Proprietário: {owner || '—'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatPermissionsLabel(repo)}</span>
                  </div>
                </div>
                <span className="ghs-repo-branch">
                  <GitBranch size={12} aria-hidden="true" />
                  {repo.defaultBranch || 'main'}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {selectedRepo && (
        <div className="ghs-preview-box">
          <div className="ghs-header">
            <div className="ghs-title-group">
              <strong style={{ fontSize: 13.5 }}>{selectedRepo.fullName}</strong>
              <span className="ghs-subtitle" style={{ fontSize: 12 }}>
                Branch: {selectedRepo.defaultBranch || 'main'} · Privado
              </span>
            </div>
            {preview && !loadingPreview && (
              <span
                className={`ghs-state-indicator ${
                  preview.compatible ? 'is-ok' : 'is-error'
                }`}
              >
                {preview.compatible ? (
                  <>
                    <CheckCircle2 size={14} aria-hidden="true" />
                    {preview.empty ? 'Repositório vazio' : 'Biblioteca CatHub'}
                  </>
                ) : (
                  <>
                    <AlertTriangle size={14} aria-hidden="true" />
                    Incompatível
                  </>
                )}
              </span>
            )}
          </div>

          {loadingPreview && (
            <div className="ghs-inline-status" role="status">
              <Loader2 size={14} className="spin" aria-hidden="true" />
              <span>Verificando estado do repositório…</span>
            </div>
          )}

          {previewError && (
            <p className="ghs-note is-error" role="alert">
              {previewError}
            </p>
          )}

          {preview && !loadingPreview && (
            <>
              <div className="ghs-preview-stats">
                <div className="ghs-meta-item">
                  <span className="ghs-meta-label">Notas locais</span>
                  <span className="ghs-meta-value">{preview.localNotes}</span>
                </div>
                <div className="ghs-meta-item">
                  <span className="ghs-meta-label">Notas remotas</span>
                  <span className="ghs-meta-value">{preview.remoteNotes}</span>
                </div>
                <div className="ghs-meta-item">
                  <span className="ghs-meta-label">Estado remoto</span>
                  <span className="ghs-meta-value">
                    {preview.empty
                      ? 'Vazio (pronto)'
                      : preview.compatible
                        ? 'Biblioteca existente'
                        : 'Conteúdo incompatível'}
                  </span>
                </div>
                <div className="ghs-meta-item">
                  <span className="ghs-meta-label">Conflitos previstos</span>
                  <span className="ghs-meta-value">{preview.conflicts}</span>
                </div>
              </div>

              {!preview.compatible && (
                <div className="ghs-callout is-error" role="alert">
                  <AlertTriangle size={16} aria-hidden="true" />
                  <div>
                    <strong>Repositório incompatível</strong>
                    <p>
                      Este repositório contém arquivos que não pertencem a uma biblioteca do CatHub
                      (por exemplo, um README inicial ou código-fonte). Escolha um repositório
                      privado vazio ou uma biblioteca já criada pelo CatHub.
                    </p>
                  </div>
                </div>
              )}

              {preview.compatible && hasRemoteContent && (
                <div className="ghs-review-box">
                  <div className="ghs-review-head">
                    <ShieldCheck size={15} aria-hidden="true" />
                    <strong>Revisão de conteúdo remoto existente</strong>
                  </div>
                  <p className="ghs-subtitle">
                    Este repositório já possui <strong>{preview.remoteNotes}</strong> nota(s).
                    Revise como deseja combinar com este dispositivo antes de avançar:
                  </p>

                  <div className="ghs-mode-list" role="radiogroup" aria-label="Modo de conexão">
                    {availableModes.includes('merge') && (
                      <label className="ghs-mode-option">
                        <input
                          type="radio"
                          name="ghs-wizard-connect-mode"
                          checked={mode === 'merge'}
                          onChange={() => {
                            setMode('merge')
                            emitSelection(selectedRepo, preview, 'merge', syncImages, remoteReviewed)
                          }}
                        />
                        <span>
                          <strong>Mesclar bibliotecas</strong>
                          <small>
                            Mantém suas {preview.localNotes} nota(s) locais e combina com as{' '}
                            {preview.remoteNotes} nota(s) remotas sem apagar dados.
                          </small>
                        </span>
                      </label>
                    )}

                    {availableModes.includes('import') && (
                      <label className="ghs-mode-option">
                        <input
                          type="radio"
                          name="ghs-wizard-connect-mode"
                          checked={mode === 'import'}
                          onChange={() => {
                            setMode('import')
                            emitSelection(
                              selectedRepo,
                              preview,
                              'import',
                              syncImages,
                              remoteReviewed
                            )
                          }}
                        />
                        <span>
                          <strong>Importar biblioteca existente</strong>
                          <small>
                            Baixa as {preview.remoteNotes} nota(s) do repositório para este
                            dispositivo vazio.
                          </small>
                        </span>
                      </label>
                    )}
                  </div>

                  <label className="ghs-folder-check">
                    <input
                      type="checkbox"
                      checked={remoteReviewed}
                      onChange={(e) => {
                        const checked = e.target.checked
                        setRemoteReviewed(checked)
                        emitSelection(selectedRepo, preview, mode, syncImages, checked)
                      }}
                    />
                    <span>
                      Revisei o conteúdo remoto e confirmo o modo selecionado acima (nenhum dado
                      será alterado até a etapa final).
                    </span>
                  </label>
                </div>
              )}

              {preview.compatible && (
                <label className="ghs-folder-check">
                  <input
                    type="checkbox"
                    checked={syncImages}
                    onChange={(e) => {
                      const next = e.target.checked
                      setSyncImages(next)
                      emitSelection(selectedRepo, preview, mode, next, remoteReviewed)
                    }}
                  />
                  <span>
                    Sincronizar imagens das notas (até {maxImageMb} MB por imagem). Vídeos
                    permanecem apenas neste dispositivo.
                  </span>
                </label>
              )}

              {preview.warnings.length > 0 && (
                <div className="ghs-note">
                  {preview.warnings.map((w, idx) => (
                    <div key={idx}>{w}</div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
