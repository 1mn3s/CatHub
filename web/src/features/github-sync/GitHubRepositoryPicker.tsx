import { useGitHubSync } from './useGitHubSync'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ExternalLink, GitBranch, Loader2, Lock, Plus, RefreshCw } from 'lucide-react'
import {
  connectGitHubRepository,
  createGitHubRepository,
  listGitHubRepositories,
  previewGitHubRepository
} from './api'
import type { GitHubConnectMode, GitHubPreviewResponse, GitHubRepository } from './types'

type Props = {
  onConnected: () => Promise<void> | void
}

export function getAvailableConnectModes(preview: GitHubPreviewResponse | null): GitHubConnectMode[] {
  if (!preview || !preview.compatible) return []
  if (preview.empty) return ['initialize']
  if (preview.localNotes === 0) return ['import']
  return ['merge']
}

export function GitHubRepositoryPicker({ onConnected }: Props) {
  const { status, updateConfig } = useGitHubSync()
  const [imagesConfirmed, setImagesConfirmed] = useState(false)
  const [images, setImages] = useState(status.config.syncImages)
  const [tab, setTab] = useState<'create' | 'existing'>('create')
  const [repos, setRepos] = useState<GitHubRepository[]>([])
  const [canCreate, setCanCreate] = useState(false)
  const [loadingRepos, setLoadingRepos] = useState(true)
  const [repoError, setRepoError] = useState<string | null>(null)

  const [newRepoName, setNewRepoName] = useState('CatHub-Vault')
  const [creating, setCreating] = useState(false)
  const [filter, setFilter] = useState('')

  const [selected, setSelected] = useState<GitHubRepository | null>(null)
  const [preview, setPreview] = useState<GitHubPreviewResponse | null>(null)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)

  const [mode, setMode] = useState<GitHubConnectMode | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)

  const previewAbortRef = useRef<AbortController | null>(null)

  const loadRepos = useCallback(async () => {
    setLoadingRepos(true)
    setRepoError(null)
    try {
      const res = await listGitHubRepositories()
      setRepos(res.repositories)
      setCanCreate(res.canCreate)
      if (!res.canCreate && res.repositories.length > 0) {
        setTab('existing')
      }
    } catch (err) {
      setRepoError(
        err instanceof Error ? err.message : 'Não foi possível listar os repositórios privados.'
      )
    } finally {
      setLoadingRepos(false)
    }
  }, [])

  useEffect(() => {
    void loadRepos()
  }, [loadRepos])

  const loadPreview = useCallback(async (repo: GitHubRepository) => {
    previewAbortRef.current?.abort()
    const ctrl = new AbortController()
    previewAbortRef.current = ctrl

    setSelected(repo)
    setPreview(null)
    setImagesConfirmed(false)
    setPreviewError(null)
    setConnectError(null)
    setMode(null)
    setLoadingPreview(true)

    try {
      const res = await previewGitHubRepository(repo.fullName, repo.defaultBranch || 'main', ctrl.signal)
      setPreview(res)
      const modes = getAvailableConnectModes(res)
      setMode(modes[0] ?? null)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      setPreviewError(
        err instanceof Error ? err.message : 'Não foi possível analisar o repositório selecionado.'
      )
    } finally {
      if (!ctrl.signal.aborted) setLoadingPreview(false)
    }
  }, [])

  useEffect(() => () => previewAbortRef.current?.abort(), [])

  const handleCreate = useCallback(async () => {
    const trimmed = newRepoName.trim()
    if (!trimmed) return
    setCreating(true)
    setRepoError(null)
    try {
      const res = await createGitHubRepository(trimmed)
      const created: GitHubRepository = 'repository' in res ? res.repository : res
      setRepos((prev) => [created, ...prev.filter((r) => r.fullName !== created.fullName)])
      setTab('existing')
      await loadPreview(created)
    } catch (err) {
      setRepoError(
        err instanceof Error ? err.message : 'Não foi possível criar o repositório privado.'
      )
    } finally {
      setCreating(false)
    }
  }, [newRepoName, loadPreview])

  const handleConnect = useCallback(async () => {
    if (!selected || !mode || !preview?.compatible || !imagesConfirmed) return
    setConnecting(true)
    setConnectError(null)
    try {
      await connectGitHubRepository(selected.fullName, selected.defaultBranch || 'main', mode)
      await onConnected()
    } catch (err) {
      setConnectError(
        err instanceof Error ? err.message : 'Não foi possível conectar o repositório.'
      )
    } finally {
      setConnecting(false)
    }
  }, [selected, mode, preview, onConnected, imagesConfirmed])

  const filteredRepos = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return repos
    return repos.filter((r) => r.fullName.toLowerCase().includes(q))
  }, [repos, filter])

  const availableModes = useMemo(() => getAvailableConnectModes(preview), [preview])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="ghs-tabs" role="tablist" aria-label="Escolha de repositório">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'create'}
          className={`ghs-tab ${tab === 'create' ? 'active' : ''}`}
          onClick={() => setTab('create')}
        >
          Criar novo repositório privado
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'existing'}
          className={`ghs-tab ${tab === 'existing' ? 'active' : ''}`}
          onClick={() => setTab('existing')}
        >
          Conectar repositório existente
        </button>
      </div>

      {repoError && (
        <p className="ghs-note is-error" role="alert">
          {repoError}
        </p>
      )}

      {tab === 'create' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {canCreate ? (
            <>
              <label className="ghs-field">
                <span>Nome do repositório privado</span>
                <div className="ghs-inline-row">
                  <input
                    type="text"
                    className="input"
                    value={newRepoName}
                    onChange={(e) => setNewRepoName(e.target.value)}
                    placeholder="CatHub-Vault"
                    disabled={creating}
                  />
                  <button
                    type="button"
                    className="btn primary"
                    disabled={creating || !newRepoName.trim()}
                    onClick={() => void handleCreate()}
                  >
                    {creating ? <Loader2 size={14} className="spin" /> : <Plus size={14} />}
                    Criar repositório
                  </button>
                </div>
              </label>
              <p className="ghs-subtitle">
                O repositório será criado como privado na sua conta GitHub.
              </p>
            </>
          ) : (
            <div className="ghs-note">
              <p style={{ margin: '0 0 8px' }}>
                Crie manualmente um repositório privado vazio no GitHub, sem README, licença ou
                .gitignore (sugestão: <strong>CatHub-Vault</strong>), exclusivo para notas. Instale a
                integração selecionando somente esse repositório e atualize a lista abaixo.
              </p>
              <div className="ghs-actions">
                <a
                  className="btn ghost sm"
                  href={status.setup?.createRepositoryUrl || "https://github.com/new"}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={13} />
                  Criar no GitHub
                </a>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => {
                    setTab('existing')
                    void loadRepos()
                  }}
                >
                  <RefreshCw size={13} />
                  Atualizar lista
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'existing' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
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
              className="btn ghost sm"
              onClick={() => void loadRepos()}
              disabled={loadingRepos}
            >
              <RefreshCw size={13} className={loadingRepos ? 'spin' : ''} />
              Atualizar lista
            </button>
          </div>

          {loadingRepos ? (
            <p className="ghs-subtitle" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Loader2 size={14} className="spin" />
              Carregando repositórios privados…
            </p>
          ) : filteredRepos.length === 0 ? (
            <p className="ghs-note">
              Nenhum repositório privado autorizado foi encontrado. Crie um repositório privado no
              GitHub e clique em Atualizar lista.
            </p>
          ) : (
            <div className="ghs-repo-list" role="listbox" aria-label="Repositórios privados">
              {filteredRepos.map((repo) => {
                const isSelected = selected?.fullName === repo.fullName
                return (
                  <button
                    key={repo.fullName}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`ghs-repo-row ${isSelected ? 'selected' : ''}`}
                    onClick={() => void loadPreview(repo)}
                  >
                    <span className="ghs-repo-name">
                      <Lock size={12} style={{ marginRight: 6, verticalAlign: '-1px' }} />
                      {repo.fullName}
                    </span>
                    <span className="ghs-repo-branch">
                      <GitBranch size={12} />
                      {repo.defaultBranch || 'main'}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      {selected && (
        <div className="ghs-preview-box">
          <div className="ghs-header">
            <strong style={{ fontSize: 13 }}>{selected.fullName}</strong>
            <span className="ghs-repo-branch">
              <Lock size={12} />
              Privado
            </span>
          </div>

          {loadingPreview && (
            <p className="ghs-subtitle" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Loader2 size={14} className="spin" />
              Analisando repositório…
            </p>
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
                  <span className="ghs-meta-label">Biblioteca remota</span>
                  <span className="ghs-meta-value">
                    {preview.empty ? 'Repositório vazio' : 'Biblioteca encontrada'}
                  </span>
                </div>
                <div className="ghs-meta-item">
                  <span className="ghs-meta-label">Conflitos previstos</span>
                  <span className="ghs-meta-value">{preview.conflicts}</span>
                </div>
              </div>

              {!preview.compatible && (
                <p className="ghs-note is-error" role="alert">
                  <AlertTriangle size={13} style={{ marginRight: 6, verticalAlign: '-2px' }} />
                  Este repositório não é compatível com a biblioteca do CatHub. Escolha um
                  repositório vazio ou já criado pelo CatHub.
                </p>
              )}

              {preview.warnings.length > 0 && (
                <div className="ghs-note is-warning">
                  {preview.warnings.map((w, idx) => (
                    <div key={idx}>{w}</div>
                  ))}
                </div>
              )}

              {preview.compatible && <div className="ghs-note">
                <p>5. Preferências de imagens</p>
                <label><input type="checkbox" checked={images} onChange={e => {setImages(e.target.checked); setImagesConfirmed(false)}} /> Sincronizar imagens elegíveis (até {status.config.maxImageMb} MB). Vídeos permanecem locais.</label>
                <button type="button" className="btn ghost sm" onClick={async () => { if (await updateConfig({syncImages: images})) setImagesConfirmed(true) }}>{imagesConfirmed ? 'Preferências confirmadas' : 'Confirmar preferências de imagens'}</button>
              </div>}
              {preview.compatible && imagesConfirmed && (
                <div className="ghs-mode-list" role="radiogroup" aria-label="Modo de conexão">
                  <label
                    className={`ghs-mode-option ${!availableModes.includes('initialize') ? 'disabled' : ''}`}
                  >
                    <input
                      type="radio"
                      name="ghs-connect-mode"
                      checked={mode === 'initialize'}
                      disabled={!availableModes.includes('initialize')}
                      onChange={() => setMode('initialize')}
                    />
                    <span>
                      <strong>Inicializar repositório vazio</strong>
                      <small>Envia suas notas locais para iniciar a sincronização neste repositório.</small>
                    </span>
                  </label>

                  <label
                    className={`ghs-mode-option ${!availableModes.includes('merge') ? 'disabled' : ''}`}
                  >
                    <input
                      type="radio"
                      name="ghs-connect-mode"
                      checked={mode === 'merge'}
                      disabled={!availableModes.includes('merge')}
                      onChange={() => setMode('merge')}
                    />
                    <span>
                      <strong>Mesclar bibliotecas</strong>
                      <small>
                        Mantém suas notas locais e combina com as notas do repositório sem perder
                        dados.
                      </small>
                    </span>
                  </label>

                  <label
                    className={`ghs-mode-option ${!availableModes.includes('import') ? 'disabled' : ''}`}
                  >
                    <input
                      type="radio"
                      name="ghs-connect-mode"
                      checked={mode === 'import'}
                      disabled={!availableModes.includes('import')}
                      onChange={() => setMode('import')}
                    />
                    <span>
                      <strong>Importar biblioteca</strong>
                      <small>
                        {preview.localNotes > 0
                          ? 'A importação exige uma biblioteca local vazia. Use mesclar para preservar suas notas.'
                          : 'Baixa a biblioteca existente do repositório para este dispositivo.'}
                      </small>
                    </span>
                  </label>
                </div>
              )}

              {mode === 'import' && preview.localNotes > 0 && (
                <p className="ghs-note is-warning">
                  Você possui {preview.localNotes} nota(s) local(is). Prefira{' '}
                  <strong>Mesclar bibliotecas</strong> se quiser preservar alterações locais.
                </p>
              )}

              {connectError && (
                <p className="ghs-note is-error" role="alert">
                  {connectError}
                </p>
              )}

              <div className="ghs-actions">
                <button
                  type="button"
                  className="btn primary"
                  disabled={!preview.compatible || !mode || !imagesConfirmed || connecting}
                  onClick={() => void handleConnect()}
                >
                  {connecting && <Loader2 size={14} className="spin" />}
                  {mode === 'initialize'
                    ? 'Inicializar e conectar'
                    : mode === 'merge'
                      ? 'Mesclar e conectar'
                      : 'Importar e conectar'}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
