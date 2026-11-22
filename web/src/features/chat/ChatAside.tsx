import { useEffect } from 'react'
import { Dialog } from '../../components/Dialog'
import { useCatChat } from './ChatContext'
import { ChatSettingsSection, ChatModelSelector, ChatConversationPagination } from './ChatPrimitives'
import { ChatModelManagerLauncher } from './ChatModelManagerLauncher'
import './aside.css'

export function ChatAsideNavigation() {
  const chat = useCatChat()
  return <nav className="chat-filter-tabs" aria-label="Seções do Cat Chat">
    {(['conversations', 'models', 'settings'] as const).map((view, index) => <button type="button" key={view}
      aria-pressed={chat.asideView === view} className={`chat-filter-tab ${chat.asideView === view ? 'is-active' : ''}`}
      onClick={() => chat.setAsideView(view)}>{['Conversas', 'Modelos', 'Configurações'][index]}</button>)}
  </nav>
}

export function ChatAsidePanel() {
  const chat = useCatChat(), cfg = chat.info?.settings
  const enabled = cfg?.mode === 'LOCAL_SERVER' && cfg.consent
  const model = chat.activeConversation ? chat.activeConversation.model : cfg?.model || ''
  const matchedProfile = chat.profileInfo?.model === model && chat.profileInfo.endpoint === cfg?.endpoint ? chat.profileInfo : null
  const connected = enabled && chat.runtimeStatus.connection === 'connected' && chat.runtimeStatus.runtime?.endpoint === cfg?.endpoint
  const label = connected ? 'Conectado' : chat.runtimeStatus.connection === 'checking' ? 'Verificando'
    : chat.runtimeStatus.connection === 'unavailable' ? 'Indisponível' : 'Não verificado'
  useEffect(() => {
    if (enabled && model && !matchedProfile) void chat.loadModelProfile(model)
  }, [enabled, model, cfg?.endpoint, chat.profileRevision, chat.loadModelProfile])
  return <section className="chat-aside-panel" aria-label="Preferências do Cat Chat">
    {chat.asideView !== 'conversations' && <button type="button" className="btn quiet" onClick={() => chat.setAsideView('conversations')}>Voltar às conversas</button>}
    <p role="status" aria-label="Conexão compartilhada do Cat Chat">Conexão: <strong>{label}</strong></p>
    {chat.runtimeStatus.error && <p role="alert">{chat.runtimeStatus.error}</p>}
    <dl><dt>Provedor</dt><dd>{chat.info?.provider || 'Ollama'}</dd>
      <dt>Endpoint</dt><dd>{cfg?.endpoint || 'Nenhum runtime autorizado'}</dd>
      <dt>Modelo padrão</dt><dd data-chat-default>{cfg?.model || 'Sem padrão'}</dd>
      <dt>Modelo ativo da conversa</dt><dd data-chat-active>{chat.activeConversation?.model || 'Sem modelo de conversa'}</dd></dl>
    <button type="button" className="btn secondary" disabled={!enabled || chat.runtimeStatus.connection === 'checking'}
      onClick={() => void chat.probeRuntime()}>Verificar conexão do Cat Chat</button>
    {chat.asideView === 'conversations' ? <>
      <label>Conversa <select aria-label="Conversa nas opções compactas" value={chat.activeId ?? ''}
        onChange={(e) => { if (e.target.value) void chat.selectConversation(e.target.value) }}>
        {!chat.activeId && <option value="">Selecione…</option>}
        {chat.activeConversation && !chat.conversations.some((c) => c.id === chat.activeId) && <option value={chat.activeConversation.id}>{chat.activeConversation.title}</option>}
        {chat.conversations.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
      </select></label><ChatConversationPagination />
    </> : <>
      <ChatModelSelector compact />
      <section aria-label="Perfil do modelo em uso"><h3>Perfil do modelo em uso</h3>
        {matchedProfile ? <dl>
          <dt>Thinking salvo (próximo envio)</dt><dd>{matchedProfile.profile.thinking}{matchedProfile.profile.thinkingLevel ? ` · ${matchedProfile.profile.thinkingLevel}` : ''}</dd>
          <dt>Contexto</dt><dd>{matchedProfile.profile.contextTokens} tokens · {matchedProfile.profile.maxMessages} mensagens</dd>
          <dt>Retenção</dt><dd>{matchedProfile.profile.keepAliveSeconds} segundos</dd>
        </dl> : <p>Perfil não validado neste runtime. As preferências salvas não foram alteradas.</p>}
        {enabled && model && <button type="button" className="btn quiet" onClick={() => void chat.loadModelProfile(model)}>Atualizar perfil em uso</button>}
      </section>
      {chat.asideView === 'models' ? <ChatModelManagerLauncher /> : <>
        <ChatSettingsSection section="provider" /><ChatSettingsSection section="persistence" />
        <p>Somente mensagens desta conversa são enviadas. Sem acesso automático a notas, arquivos, terminal ou internet.
          Conversas temporárias ficam em memória; persistência é opt-in.</p>
      </>}
    </>}
  </section>
}

export function CompactChatPreferences() {
  const chat = useCatChat()
  return <Dialog labelledBy="compact-chat-options" className="chat-preferences-dialog" onClose={chat.closeChatPreferences}>
    <h2 id="compact-chat-options">Opções do Cat Chat</h2>
    <ChatAsideNavigation /><ChatAsidePanel />
    <button type="button" className="btn secondary" onClick={chat.closeChatPreferences}>Fechar opções do Cat Chat</button>
  </Dialog>
}
