import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from '../../api'
import { AsyncFeature } from '../../components/AsyncFeature'
import { planContext } from './contextBudget'
import type { ChatMessage as Message } from './contextBudget'

export type Mode = 'OFF' | 'LOCAL_SERVER' | 'BROWSER' | 'EXTERNAL'
export type Settings = {
  mode: Mode
  endpoint: string
  model: string
  consent: boolean
  historyEnabled: boolean
}
export type Info = {
  settings: Settings
  endpoints: string[]
  supportedModes: Mode[]
  provider: string
}
export type Action = 'correct' | 'summarize' | 'explain' | 'translate'
export type Selection = { text: string; action: Action; apply: (text: string) => boolean }
type Context = {
  open: boolean
  openSettings: () => void
  setOpen: (open: boolean) => void
  info: Info | null
  error: string
  setError: (value: string) => void
  busy: boolean
  complete: boolean
  answer: string
  messages: Message[]
  selection: Selection | null
  status: string
  select: (selection: Selection | null) => void
  save: (settings: Settings) => Promise<void>
  generate: (prompt: string, language: string) => Promise<boolean>
  prompt: string
  setPrompt: (value: string) => void
  contextNotice: string
  cancel: () => void
  erase: () => Promise<void>
  clear: () => void
  applied: () => void
  refresh: () => Promise<void>
}
const AI = createContext<Context | null>(null)
const loadPanel = () => import('./AIPanel').then((m) => ({ default: m.AIPanel }))
export function useAI() {
  const value = useContext(AI)
  if (!value) throw new Error('AIProvider ausente')
  return value
}
export function AIProvider({ children, onOpenSettings }: { children: ReactNode; onOpenSettings?: () => void }) {
  const [open, setOpenState] = useState(false),
    [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [complete, setComplete] = useState(false)
  const [answer, setAnswer] = useState(''),
    [messages, setMessages] = useState<Message[]>([])
  const [selection, setSelection] = useState<Selection | null>(null),
    [status, setStatus] = useState('')
  const [prompt, setPrompt] = useState('')
  const settingsRevision = useRef(0)
  const operation = useRef<{ id: string; controller: AbortController } | null>(null)
  const cancel = useCallback(() => {
    const current = operation.current
    if (!current) return
    operation.current = null
    current.controller.abort()
    void api('/ai/cancel', {
      method: 'POST',
      body: JSON.stringify({ requestId: current.id })
    }).catch(() => {})
    setBusy(false)
    setComplete(false)
    setStatus('Cancelado. O texto parcial não pode ser aplicado.')
  }, [])
  useEffect(
    () => () => {
      operation.current?.controller.abort()
    },
    []
  )
  useEffect(() => {
    if (!open) return
    const controller = new AbortController(),
      revision = settingsRevision.current
    void api<Info>('/ai/settings', { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted && revision === settingsRevision.current) setInfo(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Não foi possível carregar a configuração de IA.')
      })
    return () => controller.abort()
  }, [open])
  const clear = () => {
    cancel()
    setAnswer('')
    setPrompt('')
    setMessages([])
    setSelection(null)
    setError('')
    setComplete(false)
    setStatus('Conversa limpa desta tela. Use Excluir dados de IA para apagar o histórico salvo.')
  }
  async function save(settings: Settings) {
    const revision = ++settingsRevision.current
    cancel()
    const data = await api<Info>('/ai/settings', { method: 'PUT', body: JSON.stringify(settings) })
    if (revision !== settingsRevision.current) return
    settingsRevision.current++
    setInfo(data)
    setError('')
    setComplete(false)
    if (data.settings.mode === 'OFF') {
      setMessages([])
      setPrompt('')
      setAnswer('')
      setSelection(null)
    }
    setStatus(
      data.settings.mode === 'OFF'
        ? 'IA desligada. Nenhum modelo será chamado.'
        : 'Configuração salva. Nenhum modelo foi carregado.'
    )
  }
  async function erase() {
    settingsRevision.current++
    cancel()
    await api('/ai/data', { method: 'DELETE' })
    setInfo(await api<Info>('/ai/settings'))
    clear()
    setStatus('Preferências e histórico de IA excluídos. IA desligada.')
  }
  async function generate(prompt: string, language: string) {
    if (operation.current) return false
    if (info?.settings.mode !== 'LOCAL_SERVER' || !info.settings.consent || !info.settings.model) {
      setError('Ative o modo local, autorize o envio e selecione um modelo instalado.')
      return false
    }
    const text =
      prompt.trim() || (selection ? 'Execute a ação solicitada no texto selecionado.' : '')
    if (!text) {
      setError('Escreva uma mensagem.')
      return false
    }
    let next: Message[]
    try {
      next = planContext(messages, text, selection?.text).messages
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Contexto inválido')
      return false
    }
    const id = crypto.randomUUID(),
      controller = new AbortController()
    operation.current = { id, controller }
    const timeout = window.setTimeout(() => controller.abort('timeout'), 125000)
    setMessages(next)
    setAnswer('')
    setError('')
    setBusy(true)
    setComplete(false)
    setStatus('Aguardando o modelo local…')
    let result = '',
      done = false
    try {
      const response = await fetch('/api/ai/chat', {
        method: 'POST',
        credentials: 'same-origin',
        signal: controller.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          requestId: id,
          messages: next,
          action: selection?.action || 'chat',
          selection: selection?.text || '',
          language
        })
      })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(data.error || 'Não foi possível iniciar a geração.')
      }
      if (!response.body) throw new Error('Servidor sem suporte a streaming.')
      const reader = response.body.getReader(),
        decoder = new TextDecoder()
      let buffer = ''
      try {
        while (true) {
          const chunk = await reader.read()
          buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop() || ''
          if (chunk.done && buffer.trim()) {
            lines.push(buffer)
            buffer = ''
          }
          for (const line of lines) {
            if (!line.trim()) continue
            const event = JSON.parse(line)
            if (operation.current?.id !== id) return false
            if (event.type === 'error') throw new Error(event.error || 'Geração interrompida.')
            if (event.type === 'token' && typeof event.text === 'string') {
              result += event.text
              if (result.length > 16000) throw new Error('Resposta excessiva.')
              setAnswer(result)
              setStatus('Recebendo resposta do modelo local…')
            }
            if (event.type === 'done') done = true
          }
          if (buffer.length > 64000) throw new Error('Bloco de resposta excessivo.')
          if (chunk.done) break
        }
      } finally {
        await reader.cancel().catch(() => {})
        reader.releaseLock()
      }
      if (!done) throw new Error('Conexão interrompida antes de concluir a resposta.')
      if (operation.current?.id !== id) return false
      setMessages([...next, { role: 'assistant' as const, content: result }].slice(-12))
      setComplete(true)
      setStatus('Resposta gerada. Confira o conteúdo antes de usar.')
      return true
    } catch (error) {
      if (operation.current?.id !== id) return false
      setError(
        controller.signal.aborted
          ? 'Conexão cancelada ou tempo esgotado.'
          : error instanceof Error
            ? error.message
            : 'Falha de conexão com a IA local.'
      )
      setStatus('Resposta incompleta. Não pode ser aplicada.')
      setMessages(messages)
      return false
    } finally {
      clearTimeout(timeout)
      if (operation.current?.id === id) {
        operation.current = null
        setBusy(false)
      }
    }
  }
  let contextNotice = ''
  try {
    contextNotice = planContext(
      messages,
      prompt || (selection ? 'Execute a ação solicitada no texto selecionado.' : ''),
      selection?.text
    ).notice
  } catch (error) {
    contextNotice = error instanceof Error ? error.message : 'Revise o tamanho do contexto.'
  }
  const value: Context = {
    openSettings: () => onOpenSettings?.(),
    open,
    prompt,
    setPrompt,
    contextNotice,
    setOpen: (next) => {
      if (!next) cancel()
      setOpenState(next)
    },
    info,
    error,
    setError,
    busy,
    complete,
    answer,
    messages,
    selection,
    status,
    select: (next) => {
      cancel()
      setSelection(next)
      setComplete(false)
      setAnswer('')
      setError('')
      setStatus(
        next
          ? 'Seleção pronta. Revise o envio antes de gerar.'
          : 'Seleção descartada; o documento não foi alterado.'
      )
      setOpenState(true)
    },
    applied: () => {
      setSelection(null)
      setAnswer('')
      setComplete(false)
      setError('')
      setStatus('Texto aplicado à seleção. A gravação segue o comportamento normal do editor.')
    },
    save,
    generate,
    cancel,
    erase,
    clear,
    refresh: async () => {
      const revision = ++settingsRevision.current
      const data = await api<Info>('/ai/settings')
      if (revision === settingsRevision.current) setInfo(data)
    }
  }
  return (
    <AI.Provider value={value}>
      <div className={`ai-layout ${open ? 'ai-is-open' : ''}`}>
        {children}
        {open && (
          <AsyncFeature loader={loadPanel} label="CatStudy AI">
            {(Panel) => <Panel />}
          </AsyncFeature>
        )}
      </div>
    </AI.Provider>
  )
}
