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
  const [autoSyncMinutes, setAutoSyncMinutes] = useState(0)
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
      setAutoSyncMinutes(data.autoSyncMinutes)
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
          password: password.trim() || undefined,
          e2eEnabled,
          autoSyncMinutes,
          resetCursor
        })
      })
      setStatus(next)
      setPassword('')
      setFeedback({
        kind: 'ok',
        text:
          role === 'off'
            ? 'Sincronização desativada neste dispositivo.'
            : role === 'server'
              ? 'Este equipamento agora aceita sincronização de notas protegida por senha.'
              : 'Configuração de cliente salva! Você já pode clicar em Sincronizar agora.'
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
          password: password.trim() || undefined,
          e2eEnabled
        })
      })
      setFeedback({
        kind: 'ok',
        text: `Conexão aprovada! Servidor online (${res.mode === 'e2e' ? 'E2E' : 'Padrão'} · ${fmtDate(res.serverTime)}).`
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
          ? `IP Tailscale salvo (${next.network.suggestedTailscaleUrl || next.network.tailscaleIp})! Origem liberada automaticamente no modo servidor.`
          : 'IP Tailscale removido da configuração local.'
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

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://SEU-IP:8787'
  const net = status?.network

  return (
    <div className="usm-stack">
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
          Informe abaixo o <strong>IP do Tailscale</strong> deste computador (faixa{' '}
          <code>100.x.y.z</code> ou MagicDNS <code>*.ts.net</code>). Essa origem passa a ser aceita
          no modo servidor sem erro de <code>PUBLIC_ORIGIN</code> — também configurável via{' '}
          <code>TAILSCALE_IP</code> no <code>.env</code>.
        </p>

        <div className="usm-form-grid">
          <label>
            IP ou endereço Tailscale deste servidor
            <input
              type="text"
              placeholder="ex.: 100.80.12.34 ou meu-pc.tailxxxx.ts.net"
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
            URL pronta para o celular / Android / outro PC:{' '}
            <code>{net.suggestedTailscaleUrl}</code>
          </p>
        )}

        {net && !net.remoteReady && (
          <p className="usm-hint">
            <ShieldAlert size={14} style={{ marginRight: 5, verticalAlign: 'middle' }} />
            O servidor está restrito a este computador (<code>{net.mode}</code> /{' '}
            <code>{net.host}</code>). Para acessar via Tailscale ou app Android, inicie com{' '}
            <code>npm run start:tailscale</code> ou abra <code>iniciar-tailscale.bat</code>.
          </p>
        )}
      </section>

      <section className="usm-card">
        <div className="usm-row-between">
          <h4>
            <Cloud size={16} /> Sincronização de Notas (Estilo Trilium)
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
        <p className="usm-hint">
          Sincronize <strong>somente suas Notas</strong> (pastas, tags, imagens das notas e
          exclusões) entre Desktop, Notebook e Celular usando um servidor CatHub próprio protegido
          por senha. Conflitos simultâneos são preservados automaticamente no{' '}
          <strong>Histórico de Versões</strong>.
        </p>

        <div className="usm-field-row">
          <span className="usm-field-label">Papel deste dispositivo</span>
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
              Cliente (PC / Notebook)
            </button>
            <button
              type="button"
              className={role === 'server' ? 'active' : ''}
              onClick={() => setRole('server')}
            >
              <Server size={14} style={{ marginRight: 5 }} />
              Servidor de Sincronização
            </button>
          </div>
        </div>

        {status?.lastSyncAt && (
          <div className="usm-sync-status-bar">
            <CheckCircle2 size={15} />
            <span>
              Último sync: <strong>{fmtDate(status.lastSyncAt)}</strong>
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
              {status?.hasClientPassword && <small>(salva — digite apenas para trocar)</small>}
              <input
                type="password"
                placeholder={status?.hasClientPassword ? '••••••••' : 'Digite a senha do servidor'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          </div>

          <div className="usm-field-row">
            <span className="usm-field-label">Modo de privacidade</span>
            <div className="usm-segmented">
              <button
                type="button"
                className={!e2eEnabled ? 'active' : ''}
                onClick={() => setE2eEnabled(false)}
              >
                <Smartphone size={14} style={{ marginRight: 5 }} />
                Padrão (abre no celular pelo navegador)
              </button>
              <button
                type="button"
                className={e2eEnabled ? 'active' : ''}
                onClick={() => setE2eEnabled(true)}
              >
                <Lock size={14} style={{ marginRight: 5 }} />
                Criptografia E2E (AES-256-GCM)
              </button>
            </div>
            <p className="usm-hint">
              {e2eEnabled
                ? 'Modo Cofre E2E: suas notas e imagens são cifradas neste dispositivo antes de sair. O servidor guarda apenas blocos cifrados (não exibe texto legível no navegador do servidor).'
                : 'Modo Padrão: protegido por senha na autenticação; o servidor também mantém suas notas prontas para abrir e editar direto no navegador do celular (PWA).'}
            </p>
          </div>

          <div className="usm-field-row">
            <span className="usm-field-label">Frequência de sincronização</span>
            <div className="usm-segmented">
              {[
                [0, 'Manual (só quando eu clicar)'],
                [5, 'A cada 5 min'],
                [15, 'A cada 15 min'],
                [30, 'A cada 30 min']
              ].map(([min, label]) => (
                <button
                  key={min}
                  type="button"
                  className={autoSyncMinutes === min ? 'active' : ''}
                  onClick={() => setAutoSyncMinutes(Number(min))}
                >
                  {label}
                </button>
              ))}
            </div>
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
            Senha de sincronização deste servidor{' '}
            {status?.hasServerPassword && <small>(já definida — digite apenas para alterar)</small>}
            <input
              type="password"
              placeholder={
                status?.hasServerPassword ? '••••••••' : 'Crie uma senha forte (mín. 4 caracteres)'
              }
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <p className="usm-hint">
            Endereço atual: <code>{net?.suggestedTailscaleUrl || currentOrigin}</code>. Para aceitar
            conexões de outros equipamentos via Tailscale, rede local ou VPS, inicie com{' '}
            <code>npm run start:tailscale</code> (ou <code>CATSTUDY_MODE=AUTHENTICATED</code> e{' '}
            <code>HOST=0.0.0.0</code>). No celular ou app Android, basta informar esse endereço!
          </p>
          <div>
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void saveConfig(false)}
            >
              <KeyRound size={15} /> {busy ? 'Salvando…' : 'Ativar servidor de sincronização'}
            </button>
          </div>
        </section>
      )}

      {role === 'off' && status?.role !== 'off' && (
        <section className="usm-card">
          <p className="usm-hint">Clique abaixo para confirmar a desativação da sincronização.</p>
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
