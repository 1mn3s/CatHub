import { randomUUID } from 'node:crypto'
import { AppError } from '../../http/errors.js'
import { GeminiAdapter, GEMINI_ENDPOINT, geminiConfigured } from '../ai/gemini.js'
import { OllamaAdapter } from '../ai/ollama.js'
import { OpenAICompatAdapter } from '../ai/openai-compat.js'
import * as aiRepo from '../ai/repository.js'
import { providerFor } from '../ai/service.js'
import { defaultModelProfile } from '../ai/types.js'
import type { AISettings, ChatInput, ProviderAdapter } from '../ai/types.js'
import { approvedEndpoint, approvedEndpoints } from '../ai/validation.js'

export type ChessAiChoice = 'active' | 'local' | 'gemini'

export type ChessAiProvidersStatus = {
  active: {
    available: boolean
    mode: string
    model: string
    label: string
  }
  local: {
    available: boolean
    endpoint: string
    model: string
    models: string[]
  }
  gemini: {
    available: boolean
    model: string
  }
}

async function probeLocalModels(
  endpoint: string,
  timeoutMs = 2200
): Promise<{ models: string[]; adapter: ProviderAdapter } | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const ollama = new OllamaAdapter()
    const list = await ollama.models(endpoint, controller.signal)
    return { models: list.map((m) => m.name), adapter: ollama }
  } catch {
    try {
      const port = new URL(endpoint).port
      if (port === '11434') return null
      const openai = new OpenAICompatAdapter()
      const list = await openai.models(endpoint, controller.signal)
      return { models: list.map((m) => m.name), adapter: openai }
    } catch {
      return null
    }
  } finally {
    clearTimeout(timer)
  }
}

export async function getChessAiProviders(uid: string): Promise<ChessAiProvidersStatus> {
  const current = aiRepo.readSettings(uid)
  const localEndpoint =
    current.mode === 'LOCAL_SERVER' && current.endpoint
      ? current.endpoint
      : approvedEndpoints()[0] || 'http://127.0.0.1:11434'

  let localAvailable = false
  let localModels: string[] = []
  try {
    const safeEndpoint = approvedEndpoint(localEndpoint)
    const probed = await probeLocalModels(safeEndpoint, 2000)
    if (probed && probed.models.length > 0) {
      localAvailable = true
      localModels = probed.models.slice(0, 20)
    }
  } catch {
    localAvailable = false
  }

  const localModel =
    current.mode === 'LOCAL_SERVER' && current.model && localModels.includes(current.model)
      ? current.model
      : localModels[0] || (current.mode === 'LOCAL_SERVER' ? current.model : '')

  const hasGemini = geminiConfigured(uid)
  const geminiModel =
    current.mode === 'GEMINI' && current.model ? current.model : 'gemini-2.5-flash'

  const activeAvailable =
    Boolean(current.consent) &&
    ((current.mode === 'GEMINI' && hasGemini) ||
      (current.mode === 'LOCAL_SERVER' && localAvailable && Boolean(current.model)) ||
      (current.mode === 'CLOUD' && Boolean(current.model)))

  const activeLabel =
    current.mode === 'GEMINI'
      ? `Gemini (${current.model || geminiModel})`
      : current.mode === 'LOCAL_SERVER'
        ? `IA Local (${current.model || localModel || 'Ollama'})`
        : current.mode === 'CLOUD'
          ? `Nuvem (${current.model})`
          : 'IA desativada'

  return {
    active: {
      available: activeAvailable,
      mode: current.mode,
      model: current.model,
      label: activeLabel
    },
    local: {
      available: localAvailable,
      endpoint: localEndpoint,
      model: localModel,
      models: localModels
    },
    gemini: {
      available: hasGemini,
      model: geminiModel
    }
  }
}

