import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  Cloud,
  Copy,
  Globe,
  KeyRound,
  Laptop,
  Lock,
  RefreshCw,
  Server,
  ShieldAlert,
  Smartphone,
  Wifi
} from 'lucide-react'
import { api } from '../../api'

export type SyncRole = 'off' | 'client' | 'server'

export type SyncNetworkInfo = {
  mode: 'AUTHENTICATED' | 'PERSONAL_LOCAL' | 'PERSONAL_PASSWORD'
  host: string
  port: number
  remoteReady: boolean
  tailscaleIp: string
  envTailscaleIp: string
  detectedTailscaleIps: string[]
  suggestedTailscaleUrl: string
}

export type SyncStatusPayload = {
  role: SyncRole
  deviceId: string
  serverUrl: string
  hasServerPassword: boolean
  hasClientPassword: boolean
  e2eEnabled: boolean
  syncAssets?: boolean
  localVaultEnabled?: boolean
  sameMasterPasswordRequired?: boolean
  autoSyncMinutes: number
  lastSyncAt: string | null
  lastSyncStatus: string
  lastSyncSummary: string
  network?: SyncNetworkInfo
  history: Array<{
    id: string
    direction: string
    status: string
    pushed: number
    pulled: number
    deleted: number
    conflicts: number
    uploadsSynced: number
    message: string
    createdAt: string
  }>
}

