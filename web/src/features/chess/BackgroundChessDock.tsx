import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Crown,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  Undo2,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import {
  INITIAL_FEN,
  applyMove,
  findBestMove,
  findKing,
  findMoveByUci,
  generateLegalMoves,
  getGameStatus,
  getMaterialBalance,
  isInCheck,
  moveToUci,
  parseFen,
  toFen
} from '../../../../plugins-workspace/catalog/catchess/engine'
import type { AiLevel, ChessState, Color, Move } from '../../../../plugins-workspace/catalog/catchess/engine'
import { ChessPieceSvg, playChessSound } from '../../../../plugins-workspace/catalog/catchess/pieces'
import './background-chess.css'

const STORAGE_KEY = 'cathub.bg-chess.v1'

type BoardTheme = 'classic' | 'tournament' | 'slate'
const THEMES: Record<BoardTheme, { light: string; dark: string }> = {
  classic: { light: '#f0d9b5', dark: '#b58863' },
  tournament: { light: '#eeeed2', dark: '#769656' },
  slate: { light: '#cbd5e1', dark: '#475569' }
}

type SavedBgGame = {
  fen: string
  moves: string[]
  playerSide: Color
  aiLevel: AiLevel
  boardTheme: BoardTheme
  soundEnabled: boolean
  updatedAt: string
}

function loadLocalGame(pluginConfig?: Record<string, unknown>): SavedBgGame {
  const fromPlugin = pluginConfig?.savedGame as Partial<SavedBgGame> | undefined
  let fromLocal: Partial<SavedBgGame> | null = null
  try {
    fromLocal = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
  } catch {
    fromLocal = null
  }
  const pick =
    fromPlugin?.updatedAt && (!fromLocal?.updatedAt || fromPlugin.updatedAt > fromLocal.updatedAt)
      ? fromPlugin
      : fromLocal || fromPlugin || {}
  return {
    fen: typeof pick.fen === 'string' && pick.fen ? pick.fen : INITIAL_FEN,
    moves: Array.isArray(pick.moves) ? pick.moves.map(String) : [],
    playerSide: pick.playerSide === 'b' ? 'b' : 'w',
    aiLevel: (['beginner', 'casual', 'club', 'master'].includes(String(pick.aiLevel))
      ? String(pick.aiLevel)
      : 'casual') as AiLevel,
    boardTheme: (['classic', 'tournament', 'slate'].includes(String(pick.boardTheme))
      ? String(pick.boardTheme)
      : 'classic') as BoardTheme,
    soundEnabled: pick.soundEnabled !== false,
    updatedAt: typeof pick.updatedAt === 'string' ? pick.updatedAt : new Date().toISOString()
  }
}

function replayMoves(moves: string[]): { state: ChessState; lastMove: { from: number; to: number } | null } {
  let st = parseFen(INITIAL_FEN)
  let lastMove: { from: number; to: number } | null = null
  for (const uci of moves) {
    const found = findMoveByUci(st, uci)
    if (!found) break
    st = applyMove(st, found)
    lastMove = { from: found.from, to: found.to }
  }
  return { state: st, lastMove }
}

