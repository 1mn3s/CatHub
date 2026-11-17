import { useEffect, useId, useRef, useState } from 'react'
import {
  Bot,
  Cpu,
  Download,
  LoaderCircle,
  MessageSquarePlus,
  RefreshCw,
  RotateCcw,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square
} from 'lucide-react'
import { ModelManagerLauncher } from '../ai/ModelManagerLauncher'
import { useCatChat } from './ChatContext'
import { ChatMarkdown } from './ChatMarkdown'
import type { ChatSettings } from './types'

const defaultSettings: ChatSettings = {
  mode: 'OFF',
  endpoint: '',
  model: '',
  consent: false,
  persistenceEnabled: false
}

export function ChatModelSelector({ compact = false }: { compact?: boolean }) {
  const chat = useCatChat()
  const active = chat.activeConversation
  const enabled = chat.info?.settings.mode === 'LOCAL_SERVER' && chat.info.settings.consent
  const currentModel = active ? active.model : (chat.info?.settings.model ?? '')

  const modelOptions = [
    ...new Set(
      [
        currentModel,
        chat.info?.settings.model ?? '',
        ...chat.installedModels.map((m) => m.name)
      ].filter(Boolean)
    )
  ]

  if (!enabled) {
    return (
      <button
        type="button"
        className={`chat-status-pill is-off ${compact ? 'is-compact' : ''}`}
        onClick={chat.openSettings}
        title="Abrir configurações do Cat Chat / IA"
      >
        <span className="chat-status-dot is-off" aria-hidden="true" />
        <span>IA desligada</span>
        <Settings2 size={13} aria-hidden="true" />
      </button>
    )
  }

  return (
    <div className={`chat-model-bar ${compact ? 'is-compact' : ''}`}>
      <span className="chat-status-dot is-online" aria-hidden="true" />
      <Cpu size={14} aria-hidden="true" />
      <label className="chat-model-label">
        <span className="sr-only">Modelo da conversa</span>
        <select
          aria-label="Modelo da conversa"
          value={currentModel}
          disabled={chat.busy || chat.working}
          onChange={(e) => {
            const nextModel = e.target.value
            if (active) {
              void chat.setConversationModel(active.id, nextModel)
            } else if (chat.info) {
              void chat.saveSettings({ ...chat.info.settings, model: nextModel })
            }
          }}
        >
          <option value="">Selecionar modelo…</option>
          {modelOptions.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="icon-btn sm chat-probe-btn"
        title="Atualizar lista de modelos locais"
        aria-label="Atualizar lista de modelos locais"
        disabled={chat.busy || chat.working}
        onClick={() => void chat.probeModels()}
      >
        <RefreshCw size={13} />
      </button>
    </div>
  )
}

export function ChatSettingsSection() {
  const chat = useCatChat()
  const [draft, setDraft] = useState<ChatSettings>(defaultSettings)

  useEffect(() => {
    if (!chat.info) {
      void chat.refreshSettings()
    }
  }, [chat])

  useEffect(() => {
    if (!chat.info) return
    setDraft(chat.info.settings)
  }, [chat.info])

  const enabled = chat.info?.settings.mode === 'LOCAL_SERVER' && chat.info.settings.consent
  const availableModels = [
    ...new Set(
      [
        draft.model,
        chat.info?.settings.model ?? '',
        ...chat.installedModels.map((m) => m.name)
      ].filter(Boolean)
    )
  ]

  return (
    <div className="chat-settings-section">
      <div className="chat-settings-header">
        <div>
          <h4>Cat Chat · IA e Privacidade</h4>
          <p className="chat-privacy-note">
            <ShieldCheck size={14} /> Configuração independente do Cat Study. Só envia mensagens da
            própria conversa ao runtime local aprovado.
          </p>
        </div>
        <small className={`chat-mode-pill ${enabled ? 'is-online' : 'is-off'}`}>
          {!chat.info
            ? 'Carregando…'
            : enabled
              ? `LOCAL · ${chat.info.settings.model || 'sem padrão'}`
              : 'OFF · IA desligada'}
        </small>
      </div>

      <form
        className="chat-settings-form"
        onSubmit={(e) => {
          e.preventDefault()
          void chat.saveSettings(draft)
        }}
      >
        <div className="chat-settings-grid">
          <label>
            Modo do Cat Chat
            <select
              aria-label="Modo do Cat Chat"
              value={draft.mode}
              disabled={chat.working || chat.busy || !chat.info}
              onChange={(e) => {
                const nextMode = e.target.value as ChatSettings['mode']
                setDraft({
                  ...draft,
                  mode: nextMode,
                  endpoint:
                    nextMode === 'LOCAL_SERVER'
                      ? draft.endpoint || chat.info?.endpoints[0] || ''
                      : '',
                  model: nextMode === 'LOCAL_SERVER' ? draft.model : '',
                  consent: false
                })
              }}
            >
              <option value="OFF">OFF — IA desligada</option>
              <option value="LOCAL_SERVER">LOCAL_SERVER — Ollama próprio</option>
            </select>
          </label>

          {draft.mode === 'LOCAL_SERVER' && (
            <>
              <label>
                Endpoint aprovado (Cat Chat)
                <select
                  aria-label="Endpoint aprovado do Cat Chat"
                  value={draft.endpoint}
                  disabled={chat.working || chat.busy}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      endpoint: e.target.value,
                      model: '',
                      consent: false
                    })
                  }
                >
                  <option value="">Selecione o endpoint</option>
                  {chat.info?.endpoints.map((ep) => (
                    <option key={ep} value={ep}>
                      {ep}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Modelo padrão para novas conversas
                <select
                  aria-label="Modelo padrão do Cat Chat"
                  value={draft.model}
                  disabled={chat.working || chat.busy}
                  onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                >
                  <option value="">Selecione após listar modelos</option>
                  {availableModels.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </div>

        {draft.mode === 'LOCAL_SERVER' && (
          <label className="ai-check">
            <input
              type="checkbox"
              checked={draft.consent}
              disabled={chat.working || chat.busy}
              onChange={(e) => setDraft({ ...draft, consent: e.target.checked })}
            />
            Autorizo o Cat Chat a usar o runtime local selecionado e confirmei que o Ollama opera
            com OLLAMA_NO_CLOUD=1.
          </label>
        )}

        <label className="ai-check">
          <input
            type="checkbox"
            checked={draft.persistenceEnabled}
            disabled={chat.working || chat.busy}
            onChange={(e) => setDraft({ ...draft, persistenceEnabled: e.target.checked })}
          />
          Habilitar armazenamento persistente de conversas no SQLite deste servidor (opt-in).
        </label>

        <div className="chat-settings-actions">
          <button
            type="submit"
            className="btn secondary"
            disabled={
              chat.working ||
              chat.busy ||
              !chat.info ||
              (draft.mode === 'LOCAL_SERVER' && (!draft.endpoint || !draft.consent))
            }
          >
            Salvar configuração do Cat Chat
          </button>

          {enabled && draft.mode === 'LOCAL_SERVER' && (
            <button
              type="button"
              className="btn secondary"
              disabled={chat.working || chat.busy}
              onClick={() =>
                void (async () => {
                  const list = await chat.probeModels()
                  if (list.length > 0 && !draft.model) {
                    setDraft((prev) => ({ ...prev, model: list[0] }))
                  }
                })()
              }
            >
              <RefreshCw size={15} /> Listar modelos do Cat Chat
            </button>
          )}

          <ModelManagerLauncher />

          <button
            type="button"
            className="btn secondary"
            disabled={chat.working || chat.busy}
            onClick={() => void chat.exportAllPersistent()}
          >
            <Download size={15} /> Exportar backup do chat
          </button>
        </div>

        {chat.working && (
          <p role="status" className="chat-working-indicator">
            <LoaderCircle size={14} /> Processando solicitação…
          </p>
        )}
      </form>
    </div>
  )
}

export function ChatThreadView({ compact = false }: { compact?: boolean }) {
  const chat = useCatChat()
  const endRef = useRef<HTMLDivElement>(null)
  const enabled = chat.info?.settings.mode === 'LOCAL_SERVER' && chat.info.settings.consent

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' })
  }, [chat.messages.length, chat.streamingText])

  if (chat.loadingMessages) {
    return (
      <div className="chat-thread-empty" role="status">
        <LoaderCircle size={18} /> Carregando conversa…
      </div>
    )
  }

  if (!chat.activeConversation && chat.messages.length === 0) {
    return (
      <div className={`chat-thread-empty ${compact ? 'is-compact' : ''}`}>
        <div className="chat-empty-hero">
          <Sparkles size={22} />
          <h2>Como posso ajudar hoje?</h2>
          <p>
            {enabled
              ? `Conectado ao modelo local ${chat.info?.settings.model || 'selecionado'}. Envie uma mensagem para começar.`
              : 'Nenhuma IA ativa. Continue em modo manual ou escolha um modelo.'}
          </p>
          <div className="chat-empty-actions">
            <button
              type="button"
              className="btn secondary"
              disabled={chat.working || chat.busy}
              onClick={() => void chat.createConversation()}
            >
              <MessageSquarePlus size={15} /> Nova conversa
            </button>
            {!enabled && (
              <button type="button" className="btn quiet" onClick={chat.openSettings}>
                <Settings2 size={15} /> Configurar IA
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      className={`chat-thread-list ${compact ? 'is-compact' : ''}`}
      role="log"
      aria-live="polite"
      aria-label="Histórico de mensagens da conversa"
    >
      {chat.omittedMessages > 0 && (
        <div className="chat-omitted-banner" role="status">
          {chat.omittedMessages} mensagem(ns) anterior(es) omitida(s) pelo limite de contexto.
        </div>
      )}

      {chat.messages.length === 0 ? (
        <div className="chat-empty-hero is-inline">
          <h2>{chat.activeConversation?.title || 'Nova conversa'}</h2>
          <p>
            {enabled
              ? 'Envie sua pergunta abaixo para iniciar.'
              : 'Nenhuma IA ativa. Continue em modo manual ou escolha um modelo.'}
          </p>
        </div>
      ) : (
        chat.messages.map((msg, idx) => {
          const isLast = idx === chat.messages.length - 1
          const isBeingReplaced = isLast && msg.role === 'assistant' && chat.regenerating
          return (
            <article
              key={msg.id}
              className={`chat-msg ${msg.role === 'user' ? 'is-user' : 'is-assistant'} ${
                isBeingReplaced ? 'is-regenerating' : ''
              }`}
            >
              {msg.role === 'assistant' && (
                <header className="chat-msg-header">
                  <span className="chat-msg-author">
                    <Bot size={14} />
                    <strong>Cat Chat</strong>
                  </span>
                  {msg.model && <span className="chat-msg-model">{msg.model}</span>}
                </header>
              )}

              <div className="chat-msg-body">
                <ChatMarkdown content={msg.content} />
              </div>

              {isLast && !chat.busy && !chat.activeConversation?.archived && (
                <footer className="chat-msg-actions">
                  {msg.role === 'assistant' && enabled && (
                    <button
                      type="button"
                      className="chat-action-link"
                      disabled={!chat.sendConsent || chat.working}
                      title={
                        chat.sendConsent
                          ? 'Regenerar esta resposta'
                          : 'Marque a autorização de envio abaixo para regenerar'
                      }
                      onClick={() => void chat.regenerate()}
                    >
                      <RotateCcw size={13} /> Regenerar resposta
                    </button>
                  )}
                  {msg.role === 'user' && enabled && (
                    <button
                      type="button"
                      className="chat-action-link"
                      disabled={!chat.sendConsent || chat.working}
                      onClick={() => void chat.retryLastUserMessage()}
                    >
                      <Send size={13} /> Gerar resposta para esta mensagem
                    </button>
                  )}
                </footer>
              )}
            </article>
          )
        })
      )}

      {chat.busy && (
        <article className="chat-msg is-assistant is-streaming" aria-busy="true">
          <header className="chat-msg-header">
            <span className="chat-msg-author">
              <Bot size={14} />
              <strong>Cat Chat</strong>
            </span>
            {chat.activeConversation?.model && (
              <span className="chat-msg-model">{chat.activeConversation.model}</span>
            )}
            <span className="chat-stream-badge">Gerando…</span>
          </header>
          <div className="chat-msg-body">
            {chat.streamingText ? (
              <ChatMarkdown content={chat.streamingText} />
            ) : (
              <p className="chat-waiting-tokens">Pensando…</p>
            )}
          </div>
        </article>
      )}

      <div ref={endRef} />
    </div>
  )
}

export function ChatComposer({ compact = false }: { compact?: boolean }) {
  const chat = useCatChat()
  const inputId = useId()
  const enabled = chat.info?.settings.mode === 'LOCAL_SERVER' && chat.info.settings.consent
  const isArchived = Boolean(chat.activeConversation?.archived)
  const activeModel = chat.activeConversation?.model || chat.info?.settings.model || ''

  return (
    <form
      className={`chat-composer ${compact ? 'is-compact' : ''}`}
      onSubmit={(e) => {
        e.preventDefault()
        if (enabled) {
          void chat.sendMessage('generate')
        } else {
          void chat.sendMessage('manual')
        }
      }}
    >
      {!enabled && (
        <div className="chat-off-discrete">
          <span>Nenhuma IA ativa. Continue em modo manual ou</span>
          <button type="button" className="chat-inline-link" onClick={chat.openSettings}>
            escolha um modelo
          </button>
        </div>
      )}

      {chat.status && (
        <p role="status" className="chat-status-line">
          {chat.status}
        </p>
      )}
      {chat.error && (
        <p role="alert" className="chat-error-line">
          {chat.error}
        </p>
      )}

      <div className="chat-composer-box">
        <label htmlFor={inputId} className="sr-only">
          Mensagem do Cat Chat
        </label>
        <textarea
          id={inputId}
          aria-label="Mensagem do Cat Chat"
          rows={compact ? 2 : 3}
          maxLength={4000}
          disabled={chat.busy || isArchived}
          value={chat.draft}
          onChange={(e) => chat.setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault()
              if (enabled && chat.sendConsent && activeModel && chat.draft.trim()) {
                void chat.sendMessage('generate')
              } else if (!enabled && chat.draft.trim()) {
                void chat.sendMessage('manual')
              }
            }
          }}
          placeholder={
            isArchived
              ? 'Conversa arquivada. Desarquive para enviar mensagens.'
              : enabled
                ? 'Envie uma mensagem para o Cat Chat…'
                : 'Escreva uma nota ou mensagem manual…'
          }
        />

        <div className="chat-composer-bar">
          <div className="chat-composer-bar-left">
            {enabled ? (
              <label className="chat-inline-consent">
                <input
                  type="checkbox"
                  checked={chat.sendConsent}
                  disabled={chat.busy || isArchived}
                  onChange={(e) => chat.setSendConsent(e.target.checked)}
                />
                <span>
                  Autorizo enviar as mensagens desta conversa para{' '}
                  {chat.info?.settings.endpoint || 'o servidor local'}
                </span>
              </label>
            ) : (
              <span className="chat-manual-hint">Modo manual · Sem chamada externa</span>
            )}
          </div>

          <div className="chat-composer-buttons">
            {chat.busy ? (
              <button
                type="button"
                className="btn secondary chat-cancel-btn"
                onClick={chat.cancel}
              >
                <Square size={14} /> Cancelar geração
              </button>
            ) : enabled ? (
              <>
                {!compact && (
                  <button
                    type="button"
                    className="btn quiet chat-manual-save-btn"
                    disabled={chat.working || isArchived || !chat.draft.trim()}
                    onClick={() => void chat.sendMessage('manual')}
                  >
                    Salvar sem gerar
                  </button>
                )}
                <button
                  type="submit"
                  className="btn primary chat-send-btn"
                  disabled={
                    chat.working ||
                    isArchived ||
                    !chat.draft.trim() ||
                    !chat.sendConsent ||
                    !activeModel
                  }
                >
                  <Send size={15} /> Enviar e gerar
                </button>
              </>
            ) : (
              <button
                type="submit"
                className="btn secondary chat-send-btn"
                disabled={chat.working || isArchived || !chat.draft.trim()}
              >
                <Send size={15} /> Registrar mensagem manual
              </button>
            )}
          </div>
        </div>
      </div>
    </form>
  )
}
