import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { GitHubClient, repoPath, branchPath } from './github-client.js'
import { digest, stableJson, type Staging } from './storage.js'
import { extractAttachmentRefs, sanitize } from './attachment-policy.js'
import { recordHash, validateOperation, UUID } from '../sync/folder-model.js'
import { normalizeDoc } from '../../content.js'
import { checkWireBytes } from './note-processing.js'
import { LocalWorkspaceService } from '../local-workspace/service.js'
import { defaults, fail, gitSha, MANIFEST_PATH, MAX_MANIFEST_BYTES, MAX_NOTE_BYTES, safeId, sha256, SyncError, type Manifest, type Remote, type Operation } from './types.js'

export function validateManifest(raw: unknown): Manifest {
  const m = raw as Manifest
  if (!m || m.format !== 'cathub-github-sync' || m.schemaVersion !== 1 || !UUID.test(m.workspaceId) || !m.notes || !m.attachments || Array.isArray(m.notes) || Array.isArray(m.attachments) || typeof m.notes !== 'object' || typeof m.attachments !== 'object' || Object.keys(m.notes).length > 20000 || Object.keys(m.attachments).length > 20000) return fail('INCOMPATIBLE_REPOSITORY', 'Manifesto CatHub inválido ou incompatível.')
  for (const [id, entry] of Object.entries(m.notes)) {
    if (!safeId.test(id) || ['__proto__','constructor','prototype'].includes(id) || !entry || !sha256.test(entry.hash) || !UUID.test(entry.revision) || entry.path !== `cathub/notes/${id}.json` || typeof entry.deleted !== 'boolean' || (entry.parentId !== null && !safeId.test(entry.parentId))) return fail('INVALID_MANIFEST', 'Referência de nota inválida.')
    if (!Array.isArray(entry.attachments) || entry.attachments.length > 10000 || entry.attachments.some(a => !a || !safeId.test(a.id) || !['upload','asset'].includes(a.kind) || typeof a.video !== 'boolean')) return fail('INVALID_MANIFEST', 'Referências de anexos inválidas.')
  }
  for (const [key, a] of Object.entries(m.attachments)) {
    if (!a || !safeId.test(a.id) || !['upload','asset'].includes(a.kind) || key !== `${a.kind}:${a.id}` || !sha256.test(a.hash) || a.path !== `cathub/images/${a.hash}` || typeof a.name !== 'string' || a.name.length > 250 || /[\\/\x00-\x1f]/.test(a.name) || !['image/png','image/jpeg','image/gif','image/webp'].includes(a.mime) || !Number.isInteger(a.size) || a.size < 12 || a.size > 25 * 1024 * 1024) return fail('INVALID_MANIFEST', 'Referência de imagem inválida.')
  }
  if (m.localFiles !== undefined) {
    if (!m.localFiles || typeof m.localFiles !== 'object' || Array.isArray(m.localFiles) || Object.keys(m.localFiles).length > 40000) return fail('INVALID_MANIFEST', 'Descrições de arquivos locais inválidas.')
    for (const [key, a] of Object.entries(m.localFiles)) {
      if (!a || !safeId.test(a.id) || !['upload','asset'].includes(a.kind) || key !== `${a.kind}:${a.id}` || typeof a.name !== 'string' || a.name.length > 250 || /[\\/\x00-\x1f]/.test(a.name) || typeof a.mime !== 'string' || a.mime.length > 160 || !Number.isSafeInteger(a.size) || a.size < 0) return fail('INVALID_MANIFEST', 'Descrição de arquivo local inválida.')
    }
  }
  // Validate complete hierarchy before any local writes; deleted parents require
  // explicit reparenting, never silent flattening by an importer.
  for (const [id, e] of Object.entries(m.notes)) {
    if (e.deleted) continue
    let parent = e.parentId; const seen = new Set([id])
    while (parent) {
      if (seen.has(parent) || !Object.hasOwn(m.notes, parent) || m.notes[parent].deleted) return fail('INVALID_HIERARCHY', 'Hierarquia remota inválida.')
      seen.add(parent); parent = m.notes[parent].parentId
    }
  }
  return m
}
export function validateRemoteOperation(raw: unknown, manifest: Manifest, id: string): Operation {
  const op = validateOperation(raw, manifest.workspaceId), entry = manifest.notes[id]
  if (op.noteId !== id || op.hash !== entry.hash || op.id !== entry.revision || (op.record.kind === 'deleted') !== entry.deleted || (op.record.kind === 'page' && op.record.page.parentId !== entry.parentId)) return fail('INVALID_NOTE', 'A nota não corresponde ao manifesto.')
  const refs = op.record.kind === 'page' ? [...extractAttachmentRefs(op.record.page.content).values()] : []
  if (stableJson(refs) !== stableJson(entry.attachments)) return fail('INVALID_NOTE', 'As referências da nota não correspondem ao manifesto.')
  if (op.record.kind === 'page') {
    const record = op.record
    if (recordHash({ ...record, page: { ...record.page, content: normalizeDoc(record.page.content) } }) !== op.hash) return fail('INVALID_NOTE', 'O documento contém campos não suportados ou conteúdo inseguro.')
    if (record.meta && (!['folder','document'].includes(record.meta.kind) || !LocalWorkspaceService.ALLOWED_LIBRARY_ICONS.has(record.meta.icon))) return fail('INVALID_NOTE', 'Metadados de biblioteca inválidos.')
  }
  // Remote content receives the same exclusion checks. Reject rather than
  // silently rewriting a signed/hash-validated record from another device.
  const strictConfig = { ...defaults, syncImages: false, maxImageMb: 25 }
  if (JSON.stringify(sanitize(op.record, strictConfig, () => 'inherit')) !== JSON.stringify(op.record)) return fail('UNSAFE_CONTENT', 'Documento remoto contém caminhos locais, credenciais ou anexos proibidos.')
  return op
}
export class GitHubTransport {
  constructor(readonly client: GitHubClient, readonly repository: string, readonly branch: string, private stage?: Staging) { repoPath(repository); branchPath(branch) }
  async read(): Promise<Remote> {
    await this.client.privateRepository(this.repository)
    const root = repoPath(this.repository), ref = branchPath(this.branch)
    let head: string
    try { head = (await this.client.request<{ object: { sha: string } }>(`${root}/git/ref/heads/${ref}`)).object.sha }
    catch (error) {
      if (error instanceof SyncError && ['NOT_FOUND','REMOTE_CHANGED'].includes(error.code)) {
        const branches = await this.client.request<unknown[]>(`${root}/branches?per_page=1`)
        if (branches.length) return fail('BRANCH_NOT_FOUND', 'O branch não existe. Selecione um branch existente.')
        return { head: null, tree: null, manifest: null, files: new Map() }
      }
      throw error
    }
    if (!gitSha.test(head)) return fail('INVALID_RESPONSE', 'Referência GitHub inválida.')
    const commit = await this.client.request<{ tree: { sha: string } }>(`${root}/git/commits/${head}`)
    const tree = await this.client.request<{ truncated: boolean; tree: { path: string; mode: string; type: string; sha: string; size?: number }[] }>(`${root}/git/trees/${commit.tree.sha}?recursive=1`, 'GET', undefined, MAX_MANIFEST_BYTES)
    if (tree.truncated || !Array.isArray(tree.tree) || tree.tree.length > 50000) return fail('REPOSITORY_TOO_LARGE', 'Árvore remota excede o limite seguro.')
    const files = new Map<string, { sha: string; size: number }>()
    for (const item of tree.tree) {
      if (item.type === 'tree') continue
      if (item.mode !== '100644' || item.type !== 'blob' || !gitSha.test(item.sha) || !Number.isInteger(item.size) || item.size! < 0 || !/^(?:cathub\/manifest\.json|cathub\/notes\/[a-zA-Z0-9_-]{4,100}\.json|cathub\/images\/[a-f0-9]{64})$/.test(item.path)) return fail('INCOMPATIBLE_REPOSITORY', 'O repositório deve conter somente a biblioteca CatHub, sem links ou arquivos externos.')
      files.set(item.path, { sha: item.sha, size: item.size! })
    }
    if (!files.has(MANIFEST_PATH)) return fail('INCOMPATIBLE_REPOSITORY', 'O repositório não contém um manifesto CatHub.')
    const bytes = await this.file({ files } as Remote, MANIFEST_PATH, MAX_MANIFEST_BYTES)
    let raw: unknown
    try { raw = JSON.parse(bytes.toString()) } catch { return fail('INVALID_MANIFEST', 'Manifesto remoto inválido.') }
    const manifest = validateManifest(raw)
    const allowed = new Set([MANIFEST_PATH, ...Object.values(manifest.notes).map(e => e.path), ...Object.values(manifest.attachments).map(a => a.path)])
    for (const path of files.keys()) if (!allowed.has(path)) return fail('INVALID_MANIFEST', 'Arquivo remoto sem referência no manifesto.')
    for (const path of allowed) if (!files.has(path)) return fail('INVALID_MANIFEST', 'Arquivo remoto ausente.')
    return { head, tree: commit.tree.sha, manifest, files }
  }
  async file(remote: Remote, path: string, maxBytes: number) {
    const info = remote.files.get(path)
    if (!info || info.size > maxBytes) return fail('LIMIT_EXCEEDED', 'Arquivo remoto ausente ou acima do limite.', 413)
    return this.client.blob(this.repository, info.sha, maxBytes)
  }
  async note(remote: Remote, id: string) {
    const m = remote.manifest!, bytes = await this.file(remote, m.notes[id].path, MAX_NOTE_BYTES)
    let raw: unknown
    try { raw = JSON.parse(bytes.toString()) } catch { return fail('INVALID_NOTE', 'Nota remota inválida.') }
    return validateRemoteOperation(raw, m, id)
  }
  async publish(remote: Remote, manifest: Manifest, changes: Map<string, () => Buffer | Promise<Buffer>>, progress: (current: number, total: number) => void): Promise<string | null> {
    validateManifest(manifest)
    const root = repoPath(this.repository)
    if (!changes.size && stableJson(remote.manifest) === stableJson(manifest)) return remote.head
    // Privacy and reference are rechecked immediately before the first upload.
    await this.client.privateRepository(this.repository)
    await this.assertHead(remote.head)
    if (!remote.head) {
      // GitHub rejects Git Data writes to a truly empty repository. Bootstrap
      // exactly one allowlisted empty manifest through the Contents API, then
      // publish the complete library atomically through Git Data.
      const empty: Manifest = { format: 'cathub-github-sync', schemaVersion: 1, workspaceId: manifest.workspaceId, notes: {}, attachments: {}, localFiles: {} }
      await this.client.request(`${root}/contents/${MANIFEST_PATH}`, 'PUT', { message: 'Initialize CatHub library', branch: this.branch, content: Buffer.from(JSON.stringify(empty)).toString('base64') })
      const initialized = await this.read()
      if (initialized.manifest?.workspaceId !== manifest.workspaceId) return fail('REMOTE_CHANGED', 'Outra biblioteca inicializou o repositório.')
      return this.publish(initialized, manifest, changes, progress)
    }
    const files: { path: string; mode: string; type: string; sha: string | null }[] = []
    const wanted = new Set([MANIFEST_PATH, ...Object.values(manifest.notes).map(e => e.path), ...Object.values(manifest.attachments).map(a => a.path)])
    for (const path of remote.files.keys()) if (!wanted.has(path)) files.push({ path, mode: '100644', type: 'blob', sha: null })
    let current = 0
    const toUpload = new Map(changes)
    toUpload.set(MANIFEST_PATH, () => Buffer.from(JSON.stringify(manifest)))
    const cacheKey = digest(`uploaded-blobs:${this.repository}:${this.branch}`)
    let cache: Record<string,string> = {}, reused = false
    if (this.stage && existsSync(join(this.stage.root, cacheKey))) {
      try {
        const parsed = JSON.parse(this.stage.read(cacheKey).toString()) as Record<string,string>
        if (Object.keys(parsed).length <= 40000 && Object.entries(parsed).every(([hash,sha]) => /^[a-f0-9]{64}$/.test(hash) && gitSha.test(sha))) cache = parsed
      } catch { /* A derived upload cache can be rebuilt safely. */ }
    }
    const saveCache = () => {
      try { this.stage?.write(`uploaded-blobs:${this.repository}:${this.branch}`, Buffer.from(JSON.stringify(cache))) } catch { /* Optional cache; locking the vault takes priority. */ }
    }
    const cacheOrder = Object.keys(cache); let cacheSize = cacheOrder.length, oldest = 0
    try { for (const [path, load] of toUpload) {
      if (!wanted.has(path)) return fail('INVALID_PATH', 'Arquivo fora da lista permitida.')
      this.client.signal?.throwIfAborted()
      await this.client.privateRepository(this.repository)
      const bytes = await load()
      if (path.startsWith('cathub/notes/')) checkWireBytes(bytes.length)
      if (path === MANIFEST_PATH && bytes.length > MAX_MANIFEST_BYTES) fail('LIMIT_EXCEEDED', 'Manifesto excede o limite seguro.', 413)
      const hash = digest(bytes)
      let sha = cache[hash]
      if (sha) reused = true
      else {
        sha = (await this.client.request<{ sha: string }>(`${root}/git/blobs`, 'POST', { content: bytes.toString('base64'), encoding: 'base64' })).sha
        if (!gitSha.test(sha)) return fail('INVALID_RESPONSE', 'Blob GitHub inválido.')
        if (cacheSize >= 40000) { delete cache[cacheOrder[oldest++]]; cacheSize-- }
        cache[hash] = sha; cacheOrder.push(hash); cacheSize++
      }
      if (remote.files.get(path)?.sha !== sha) files.push({ path, mode: '100644', type: 'blob', sha })
      progress(++current, toUpload.size)
      if (current % 16 === 0) saveCache()
    } } finally { saveCache() }
    if (!files.length) { await this.assertHead(remote.head); return remote.head }
    let tree: { sha: string }
    try { tree = await this.client.request<{ sha: string }>(`${root}/git/trees`, 'POST', { ...(remote.tree ? { base_tree: remote.tree } : {}), tree: files }) }
    catch (e) {
      if (reused && e instanceof SyncError && e.code === 'REMOTE_CHANGED') { cache = {}; saveCache() }
      throw e
    }
    if (!gitSha.test(tree.sha)) return fail('INVALID_RESPONSE', 'Árvore GitHub inválida.')
    if (tree.sha === remote.tree) { await this.assertHead(remote.head); return remote.head }
    const commit = await this.client.request<{ sha: string }>(`${root}/git/commits`, 'POST', { message: `CatHub sync ${randomUUID()}`, tree: tree.sha, parents: remote.head ? [remote.head] : [] })
    if (!gitSha.test(commit.sha)) return fail('INVALID_RESPONSE', 'Commit GitHub inválido.')
    // Non-fast-forward updates are refused by GitHub. A second read reduces the
    // race window; the parent commit provides the actual concurrency guarantee.
    await this.client.privateRepository(this.repository)
    await this.assertHead(remote.head)
    if (remote.head) await this.client.request(`${root}/git/refs/heads/${branchPath(this.branch)}`, 'PATCH', { sha: commit.sha, force: false })
    else await this.client.request(`${root}/git/refs`, 'POST', { ref: `refs/heads/${this.branch}`, sha: commit.sha })
    await this.assertHead(commit.sha)
    return commit.sha
  }
  private async assertHead(expected: string | null) {
    let actual: string | null = null
    try { actual = (await this.client.request<{ object: { sha: string } }>(`${repoPath(this.repository)}/git/ref/heads/${branchPath(this.branch)}`)).object.sha }
    catch (e) { if (!(e instanceof SyncError && ['NOT_FOUND','REMOTE_CHANGED'].includes(e.code) && expected === null)) throw e }
    if (actual !== expected) return fail('REMOTE_CHANGED', 'O branch mudou durante a sincronização. A leitura será repetida.')
  }
}