export function BackgroundChessDock({
  pluginConfig,
  onSavePluginConfig,
  onOpenFull,
  onCloseDock
}: {
  pluginConfig?: Record<string, unknown>
  onSavePluginConfig: (patch: Record<string, unknown>) => void
  onOpenFull: () => void
  onCloseDock: () => void
}) {
  const initial = useMemo(() => loadLocalGame(pluginConfig), [])
  const [expanded, setExpanded] = useState(false)
  const [moves, setMoves] = useState<string[]>(initial.moves)
  const [playerSide, setPlayerSide] = useState<Color>(initial.playerSide)
  const [flipped, setFlipped] = useState(initial.playerSide === 'b')
  const [aiLevel, setAiLevel] = useState<AiLevel>(initial.aiLevel)
  const [boardTheme] = useState<BoardTheme>(initial.boardTheme)
  const [soundEnabled, setSoundEnabled] = useState<boolean>(initial.soundEnabled)
  const [selectedSq, setSelectedSq] = useState<number | null>(null)
  const [thinking, setThinking] = useState(false)
  const [unreadReply, setUnreadReply] = useState(false)
  const aiTimerRef = useRef<number | null>(null)

  const { state, lastMove } = useMemo(() => {
    if (moves.length) return replayMoves(moves)
    try {
      return { state: parseFen(initial.fen), lastMove: null }
    } catch {
      return { state: parseFen(INITIAL_FEN), lastMove: null }
    }
  }, [moves, initial.fen])

  const legalMoves = useMemo(() => generateLegalMoves(state), [state])
  const status = useMemo(() => getGameStatus(state), [state])
  const isOver = ['checkmate', 'stalemate', 'draw_50', 'draw_repetition', 'draw_material'].includes(status)
  const isPlayerTurn = !isOver && state.turn === playerSide
  const kingInCheckSq = useMemo(
    () => (isInCheck(state, state.turn) ? findKing(state.board, state.turn) : -1),
    [state]
  )
  const material = useMemo(() => getMaterialBalance(state), [state])

  const saveConfigRef = useRef(onSavePluginConfig)
  saveConfigRef.current = onSavePluginConfig
  const expandedRef = useRef(expanded)
  expandedRef.current = expanded

  // Persist game to localStorage & plugin config (only when game/settings actually change)
  useEffect(() => {
    const payload: SavedBgGame = {
      fen: toFen(state),
      moves,
      playerSide,
      aiLevel,
      boardTheme,
      soundEnabled,
      updatedAt: new Date().toISOString()
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
    } catch {
      /* ignore */
    }
    const timer = window.setTimeout(() => {
      saveConfigRef.current({ savedGame: payload })
    }, 600)
    return () => window.clearTimeout(timer)
  }, [state, moves, playerSide, aiLevel, boardTheme, soundEnabled])

  // Background AI turn runner (continues even while minimized!)
  useEffect(() => {
    if (isOver || state.turn === playerSide) {
      setThinking(false)
      return
    }
    setThinking(true)
    aiTimerRef.current = window.setTimeout(() => {
      const result = findBestMove(state, { level: aiLevel })
      if (result.bestMove) {
        const next = applyMove(state, result.bestMove)
        const uci = moveToUci(result.bestMove)
        setMoves((prev) => [...prev, uci])
        if (!expandedRef.current) setUnreadReply(true)
        if (isInCheck(next, next.turn)) playChessSound('check', soundEnabled)
        else if (result.bestMove.captured) playChessSound('capture', soundEnabled)
        else playChessSound('move', soundEnabled)
      }
      setThinking(false)
    }, 420)
    return () => {
      if (aiTimerRef.current !== null) {
        window.clearTimeout(aiTimerRef.current)
        aiTimerRef.current = null
      }
    }
  }, [state, isOver, playerSide, aiLevel, soundEnabled])

  const selectedTargets = useMemo(() => {
    if (selectedSq === null) return new Map<number, Move>()
    const map = new Map<number, Move>()
    for (const mv of legalMoves) {
      if (mv.from === selectedSq && (!mv.promotion || mv.promotion === 'q')) {
        map.set(mv.to, mv)
      }
    }
    return map
  }, [selectedSq, legalMoves])

  const handleSquareClick = useCallback(
    (sq: number) => {
      if (!isPlayerTurn || thinking) return
      const targetMove = selectedTargets.get(sq)
      if (targetMove) {
        const next = applyMove(state, targetMove)
        setMoves((prev) => [...prev, moveToUci(targetMove)])
        setSelectedSq(null)
        setUnreadReply(false)
        if (isInCheck(next, next.turn)) playChessSound('check', soundEnabled)
        else if (targetMove.captured) playChessSound('capture', soundEnabled)
        else playChessSound('move', soundEnabled)
        return
      }
      const piece = state.board[sq]
      if (piece && piece.color === playerSide) {
        setSelectedSq((cur) => (cur === sq ? null : sq))
      } else {
        setSelectedSq(null)
      }
    },
    [isPlayerTurn, thinking, selectedTargets, state, playerSide, soundEnabled]
  )

  const handleUndo = () => {
    if (!moves.length || thinking) return
    const drop = state.turn === playerSide && moves.length >= 2 ? 2 : 1
    setMoves((prev) => prev.slice(0, Math.max(0, prev.length - drop)))
    setSelectedSq(null)
  }

  const handleNewGame = () => {
    setMoves([])
    setSelectedSq(null)
    setUnreadReply(false)
  }

  const statusText = thinking
    ? 'IA pensando…'
    : status === 'checkmate'
      ? state.turn === playerSide
        ? 'Xeque-mate (IA venceu)'
        : 'Xeque-mate! Você venceu'
      : isOver
        ? 'Empate'
        : status === 'check'
          ? 'Xeque! Sua vez'
          : isPlayerTurn
            ? `Sua vez · Lance ${Math.floor(moves.length / 2) + 1}`
            : `Lance ${Math.floor(moves.length / 2) + 1}`

  const theme = THEMES[boardTheme] || THEMES.classic

  if (!expanded) {
    return (
      <div className="bg-chess-pill" role="region" aria-label="CatChess em segundo plano">
        <button
          type="button"
          className="bg-chess-pill-main"
          onClick={() => {
            setExpanded(true)
            setUnreadReply(false)
          }}
          title="Abrir mini-tabuleiro de xadrez"
        >
          {(isPlayerTurn || unreadReply) && <span className="bg-chess-turn-dot" aria-hidden="true" />}
          <Crown size={14} />
          <span>CatChess</span>
          <span className="bg-chess-pill-status">· {statusText}</span>
        </button>
        <button
          type="button"
          className="bg-chess-icon-btn"
          onClick={onOpenFull}
          title="Abrir CatChess completo"
          aria-label="Abrir CatChess completo"
        >
          <Maximize2 size={13} />
        </button>
        <button
          type="button"
          className="bg-chess-icon-btn"
          onClick={onCloseDock}
          title="Fechar modo segundo plano"
          aria-label="Fechar CatChess em segundo plano"
        >
          <X size={13} />
        </button>
      </div>
    )
  }

  const squares: number[] = []
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const boardR = flipped ? 7 - r : r
      const boardC = flipped ? 7 - c : c
      squares.push((boardR << 3) | boardC)
    }
  }

  return (
    <aside className="bg-chess-card" role="region" aria-label="Mini-tabuleiro CatChess">
      <div className="bg-chess-head">
        <div style={{ minWidth: 0 }}>
          <div className="bg-chess-title">
            <Crown size={14} />
            <span>CatChess</span>
            {material.diff !== 0 && (
              <span className="bg-chess-sub">
                ({material.diff > 0 ? `+${material.diff}` : material.diff})
              </span>
            )}
          </div>
          <div className="bg-chess-sub">{statusText}</div>
        </div>
        <div className="bg-chess-actions">
          <button
            type="button"
            className="bg-chess-icon-btn"
            onClick={onOpenFull}
            title="Abrir CatChess completo"
            aria-label="Abrir CatChess completo"
          >
            <Maximize2 size={14} />
          </button>
          <button
            type="button"
            className="bg-chess-icon-btn"
            onClick={() => setExpanded(false)}
            title="Minimizar para o canto"
            aria-label="Minimizar mini-tabuleiro"
          >
            <Minimize2 size={14} />
          </button>
          <button
            type="button"
            className="bg-chess-icon-btn"
            onClick={onCloseDock}
            title="Fechar modo segundo plano"
            aria-label="Fechar CatChess em segundo plano"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="bg-chess-board">
        {squares.map((sq) => {
          const r = sq >> 3
          const c = sq & 7
          const isLight = (r + c) % 2 === 0
          const piece = state.board[sq]
          const target = selectedTargets.get(sq)
          const isLast = lastMove && (lastMove.from === sq || lastMove.to === sq)
          const isCheckSq = sq === kingInCheckSq
          return (
            <button
              key={sq}
              type="button"
              className={`bg-chess-sq${selectedSq === sq ? ' is-selected' : ''}${isLast ? ' is-last' : ''}${isCheckSq ? ' is-check' : ''}`}
              style={{ background: isLight ? theme.light : theme.dark }}
              onClick={() => handleSquareClick(sq)}
              aria-label={`Casa ${sq}`}
            >
              {piece && <ChessPieceSvg color={piece.color} type={piece.type} />}
              {target && (piece ? <span className="bg-chess-ring" /> : <span className="bg-chess-dot" />)}
            </button>
          )
        })}
      </div>

      <div className="bg-chess-foot">
        <select
          aria-label="Nível da IA"
          value={aiLevel}
          onChange={(e) => setAiLevel(e.target.value as AiLevel)}
        >
          <option value="beginner">Iniciante</option>
          <option value="casual">Intermediário</option>
          <option value="club">Clube</option>
          <option value="master">Mestre</option>
        </select>
        <div className="bg-chess-actions">
          <button
            type="button"
            className="bg-chess-icon-btn"
            onClick={handleUndo}
            disabled={!moves.length || thinking}
            title="Desfazer lance"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            className="bg-chess-icon-btn"
            onClick={() => {
              const nextSide: Color = playerSide === 'w' ? 'b' : 'w'
              setPlayerSide(nextSide)
              setFlipped(nextSide === 'b')
            }}
            title="Trocar lado / virar tabuleiro"
          >
            <RotateCcw size={14} />
          </button>
          <button
            type="button"
            className="bg-chess-icon-btn"
            onClick={() => setSoundEnabled((s) => !s)}
            title={soundEnabled ? 'Silenciar' : 'Ativar som'}
          >
            {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
          <button
            type="button"
            className="bg-chess-icon-btn"
            onClick={handleNewGame}
            title="Nova partida"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>
    </aside>
  )
}