function fmtDate(iso: string | null) {
  if (!iso) return 'Nunca sincronizado'
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'short'
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

export function SyncSettingsPanel({
  onSynced
}: {
  onSynced?: (summary: string) => void
}) {
  const [status, setStatus] = useState<SyncStatusPayload | null>(null)
  const [role, setRole] = useState<SyncRole>('off')
  const [serverUrl, setServerUrl] = useState('')
  const [password, setPassword] = useState('')
  const [e2eEnabled, setE2eEnabled] = useState(false)
  const [syncAssets, setSyncAssets] = useState(false)
  const [tailscaleIp, setTailscaleIp] = useState('')
  const [savingNetwork, setSavingNetwork] = useState(false)
  const [copiedUrl, setCopiedUrl] = useState(false)
  const [busy, setBusy] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [testing, setTesting] = useState(false)
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await api<SyncStatusPayload>('/sync/status')
      setStatus(data)
      setRole(data.role)
      setServerUrl(data.serverUrl)
      setE2eEnabled(data.e2eEnabled)
      setSyncAssets(Boolean(data.syncAssets))
      setTailscaleIp(data.network?.tailscaleIp || data.network?.envTailscaleIp || '')
    } catch (e) {
      setFeedback({
        kind: 'err',
        text: e instanceof Error ? e.message : 'Falha ao carregar status da sincronização.'
      })
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const saveConfig = async (resetCursor = false) => {
    setBusy(true)
    setFeedback(null)
    try {
      const next = await api<SyncStatusPayload>('/sync/config', {
        method: 'PUT',
        body: JSON.stringify({
          role,
          serverUrl,
          password: password || undefined,
          e2eEnabled,
          syncAssets,
          autoSyncMinutes: 0,
          resetCursor
        })
      })
      setStatus(next)
      setE2eEnabled(next.e2eEnabled)
      setSyncAssets(Boolean(next.syncAssets))
      setPassword('')
      setFeedback({
        kind: 'ok',
        text:
          role === 'off'
            ? 'Sincronização desativada.'
            : role === 'server'
              ? 'Servidor de sincronização ativo.'
              : 'Configuração salva.'
      })
      window.dispatchEvent(new CustomEvent('cathub:sync-config-changed', { detail: next }))
    } catch (e) {
      setFeedback({
        kind: 'err',
        text: e instanceof Error ? e.message : 'Falha ao salvar configuração de sincronização.'
      })
    } finally {
      setBusy(false)
    }
  }

  const testConnection = async () => {
    setTesting(true)
    setFeedback(null)
    try {
      const res = await api<{ ok: boolean; serverTime: string; mode: string }>('/sync/test', {
        method: 'POST',
        body: JSON.stringify({
          serverUrl,
          password: password || undefined,
          e2eEnabled
        })
      })
      setFeedback({
        kind: 'ok',
        text: `Servidor online (${res.mode === 'e2e' ? 'E2E' : 'Padrão'} · ${fmtDate(res.serverTime)}).`
      })
    } catch (e) {
      setFeedback({
        kind: 'err',
        text: e instanceof Error ? e.message : 'Não foi possível conectar ao servidor.'
      })
    } finally {
      setTesting(false)
    }
  }

  const syncNow = async () => {
    setSyncing(true)
    setFeedback(null)
    try {
      const res = await api<{
        ok: boolean
        summary: string
        pushed: number
        pulled: number
        deleted: number
        conflicts: number
      }>('/sync/now', { method: 'POST' })
      setFeedback({ kind: 'ok', text: `Sincronização concluída: ${res.summary}` })
      await load()
      onSynced?.(res.summary)
    } catch (e) {
      setFeedback({
        kind: 'err',
        text: e instanceof Error ? e.message : 'Falha ao sincronizar notas.'
      })
      await load()
    } finally {
      setSyncing(false)
    }
  }

  const saveTailscaleIp = async () => {
    setSavingNetwork(true)
    setFeedback(null)
    try {
      const next = await api<SyncStatusPayload>('/sync/network', {
        method: 'PUT',
        body: JSON.stringify({ tailscaleIp: tailscaleIp.trim() })
      })
      setStatus(next)
      setTailscaleIp(next.network?.tailscaleIp || next.network?.envTailscaleIp || '')
      setFeedback({
        kind: 'ok',
        text: next.network?.tailscaleIp
          ? `Endereço salvo (${next.network.suggestedTailscaleUrl || next.network.tailscaleIp}).`
          : 'IP Tailscale removido.'
      })
    } catch (e) {
      setFeedback({
        kind: 'err',
        text: e instanceof Error ? e.message : 'Falha ao salvar o IP Tailscale.'
      })
    } finally {
      setSavingNetwork(false)
    }
  }

  const copyTailscaleUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopiedUrl(true)
      window.setTimeout(() => setCopiedUrl(false), 1800)
    } catch {
      setFeedback({ kind: 'ok', text: `Endereço Tailscale: ${url}` })
    }
  }

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:8787'
  const net = status?.network

  return (
    <div className="usm-stack">
      <section className="usm-card">
        <h4><Lock size={16} /> Sincronização entre dispositivos (Rede / Tailscale)</h4>
        <p>Use a mesma senha mestra no cofre e no sincronizador de cada dispositivo. Com o cofre ativo, a transferência criptografada é obrigatória. Senhas diferentes interrompem a sincronização sem importar as notas.</p>
        <p className="usm-hint">Sincronização também replica exclusões. Para cópias versionadas nesta máquina, pendrive ou nuvem local, use a aba <strong>Dados &amp; Backup</strong>.</p>
        {status?.localVaultEnabled && <p className="usm-hint">Cofre local ativo: informe exatamente sua senha mestra, incluindo espaços. Para alterar a senha compartilhada, coordene a migração das notas em todos os dispositivos e no servidor.</p>}
      </section>
      <section className="usm-card">
        <div className="usm-row-between">
          <h4>
            <Globe size={16} /> Acesso Remoto &amp; Tailscale
          </h4>
          {net && (
            <span className="usm-sync-pill">
              {net.remoteReady ? 'Pronto para Tailscale' : `Modo local (${net.host}:${net.port})`}
            </span>
          )}
        </div>
        <p className="usm-hint">
          IP Tailscale (<code>100.x.y.z</code>) ou MagicDNS (<code>*.ts.net</code>) deste servidor.
        </p>

        <div className="usm-form-grid">
          <label>
            Endereço Tailscale
            <input
              type="text"
              placeholder="100.80.12.34 ou meu-pc.tailxxxx.ts.net"
              value={tailscaleIp}
              onChange={(e) => setTailscaleIp(e.target.value)}
            />
          </label>
          <div className="usm-field-row" style={{ justifyContent: 'flex-end' }}>
            <div className="theme-choices">
              <button
                type="button"
                className="btn primary"
                disabled={savingNetwork}
                onClick={() => void saveTailscaleIp()}
              >
                {savingNetwork ? 'Salvando…' : 'Salvar IP Tailscale'}
              </button>
              {net?.suggestedTailscaleUrl && (
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => void copyTailscaleUrl(net.suggestedTailscaleUrl)}
                >
                  <Copy size={14} /> {copiedUrl ? 'Copiado!' : 'Copiar URL'}
                </button>
              )}
            </div>
          </div>
        </div>

        {net?.detectedTailscaleIps && net.detectedTailscaleIps.length > 0 && (
          <div className="usm-sync-status-bar">
            <CheckCircle2 size={15} />
            <span>
              Tailscale detectado neste PC:{' '}
              <strong>
                {net.detectedTailscaleIps.map((ip) => `http://${ip}:${net.port}`).join(', ')}
              </strong>
            </span>
          </div>
        )}

        {net?.suggestedTailscaleUrl && (
          <p className="usm-hint">
            Endereço remoto: <code>{net.suggestedTailscaleUrl}</code>
          </p>
        )}

        {net && !net.remoteReady && (
          <p className="usm-hint">
            <ShieldAlert size={14} style={{ marginRight: 5, verticalAlign: 'middle' }} />
            Modo local (<code>{net.host}</code>) · remoto via <code>npm run start:tailscale</code>.
          </p>
        )}
      </section>

      <section className="usm-card">
        <div className="usm-row-between">
          <h4>
            <Cloud size={16} /> Sincronização de Notas
          </h4>
          {status?.role === 'client' && (
            <button
              type="button"
              className="btn primary"
              disabled={syncing || busy}
              onClick={() => void syncNow()}
            >
              <RefreshCw size={15} className={syncing ? 'spin' : ''} />{' '}
              {syncing ? 'Sincronizando…' : 'Sincronizar agora'}
            </button>
          )}
        </div>

        <div className="usm-field-row">
          <span className="usm-field-label">Modo</span>
          <div className="usm-segmented">
            <button
              type="button"
              className={role === 'off' ? 'active' : ''}
              onClick={() => setRole('off')}
            >
              Desativada
            </button>
            <button
              type="button"
              className={role === 'client' ? 'active' : ''}
              onClick={() => setRole('client')}
            >
              <Laptop size={14} style={{ marginRight: 5 }} />
              Cliente
            </button>
            <button
              type="button"
              className={role === 'server' ? 'active' : ''}
              onClick={() => setRole('server')}
            >
              <Server size={14} style={{ marginRight: 5 }} />
              Servidor
            </button>
          </div>
        </div>

        {status?.lastSyncAt && (
          <div className="usm-sync-status-bar">
            <CheckCircle2 size={15} />
            <span>
              Última sincronização: <strong>{fmtDate(status.lastSyncAt)}</strong>
              {status.lastSyncSummary ? ` · ${status.lastSyncSummary}` : ''}
            </span>
          </div>
        )}
      </section>

      {role === 'client' && (
        <section className="usm-card">
          <h4>
            <Laptop size={16} /> Conectar ao Servidor de Sincronização
          </h4>
          <p className="usm-hint">
            Escolha o celular com o sincronizador ativo ou outro CatHub em modo Servidor.
            Você pode trocar a URL depois; suas notas locais são mantidas.
          </p>
          <div className="usm-form-grid">
            <label>
              URL do servidor CatHub
              <input
                type="url"
                placeholder="http://100.x.y.z:8787 ou https://meu-pc.tailxxxx.ts.net"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
              />
            </label>
            <label>
              Senha de sincronização{' '}
              {status?.hasClientPassword && <small>(salva)</small>}
              <input
                type="password"
                placeholder={status?.hasClientPassword ? '••••••••' : 'Senha do servidor'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          </div>

          <div className="usm-field-row">
            <span className="usm-field-label">Privacidade</span>
            <div className="usm-segmented">
              <button
                type="button"
                className={!e2eEnabled ? 'active' : ''}
                disabled={status?.localVaultEnabled}
                onClick={() => setE2eEnabled(false)}
              >
                <Smartphone size={14} style={{ marginRight: 5 }} />
                Padrão
              </button>
              <button
                type="button"
                className={e2eEnabled ? 'active' : ''}
                onClick={() => setE2eEnabled(true)}
              >
                <Lock size={14} style={{ marginRight: 5 }} />
                Criptografia E2E
              </button>
            </div>
            <p className="usm-hint">
              {e2eEnabled
                ? 'Notas cifradas no dispositivo (AES-256-GCM).'
                : 'Compatível com edição direta pelo navegador.'}
            </p>
          </div>

          <div className="usm-field-row">
            <span className="usm-field-label">Anexos da Galeria</span>
            <div className="usm-segmented">
              <button
                type="button"
                className={!syncAssets ? 'active' : ''}
                onClick={() => setSyncAssets(false)}
              >
                Somente imagens das notas
              </button>
              <button
                type="button"
                className={syncAssets ? 'active' : ''}
                onClick={() => setSyncAssets(true)}
              >
                Incluir PDFs, vídeos e arquivos
              </button>
            </div>
            <p className="usm-hint">
              {syncAssets
                ? 'Sincroniza anexos de /workspace/assets referenciados nas notas (até 25 MB por arquivo). Os backups JSON das notas continuam excluindo esses anexos.'
                : 'Desativado por padrão. Apenas imagens coladas nas notas entram na sincronização; PDFs e vídeos ficam locais.'}
            </p>
          </div>

          <div className="usm-field-row">
            <span className="usm-field-label">Frequência</span>
            <p className="usm-hint">Manual · as notas são trocadas somente ao clicar em Sincronizar agora.</p>
          </div>

          <div className="theme-choices">
            <button
              type="button"
              className="btn secondary"
              disabled={testing || busy}
              onClick={() => void testConnection()}
            >
              <Wifi size={15} /> {testing ? 'Testando…' : 'Testar conexão'}
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void saveConfig(false)}
            >
              <KeyRound size={15} /> {busy ? 'Salvando…' : 'Salvar configuração'}
            </button>
            {status?.lastSyncAt && (
              <button
                type="button"
                className="btn quiet"
                disabled={busy}
                title="Força reenviar/rebaixar todas as notas na próxima sincronização"
                onClick={() => void saveConfig(true)}
              >
                Ressincronizar tudo
              </button>
            )}
          </div>
        </section>
      )}

      {role === 'server' && (
        <section className="usm-card">
          <h4>
            <Server size={16} /> Configurar este equipamento como Servidor
          </h4>
          <label>
            Senha de sincronização{' '}
            {status?.hasServerPassword && <small>(definida)</small>}
            <input
              type="password"
              placeholder={status?.hasServerPassword ? '••••••••' : 'Mín. 4 caracteres'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <p className="usm-hint">
            Endereço: <code>{net?.suggestedTailscaleUrl || currentOrigin}</code>
          </p>
          <div>
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void saveConfig(false)}
            >
              <KeyRound size={15} /> {busy ? 'Salvando…' : 'Ativar servidor'}
            </button>
          </div>
        </section>
      )}

      {role === 'off' && status?.role !== 'off' && (
        <section className="usm-card">
          <div>
            <button
              type="button"
              className="btn secondary"
              disabled={busy}
              onClick={() => void saveConfig(false)}
            >
              Desativar sincronização
            </button>
          </div>
        </section>
      )}

      {feedback && (
        <p
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          className={`settings-feedback ${feedback.kind === 'err' ? 'is-error' : ''}`}
        >
          {feedback.kind === 'err' && (
            <ShieldAlert size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
          )}
          {feedback.text}
        </p>
      )}

      {status && status.history.length > 0 && (
        <section className="usm-card">
          <h4>Histórico recente de sincronizações</h4>
          <div className="usm-sync-history">
            {status.history.slice(0, 8).map((item) => (
              <div key={item.id} className={`usm-sync-row ${item.status === 'error' ? 'is-err' : ''}`}>
                <div>
                  <strong>{fmtDate(item.createdAt)}</strong>
                  <small>{item.message}</small>
                </div>
                <span className="usm-sync-pill">
                  {item.status === 'ok' ? 'OK' : 'Erro'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
