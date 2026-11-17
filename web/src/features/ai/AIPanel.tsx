import { useEffect, useId, useRef, useState } from 'react'
import { Bot, Check, Download, LoaderCircle, Send, Square, Trash2, X } from 'lucide-react'
import { api, download } from '../../api'
import { Dialog } from '../../components/Dialog'
import { PanelResizer } from '../../components/WorkspaceLayout'
import { useAI } from './AIContext'
import type { Settings } from './AIContext'
import './ai.css'
import { ModelManagerLauncher } from './ModelManagerLauncher'

const off: Settings = {
  mode: 'OFF',
  endpoint: '',
  model: '',
  consent: false,
  historyEnabled: false
}
const labels = {
  correct: 'Corrigir',
  summarize: 'Resumir',
  explain: 'Explicar',
  translate: 'Traduzir'
}
function describeRequest(value: string) {
  try {
    const data = JSON.parse(value)
    const message = Array.isArray(data.messages)
      ? [...data.messages].reverse().find((item: { role?: string }) => item.role === 'user')
      : null
    return [
      labels[data.action as keyof typeof labels] || 'Conversa',
      typeof message?.content === 'string' ? message.content : '',
      typeof data.selection === 'string' && data.selection
        ? `Trecho autorizado:\n${data.selection}`
        : ''
    ]
      .filter(Boolean)
      .join('\n\n')
  } catch {
    return value
  }
}
export function AIPanel({ settingsOnly = false }: { settingsOnly?: boolean }) {
  const ai = useAI(),
    titleId = useId()
  const { prompt, setPrompt } = ai
  const loaded = useRef(false)
  useEffect(() => {
    if (settingsOnly && !loaded.current) {
      loaded.current = true
      void ai.refresh().catch(() => ai.setError('Falha ao carregar configuração.'))
    }
  }, [settingsOnly, ai])
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const probe = useRef<AbortController | null>(null)
  useEffect(() => () => probe.current?.abort(), [])
  const [draft, setDraft] = useState<Settings>(off),
    [models, setModels] = useState<string[]>([])
  const [working, setWorking] = useState(false),
    [sendConsent, setSendConsent] = useState(false)
  const [savedHistory, setSavedHistory] = useState<Array<{
    id: string
    prompt: string
    response: string
    model: string
    createdAt: string
  }> | null>(null)
  const [language, setLanguage] = useState('português'),
    [configOpen, setConfigOpen] = useState(true),
    [confirmApply, setConfirmApply] = useState(false)
  const [mobile, setMobile] = useState(() => matchMedia('(max-width: 840px)').matches)
  useEffect(() => {
    const query = matchMedia('(max-width: 840px)'),
      update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    if (!ai.info) return
    setDraft(ai.info.settings)
    setModels([])
    setSendConsent(false)
    setConfigOpen(settingsOnly || ai.info.settings.mode === 'OFF' || !ai.info.settings.model)
  }, [ai.info, settingsOnly])
  useEffect(() => {
    setSendConsent(false)
    setConfirmApply(false)
  }, [ai.selection, ai.answer])
  async function work(task: () => Promise<unknown>) {
    setWorking(true)
    ai.setError('')
    try {
      await task()
    } catch (error) {
      if (mounted.current)
        ai.setError(error instanceof Error ? error.message : 'Falha ao concluir a operação.')
    } finally {
      if (mounted.current) setWorking(false)
    }
  }
  const enabled = ai.info?.settings.mode === 'LOCAL_SERVER'
  const configuration = (<>
        <details
          open={configOpen}
          onToggle={(event) => setConfigOpen(event.currentTarget.open)}
          className="ai-config"
        >
          <summary>Configuração e privacidade</summary>
          <form
            className="curr-form"
            onSubmit={(event) => {
              event.preventDefault()
              void work(() => ai.save(draft))
            }}
          >
            <label>
              Modo de IA
              <select
                aria-label="Modo de IA"
                value={draft.mode}
                disabled={working || !ai.info}
                onChange={(e) => {
                  setDraft({
                    ...draft,
                    mode: e.target.value as Settings['mode'],
                    consent: false,
                    endpoint: ai.info?.endpoints[0] || '',
                    model: ''
                  })
                  setModels([])
                }}
              >
                <option value="OFF">OFF — desligada</option>
                <option value="LOCAL_SERVER">LOCAL_SERVER — Ollama próprio</option>
                <option value="BROWSER" disabled>
                  BROWSER — experimental futuro
                </option>
                <option value="EXTERNAL" disabled>
                  EXTERNAL — futuro
                </option>
              </select>
            </label>
            {draft.mode === 'LOCAL_SERVER' && (
              <>
                <label>
                  Endpoint aprovado
                  <select
                    aria-label="Endpoint aprovado"
                    value={draft.endpoint}
                    onChange={(e) => {
                      setDraft({ ...draft, endpoint: e.target.value, model: '', consent: false })
                      setModels([])
                    }}
                  >
                    <option value="">Selecione</option>
                    {ai.info?.endpoints.map((endpoint) => (
                      <option key={endpoint}>{endpoint}</option>
                    ))}
                  </select>
                </label>
                <p>
                  Este endereço é acessado pelo backend do CatStudy, não pelo celular. Somente
                  origens aprovadas pelo administrador aparecem aqui.
                </p>
                <label className="ai-check">
                  <input
                    type="checkbox"
                    checked={draft.consent}
                    onChange={(e) => setDraft({ ...draft, consent: e.target.checked })}
                  />
                  Autorizo o envio ao servidor próprio escolhido e confirmei que seu Ollama usa
                  OLLAMA_NO_CLOUD=1.
                </label>
                <label className="ai-check">
                  <input
                    type="checkbox"
                    checked={draft.historyEnabled}
                    onChange={(e) => setDraft({ ...draft, historyEnabled: e.target.checked })}
                  />
                  Guardar histórico de IA neste CatStudy (opcional, até 50 respostas completas).
                </label>
                <label>
                  Modelo instalado
                  <select
                    aria-label="Modelo instalado"
                    value={draft.model}
                    onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                  >
                    <option value="">Selecione após verificar conexão</option>
                    {[...new Set([...(draft.model ? [draft.model] : []), ...models])].map(
                      (name) => (
                        <option key={name}>{name}</option>
                      )
                    )}
                  </select>
                </label>
              </>
            )}
            <button
              type="submit"
              className="btn secondary"
              disabled={
                working || !ai.info || (draft.mode !== 'OFF' && (!draft.consent || !draft.endpoint))
              }
            >
              Salvar configuração de IA
            </button>
            {enabled && draft.mode === 'LOCAL_SERVER' && (
              <button
                type="button"
                className="btn secondary"
                disabled={
                  working ||
                  ai.busy ||
                  draft.endpoint !== ai.info?.settings.endpoint ||
                  !draft.consent
                }
                onClick={() =>
                  void work(async () => {
                    probe.current = new AbortController()
                    const result = await api<{ models: { name: string }[] }>('/ai/models', {
                      signal: probe.current.signal
                    })
                    setModels(result.models.map((model) => model.name))
                    setConfigOpen(true)
                    if (!result.models.length)
                      ai.setError(
                        'Conectado, mas nenhum modelo local permitido está instalado. Abra IA · Modelos para escolher e baixar um modelo.'
                      )
                  })
                }
              >
                Verificar conexão e listar modelos
              </button>
            )}
            {working && (
              <p role="status">
                <LoaderCircle size={14} /> Consultando ou salvando…
              </p>
            )}
          </form>
          <p>
            A detecção usa a configuração salva e não baixa modelos. Mudar endpoint ou modelo requer
            salvar novamente. Desligar cancela a geração; não apaga histórico já salvo.
          </p>
        </details>

<ModelManagerLauncher onChanged={ai.refresh} /></>)
  const content = (
    <>
      <header className="ai-heading">
        <div>
          <Bot size={20} aria-hidden="true" />
          <h2 id={titleId}>CatStudy AI</h2>
        </div>
        <div className="ai-header-actions">
          {ai.busy && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Interromper geração"
              onClick={ai.cancel}
            >
              <Square size={16} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="Recolher CatStudy AI"
            onClick={() => ai.setOpen(false)}
          >
            <X size={18} />
          </button>
        </div>
      </header>
      <div className="ai-panel-scroll">
        <p className={`ai-location ${enabled ? 'is-local' : ''}`}>
          <span />
          {!ai.info
            ? 'Consultando configuração…'
            : enabled
              ? `Ollama no servidor próprio · ${ai.info?.settings.model || 'modelo não selecionado'}`
              : 'OFF · IA desligada'}
        </p>
        <p className="ai-disclaimer">
          Respostas geradas podem conter erros. A Fase 1 não pesquisa notas nem verifica fontes. Só
          o conteúdo autorizado abaixo será enviado.
        </p>
        {!ai.info && !ai.error && <p role="status">Carregando preferências…</p>}
        <button type="button" className="btn secondary" onClick={ai.openSettings}>
          Configurar CatStudy AI
        </button>
        <div className="ai-data-actions">
          <button
            type="button"
            disabled={working || ai.busy}
            onClick={() =>
              void work(async () => {
                const data = await api<{ history: NonNullable<typeof savedHistory> }>('/ai/export')
                if (mounted.current) setSavedHistory(data.history)
              })
            }
          >
            Ver histórico salvo
          </button>
          <button
            type="button"
            disabled={working || ai.busy}
            onClick={() => void work(() => download('/ai/export', 'catstudy-ai.json'))}
          >
            <Download size={14} /> Exportar dados de IA
          </button>
          <button
            type="button"
            disabled={working}
            onClick={() => {
              if (
                confirm(
                  'Excluir preferências e histórico de IA desta conta? Notas e avaliações serão preservadas.'
                )
              )
                void work(async () => {
                  await ai.erase()
                  setSavedHistory([])
                })
            }}
          >
            <Trash2 size={14} /> Excluir dados de IA
          </button>
        </div>
        {savedHistory && (
          <section className="ai-history" aria-label="Histórico salvo de IA">
            <h3>Histórico salvo de IA</h3>
            {!savedHistory.length && (
              <p>Nenhuma resposta salva. O histórico só é guardado quando a opção é ativada.</p>
            )}
            {[...savedHistory].reverse().map((record) => (
              <details key={record.id}>
                <summary>
                  {record.model} · {new Date(record.createdAt).toLocaleString('pt-BR')}
                </summary>
                <p>Solicitação autorizada:</p>
                <pre>{describeRequest(record.prompt)}</pre>
                <h4>Resposta gerada</h4>
                <pre>{record.response}</pre>
              </details>
            ))}
            <button type="button" className="ai-clear" onClick={() => setSavedHistory(null)}>
              Recolher histórico
            </button>
          </section>
        )}
        {ai.selection && (
          <section className="ai-selection">
            <h3>{labels[ai.selection.action]} seleção</h3>
            <pre>{ai.selection.text}</pre>
            <p>A seleção será substituída por texto simples somente após confirmação.</p>
            <button type="button" disabled={ai.busy} onClick={() => ai.select(null)}>
              Descartar seleção
            </button>
            {ai.selection.action === 'translate' && (
              <label>
                Idioma de destino
                <input
                  aria-label="Idioma de destino"
                  maxLength={60}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                />
              </label>
            )}
          </section>
        )}
        <section className="ai-conversation" aria-label="Conversa com CatStudy AI">
          {!ai.messages.length && !ai.selection && (
            <p>
              Faça uma pergunta ou selecione um trecho no editor. Nenhuma nota será anexada
              automaticamente.
            </p>
          )}
          {ai.messages.map((message, index) =>
            index === ai.messages.length - 1 &&
            message.role === 'assistant' &&
            message.content === ai.answer ? null : (
              <div key={index} className={`ai-message ${message.role}`}>
                <strong>{message.role === 'user' ? 'Você' : 'Resposta gerada'}</strong>
                <p>{message.content}</p>
              </div>
            )
          )}
          {ai.answer && (
            <div className="ai-preview-response">
              <h3>Prévia — resposta gerada</h3>
              <pre className="ai-output">{ai.answer}</pre>
            </div>
          )}
          {ai.status && (
            <p role="status" className="ai-status">
              {ai.status}
            </p>
          )}
          {ai.error && (
            <p role="alert" className="ai-error">
              {ai.error}
            </p>
          )}
          {ai.selection && ai.complete && !ai.busy && (
            <div className="ai-apply">
              <label className="ai-check">
                <input
                  type="checkbox"
                  checked={confirmApply}
                  onChange={(e) => setConfirmApply(e.target.checked)}
                />
                Revisei a prévia e autorizo substituir somente a seleção.
              </label>
              <button
                type="button"
                className="btn primary"
                disabled={!confirmApply}
                onClick={() => {
                  if (ai.selection?.apply(ai.answer)) {
                    ai.applied()
                    if (mobile) ai.setOpen(false)
                  } else
                    ai.setError(
                      'O documento mudou ou o editor foi fechado. Selecione o trecho novamente; nada foi aplicado.'
                    )
                }}
              >
                <Check size={16} /> Aplicar na seleção
              </button>
            </div>
          )}
        </section>
        <form
          className="ai-compose"
          onSubmit={(event) => {
            event.preventDefault()
            if (sendConsent) {
              void (async () => {
                if (await ai.generate(prompt, language)) setPrompt('')
              })()
              setSendConsent(false)
            }
          }}
        >
          <label htmlFor={`${titleId}-prompt`}>Mensagem ou instrução adicional</label>
          <textarea
            id={`${titleId}-prompt`}
            maxLength={4000}
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            disabled={ai.busy || !enabled}
            placeholder="Pergunte sobre o trecho ou seus estudos…"
          />
          <label className="ai-check">
            <input
              type="checkbox"
              checked={sendConsent}
              onChange={(e) => setSendConsent(e.target.checked)}
              disabled={!enabled || ai.busy}
            />
            Autorizo enviar esta mensagem, a conversa desta tela e a seleção exibida para{' '}
            {ai.info?.settings.endpoint || 'o servidor escolhido'}.
          </label>
          {!ai.busy && ai.contextNotice && (
            <p className="ai-context-notice" role="status">
              {ai.contextNotice} A mensagem atual e a seleção não serão cortadas.
            </p>
          )}
          <div className="ai-buttons">
            <button
              type="submit"
              className="btn primary"
              disabled={
                !enabled ||
                !ai.info?.settings.model ||
                !sendConsent ||
                ai.busy ||
                working ||
                (!prompt.trim() && !ai.selection)
              }
            >
              <Send size={16} /> Gerar resposta
            </button>
            <button type="button" className="btn secondary" disabled={!ai.busy} onClick={ai.cancel}>
              <Square size={14} /> Cancelar geração
            </button>
          </div>
          <button type="button" className="ai-clear" onClick={ai.clear}>
            Limpar conversa desta tela
          </button>
        </form>
      </div>
    </>
  )
  if (settingsOnly) return configuration
  return mobile ? (
    <Dialog
      labelledBy={titleId}
      className="ai-panel ai-panel-mobile"
      onClose={() => ai.setOpen(false)}
    >
      {content}
    </Dialog>
  ) : (
    <>
      <PanelResizer side="right" />
      <section className="ai-panel assistant-panel" aria-labelledby={titleId}>
        {content}
      </section>
    </>
  )
}

export { AIPanel as AssistantPanel }

export function AISettingsSection() { return <AIPanel settingsOnly /> }