async function resolveProvider(
  uid: string,
  choice: ChessAiChoice,
  requestedModel?: string
): Promise<{ adapter: ProviderAdapter; settings: AISettings; label: string }> {
  const current = aiRepo.readSettings(uid)

  if (choice === 'gemini') {
    if (!geminiConfigured(uid)) {
      throw new AppError(
        'Google Gemini não está configurado. Adicione sua chave em Configurações → IA & Nuvem.',
        409
      )
    }
    const model =
      requestedModel?.trim() ||
      (current.mode === 'GEMINI' && current.model ? current.model : 'gemini-2.5-flash')
    return {
      adapter: new GeminiAdapter(uid),
      settings: {
        ...current,
        mode: 'GEMINI',
        endpoint: GEMINI_ENDPOINT,
        model,
        consent: true
      },
      label: 'Google Gemini'
    }
  }

  if (choice === 'local') {
    const rawEndpoint =
      current.mode === 'LOCAL_SERVER' && current.endpoint
        ? current.endpoint
        : approvedEndpoints()[0] || 'http://127.0.0.1:11434'
    const safeEndpoint = approvedEndpoint(rawEndpoint)
    const probed = await probeLocalModels(safeEndpoint, 3000)
    if (!probed || probed.models.length === 0) {
      throw new AppError(
        'Nenhum servidor de IA local (Ollama/LM Studio) com modelos instalados foi encontrado.',
        409
      )
    }
    const model =
      (requestedModel?.trim() && probed.models.includes(requestedModel.trim())
        ? requestedModel.trim()
        : null) ||
      (current.mode === 'LOCAL_SERVER' && current.model && probed.models.includes(current.model)
        ? current.model
        : probed.models[0])

    return {
      adapter: probed.adapter,
      settings: {
        ...current,
        mode: 'LOCAL_SERVER',
        endpoint: safeEndpoint,
        model,
        consent: true
      },
      label: 'IA Local'
    }
  }

  // 'active': use whatever provider the user currently configured in CatHub
  const adapter = providerFor(current, uid)
  if (!current.model) {
    throw new AppError('Selecione um modelo de IA em Configurações → IA & Nuvem.', 409)
  }
  const label =
    current.mode === 'GEMINI'
      ? 'Google Gemini'
      : current.mode === 'LOCAL_SERVER'
        ? 'IA Local'
        : 'IA em Nuvem'
  return { adapter, settings: current, label }
}

async function runPrompt(
  adapter: ProviderAdapter,
  settings: AISettings,
  systemPrompt: string,
  userPrompt: string,
  options: { temperature?: number; numPredict?: number; timeoutMs?: number } = {}
): Promise<string> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 60_000)
  try {
    const profile = {
      ...defaultModelProfile(),
      promptMode: 'tutor' as const,
      temperature: options.temperature ?? 0.35,
      numPredict: options.numPredict ?? 900,
      think: false,
      systemPrompt
    }
    const input: ChatInput = {
      requestId: randomUUID(),
      messages: [{ role: 'user', content: userPrompt }],
      action: 'chat',
      selection: '',
      language: 'pt-BR'
    }
    let out = ''
    for await (const chunk of adapter.generate(settings, input, controller.signal, {
      profile,
      sources: []
    })) {
      out += chunk
      if (out.length > 8000) break
    }
    return out.trim()
  } catch (err) {
    if (controller.signal.aborted) {
      throw new AppError('Tempo limite excedido ao aguardar resposta da IA.', 502)
    }
    if (err instanceof AppError) throw err
    throw new AppError(
      err instanceof Error ? err.message : 'Falha ao consultar a IA para o xadrez.',
      502
    )
  } finally {
    clearTimeout(timer)
  }
}

export async function analyzeChessPosition(uid: string, rawBody: unknown) {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>
  const fen = String(body.fen || '').trim()
  if (!fen || fen.length > 140) {
    throw new AppError('FEN inválido ou ausente para análise.', 400)
  }
  const providerChoice: ChessAiChoice =
    body.provider === 'local' || body.provider === 'gemini' ? body.provider : 'active'
  const requestedModel = typeof body.model === 'string' ? body.model : undefined
  const pgn = String(body.pgn || '').trim().slice(0, 2000)
  const evalText = String(body.evalText || '').trim().slice(0, 40)
  const topLines = Array.isArray(body.topLines)
    ? body.topLines.map(String).slice(0, 4)
    : []
  const question = String(body.question || '').trim().slice(0, 600)
  const contextLabel = String(body.contextLabel || '').trim().slice(0, 120)

  const { adapter, settings, label } = await resolveProvider(uid, providerChoice, requestedModel)

  const systemPrompt = [
    'Você é um Grande Mestre e treinador didático de xadrez falando em português do Brasil.',
    'Seja objetivo, prático e focado em aprendizado real. Use notação algébrica padrão (ex: Nf3, O-O, Qxd5).',
    'Estruture a resposta de forma limpa com:',
    '1) Avaliação & quem está melhor e por quê',
    '2) Ameaças táticas imediatas',
    '3) Plano estratégico recomendado (próximos 2-3 lances)',
    '4) Dica prática para fixar o padrão.',
    'Não invente peças que não estão no FEN fornecido.'
  ].join('\n')

  const userParts = [
    contextLabel ? `Contexto: ${contextLabel}` : null,
    `FEN atual: ${fen}`,
    evalText ? `Avaliação do motor tático local: ${evalText}` : null,
    topLines.length ? `Lances candidatos do motor local: ${topLines.join(' | ')}` : null,
    pgn ? `Histórico da partida (PGN): ${pgn}` : null,
    question
      ? `Pergunta do estudante: ${question}`
      : 'Analise esta posição de forma clara e didática para ajudar o estudante a entender o melhor plano.'
  ].filter(Boolean)

  const analysis = await runPrompt(adapter, settings, systemPrompt, userParts.join('\n'), {
    temperature: 0.35,
    numPredict: 900,
    timeoutMs: 65_000
  })

  return {
    analysis,
    provider: label,
    model: settings.model
  }
}

