import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Cpu,
  Crown,
  Flame,
  GraduationCap,
  Layers,
  Lightbulb,
  Loader2,
  NotebookPen,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  Sparkles,
  Swords,
  Trophy,
  Undo2,
  Volume2,
  VolumeX,
  XCircle
} from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import {
  INITIAL_FEN,
  algToSquare,
  applyMove,
  boardToAscii,
  evaluatePosition,
  exportPgn,
  findBestMove,
  findKing,
  findMoveBySan,
  findMoveByUci,
  generateLegalMoves,
  getGameStatus,
  getMaterialBalance,
  isInCheck,
  moveToSan,
  moveToUci,
  parseFen,
  parsePgn,
  positionKey,
  squareToAlg,
  toFen
} from './engine'
import type { AiLevel, CandidateLine, ChessState, Color, Move, PromoType } from './engine'
import { ENDGAME_DRILLS, MOTIF_LABELS, OPENING_DRILLS, TACTICAL_PUZZLES } from './puzzles'
import type { ChessPuzzle, EndgameDrill, OpeningDrill, TacticalMotif } from './puzzles'
import { ChessPieceSvg, PIECE_NAMES_PT, playChessSound } from './pieces'
import './catchess.css'

type StudyTab = 'tactics' | 'play' | 'openings' | 'endgames' | 'analysis'
type BoardTheme = 'classic' | 'tournament' | 'slate'
type ClockPreset = 'none' | '3+2' | '5+0' | '10+0' | '15+10'
type PlayOpponent = 'engine' | 'ollama' | 'gemini' | 'local2p'
type CoachProviderChoice = 'active' | 'local' | 'gemini'

type MoveRecord = {
  san: string
  uci: string
  from: number
  to: number
  fenAfter: string
  keyAfter: string
}

type ChessAiProvidersStatus = {
  active: { available: boolean; mode: string; model: string; label: string }
  local: { available: boolean; endpoint: string; model: string; models: string[] }
  gemini: { available: boolean; model: string }
}

type CatHubRuntimeBridge = {
  runtimeRequest?: <T>(path: string, method?: string, body?: string) => Promise<T>
}

function getRuntimeBridge(): CatHubRuntimeBridge {
  return (window as unknown as { CatHub?: CatHubRuntimeBridge }).CatHub || {}
}

const BOARD_THEMES: Record<BoardTheme, { light: string; dark: string; label: string }> = {
  classic: { light: '#f0d9b5', dark: '#b58863', label: 'Madeira' },
  tournament: { light: '#eeeed2', dark: '#769656', label: 'Torneio' },
  slate: { light: '#cbd5e1', dark: '#475569', label: 'Ardósia' }
}

const CLOCK_PRESETS: Record<ClockPreset, { label: string; baseSec: number; incSec: number }> = {
  none: { label: 'Sem relógio', baseSec: 0, incSec: 0 },
  '3+2': { label: 'Bullet 3+2', baseSec: 180, incSec: 2 },
  '5+0': { label: 'Blitz 5+0', baseSec: 300, incSec: 0 },
  '10+0': { label: 'Rápida 10+0', baseSec: 600, incSec: 0 },
  '15+10': { label: 'Clássico 15+10', baseSec: 900, incSec: 10 }
}

