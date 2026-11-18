import { useEffect, useState } from 'react'
import { api } from '../../api'
import { Dialog } from '../../components/Dialog'
import './model-profile.css'

export type Profile = { thinking: 'auto' | 'on' | 'off'; thinkingLevel: string | null; contextTokens: number
  maxMessages: number; maxInputChars: number; keepAliveSeconds: number
  ramGiB: number | null; vramGiB: number | null; resourcesConfirmed: boolean }
export type ModelProfileInfo = { model: string; endpoint: string; size: number; profile: Profile
  details: { thinkingValues: (boolean | string)[]; thinkingDefault: boolean | string | null; contextLength: number | null } }

export function ChatModelProfile({ model, onClose, onSaved }: { model: string; onClose: () => void; onSaved?: (info: ModelProfileInfo) => void }) {
  const [info, setInfo] = useState<ModelProfileInfo | null>(null), [profile, setProfile] = useState<Profile | null>(null)
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void api<ModelProfileInfo>('/chat/models/profile', { method: 'POST', signal: controller.signal, body: JSON.stringify({ model }) })
      .then((data) => { if (!controller.signal.aborted) { setInfo(data); setProfile(data.profile) } })
      .catch((e) => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [model])
  async function save() {
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await api<ModelProfileInfo & { estimate: { estimatedMemoryBytes: number | null } }>('/chat/models/profile', { method: 'PUT', body: JSON.stringify({ model, profile }) })
      setInfo(result); onSaved?.(result)
      setNotice(`Perfil salvo para este modelo e runtime. Será aplicado no próximo envio. Memória estimada: ${result.estimate.estimatedMemoryBytes === null
        ? 'cache desconhecido' : `${(result.estimate.estimatedMemoryBytes / 1024 ** 3).toFixed(2)} GiB`}; não é uma medição nem garantia.`)
    } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao salvar perfil.') }
    finally { setBusy(false) }
  }
  async function unload() {
    if (!confirm('Liberar este modelo da memória do runtime compartilhado? Outros aplicativos podem estar usando-o. Nenhum peso será excluído.')) return
    setBusy(true); setError(''); setNotice('')
    try { await api('/chat/models/unload', { method: 'POST', body: JSON.stringify({ model, confirm: true }) }); setNotice('O runtime confirmou a liberação solicitada.') }
    catch (e) { setError(e instanceof Error ? e.message : 'Falha ao liberar modelo.') }
    finally { setBusy(false) }
  }
  const levels = info?.details.thinkingValues.filter((v): v is string => typeof v === 'string') ?? []
  return <Dialog labelledBy="chat-profile-title" onClose={onClose} busy={busy} className="chat-model-profile">
    <h2 id="chat-profile-title">Perfil de geração do Cat Chat</h2>
    <p>{model}{info ? ` em ${info.endpoint}` : ''}</p>
    {!profile && !error && <p role="status">Consultando capacidades, sem carregar o modelo…</p>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {profile && info && <fieldset disabled={busy} className="models-section">
      <label>Raciocínio <select aria-label="Raciocínio do modelo" value={profile.thinking} onChange={(e) => setProfile({ ...profile,
        thinking: e.target.value as Profile['thinking'], thinkingLevel: e.target.value === 'on' && !info.details.thinkingValues.includes(true)
          ? levels[0] ?? null : null })}>
        <option value="auto">Automático (padrão do Ollama)</option>
        <option value="on" disabled={!info.details.thinkingValues.includes(true) && !levels.length}>Ativado, se suportado</option>
        <option value="off" disabled={!info.details.thinkingValues.includes(false)}>Desativado, se suportado</option>
      </select></label>
      <p>Padrão informado: {info.details.thinkingDefault === null ? 'não informado' : String(info.details.thinkingDefault)}.
        O raciocínio de protocolo não é exibido nem salvo como resposta. Sem metadados, somente Automático.</p>
      {profile.thinking === 'on' && levels.length > 0 && <label>Nível do modelo <select aria-label="Nível de raciocínio"
        value={profile.thinkingLevel ?? ''} onChange={(e) => setProfile({ ...profile, thinkingLevel: e.target.value || null })}>
        {info.details.thinkingValues.includes(true) && <option value="">Ativação booleana</option>}
        {levels.map((v) => <option key={v} value={v}>{v}</option>)}
      </select></label>}
      <label>Contexto (tokens) <input aria-label="Contexto em tokens" type="number" min={2048} max={Math.min(32768, info.details.contextLength ?? 4096)}
        value={profile.contextTokens} onChange={(e) => setProfile({ ...profile, contextTokens: Number(e.target.value) })} /></label>
      <p>Limite informado: {info.details.contextLength ?? 'desconhecido'}; limite do Hub: 32768. Mais contexto exige mais memória.</p>
      <label>Mensagens no contexto <input aria-label="Máximo de mensagens no contexto" type="number" min={2} max={64}
        value={profile.maxMessages} onChange={(e) => setProfile({ ...profile, maxMessages: Number(e.target.value) })} /></label>
      <label>Orçamento de caracteres <input aria-label="Orçamento de caracteres do contexto" type="number" min={4000} max={128000}
        value={profile.maxInputChars} onChange={(e) => setProfile({ ...profile, maxInputChars: Number(e.target.value) })} /></label>
      <label>Manter modelo na memória <select aria-label="Retenção do modelo" value={profile.keepAliveSeconds}
        onChange={(e) => setProfile({ ...profile, keepAliveSeconds: Number(e.target.value) })}>
        <option value={0}>Liberar após resposta</option><option value={60}>1 minuto</option>
        <option value={300}>5 minutos</option><option value={600}>10 minutos</option>
      </select></label>
      <label>RAM do runtime (GiB) <input aria-label="RAM para geração" type="number" min={0} max={100000} value={profile.ramGiB ?? ''}
        onChange={(e) => setProfile({ ...profile, ramGiB: e.target.value === '' ? null : Number(e.target.value) })} /></label>
      <label>VRAM do runtime (GiB) <input aria-label="VRAM para geração" type="number" min={0} max={100000} value={profile.vramGiB ?? ''}
        onChange={(e) => setProfile({ ...profile, vramGiB: e.target.value === '' ? null : Number(e.target.value) })} /></label>
      <label className="ai-check"><input type="checkbox" checked={profile.resourcesConfirmed}
        onChange={(e) => setProfile({ ...profile, resourcesConfirmed: e.target.checked })} />
        Conferi os recursos do dispositivo do Ollama. Contexto/cache têm custo adicional e estimativas não garantem execução.</label>
      <button type="button" className="btn primary" onClick={() => void save()}>Salvar perfil do modelo</button>
      <button type="button" className="btn secondary" onClick={() => void unload()}>Liberar modelo da memória</button>
    </fieldset>}
    <button type="button" className="btn secondary" disabled={busy} onClick={onClose}>Fechar perfil</button>
  </Dialog>
}