export function extractLegalChessMove(
  rawText: string,
  legalMoves: Array<{ uci: string; san: string }>
): { move: { uci: string; san: string } | null; reason: string } {
  const cleanText = rawText.trim()
  let candidateToken = ''
  let reason = ''

  // Try JSON parsing first
  const jsonMatch = cleanText.match(/\{[\s\S]*?\}/)
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]) as { move?: unknown; reason?: unknown }
      if (typeof parsed.move === 'string') candidateToken = parsed.move.trim()
      if (typeof parsed.reason === 'string') reason = parsed.reason.trim()
    } catch {
      // Fallback to token scanning
    }
  }

  const normalizeSan = (s: string) =>
    s.trim().replace(/[+#!?]+$/g, '').replace(/0-0-0/g, 'O-O-O').replace(/0-0/g, 'O-O')

  const findMatch = (token: string) => {
    const lower = token.trim().toLowerCase()
    const norm = normalizeSan(token)
    return (
      legalMoves.find((m) => m.uci.toLowerCase() === lower) ||
      legalMoves.find((m) => normalizeSan(m.san) === norm) ||
      null
    )
  }

  if (candidateToken) {
    const matched = findMatch(candidateToken)
    if (matched) return { move: matched, reason }
  }

  // Fallback: scan words in response for any exact legal UCI or SAN token
  const tokens = cleanText
    .replace(/[`"',.:;()\[\]{}]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)

  for (const tok of tokens) {
    const matched = findMatch(tok)
    if (matched) {
      return {
        move: matched,
        reason: reason || cleanText.slice(0, 180)
      }
    }
  }

  return { move: null, reason }
}

export async function chooseChessMoveWithAi(uid: string, rawBody: unknown) {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>
  const fen = String(body.fen || '').trim()
  if (!fen || fen.length > 140) {
    throw new AppError('FEN inválido ou ausente.', 400)
  }
  const legalMoves = Array.isArray(body.legalMoves)
    ? body.legalMoves
        .map((m) => {
          const item = m as Record<string, unknown>
          return { uci: String(item.uci || '').trim(), san: String(item.san || '').trim() }
        })
        .filter((m) => m.uci.length >= 4 && m.san.length >= 2)
    : []

  if (legalMoves.length === 0) {
    throw new AppError('Lista de lances legais vazia.', 400)
  }

  const providerChoice: ChessAiChoice =
    body.provider === 'local' || body.provider === 'gemini' ? body.provider : 'active'
  const requestedModel = typeof body.model === 'string' ? body.model : undefined
  const pgn = String(body.pgn || '').trim().slice(0, 1500)
  const topLines = Array.isArray(body.topLines) ? body.topLines.map(String).slice(0, 3) : []

  const { adapter, settings, label } = await resolveProvider(uid, providerChoice, requestedModel)

  const systemPrompt = [
    'Você está jogando uma partida de xadrez contra um estudante.',
    'Escolha EXATAMENTE UM lance da lista de lances legais fornecida.',
    'Responda APENAS em JSON válido neste formato exato:',
    '{"move":"<SAN ou UCI exato da lista>","reason":"<explicação tática/estratégica em 1 frase curta em português>"}'
  ].join('\n')

  const moveListStr = legalMoves.map((m) => `${m.san} (${m.uci})`).join(', ')
  const userPrompt = [
    `FEN atual: ${fen}`,
    pgn ? `Histórico (PGN): ${pgn}` : null,
    topLines.length ? `Sugestões táticas de referência: ${topLines.join(' | ')}` : null,
    `Lances legais disponíveis: ${moveListStr}`,
    'Escolha o melhor lance e responda apenas com o JSON.'
  ]
    .filter(Boolean)
    .join('\n')

  const raw = await runPrompt(adapter, settings, systemPrompt, userPrompt, {
    temperature: 0.2,
    numPredict: 220,
    timeoutMs: 35_000
  })

  const { move, reason } = extractLegalChessMove(raw, legalMoves)
  return {
    move,
    reason: reason || (move ? `Lance escolhido por ${label} (${settings.model}).` : ''),
    provider: label,
    model: settings.model,
    fallbackNeeded: !move
  }
}