const AI_LABELS: Record<AiLevel, string> = {
  beginner: 'Iniciante (~800)',
  casual: 'Intermediário (~1200)',
  club: 'Clube (~1550)',
  master: 'Mestre (~1900)'
}

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec))
  const m = Math.floor(safe / 60)
  const s = safe % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function formatEval(scoreCp: number, mateIn?: number): string {
  if (mateIn !== undefined) return mateIn > 0 ? `M${mateIn}` : `-M${Math.abs(mateIn)}`
  const pawns = scoreCp / 100
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)}`
}

function evalToWhitePercent(scoreCp: number, mateIn?: number): number {
  if (mateIn !== undefined) return mateIn > 0 ? 97 : 3
  const clamped = Math.max(-900, Math.min(900, scoreCp))
  return Math.round(50 + (clamped / 900) * 46)
}

function statusLabelPt(status: ReturnType<typeof getGameStatus>, turn: Color): string {
  const side = turn === 'w' ? 'Brancas' : 'Pretas'
  const winner = turn === 'w' ? 'Pretas' : 'Brancas'
  switch (status) {
    case 'checkmate':
      return `Xeque-mate! Vitória das ${winner}.`
    case 'stalemate':
      return 'Empate por afogamento (stalemate).'
    case 'draw_50':
      return 'Empate pela regra dos 50 lances.'
    case 'draw_repetition':
      return 'Empate por tripla repetição.'
    case 'draw_material':
      return 'Empate por material insuficiente.'
    case 'check':
      return `Xeque! Vez das ${side}.`
    default:
      return `Vez das ${side}.`
  }
}

function squareCenterPercent(sq: number, flipped: boolean): { x: number; y: number } {
  const r = sq >> 3
  const c = sq & 7
  const dispR = flipped ? 7 - r : r
  const dispC = flipped ? 7 - c : c
  return {
    x: dispC * 12.5 + 6.25,
    y: dispR * 12.5 + 6.25
  }
}

export default function CatChessView({ config, saveConfig, host }: PluginViewProps) {
  // Persisted preferences & progress
  const [boardTheme, setBoardTheme] = useState<BoardTheme>(
    (['classic', 'tournament', 'slate'].includes(String(config.boardTheme))
      ? String(config.boardTheme)
      : 'classic') as BoardTheme
  )
  const [soundEnabled, setSoundEnabled] = useState<boolean>(config.soundEnabled !== false)
  const [aiLevel, setAiLevel] = useState<AiLevel>(
    (['beginner', 'casual', 'club', 'master'].includes(String(config.defaultAiLevel))
      ? String(config.defaultAiLevel)
      : 'club') as AiLevel
  )
  const [elo, setElo] = useState<number>(() => {
    const saved = Number(config.tacticalElo)
    return Number.isFinite(saved) && saved >= 400 ? saved : 1100
  })
  const [streak, setStreak] = useState<number>(() => Number(config.tacticalStreak) || 0)
  const [solvedIds, setSolvedIds] = useState<string[]>(() =>
    Array.isArray(config.solvedPuzzles) ? config.solvedPuzzles.map(String) : []
  )
  const [masteredOpenings, setMasteredOpenings] = useState<string[]>(() =>
    Array.isArray(config.masteredOpenings) ? config.masteredOpenings.map(String) : []
  )

  // Active tab & board view state
  const [tab, setTab] = useState<StudyTab>('tactics')
  const [flipped, setFlipped] = useState(false)
  const [selectedSq, setSelectedSq] = useState<number | null>(null)
  const [pendingPromo, setPendingPromo] = useState<{ from: number; to: number; color: Color } | null>(null)
  const [arrowHint, setArrowHint] = useState<{ from: number; to: number } | null>(null)
  const [dragFromSq, setDragFromSq] = useState<number | null>(null)

  // Core game/position state
  const [initialFen, setInitialFen] = useState<string>(TACTICAL_PUZZLES[0].fen)
  const [state, setState] = useState<ChessState>(() => parseFen(TACTICAL_PUZZLES[0].fen))
  const [history, setHistory] = useState<MoveRecord[]>([])
  const [viewPly, setViewPly] = useState<number>(0)
  const [evalScore, setEvalScore] = useState<{ cp: number; mateIn?: number }>({ cp: 0 })
  const [topLines, setTopLines] = useState<CandidateLine[]>([])
  const [aiThinking, setAiThinking] = useState(false)
  const [aiMoveNote, setAiMoveNote] = useState<string>('')

  // External/Local LLM Coach & Opponent (Opt-in!)
  const [aiProviders, setAiProviders] = useState<ChessAiProvidersStatus | null>(null)
  const [coachOpen, setCoachOpen] = useState<boolean>(false)
  const [coachProvider, setCoachProvider] = useState<CoachProviderChoice>('active')
  const [selectedLocalModel, setSelectedLocalModel] = useState<string>('')
  const [coachQuestion, setCoachQuestion] = useState<string>('')
  const [coachBusy, setCoachBusy] = useState<boolean>(false)
  const [coachResult, setCoachResult] = useState<{ text: string; provider: string; model: string } | null>(null)
  const [coachError, setCoachError] = useState<string>('')

  // Tactics state
  const [motifFilter, setMotifFilter] = useState<TacticalMotif | 'all'>('all')
  const [diffFilter, setDiffFilter] = useState<number>(0)
  const [puzzleIndex, setPuzzleIndex] = useState<number>(0)
  const [puzzleStep, setPuzzleStep] = useState<number>(0)
  const [puzzleStatus, setPuzzleStatus] = useState<'solving' | 'wrong' | 'solved'>('solving')
  const [showPuzzleHint, setShowPuzzleHint] = useState(false)
  const [puzzleUsedHint, setPuzzleUsedHint] = useState(false)

  // Play mode state
  const [playOpponent, setPlayOpponent] = useState<PlayOpponent>('engine')
  const [playerSide, setPlayerSide] = useState<Color>('w')
  const [clockPreset, setClockPreset] = useState<ClockPreset>('10+0')
  const [whiteClock, setWhiteClock] = useState<number>(600)
  const [blackClock, setBlackClock] = useState<number>(600)
  const [clockRunning, setClockRunning] = useState<boolean>(false)
  const [timeoutWinner, setTimeoutWinner] = useState<Color | null>(null)

  // Openings state
  const [activeOpening, setActiveOpening] = useState<OpeningDrill>(OPENING_DRILLS[0])
  const [openingStep, setOpeningStep] = useState<number>(0)
  const [openingFeedback, setOpeningFeedback] = useState<string>('')
  const [openingDone, setOpeningDone] = useState<boolean>(false)

  // Endgames state
  const [activeEndgame, setActiveEndgame] = useState<EndgameDrill>(ENDGAME_DRILLS[0])

  // Analysis state
  const [fenInput, setFenInput] = useState<string>(INITIAL_FEN)
  const [pgnInput, setPgnInput] = useState<string>('')
  const [analysisError, setAnalysisError] = useState<string>('')

  const aiTimerRef = useRef<number | null>(null)
  const aiTurnSeqRef = useRef<number>(0)

  const clearAiTimer = () => {
    aiTurnSeqRef.current++
    if (aiTimerRef.current !== null) {
      window.clearTimeout(aiTimerRef.current)
      aiTimerRef.current = null
    }
  }

  useEffect(() => () => clearAiTimer(), [])

  const refreshAiProviders = useCallback(async () => {
    const bridge = getRuntimeBridge()
    if (!bridge.runtimeRequest) return
    try {
      const data = await bridge.runtimeRequest<ChessAiProvidersStatus>(
        '/plugin-runtime/chess/ai-providers',
        'GET'
      )
      setAiProviders(data)
      if (data.local.model && !selectedLocalModel) {
        setSelectedLocalModel(data.local.model)
      }
      if (!data.active.available) {
        if (data.gemini.available) setCoachProvider('gemini')
        else if (data.local.available) setCoachProvider('local')
      }
    } catch {
      // Offline mode stays 100% functional
    }
  }, [selectedLocalModel])

  useEffect(() => {
    void refreshAiProviders()
  }, [refreshAiProviders])

  const filteredPuzzles = useMemo(() => {
    return TACTICAL_PUZZLES.filter((p) => {
      if (motifFilter !== 'all' && p.motif !== motifFilter) return false
      if (diffFilter > 0 && p.difficulty !== diffFilter) return false
      return true
    })
  }, [motifFilter, diffFilter])

  const activePuzzle: ChessPuzzle =
    filteredPuzzles[puzzleIndex % Math.max(1, filteredPuzzles.length)] || TACTICAL_PUZZLES[0]

  const displayedState = useMemo(() => {
    if (viewPly >= history.length) return state
    if (viewPly === 0) return parseFen(initialFen)
    return parseFen(history[viewPly - 1].fenAfter)
  }, [viewPly, history, state, initialFen])

  const lastMove = useMemo(() => {
    if (viewPly <= 0 || !history.length) return null
    const rec = history[Math.min(viewPly, history.length) - 1]
    return rec ? { from: rec.from, to: rec.to } : null
  }, [viewPly, history])

  const legalMoves = useMemo(() => generateLegalMoves(displayedState), [displayedState])

  const historyKeys = useMemo(() => {
    const startKey = positionKey(parseFen(initialFen))
    return [startKey, ...history.map((h) => h.keyAfter)]
  }, [initialFen, history])

  const gameStatus = useMemo(
    () => getGameStatus(displayedState, historyKeys),
    [displayedState, historyKeys]
  )

  const material = useMemo(() => getMaterialBalance(displayedState), [displayedState])

  const persistProgress = useCallback(
    (patch: Record<string, unknown>) => {
      void saveConfig(patch).catch(() => {})
    },
    [saveConfig]
  )

  const [bgDockEnabled, setBgDockEnabled] = useState<boolean>(() => config.backgroundDock === true)

  // Auto-save ongoing Play match so it resumes seamlessly and syncs with the floating background dock.
  useEffect(() => {
    if (tab !== 'play') return
    if (!history.length && toFen(state) === INITIAL_FEN) return
    const timer = window.setTimeout(() => {
      persistProgress({
        savedGame: {
          fen: toFen(state),
          moves: history.map((h) => h.uci),
          playerSide,
          aiLevel,
          boardTheme,
          updatedAt: new Date().toISOString()
        }
      })
    }, 350)
    return () => window.clearTimeout(timer)
  }, [tab, state, history, playerSide, aiLevel, boardTheme, persistProgress])

  const toggleBackgroundDock = useCallback(() => {
    const next = !bgDockEnabled
    setBgDockEnabled(next)
    const patch: Record<string, unknown> = { backgroundDock: next }
    if (next && tab === 'play') {
      patch.savedGame = {
        fen: toFen(state),
        moves: history.map((h) => h.uci),
        playerSide,
        aiLevel,
        boardTheme,
        updatedAt: new Date().toISOString()
      }
    }
    persistProgress(patch)
    host.notify(
      next
        ? 'CatChess em segundo plano ativado! Volte às notas para jogar no mini-tabuleiro.'
        : 'Mini-tabuleiro em segundo plano desativado.',
      'ok'
    )
  }, [bgDockEnabled, tab, state, history, playerSide, aiLevel, boardTheme, persistProgress, host])

  const loadPuzzle = useCallback((puzzle: ChessPuzzle) => {
    clearAiTimer()
    const st = parseFen(puzzle.fen)
    setInitialFen(puzzle.fen)
    setState(st)
    setHistory([])
    setViewPly(0)
    setSelectedSq(null)
    setPendingPromo(null)
    setArrowHint(null)
    setAiMoveNote('')
    setPuzzleStep(0)
    setPuzzleStatus('solving')
    setShowPuzzleHint(false)
    setPuzzleUsedHint(false)
    setFlipped(st.turn === 'b')
    setClockRunning(false)
    setTimeoutWinner(null)
    setEvalScore({ cp: evaluatePosition(st) })
    setTopLines([])
  }, [])

  const resumeSavedGame = useCallback(
    (saved: {
      fen?: string
      moves?: string[]
      playerSide?: Color
      aiLevel?: AiLevel
      boardTheme?: BoardTheme
    }): boolean => {
      const savedMoves = Array.isArray(saved?.moves) ? saved.moves.map(String) : []
      if (!savedMoves.length) return false
      clearAiTimer()
      let st = parseFen(INITIAL_FEN)
      const records: MoveRecord[] = []
      for (const uci of savedMoves) {
        const mv = findMoveByUci(st, uci)
        if (!mv) break
        const san = moveToSan(st, mv)
        st = applyMove(st, mv)
        records.push({
          san,
          uci,
          from: mv.from,
          to: mv.to,
          fenAfter: toFen(st),
          keyAfter: positionKey(st)
        })
      }
      if (!records.length) return false
      const side: Color = saved.playerSide === 'b' ? 'b' : 'w'
      setInitialFen(INITIAL_FEN)
      setState(st)
      setHistory(records)
      setViewPly(records.length)
      setPlayerSide(side)
      setFlipped(side === 'b')
      if (saved.aiLevel && ['beginner', 'casual', 'club', 'master'].includes(saved.aiLevel)) {
        setAiLevel(saved.aiLevel)
      }
      if (saved.boardTheme && ['classic', 'tournament', 'slate'].includes(saved.boardTheme)) {
        setBoardTheme(saved.boardTheme)
      }
      setSelectedSq(null)
      setPendingPromo(null)
      setArrowHint(null)
      setAiMoveNote('')
      setAiThinking(false)
      setTimeoutWinner(null)
      setClockRunning(false)
      setEvalScore({ cp: evaluatePosition(st) })
      setTopLines([])
      return true
    },
    []
  )

  const initialRestoredRef = useRef(false)
  useEffect(() => {
    if (initialRestoredRef.current) return
    initialRestoredRef.current = true
    const saved = config.savedGame as
      | { fen?: string; moves?: string[]; playerSide?: Color; aiLevel?: AiLevel; boardTheme?: BoardTheme }
      | undefined
    if (config.backgroundDock === true && saved?.moves?.length) {
      if (resumeSavedGame(saved)) {
        setTab('play')
      }
    }
  }, [config.backgroundDock, config.savedGame, resumeSavedGame])

  const startPlayGame = useCallback(
    (side: Color = playerSide, preset: ClockPreset = clockPreset) => {
      clearAiTimer()
      const st = parseFen(INITIAL_FEN)
      setInitialFen(INITIAL_FEN)
      setState(st)
      setHistory([])
      setViewPly(0)
      setSelectedSq(null)
      setPendingPromo(null)
      setArrowHint(null)
      setAiMoveNote('')
      setAiThinking(false)
      setFlipped(side === 'b')
      setTimeoutWinner(null)
      const cfg = CLOCK_PRESETS[preset]
      setWhiteClock(cfg.baseSec)
      setBlackClock(cfg.baseSec)
      setClockRunning(false)
      setEvalScore({ cp: 0 })
      setTopLines([])
    },
    [playerSide, clockPreset]
  )

  const loadOpening = useCallback((drill: OpeningDrill) => {
    clearAiTimer()
    const st = parseFen(INITIAL_FEN)
    setActiveOpening(drill)
    setInitialFen(INITIAL_FEN)
    setState(st)
    setHistory([])
    setViewPly(0)
    setSelectedSq(null)
    setPendingPromo(null)
    setArrowHint(null)
    setAiMoveNote('')
    setFlipped(drill.playerColor === 'b')
    setOpeningStep(0)
    setOpeningDone(false)
    setOpeningFeedback(
      drill.playerColor === 'w'
        ? 'Sua vez! Jogue o primeiro lance da abertura.'
        : 'Aguardando o primeiro lance das brancas...'
    )
    setClockRunning(false)
    setTimeoutWinner(null)
    setEvalScore({ cp: 0 })
    setTopLines([])
  }, [])

  const loadEndgame = useCallback((drill: EndgameDrill) => {
    clearAiTimer()
    const st = parseFen(drill.fen)
    setActiveEndgame(drill)
    setInitialFen(drill.fen)
    setState(st)
    setHistory([])
    setViewPly(0)
    setSelectedSq(null)
    setPendingPromo(null)
    setArrowHint(null)
    setAiMoveNote('')
    setFlipped(drill.playerColor === 'b')
    setClockRunning(false)
    setTimeoutWinner(null)
    setEvalScore({ cp: evaluatePosition(st) })
    setTopLines([])
  }, [])

  const loadAnalysisFen = useCallback((fen: string) => {
    clearAiTimer()
    try {
      const st = parseFen(fen)
      setInitialFen(fen)
      setFenInput(fen)
      setState(st)
      setHistory([])
      setViewPly(0)
      setSelectedSq(null)
      setPendingPromo(null)
      setArrowHint(null)
      setAiMoveNote('')
      setAnalysisError('')
      setEvalScore({ cp: evaluatePosition(st) })
      setTopLines([])
    } catch (e) {
      setAnalysisError(e instanceof Error ? e.message : 'FEN inválido.')
    }
  }, [])

  const switchTab = (next: StudyTab) => {
    setTab(next)
    setAiThinking(false)
    setCoachError('')
    if (next === 'tactics') loadPuzzle(activePuzzle)
    else if (next === 'play') {
      const saved = config.savedGame as
        | { fen?: string; moves?: string[]; playerSide?: Color; aiLevel?: AiLevel; boardTheme?: BoardTheme }
        | undefined
      if (!saved?.moves?.length || !resumeSavedGame(saved)) {
        startPlayGame(playerSide, clockPreset)
      }
    }
    else if (next === 'openings') loadOpening(activeOpening)
    else if (next === 'endgames') loadEndgame(activeEndgame)
    else if (next === 'analysis') loadAnalysisFen(toFen(displayedState))
  }

  // Chess clock tick in play mode
  useEffect(() => {
    if (tab !== 'play' || !clockRunning || clockPreset === 'none' || timeoutWinner) return
    if (gameStatus === 'checkmate' || gameStatus === 'stalemate' || gameStatus.startsWith('draw_')) {
      setClockRunning(false)
      return
    }
    const id = window.setInterval(() => {
      if (state.turn === 'w') {
        setWhiteClock((t) => {
          if (t <= 1) {
            setClockRunning(false)
            setTimeoutWinner('b')
            return 0
          }
          return t - 1
        })
      } else {
        setBlackClock((t) => {
          if (t <= 1) {
            setClockRunning(false)
            setTimeoutWinner('w')
            return 0
          }
          return t - 1
        })
      }
    }, 1000)
    return () => window.clearInterval(id)
  }, [tab, clockRunning, clockPreset, state.turn, gameStatus, timeoutWinner])

  const commitMove = useCallback(
    (currentState: ChessState, move: Move, currentHistory: MoveRecord[]) => {
      const san = moveToSan(currentState, move)
      const next = applyMove(currentState, move)
      const rec: MoveRecord = {
        san,
        uci: moveToUci(move),
        from: move.from,
        to: move.to,
        fenAfter: toFen(next),
        keyAfter: positionKey(next)
      }
      const nextHist = [...currentHistory, rec]
      setState(next)
      setHistory(nextHist)
      setViewPly(nextHist.length)
      setSelectedSq(null)
      setPendingPromo(null)
      setArrowHint(null)

      if (isInCheck(next, next.turn)) playChessSound('check', soundEnabled)
      else if (move.captured) playChessSound('capture', soundEnabled)
      else playChessSound('move', soundEnabled)

      setEvalScore({ cp: evaluatePosition(next) })
      if (tab === 'analysis') setFenInput(rec.fenAfter)
      return { next, nextHist, rec }
    },
    [soundEnabled, tab]
  )

  // Opening trainer auto-play opponent move
  useEffect(() => {
    if (tab !== 'openings' || openingDone) return
    if (openingStep >= activeOpening.line.length) return
    if (state.turn === activeOpening.playerColor) return

    const stepObj = activeOpening.line[openingStep]
    clearAiTimer()
    aiTimerRef.current = window.setTimeout(() => {
      const mv = findMoveBySan(state, stepObj.san)
      if (!mv) return
      commitMove(state, mv, history)
      const nextStep = openingStep + 1
      setOpeningStep(nextStep)
      setOpeningFeedback(`${stepObj.san}: ${stepObj.note}`)
      if (nextStep >= activeOpening.line.length) {
        setOpeningDone(true)
        playChessSound('win', soundEnabled)
        if (!masteredOpenings.includes(activeOpening.id)) {
          const updated = [...masteredOpenings, activeOpening.id]
          setMasteredOpenings(updated)
          persistProgress({ masteredOpenings: updated })
        }
      }
    }, 360)
  }, [tab, openingStep, activeOpening, state, history, openingDone, commitMove, soundEnabled, masteredOpenings, persistProgress])

  // AI turn in Play (Offline Engine, Local Ollama, or Google Gemini) or Endgame mode
  useEffect(() => {
    const isPlayAi = tab === 'play' && playOpponent !== 'local2p' && state.turn !== playerSide
    const isEndgameAi = tab === 'endgames' && state.turn !== activeEndgame.playerColor
    if (!isPlayAi && !isEndgameAi) return
    if (timeoutWinner) return

    const statusNow = getGameStatus(state, historyKeys)
    if (statusNow !== 'playing' && statusNow !== 'check') return

    const useLlm = tab === 'play' && (playOpponent === 'ollama' || playOpponent === 'gemini')
    setAiThinking(true)
    clearAiTimer()
    const seq = aiTurnSeqRef.current

    const applyClockInc = () => {
      const inc = tab === 'play' ? CLOCK_PRESETS[clockPreset].incSec : 0
      if (inc > 0) {
        if (state.turn === 'w') setWhiteClock((t) => t + inc)
        else setBlackClock((t) => t + inc)
      }
    }

    if (!useLlm) {
      aiTimerRef.current = window.setTimeout(() => {
        if (aiTurnSeqRef.current !== seq) return
        const res = findBestMove(state, {
          level: tab === 'endgames' ? 'club' : aiLevel,
          timeLimitMs: aiLevel === 'master' ? 650 : 380
        })
        setAiThinking(false)
        if (!res.bestMove) return
        applyClockInc()
        commitMove(state, res.bestMove, history)
        setEvalScore({ cp: res.scoreCp, mateIn: res.mateIn })
      }, 240)
      return
    }

    // LLM Opponent (Ollama or Gemini) with safe fallback to local engine
    void (async () => {
      const bridge = getRuntimeBridge()
      const legal = generateLegalMoves(state)
      const engineRef = findBestMove(state, { level: 'casual', timeLimitMs: 220 })
      let chosenMove: Move | null = null
      let noteText = ''

      try {
        if (bridge.runtimeRequest) {
          const payload = {
            provider: playOpponent === 'gemini' ? 'gemini' : 'local',
            model: playOpponent === 'ollama' ? selectedLocalModel || undefined : undefined,
            fen: toFen(state),
            pgn: history.map((h) => h.san).join(' '),
            topLines: engineRef.topLines.map((l) => `${l.san} (${formatEval(l.scoreCp, l.mateIn)})`),
            legalMoves: legal.map((m) => ({ uci: moveToUci(m), san: moveToSan(state, m, legal) }))
          }
          const resp = await bridge.runtimeRequest<{
            move: { uci: string; san: string } | null
            reason: string
            provider: string
            model: string
            fallbackNeeded?: boolean
          }>('/plugin-runtime/chess/play-move', 'POST', JSON.stringify(payload))

          if (aiTurnSeqRef.current !== seq) return
          if (resp.move) {
            chosenMove = findMoveByUci(state, resp.move.uci)
            noteText = `${resp.provider} (${resp.model}): ${resp.move.san}${resp.reason ? ` — ${resp.reason}` : ''}`
          }
        }
      } catch (err) {
        if (aiTurnSeqRef.current !== seq) return
        const msg = err instanceof Error ? err.message : 'IA indisponível'
        noteText = `Fallback para motor offline (${msg})`
      }

      if (aiTurnSeqRef.current !== seq) return
      setAiThinking(false)

      if (!chosenMove) {
        chosenMove = engineRef.bestMove || legal[0]
        if (!noteText) noteText = 'IA sugeriu lance inválido; motor tático offline respondeu automaticamente.'
      }
      if (!chosenMove) return
      applyClockInc()
      commitMove(state, chosenMove, history)
      setEvalScore({ cp: engineRef.scoreCp, mateIn: engineRef.mateIn })
      setAiMoveNote(noteText)
    })()
  }, [
    tab,
    playOpponent,
    playerSide,
    activeEndgame.playerColor,
    state,
    history,
    historyKeys,
    aiLevel,
    clockPreset,
    timeoutWinner,
    selectedLocalModel,
    commitMove
  ])

  const handlePlayerMove = useCallback(
    (move: Move) => {
      if (viewPly < history.length) {
        if (tab === 'analysis') {
          const baseHistory = history.slice(0, viewPly)
          commitMove(displayedState, move, baseHistory)
          return
        }
        setViewPly(history.length)
        return
      }

      if (tab === 'tactics') {
        if (puzzleStatus === 'solved') return
        const expectedUci = activePuzzle.solutionUci[puzzleStep]
        const playedUci = moveToUci(move)
        const nextCheck = applyMove(state, move)
        const isImmediateMate =
          puzzleStep === activePuzzle.solutionUci.length - 1 &&
          getGameStatus(nextCheck) === 'checkmate'

        if (playedUci !== expectedUci && !isImmediateMate) {
          setPuzzleStatus('wrong')
          playChessSound('wrong', soundEnabled)
          setStreak(0)
          persistProgress({ tacticalStreak: 0 })
          return
        }

        const { next, nextHist } = commitMove(state, move, history)
        const nextStep = puzzleStep + 1
        setPuzzleStep(nextStep)
        setPuzzleStatus('solving')

        if (nextStep >= activePuzzle.solutionUci.length) {
          setPuzzleStatus('solved')
          playChessSound('win', soundEnabled)
          const alreadySolved = solvedIds.includes(activePuzzle.id)
          const gain = alreadySolved ? 0 : puzzleUsedHint ? 6 : 16
          const newElo = elo + gain
          const newStreak = streak + 1
          const newSolved = alreadySolved ? solvedIds : [...solvedIds, activePuzzle.id]
          setElo(newElo)
          setStreak(newStreak)
          setSolvedIds(newSolved)
          persistProgress({
            tacticalElo: newElo,
            tacticalStreak: newStreak,
            solvedPuzzles: newSolved
          })
          return
        }

        const replyUci = activePuzzle.solutionUci[nextStep]
        clearAiTimer()
        aiTimerRef.current = window.setTimeout(() => {
          const replyMove = findMoveByUci(next, replyUci)
          if (!replyMove) return
          commitMove(next, replyMove, nextHist)
          setPuzzleStep(nextStep + 1)
        }, 360)
        return
      }

      if (tab === 'openings') {
        if (openingDone || openingStep >= activeOpening.line.length) return
        const expected = activeOpening.line[openingStep]
        const expectedMove = findMoveBySan(state, expected.san)
        if (!expectedMove || moveToUci(move) !== moveToUci(expectedMove)) {
          playChessSound('wrong', soundEnabled)
          setOpeningFeedback(
            `Lance fora da linha principal. Tente novamente ou clique em "Dica" (esperado: ${expected.san}).`
          )
          return
        }
        commitMove(state, move, history)
        const nextStep = openingStep + 1
        setOpeningStep(nextStep)
        setOpeningFeedback(`${expected.san}: ${expected.note}`)
        if (nextStep >= activeOpening.line.length) {
          setOpeningDone(true)
          playChessSound('win', soundEnabled)
          if (!masteredOpenings.includes(activeOpening.id)) {
            const updated = [...masteredOpenings, activeOpening.id]
            setMasteredOpenings(updated)
            persistProgress({ masteredOpenings: updated })
          }
        }
        return
      }

      if (tab === 'play') {
        if (timeoutWinner) return
        if (clockPreset !== 'none') {
          if (!clockRunning) setClockRunning(true)
          const inc = CLOCK_PRESETS[clockPreset].incSec
          if (inc > 0) {
            if (state.turn === 'w') setWhiteClock((t) => t + inc)
            else setBlackClock((t) => t + inc)
          }
        }
        commitMove(state, move, history)
        return
      }

      commitMove(state, move, history)
    },
    [
      viewPly,
      history,
      tab,
      displayedState,
      puzzleStatus,
      activePuzzle,
      puzzleStep,
      state,
      soundEnabled,
      solvedIds,
      puzzleUsedHint,
      elo,
      streak,
      openingDone,
      openingStep,
      activeOpening,
      masteredOpenings,
      timeoutWinner,
      clockPreset,
      clockRunning,
      commitMove,
      persistProgress
    ]
  )

  const canInteractWithBoard = useMemo(() => {
    if (aiThinking || timeoutWinner) return false
    if (tab !== 'analysis' && viewPly < history.length) return false
    if (tab === 'tactics' && puzzleStatus === 'solved') return false
    if (tab === 'play' && playOpponent !== 'local2p' && state.turn !== playerSide) return false
    if (tab === 'openings' && (openingDone || state.turn !== activeOpening.playerColor)) return false
    if (tab === 'endgames' && state.turn !== activeEndgame.playerColor) return false
    return true
  }, [
    aiThinking,
    timeoutWinner,
    tab,
    viewPly,
    history.length,
    puzzleStatus,
    playOpponent,
    state.turn,
    playerSide,
    openingDone,
    activeOpening.playerColor,
    activeEndgame.playerColor
  ])

  const attemptMoveBetween = useCallback(
    (from: number, to: number) => {
      if (!canInteractWithBoard) return
      const matching = legalMoves.filter((m) => m.from === from && m.to === to)
      if (matching.length === 0) return
      if (matching.some((m) => m.promotion)) {
        setPendingPromo({ from, to, color: displayedState.turn })
        return
      }
      handlePlayerMove(matching[0])
    },
    [canInteractWithBoard, legalMoves, displayedState.turn, handlePlayerMove]
  )

  const handleSquareClick = (sq: number) => {
    if (!canInteractWithBoard) return
    const piece = displayedState.board[sq]

    if (selectedSq !== null) {
      if (selectedSq === sq) {
        setSelectedSq(null)
        return
      }
      const isTarget = legalMoves.some((m) => m.from === selectedSq && m.to === sq)
      if (isTarget) {
        attemptMoveBetween(selectedSq, sq)
        return
      }
    }

    if (piece && piece.color === displayedState.turn) setSelectedSq(sq)
    else setSelectedSq(null)
  }

  const handlePromoPick = (promo: PromoType) => {
    if (!pendingPromo) return
    const mv = legalMoves.find(
      (m) => m.from === pendingPromo.from && m.to === pendingPromo.to && m.promotion === promo
    )
    setPendingPromo(null)
    if (mv) handlePlayerMove(mv)
  }

  const selectedTargets = useMemo(() => {
    const map = new Map<number, boolean>()
    if (selectedSq === null) return map
    for (const m of legalMoves) {
      if (m.from === selectedSq) map.set(m.to, Boolean(m.captured))
    }
    return map
  }, [selectedSq, legalMoves])

  const triggerHint = () => {
    if (tab === 'tactics' && puzzleStatus !== 'solved') {
      setShowPuzzleHint(true)
      setPuzzleUsedHint(true)
      const uci = activePuzzle.solutionUci[puzzleStep]
      if (uci && uci.length >= 4) {
        setArrowHint({ from: algToSquare(uci.slice(0, 2)), to: algToSquare(uci.slice(2, 4)) })
      }
      return
    }
    if (tab === 'openings' && !openingDone && openingStep < activeOpening.line.length) {
      const mv = findMoveBySan(state, activeOpening.line[openingStep].san)
      if (mv) setArrowHint({ from: mv.from, to: mv.to })
      return
    }
    const res = findBestMove(displayedState, { level: 'club', timeLimitMs: 420 })
    setEvalScore({ cp: res.scoreCp, mateIn: res.mateIn })
    setTopLines(res.topLines)
    if (res.bestMove) setArrowHint({ from: res.bestMove.from, to: res.bestMove.to })
  }

  const runDeepAnalysis = () => {
    const res = findBestMove(displayedState, { level: 'master', timeLimitMs: 700 })
    setEvalScore({ cp: res.scoreCp, mateIn: res.mateIn })
    setTopLines(res.topLines)
    if (res.bestMove) setArrowHint({ from: res.bestMove.from, to: res.bestMove.to })
  }

  // Opt-in AI Coach Analysis (Local Ollama/LM Studio or Google Gemini)
  const runAiCoach = async (customPrompt?: string) => {
    const bridge = getRuntimeBridge()
    if (!bridge.runtimeRequest) {
      setCoachError('Ponte de IA do CatHub indisponível neste ambiente.')
      return
    }
    setCoachOpen(true)
    setCoachBusy(true)
    setCoachError('')

    try {
      const quickEngine = findBestMove(displayedState, { level: 'casual', timeLimitMs: 260 })
      setEvalScore({ cp: quickEngine.scoreCp, mateIn: quickEngine.mateIn })
      if (quickEngine.topLines.length > 0) setTopLines(quickEngine.topLines)

      const contextLabel =
        tab === 'tactics'
          ? `Tática: ${activePuzzle.title} (${MOTIF_LABELS[activePuzzle.motif]})`
          : tab === 'openings'
            ? `Abertura: ${activeOpening.name} (${activeOpening.eco})`
            : tab === 'endgames'
              ? `Final: ${activeEndgame.title}`
              : tab === 'play'
                ? 'Partida Prática'
                : 'Laboratório de Análise'

      const resp = await bridge.runtimeRequest<{
        analysis: string
        provider: string
        model: string
      }>(
        '/plugin-runtime/chess/analyze',
        'POST',
        JSON.stringify({
          provider: coachProvider,
          model: coachProvider === 'local' ? selectedLocalModel || undefined : undefined,
          fen: toFen(displayedState),
          pgn: history.slice(0, viewPly).map((h) => h.san).join(' '),
          evalText: formatEval(quickEngine.scoreCp, quickEngine.mateIn),
          topLines: quickEngine.topLines.map((l) => `${l.san} (${formatEval(l.scoreCp, l.mateIn)})`),
          contextLabel,
          question: (customPrompt ?? coachQuestion).trim()
        })
      )
      setCoachResult({ text: resp.analysis, provider: resp.provider, model: resp.model })
    } catch (err) {
      setCoachError(err instanceof Error ? err.message : 'Falha ao consultar a IA.')
    } finally {
      setCoachBusy(false)
    }
  }

  const undoPlayMove = () => {
    if (history.length === 0) return
    clearAiTimer()
    setAiThinking(false)
    setAiMoveNote('')
    const stepsBack =
      tab === 'play' && playOpponent !== 'local2p' && history.length >= 2 && state.turn === playerSide
        ? 2
        : 1
    const nextHist = history.slice(0, Math.max(0, history.length - stepsBack))
    const nextFen = nextHist.length > 0 ? nextHist[nextHist.length - 1].fenAfter : initialFen
    const nextSt = parseFen(nextFen)
    setHistory(nextHist)
    setState(nextSt)
    setViewPly(nextHist.length)
    setSelectedSq(null)
    setArrowHint(null)
    setEvalScore({ cp: evaluatePosition(nextSt) })
  }

  const importPgnText = () => {
    try {
      const parsed = parsePgn(pgnInput)
      setInitialFen(parsed.initialFen)
      const recs: MoveRecord[] = []
      let st = parseFen(parsed.initialFen)
      for (const item of parsed.moves) {
        st = applyMove(st, item.move)
        recs.push({
          san: item.san,
          uci: moveToUci(item.move),
          from: item.move.from,
          to: item.move.to,
          fenAfter: item.fenAfter,
          keyAfter: positionKey(st)
        })
      }
      setState(st)
      setHistory(recs)
      setViewPly(recs.length)
      setFenInput(toFen(st))
      setAnalysisError('')
      setEvalScore({ cp: evaluatePosition(st) })
      host.notify(`PGN carregado (${recs.length} lances).`, 'ok')
    } catch (e) {
      setAnalysisError(e instanceof Error ? e.message : 'PGN inválido.')
    }
  }

  const exportToNote = async () => {
    const currentFen = toFen(displayedState)
    const pgnText = exportPgn(
      {
        Event:
          tab === 'tactics'
            ? `CatChess Tática — ${activePuzzle.title}`
            : tab === 'openings'
              ? `CatChess Abertura — ${activeOpening.name}`
              : tab === 'endgames'
                ? `CatChess Final — ${activeEndgame.title}`
                : 'CatChess Estudo',
        FEN: initialFen
      },
      history.map((h) => h.san)
    )

    let title = `Estudo de Xadrez — ${new Date().toLocaleDateString('pt-BR')}`
    const sections: string[] = []

    if (tab === 'tactics') {
      title = `Tática de Xadrez: ${activePuzzle.title}`
      sections.push(
        `**Motivo:** ${MOTIF_LABELS[activePuzzle.motif]} · **Rating:** ${activePuzzle.rating}`,
        `**Dica:** ${activePuzzle.hint}`,
        `**Explicação:** ${activePuzzle.explanation}`,
        `**Solução (UCI):** \`${activePuzzle.solutionUci.join(' ')}\``
      )
    } else if (tab === 'openings') {
      title = `Abertura de Xadrez: ${activeOpening.name} (${activeOpening.eco})`
      sections.push(
        activeOpening.summary,
        '### Ideias-chave\n' + activeOpening.keyIdeas.map((i) => `- ${i}`).join('\n'),
        '### Linha Principal Comentada\n' +
          activeOpening.line.map((s, idx) => `${idx + 1}. **${s.san}** — ${s.note}`).join('\n')
      )
    } else if (tab === 'endgames') {
      title = `Final de Xadrez: ${activeEndgame.title}`
      sections.push(
        `**Objetivo:** ${activeEndgame.goalText}`,
        '### Dicas Técnicas\n' + activeEndgame.tips.map((t) => `- ${t}`).join('\n')
      )
    }

    if (topLines.length > 0) {
      sections.push(
        '### Avaliação do Motor Local\n' +
          topLines
            .map((l, i) => `${i + 1}. **${l.san}** (${formatEval(l.scoreCp, l.mateIn)})`)
            .join('\n')
      )
    }

    if (coachResult) {
      sections.push(
        `### Análise do Treinador IA (${coachResult.provider} · ${coachResult.model})\n${coachResult.text}`
      )
    }

    const md = [
      `# ${title}`,
      '',
      ...sections,
      '',
      '### Posição Atual (FEN)',
      `\`${currentFen}\``,
      '',
      '```text',
      boardToAscii(displayedState),
      '```',
      '',
      '### PGN',
      '```pgn',
      pgnText,
      '```'
    ].join('\n')

    try {
      const note = await host.createNote(title, md)
      host.notify(`Nota "${note.title}" criada na Biblioteca!`, 'ok')
    } catch (e) {
      host.notify(e instanceof Error ? e.message : 'Falha ao criar nota.', 'error')
    }
  }

  const exportToFlashcard = async () => {
    try {
      if (tab === 'tactics') {
        const firstMove = findMoveByUci(parseFen(activePuzzle.fen), activePuzzle.solutionUci[0])
        const firstSan = firstMove ? moveToSan(parseFen(activePuzzle.fen), firstMove) : activePuzzle.solutionUci[0]
        await host.createFlashcard(
          `[Xadrez · ${MOTIF_LABELS[activePuzzle.motif]}] ${activePuzzle.title}\nFEN: ${activePuzzle.fen}\nDica: ${activePuzzle.hint}`,
          `Lance vencedor: ${firstSan}\n${activePuzzle.explanation}`,
          'Xadrez — Táticas'
        )
        host.notify('Flashcard SM-2 criado no baralho "Xadrez — Táticas"!', 'ok')
      } else if (tab === 'openings') {
        await host.createFlashcard(
          `[Xadrez · ${activeOpening.eco}] Quais são as ideias principais da ${activeOpening.name}?`,
          `${activeOpening.summary}\n• ${activeOpening.keyIdeas.join('\n• ')}`,
          'Xadrez — Aberturas'
        )
        host.notify('Flashcard SM-2 criado no baralho "Xadrez — Aberturas"!', 'ok')
      } else {
        await host.createFlashcard(
          `[Xadrez · Estudo] Avalie e encontre o plano para a posição:\nFEN: ${toFen(displayedState)}`,
          `Avaliação: ${formatEval(evalScore.cp, evalScore.mateIn)}${topLines[0] ? ` · Melhor lance: ${topLines[0].san}` : ''}`,
          'Xadrez — Estudo'
        )
        host.notify('Flashcard SM-2 criado no baralho "Xadrez — Estudo"!', 'ok')
      }
    } catch (e) {
      host.notify(e instanceof Error ? e.message : 'Falha ao criar flashcard.', 'error')
    }
  }

  const copyText = (text: string, label: string) => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(text).then(() => host.notify(`${label} copiado!`, 'ok'))
    }
  }

  const checkedKingSq = isInCheck(displayedState, displayedState.turn)
    ? findKing(displayedState.board, displayedState.turn)
    : -1

  const themeColors = BOARD_THEMES[boardTheme]
  const whiteEvalPct = evalToWhitePercent(evalScore.cp, evalScore.mateIn)
  const topColor: Color = flipped ? 'w' : 'b'
  const bottomColor: Color = flipped ? 'b' : 'w'

  const sideLabel = (side: Color) => {
    const base = side === 'w' ? 'Brancas' : 'Pretas'
    if (tab === 'play' && side !== playerSide) {
      if (playOpponent === 'engine') return `${base} · Motor IA`
      if (playOpponent === 'ollama') return `${base} · IA Local`
      if (playOpponent === 'gemini') return `${base} · Gemini`
    }
    if (tab === 'endgames' && side !== activeEndgame.playerColor) return `${base} · Motor IA`
    return base
  }

  const renderPlayerStrip = (side: Color) => {
    const captured = side === 'w' ? material.capturedByWhite : material.capturedByBlack
    const adv = side === 'w' ? material.diff : -material.diff
    const isTurn = displayedState.turn === side && !timeoutWinner
    const showClock = tab === 'play' && clockPreset !== 'none'
    const secs = side === 'w' ? whiteClock : blackClock
    return (
      <div className={`cc-player-strip ${isTurn ? 'is-turn' : ''}`}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span
            style={{
              width: 12,
              height: 12,
              borderRadius: '50%',
              background: side === 'w' ? '#f8fafc' : '#1e293b',
              border: '1.5px solid var(--border)',
              flexShrink: 0
            }}
          />
          <strong style={{ whiteSpace: 'nowrap' }}>{sideLabel(side)}</strong>
          {captured.length > 0 && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 1, opacity: 0.9 }}>
              {captured.slice(0, 10).map((t, i) => (
                <span key={`${t}-${i}`} style={{ width: 15, height: 15, display: 'inline-flex' }}>
                  <ChessPieceSvg color={side === 'w' ? 'b' : 'w'} type={t} size={15} />
                </span>
              ))}
            </span>
          )}
          {adv > 0 && (
            <span style={{ fontWeight: 750, color: 'var(--accent)', fontSize: '0.78rem' }}>+{adv}</span>
          )}
        </div>
        {showClock && (
          <span className={`cc-clock ${secs <= 30 ? 'low' : ''}`}>
            <Clock size={13} />
            {formatClock(secs)}
          </span>
        )}
      </div>
    )
  }

  const anyLlmReady = Boolean(aiProviders?.local.available || aiProviders?.gemini.available || aiProviders?.active.available)

  return (
    <div className="cc-root">
      {/* Studio Header */}
      <div className="cc-header">
        <div className="cc-brand">
          <div className="cc-brand-icon">
            <Crown size={20} />
          </div>
          <div>
            <div className="cc-brand-title">CatChess — Academia de Xadrez</div>
            <div className="cc-brand-sub">
              Estudo prático offline · Táticas com ELO, Aberturas, Finais, Motor IA &amp; Treinador IA (Local / Gemini)
            </div>
          </div>
        </div>

        <div className="cc-header-stats">
          <span className="cc-pill accent" title="Rating ELO Tático">
            <Trophy size={13} /> ELO {elo}
          </span>
          <span className="cc-pill" title="Sequência atual de acertos">
            <Flame size={13} style={{ color: '#ef4444' }} /> {streak}
          </span>
          <span className="cc-pill ok" title="Puzzles táticos resolvidos">
            <CheckCircle2 size={13} /> {solvedIds.length}/{TACTICAL_PUZZLES.length}
          </span>
          <select
            aria-label="Tema do tabuleiro"
            value={boardTheme}
            onChange={(e) => {
              const v = e.target.value as BoardTheme
              setBoardTheme(v)
              persistProgress({ boardTheme: v })
            }}
            style={{ padding: '4px 9px', fontSize: '0.78rem', height: 30 }}
          >
            {(Object.keys(BOARD_THEMES) as BoardTheme[]).map((k) => (
              <option key={k} value={k}>
                Tabuleiro: {BOARD_THEMES[k].label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={`btn sm ${bgDockEnabled ? 'primary' : 'ghost'}`}
            title={
              bgDockEnabled
                ? 'Mini-tabuleiro em segundo plano ativo (clique para desativar)'
                : 'Manter partida em segundo plano enquanto usa as notas'
            }
            onClick={toggleBackgroundDock}
          >
            <Layers size={14} /> {bgDockEnabled ? '2º plano: ON' : '2º plano'}
          </button>
          <button
            type="button"
            className="btn ghost sm"
            title={soundEnabled ? 'Desativar sons' : 'Ativar sons'}
            onClick={() => {
              const next = !soundEnabled
              setSoundEnabled(next)
              persistProgress({ soundEnabled: next })
            }}
          >
            {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="cc-tabs" role="tablist" aria-label="Modos de estudo de xadrez">
        {(
          [
            { id: 'tactics', label: 'Táticas', badge: String(TACTICAL_PUZZLES.length), icon: Swords },
            { id: 'play', label: 'Jogar & Treinar', badge: 'IA / 2P', icon: Play },
            { id: 'openings', label: 'Aberturas', badge: String(OPENING_DRILLS.length), icon: BookOpen },
            { id: 'endgames', label: 'Finais', badge: String(ENDGAME_DRILLS.length), icon: Shield },
            { id: 'analysis', label: 'Análise FEN/PGN', badge: 'Lab', icon: GraduationCap }
          ] as const
        ).map((item) => {
          const Icon = item.icon
          const active = tab === item.id
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`cc-tab ${active ? 'active' : ''}`}
              onClick={() => switchTab(item.id)}
            >
              <Icon size={15} />
              <span>{item.label}</span>
              <span className="cc-tab-badge">{item.badge}</span>
            </button>
          )
        })}
      </div>

      {/* Main Studio Grid */}
      <div className="cc-studio-grid">
        {/* LEFT COLUMN: Eval Bar + Board + Action Dock */}
        <div className="cc-board-col">
          {renderPlayerStrip(topColor)}

          <div className="cc-board-stage">
            {/* Evaluation Bar */}
            <div
              className="cc-eval-bar"
              title={`Avaliação local: ${formatEval(evalScore.cp, evalScore.mateIn)}`}
              style={{ justifyContent: flipped ? 'flex-start' : 'flex-end' }}
            >
              <div className="cc-eval-fill" style={{ height: `${whiteEvalPct}%` }} />
              <div className="cc-eval-mid" />
              <span
                className="cc-eval-label"
                style={{ color: whiteEvalPct > 82 ? '#0f172a' : '#f8fafc' }}
              >
                {formatEval(evalScore.cp, evalScore.mateIn)}
              </span>
            </div>

            {/* Bezel + 8x8 Board */}
            <div className="cc-board-bezel">
              <div className="cc-board">
                {Array.from({ length: 64 }, (_, dispIdx) => {
                  const dispR = dispIdx >> 3
                  const dispC = dispIdx & 7
                  const r = flipped ? 7 - dispR : dispR
                  const c = flipped ? 7 - dispC : dispC
                  const sq = r * 8 + c
                  const isLight = (r + c) % 2 === 0
                  const piece = displayedState.board[sq]
                  const isSelected = selectedSq === sq
                  const isLast = lastMove && (lastMove.from === sq || lastMove.to === sq)
                  const isLegalTarget = selectedTargets.has(sq)
                  const isCaptureTarget = selectedTargets.get(sq) === true
                  const isKingChecked = checkedKingSq === sq

                  let bg = isLight ? themeColors.light : themeColors.dark
                  if (isSelected) bg = '#f59e0b'
                  else if (isLast) bg = isLight ? '#f6e58d' : '#d4b445'

                  const isClickable = canInteractWithBoard && (Boolean(piece) || isLegalTarget)

                  return (
                    <div
                      key={sq}
                      role="button"
                      className={`cc-sq ${isClickable ? 'interactive' : ''}`}
                      aria-label={`${squareToAlg(sq)}${piece ? ` ${PIECE_NAMES_PT[piece.type]}` : ''}`}
                      onClick={() => handleSquareClick(sq)}
                      onDragOver={(e) => {
                        if (dragFromSq !== null) e.preventDefault()
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        if (dragFromSq !== null && dragFromSq !== sq) {
                          attemptMoveBetween(dragFromSq, sq)
                        }
                        setDragFromSq(null)
                      }}
                      style={{
                        background: isKingChecked
                          ? `radial-gradient(circle, rgba(239,68,68,0.94) 0%, rgba(220,38,38,0.45) 68%, ${bg} 100%)`
                          : bg,
                        cursor: isClickable ? 'pointer' : 'default'
                      }}
                    >
                      {dispC === 0 && (
                        <span
                          style={{
                            position: 'absolute',
                            top: 2,
                            left: 3,
                            fontSize: '0.62rem',
                            fontWeight: 700,
                            color: isLight ? themeColors.dark : themeColors.light,
                            pointerEvents: 'none',
                            lineHeight: 1
                          }}
                        >
                          {8 - r}
                        </span>
                      )}
                      {dispR === 7 && (
                        <span
                          style={{
                            position: 'absolute',
                            bottom: 2,
                            right: 3,
                            fontSize: '0.62rem',
                            fontWeight: 700,
                            color: isLight ? themeColors.dark : themeColors.light,
                            pointerEvents: 'none',
                            lineHeight: 1
                          }}
                        >
                          {'abcdefgh'[c]}
                        </span>
                      )}

                      {isLegalTarget && !isCaptureTarget && (
                        <span
                          style={{
                            width: '28%',
                            height: '28%',
                            borderRadius: '50%',
                            background: 'rgba(15, 23, 42, 0.34)',
                            pointerEvents: 'none'
                          }}
                        />
                      )}
                      {isLegalTarget && isCaptureTarget && (
                        <span
                          style={{
                            position: 'absolute',
                            inset: '6%',
                            borderRadius: '50%',
                            border: '4px solid rgba(15, 23, 42, 0.38)',
                            pointerEvents: 'none'
                          }}
                        />
                      )}

                      {piece && (
                        <div
                          className="cc-piece-wrap"
                          draggable={canInteractWithBoard && piece.color === displayedState.turn}
                          onDragStart={() => {
                            setDragFromSq(sq)
                            setSelectedSq(sq)
                          }}
                          onDragEnd={() => setDragFromSq(null)}
                        >
                          <ChessPieceSvg color={piece.color} type={piece.type} />
                        </div>
                      )}
                    </div>
                  )
                })}

                {/* Hint / Engine Arrow Overlay */}
                {arrowHint && (
                  <svg
                    viewBox="0 0 100 100"
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
                  >
                    <defs>
                      <marker id="catchess-arrow" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto">
                        <polygon points="0 0, 4 2, 0 4" fill="rgba(16, 185, 129, 0.9)" />
                      </marker>
                    </defs>
                    {(() => {
                      const p1 = squareCenterPercent(arrowHint.from, flipped)
                      const p2 = squareCenterPercent(arrowHint.to, flipped)
                      return (
                        <line
                          x1={p1.x}
                          y1={p1.y}
                          x2={p2.x}
                          y2={p2.y}
                          stroke="rgba(16, 185, 129, 0.86)"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          markerEnd="url(#catchess-arrow)"
                        />
                      )
                    })()}
                  </svg>
                )}

                {/* Promotion Modal */}
                {pendingPromo && (
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background: 'rgba(15, 23, 42, 0.68)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      zIndex: 10
                    }}
                  >
                    <div
                      style={{
                        background: 'var(--surface)',
                        border: '1px solid var(--border)',
                        borderRadius: 12,
                        padding: 12,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        alignItems: 'center'
                      }}
                    >
                      <strong style={{ fontSize: '0.85rem' }}>Promover peão para:</strong>
                      <div style={{ display: 'flex', gap: 8 }}>
                        {(['q', 'r', 'b', 'n'] as PromoType[]).map((pr) => (
                          <button
                            key={pr}
                            type="button"
                            onClick={() => handlePromoPick(pr)}
                            title={PIECE_NAMES_PT[pr]}
                            style={{
                              width: 52,
                              height: 52,
                              borderRadius: 10,
                              border: '1px solid var(--border)',
                              background: 'var(--surface2)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center'
                            }}
                          >
                            <ChessPieceSvg color={pendingPromo.color} type={pr} size={40} />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {renderPlayerStrip(bottomColor)}

          {/* Review-mode warning banner */}
          {tab !== 'analysis' && viewPly < history.length && (
            <div className="cc-banner warn" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span>Visualizando lance {viewPly} de {history.length}.</span>
              <button type="button" className="btn ghost sm" onClick={() => setViewPly(history.length)}>
                Voltar ao atual
              </button>
            </div>
          )}

          {/* Board Action Dock */}
          <div className="cc-dock">
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              <button type="button" className="btn ghost sm" onClick={() => setFlipped((f) => !f)}>
                <RefreshCw size={14} /> Inverter
              </button>
              <button type="button" className="btn ghost sm" onClick={triggerHint}>
                <Lightbulb size={14} /> Dica
              </button>
              {(tab === 'play' || tab === 'endgames' || tab === 'analysis') && (
                <button type="button" className="btn ghost sm" onClick={undoPlayMove} disabled={history.length === 0}>
                  <Undo2 size={14} /> Desfazer
                </button>
              )}
              <button
                type="button"
                className={`btn sm ${coachOpen ? 'primary' : 'ghost'}`}
                onClick={() => setCoachOpen((o) => !o)}
                title="Abrir ou fechar Treinador IA (Local / Gemini)"
              >
                <Bot size={14} /> IA Coach
              </button>
            </div>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              <button type="button" className="btn ghost sm" onClick={() => void exportToFlashcard()}>
                <Layers size={14} /> Flashcard
              </button>
              <button type="button" className="btn primary sm" onClick={() => void exportToNote()}>
                <NotebookPen size={14} /> Salvar Nota
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Study Mode Panel + Optional AI Coach + Move History */}
        <div className="cc-side-col">
          {/* ==================== TACTICS PANEL ==================== */}
          {tab === 'tactics' && (
            <>
              <div className="cc-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--accent)', fontWeight: 750, textTransform: 'uppercase' }}>
                      {MOTIF_LABELS[activePuzzle.motif]} · {'★'.repeat(activePuzzle.difficulty)} · Rating {activePuzzle.rating}
                    </div>
                    <h3 style={{ margin: '2px 0 0', fontSize: '1.02rem' }}>{activePuzzle.title}</h3>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <select
                    aria-label="Filtrar por motivo tático"
                    value={motifFilter}
                    onChange={(e) => {
                      const val = e.target.value as TacticalMotif | 'all'
                      setMotifFilter(val)
                      setPuzzleIndex(0)
                      const nextList = TACTICAL_PUZZLES.filter((p) => {
                        if (val !== 'all' && p.motif !== val) return false
                        if (diffFilter > 0 && p.difficulty !== diffFilter) return false
                        return true
                      })
                      if (nextList[0]) loadPuzzle(nextList[0])
                    }}
                    style={{ flex: 1, minWidth: 150 }}
                  >
                    <option value="all">Todos os motivos ({TACTICAL_PUZZLES.length})</option>
                    {(Object.keys(MOTIF_LABELS) as TacticalMotif[]).map((m) => (
                      <option key={m} value={m}>{MOTIF_LABELS[m]}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Filtrar por dificuldade"
                    value={diffFilter}
                    onChange={(e) => {
                      const val = Number(e.target.value)
                      setDiffFilter(val)
                      setPuzzleIndex(0)
                      const nextList = TACTICAL_PUZZLES.filter((p) => {
                        if (motifFilter !== 'all' && p.motif !== motifFilter) return false
                        if (val > 0 && p.difficulty !== val) return false
                        return true
                      })
                      if (nextList[0]) loadPuzzle(nextList[0])
                    }}
                    style={{ width: 132 }}
                  >
                    <option value={0}>Todas ★</option>
                    <option value={1}>★ Iniciante</option>
                    <option value={2}>★★ Médio</option>
                    <option value={3}>★★★ Avançado</option>
                    <option value={4}>★★★★ Mestre</option>
                  </select>
                </div>

                <div className={`cc-banner ${puzzleStatus === 'solved' ? 'ok' : puzzleStatus === 'wrong' ? 'err' : ''}`}>
                  {puzzleStatus === 'solving' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Sparkles size={16} style={{ color: 'var(--accent)' }} />
                      <span>
                        <strong>{displayedState.turn === 'w' ? 'Brancas jogam' : 'Pretas jogam'}</strong> e encontram o golpe tático!
                      </span>
                    </div>
                  )}
                  {puzzleStatus === 'wrong' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#ef4444' }}>
                      <XCircle size={16} />
                      <span>Lance incorreto — tente outra ideia tática ou peça uma dica!</span>
                    </div>
                  )}
                  {puzzleStatus === 'solved' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 750, color: '#10b981' }}>
                        <CheckCircle2 size={17} /> Tática resolvida!
                      </div>
                      <div>{activePuzzle.explanation}</div>
                    </div>
                  )}
                  {showPuzzleHint && puzzleStatus !== 'solved' && (
                    <div style={{ fontSize: '0.82rem', color: 'var(--muted)', marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--border)' }}>
                      <strong>Dica:</strong> {activePuzzle.hint}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <button type="button" className="btn ghost sm" onClick={() => loadPuzzle(activePuzzle)}>
                    <RotateCcw size={14} /> Reiniciar
                  </button>
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => {
                      setShowPuzzleHint(true)
                      setPuzzleUsedHint(true)
                      const uci = activePuzzle.solutionUci[puzzleStep]
                      if (uci) setArrowHint({ from: algToSquare(uci.slice(0, 2)), to: algToSquare(uci.slice(2, 4)) })
                    }}
                  >
                    <Lightbulb size={14} /> Ver Dica
                  </button>
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => {
                      let cur = state
                      let hist = history
                      for (let i = puzzleStep; i < activePuzzle.solutionUci.length; i++) {
                        const mv = findMoveByUci(cur, activePuzzle.solutionUci[i])
                        if (!mv) break
                        const res = commitMove(cur, mv, hist)
                        cur = res.next
                        hist = res.nextHist
                      }
                      setPuzzleStep(activePuzzle.solutionUci.length)
                      setPuzzleStatus('solved')
                    }}
                  >
                    Mostrar Solução
                  </button>
                  <button
                    type="button"
                    className="btn primary sm"
                    onClick={() => {
                      const nextIdx = (puzzleIndex + 1) % Math.max(1, filteredPuzzles.length)
                      setPuzzleIndex(nextIdx)
                      loadPuzzle(filteredPuzzles[nextIdx] || TACTICAL_PUZZLES[0])
                    }}
                  >
                    Próximo <ChevronRight size={14} />
                  </button>
                </div>
              </div>

              <div className="cc-card">
                <strong style={{ fontSize: '0.84rem' }}>Acervo de Exercícios ({filteredPuzzles.length})</strong>
                <div className="cc-list">
                  {filteredPuzzles.map((p, idx) => {
                    const isCurrent = p.id === activePuzzle.id
                    const isSolved = solvedIds.includes(p.id)
                    return (
                      <button
                        key={p.id}
                        type="button"
                        className={`cc-list-item ${isCurrent ? 'active' : ''}`}
                        onClick={() => {
                          setPuzzleIndex(idx)
                          loadPuzzle(p)
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                          {isSolved ? <CheckCircle2 size={14} style={{ color: '#10b981' }} /> : <Swords size={14} style={{ opacity: 0.55 }} />}
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title}</span>
                        </span>
                        <span style={{ fontSize: '0.72rem', color: 'var(--muted)', flexShrink: 0 }}>
                          {MOTIF_LABELS[p.motif]} · {p.rating}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </>
          )}

          {/* ==================== PLAY MODE PANEL ==================== */}
          {tab === 'play' && (
            <div className="cc-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: '0.96rem' }}>Partida &amp; Treino Prático</strong>
                <button type="button" className="btn primary sm" onClick={() => startPlayGame(playerSide, clockPreset)}>
                  <RotateCcw size={14} /> Nova Partida
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 8 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.76rem', color: 'var(--muted)' }}>
                  Adversário (sua escolha)
                  <select
                    value={playOpponent}
                    onChange={(e) => {
                      setPlayOpponent(e.target.value as PlayOpponent)
                      startPlayGame(playerSide, clockPreset)
                    }}
                  >
                    <option value="engine">Motor Tático Offline</option>
                    <option value="ollama">
                      IA Local (Ollama/LM Studio){aiProviders?.local.available ? ' ✓' : ' (off)'}
                    </option>
                    <option value="gemini">
                      Google Gemini{aiProviders?.gemini.available ? ' ✓' : ' (sem chave)'}
                    </option>
                    <option value="local2p">2 Jogadores (Local)</option>
                  </select>
                </label>

                {playOpponent !== 'local2p' && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.76rem', color: 'var(--muted)' }}>
                    Jogar de
                    <select
                      value={playerSide}
                      onChange={(e) => {
                        const s = e.target.value as Color
                        setPlayerSide(s)
                        startPlayGame(s, clockPreset)
                      }}
                    >
                      <option value="w">Brancas</option>
                      <option value="b">Pretas</option>
                    </select>
                  </label>
                )}

                {playOpponent === 'engine' && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.76rem', color: 'var(--muted)' }}>
                    Força do Motor
                    <select
                      value={aiLevel}
                      onChange={(e) => {
                        const lvl = e.target.value as AiLevel
                        setAiLevel(lvl)
                        persistProgress({ defaultAiLevel: lvl })
                      }}
                    >
                      {(Object.keys(AI_LABELS) as AiLevel[]).map((k) => (
                        <option key={k} value={k}>{AI_LABELS[k]}</option>
                      ))}
                    </select>
                  </label>
                )}

                {playOpponent === 'ollama' && aiProviders?.local.models.length ? (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.76rem', color: 'var(--muted)' }}>
                    Modelo Local
                    <select value={selectedLocalModel} onChange={(e) => setSelectedLocalModel(e.target.value)}>
                      {aiProviders.local.models.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                ) : null}

                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.76rem', color: 'var(--muted)' }}>
                  Relógio
                  <select
                    value={clockPreset}
                    onChange={(e) => {
                      const p = e.target.value as ClockPreset
                      setClockPreset(p)
                      startPlayGame(playerSide, p)
                    }}
                  >
                    {(Object.keys(CLOCK_PRESETS) as ClockPreset[]).map((k) => (
                      <option key={k} value={k}>{CLOCK_PRESETS[k].label}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="cc-banner" style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                {aiThinking && <Loader2 size={15} className="spin" />}
                <span>
                  {timeoutWinner
                    ? `Tempo esgotado! Vitória das ${timeoutWinner === 'w' ? 'Brancas' : 'Pretas'}.`
                    : aiThinking
                      ? playOpponent === 'gemini'
                        ? 'Google Gemini pensando no lance...'
                        : playOpponent === 'ollama'
                          ? 'IA Local pensando no lance...'
                          : 'Motor tático calculando...'
                      : statusLabelPt(gameStatus, displayedState.turn)}
                </span>
              </div>

              {aiMoveNote && (
                <div className="cc-banner ok" style={{ fontSize: '0.8rem' }}>
                  <Bot size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                  {aiMoveNote}
                </div>
              )}
            </div>
          )}

          {/* ==================== OPENINGS PANEL ==================== */}
          {tab === 'openings' && (
            <>
              <div className="cc-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--accent)', fontWeight: 750 }}>
                      ECO {activeOpening.eco} · Você joga de {activeOpening.playerColor === 'w' ? 'Brancas' : 'Pretas'}
                    </div>
                    <h3 style={{ margin: '2px 0 0', fontSize: '1rem' }}>{activeOpening.name}</h3>
                  </div>
                  <button type="button" className="btn ghost sm" onClick={() => loadOpening(activeOpening)}>
                    <RotateCcw size={14} /> Repetir
                  </button>
                </div>
                <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--muted)' }}>{activeOpening.summary}</p>
                <div className={`cc-banner ${openingDone ? 'ok' : ''}`}>
                  {openingDone ? (
                    <strong style={{ color: '#10b981' }}>
                      Linha completa dominada! ({activeOpening.line.length}/{activeOpening.line.length} lances)
                    </strong>
                  ) : (
                    <span>
                      <strong>Progresso {openingStep}/{activeOpening.line.length}:</strong> {openingFeedback}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '0.8rem' }}>
                  <strong>Ideias estratégicas:</strong>
                  <ul style={{ margin: '4px 0 0', paddingLeft: 18, color: 'var(--muted)' }}>
                    {activeOpening.keyIdeas.map((idea, i) => <li key={i}>{idea}</li>)}
                  </ul>
                </div>
              </div>

              <div className="cc-card">
                <strong style={{ fontSize: '0.84rem' }}>
                  Repertório ({masteredOpenings.length}/{OPENING_DRILLS.length} dominadas)
                </strong>
                <div className="cc-list">
                  {OPENING_DRILLS.map((op) => {
                    const isCurrent = op.id === activeOpening.id
                    const mastered = masteredOpenings.includes(op.id)
                    return (
                      <button
                        key={op.id}
                        type="button"
                        className={`cc-list-item ${isCurrent ? 'active' : ''}`}
                        onClick={() => loadOpening(op)}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {mastered ? <CheckCircle2 size={14} style={{ color: '#10b981' }} /> : <BookOpen size={14} style={{ opacity: 0.6 }} />}
                          {op.name}
                        </span>
                        <span style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
                          {op.eco} · {op.playerColor === 'w' ? 'Brancas' : 'Pretas'}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </>
          )}

          {/* ==================== ENDGAMES PANEL ==================== */}
          {tab === 'endgames' && (
            <>
              <div className="cc-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--accent)', fontWeight: 750 }}>
                      {activeEndgame.category} · Objetivo: {activeEndgame.objective === 'win' ? 'Vencer' : 'Empatar'}
                    </div>
                    <h3 style={{ margin: '2px 0 0', fontSize: '1rem' }}>{activeEndgame.title}</h3>
                  </div>
                  <button type="button" className="btn ghost sm" onClick={() => loadEndgame(activeEndgame)}>
                    <RotateCcw size={14} /> Reiniciar
                  </button>
                </div>
                <p style={{ margin: 0, fontSize: '0.83rem' }}>{activeEndgame.goalText}</p>
                <div className="cc-banner" style={{ fontWeight: 600 }}>
                  {aiThinking ? 'IA respondendo...' : statusLabelPt(gameStatus, displayedState.turn)}
                </div>
                <div style={{ fontSize: '0.8rem' }}>
                  <strong>Técnica recomendada:</strong>
                  <ul style={{ margin: '4px 0 0', paddingLeft: 18, color: 'var(--muted)' }}>
                    {activeEndgame.tips.map((t, i) => <li key={i}>{t}</li>)}
                  </ul>
                </div>
              </div>

              <div className="cc-card">
                <strong style={{ fontSize: '0.84rem' }}>Finais Essenciais ({ENDGAME_DRILLS.length})</strong>
                <div className="cc-list">
                  {ENDGAME_DRILLS.map((eg) => (
                    <button
                      key={eg.id}
                      type="button"
                      className={`cc-list-item ${eg.id === activeEndgame.id ? 'active' : ''}`}
                      onClick={() => loadEndgame(eg)}
                    >
                      <span>{eg.title}</span>
                      <span style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
                        {'★'.repeat(eg.difficulty)} · {eg.playerColor === 'w' ? 'Brancas' : 'Pretas'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* ==================== ANALYSIS PANEL ==================== */}
          {tab === 'analysis' && (
            <div className="cc-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <strong style={{ fontSize: '0.94rem' }}>Laboratório FEN / PGN</strong>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="btn primary sm" onClick={runDeepAnalysis}>
                    <Cpu size={14} /> Motor Local
                  </button>
                  <button type="button" className="btn ghost sm" onClick={() => void runAiCoach()}>
                    <Bot size={14} /> Explicar c/ IA
                  </button>
                  <button type="button" className="btn ghost sm" onClick={() => loadAnalysisFen(INITIAL_FEN)}>
                    Inicial
                  </button>
                </div>
              </div>

              {topLines.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--muted)', fontWeight: 600 }}>
                    Top 3 lances candidatos do motor local:
                  </span>
                  {topLines.map((line, i) => (
                    <div
                      key={`${line.san}-${i}`}
                      className="cc-list-item"
                      style={{ padding: '6px 9px' }}
                    >
                      <button
                        type="button"
                        onClick={() => setArrowHint({ from: line.move.from, to: line.move.to })}
                        style={{ background: 'none', border: 'none', color: 'var(--text)', padding: 0, textAlign: 'left', flex: 1 }}
                      >
                        <strong>#{i + 1} {line.san}</strong>
                      </button>
                      <span style={{ fontFamily: 'ui-monospace, monospace', fontWeight: 700, color: 'var(--accent)', marginRight: 6 }}>
                        {formatEval(line.scoreCp, line.mateIn)}
                      </span>
                      <button
                        type="button"
                        className="btn ghost sm"
                        style={{ height: 24, padding: '0 7px', fontSize: '0.72rem' }}
                        onClick={() => handlePlayerMove(line.move)}
                      >
                        Jogar
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  value={fenInput}
                  onChange={(e) => setFenInput(e.target.value)}
                  placeholder="Cole um FEN aqui..."
                  aria-label="Campo FEN"
                  style={{ flex: 1, fontFamily: 'ui-monospace, monospace', fontSize: '0.76rem' }}
                />
                <button type="button" className="btn ghost sm" onClick={() => loadAnalysisFen(fenInput)}>
                  Carregar
                </button>
                <button type="button" className="btn ghost sm" title="Copiar FEN" onClick={() => copyText(toFen(displayedState), 'FEN')}>
                  <Copy size={14} />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <textarea
                  rows={3}
                  value={pgnInput}
                  onChange={(e) => setPgnInput(e.target.value)}
                  placeholder="Cole um PGN aqui (ex: 1. e4 e5 2. Nf3 Nc6 3. Bb5 a6)..."
                  aria-label="Campo PGN"
                  style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.76rem' }}
                />
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="btn ghost sm" onClick={importPgnText}>
                    Importar PGN
                  </button>
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => copyText(exportPgn({ Event: 'CatChess' }, history.map((h) => h.san)), 'PGN')}
                  >
                    <Copy size={14} /> Copiar PGN
                  </button>
                </div>
              </div>

              {analysisError && <div className="cc-banner err">{analysisError}</div>}
            </div>
          )}

          {/* ==================== OPT-IN AI COACH CARD (LOCAL / GEMINI) ==================== */}
          <div className="cc-card cc-ai-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                onClick={() => setCoachOpen((o) => !o)}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  color: 'var(--text)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontWeight: 700,
                  fontSize: '0.88rem'
                }}
              >
                <Bot size={16} style={{ color: 'var(--accent)' }} />
                <span>Treinador IA (Local / Gemini)</span>
                <span className={`cc-pill ${anyLlmReady ? 'ok' : ''}`} style={{ padding: '2px 7px', fontSize: '0.7rem' }}>
                  {anyLlmReady ? 'Pronto' : 'Opcional'}
                </span>
              </button>
              <button
                type="button"
                className="btn ghost sm"
                title="Detectar IAs locais e Gemini"
                onClick={() => void refreshAiProviders()}
              >
                <RefreshCw size={13} />
              </button>
            </div>

            {coachOpen && (
              <>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <select
                    aria-label="Provedor de IA para análise"
                    value={coachProvider}
                    onChange={(e) => setCoachProvider(e.target.value as CoachProviderChoice)}
                    style={{ flex: 1, minWidth: 160, fontSize: '0.8rem' }}
                  >
                    <option value="active">
                      IA Ativa do CatHub ({aiProviders?.active.label || 'padrão'})
                    </option>
                    <option value="local">
                      IA Local — Ollama / LM Studio {aiProviders?.local.available ? `(${aiProviders.local.models.length} modelo(s))` : '(offline)'}
                    </option>
                    <option value="gemini">
                      Google Gemini {aiProviders?.gemini.available ? `(${aiProviders.gemini.model})` : '(sem chave)'}
                    </option>
                  </select>

                  {coachProvider === 'local' && aiProviders?.local.models.length ? (
                    <select
                      aria-label="Modelo local"
                      value={selectedLocalModel}
                      onChange={(e) => setSelectedLocalModel(e.target.value)}
                      style={{ maxWidth: 170, fontSize: '0.8rem' }}
                    >
                      {aiProviders.local.models.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  ) : null}
                </div>

                <div className="cc-quick-prompts">
                  {[
                    { label: 'Analisar posição', q: 'Analise esta posição: quem está melhor, quais as ameaças táticas e o melhor plano?' },
                    { label: 'Explicar último lance', q: 'Explique a ideia e possíveis falhas do último lance jogado.' },
                    { label: 'Plano estratégico', q: 'Qual é o plano estratégico ideal para os próximos 3 lances?' }
                  ].map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      className="cc-chip-btn"
                      disabled={coachBusy}
                      onClick={() => void runAiCoach(item.q)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    value={coachQuestion}
                    onChange={(e) => setCoachQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !coachBusy) void runAiCoach()
                    }}
                    placeholder="Pergunte à IA sobre esta posição..."
                    aria-label="Pergunta ao Treinador IA"
                    style={{ flex: 1, fontSize: '0.82rem' }}
                  />
                  <button
                    type="button"
                    className="btn primary sm"
                    disabled={coachBusy}
                    onClick={() => void runAiCoach()}
                  >
                    {coachBusy ? <Loader2 size={14} /> : <Send size={14} />}
                    <span>{coachBusy ? 'Analisando...' : 'Analisar'}</span>
                  </button>
                </div>

                {coachError && <div className="cc-banner err">{coachError}</div>}

                {coachResult && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.73rem', color: 'var(--muted)' }}>
                      <span>
                        Respondido por <strong>{coachResult.provider}</strong> ({coachResult.model})
                      </span>
                      <button type="button" className="btn ghost sm" onClick={() => void exportToNote()}>
                        <NotebookPen size={12} /> Salvar em Nota
                      </button>
                    </div>
                    <div className="cc-ai-output">{coachResult.text}</div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* ==================== MOVE HISTORY & NAVIGATION ==================== */}
          <div className="cc-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '0.84rem' }}>Histórico de Lances ({history.length})</strong>
              <div style={{ display: 'flex', gap: 4 }}>
                <button type="button" className="btn ghost sm" title="Início" onClick={() => setViewPly(0)} disabled={viewPly === 0}>
                  <ChevronFirst size={14} />
                </button>
                <button type="button" className="btn ghost sm" title="Anterior" onClick={() => setViewPly((v) => Math.max(0, v - 1))} disabled={viewPly === 0}>
                  <ChevronLeft size={14} />
                </button>
                <button type="button" className="btn ghost sm" title="Próximo" onClick={() => setViewPly((v) => Math.min(history.length, v + 1))} disabled={viewPly >= history.length}>
                  <ChevronRight size={14} />
                </button>
                <button type="button" className="btn ghost sm" title="Último" onClick={() => setViewPly(history.length)} disabled={viewPly >= history.length}>
                  <ChevronLast size={14} />
                </button>
              </div>
            </div>

            {history.length === 0 ? (
              <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                Nenhum lance jogado ainda. Clique ou arraste uma peça no tabuleiro.
              </div>
            ) : (
              <div className="cc-moves-grid">
                {history.map((rec, idx) => {
                  const ply = idx + 1
                  const active = viewPly === ply
                  return (
                    <button
                      key={`${rec.uci}-${idx}`}
                      type="button"
                      className={`cc-move-chip ${active ? 'active' : ''}`}
                      onClick={() => setViewPly(ply)}
                    >
                      {idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}. ` : ''}
                      {rec.san}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
