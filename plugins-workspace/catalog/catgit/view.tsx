import { useEffect, useRef, useState } from 'react'
import { FilePlus2, GitBranch, GitCommitHorizontal, Plus } from 'lucide-react'
import git from 'isomorphic-git'
import type { PluginViewProps } from '../../sdk/types'
import { initSandboxRepo } from './service'

export default function CatGitView({ config, host }: PluginViewProps) {
  const repoRef = useRef<Awaited<ReturnType<typeof initSandboxRepo>> | null>(null)
  const [branch, setBranch] = useState('main')
  const [branches, setBranches] = useState<string[]>([])
  const [newBranchName, setNewBranchName] = useState('')
  const [filePath, setFilePath] = useState('notes.md')
  const [fileContent, setFileContent] = useState('# Anotação versionada com Git\n\nPrimeiro rascunho.')
  const [commitMsg, setCommitMsg] = useState('feat: adiciona notes.md')
  const [commits, setCommits] = useState<Array<{ oid: string; message: string; author: string; timestamp: number }>>([])
  const [statusRows, setStatusRows] = useState<Array<{ file: string; status: string }>>([])
  const [error, setError] = useState('')

  const authorName = String(config.authorName || 'CatHub User')
  const authorEmail = String(config.authorEmail || 'user@cathub.local')

  const refreshRepo = async () => {
    if (!repoRef.current) return
    const { fs, dir } = repoRef.current
    const curr = (await git.currentBranch({ fs, dir })) || 'main'
    const allBranches = await git.listBranches({ fs, dir })
    const log = await git.log({ fs, dir, depth: 20 })
    const matrix = await git.statusMatrix({ fs, dir })
    setBranch(curr)
    setBranches(allBranches)
    setCommits(
      log.map((c) => ({
        oid: c.oid.slice(0, 7),
        message: c.commit.message.trim(),
        author: c.commit.author.name,
        timestamp: c.commit.author.timestamp * 1000
      }))
    )
    setStatusRows(
      matrix.map(([filepath, head, workdir, stage]) => ({
        file: filepath,
        status:
          head === 1 && workdir === 1 && stage === 1
            ? 'limpo'
            : stage === 2
              ? 'staged'
              : workdir === 2
                ? 'modificado/novo'
                : 'alterado'
      }))
    )
  }

  useEffect(() => {
    void initSandboxRepo(authorName, authorEmail)
      .then(async (repo) => {
        repoRef.current = repo
        await refreshRepo()
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Erro ao iniciar isomorphic-git.'))
  }, [])

  const saveAndCommit = async () => {
    if (!repoRef.current) return
    setError('')
    try {
      const { fs, dir } = repoRef.current
      const cleanPath = filePath.trim().replace(/^\/+/, '')
      if (!cleanPath || cleanPath.includes('..')) throw new Error('Nome de arquivo inválido.')
      await fs.promises.writeFile(`${dir}/${cleanPath}`, fileContent)
      await git.add({ fs, dir, filepath: cleanPath })
      await git.commit({
        fs,
        dir,
        message: commitMsg.trim() || `update ${cleanPath}`,
        author: { name: authorName, email: authorEmail }
      })
      await refreshRepo()
      host.notify(`Commit criado na branch ${branch}!`, 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro no commit.')
    }
  }

  const createBranch = async () => {
    if (!repoRef.current || !newBranchName.trim()) return
    setError('')
    try {
      const { fs, dir } = repoRef.current
      await git.branch({ fs, dir, ref: newBranchName.trim(), checkout: true })
      setNewBranchName('')
      await refreshRepo()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar branch.')
    }
  }

  const switchBranch = async (name: string) => {
    if (!repoRef.current) return
    const { fs, dir } = repoRef.current
    await git.checkout({ fs, dir, ref: name })
    await refreshRepo()
  }

  return (
    <div className="eco-stack">
      {error && <div className="hub-alert">{error}</div>}
      <section className="hub-card">
        <div className="fin-filters">
          <span className="hub-badge accent"><GitBranch size={13} /> Branch: {branch}</span>
          {branches.map((b) => (
            <button key={b} type="button" className={`hub-btn sm ${b === branch ? 'primary' : ''}`} onClick={() => void switchBranch(b)}>
              {b}
            </button>
          ))}
          <input
            type="text"
            className="fin-input"
            style={{ width: 160 }}
            value={newBranchName}
            onChange={(e) => setNewBranchName(e.target.value)}
            placeholder="nova-branch"
          />
          <button type="button" className="hub-btn sm" onClick={() => void createBranch()}>
            <Plus size={13} /> Criar Branch
          </button>
        </div>
      </section>

      <div className="eco-split">
        <section className="hub-card eco-stack">
          <h3>Editar Arquivo & Commit (isomorphic-git)</h3>
          <input type="text" className="fin-input eco-mono" value={filePath} onChange={(e) => setFilePath(e.target.value)} />
          <textarea rows={6} className="fin-input eco-mono" style={{ height: 'auto', padding: 10 }} value={fileContent} onChange={(e) => setFileContent(e.target.value)} />
          <div className="fin-filters">
            <input type="text" className="fin-input" style={{ flex: 1 }} value={commitMsg} onChange={(e) => setCommitMsg(e.target.value)} placeholder="Mensagem do commit" />
            <button type="button" className="hub-btn primary sm" onClick={() => void saveAndCommit()}>
              <GitCommitHorizontal size={14} /> Add & Commit
            </button>
          </div>
          <div className="eco-table-wrap">
            <table className="eco-table">
              <thead><tr><th>Arquivo</th><th>Status Git</th></tr></thead>
              <tbody>
                {statusRows.map((r) => (
                  <tr key={r.file}><td className="eco-mono">{r.file}</td><td><span className="hub-badge">{r.status}</span></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3>Histórico de Commits ({commits.length})</h3>
            <button
              type="button"
              className="hub-btn sm"
              onClick={() =>
                void host.createNote(
                  `Git Log (${branch})`,
                  `# Histórico Git — branch \`${branch}\`\n\n${commits.map((c) => `- \`${c.oid}\` **${c.message}** (${c.author})`).join('\n')}`
                )
              }
            >
              <FilePlus2 size={14} /> Nota
            </button>
          </div>
          {commits.map((c) => (
            <div key={c.oid} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 10 }}>
              <div className="hub-actions">
                <code className="hub-badge accent">{c.oid}</code>
                <strong>{c.message}</strong>
              </div>
              <div className="plugin-desc" style={{ fontSize: '0.78rem', marginTop: 4 }}>
                {c.author} · {new Date(c.timestamp).toLocaleString('pt-BR')}
              </div>
            </div>
          ))}
        </section>
      </div>
    </div>
  )
}
