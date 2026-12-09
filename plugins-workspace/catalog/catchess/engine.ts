export type Color = 'w' | 'b'
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k'
export type PromoType = 'q' | 'r' | 'b' | 'n'

export type Piece = {
  color: Color
  type: PieceType
}

export type CastlingRights = {
  K: boolean
  Q: boolean
  k: boolean
  q: boolean
}

export type ChessState = {
  board: (Piece | null)[]
  turn: Color
  castling: CastlingRights
  enPassant: number | null
  halfmove: number
  fullmove: number
}

export type Move = {
  from: number
  to: number
  piece: PieceType
  captured?: PieceType
  promotion?: PromoType
  isEnPassant?: boolean
  isCastle?: 'K' | 'Q'
}

export type GameStatus =
  | 'playing'
  | 'check'
  | 'checkmate'
  | 'stalemate'
  | 'draw_50'
  | 'draw_repetition'
  | 'draw_material'

export type AiLevel = 'beginner' | 'casual' | 'club' | 'master'

export type CandidateLine = {
  move: Move
  san: string
  scoreCp: number
  mateIn?: number
}

export type SearchResult = {
  bestMove: Move | null
  scoreCp: number
  mateIn?: number
  nodes: number
  depthReached: number
  topLines: CandidateLine[]
}

export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

const FILES = 'abcdefgh'
const PIECE_VALUES: Record<PieceType, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000
}

const MATERIAL_POINTS: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0
}

// Piece-square tables from White's perspective (index 0 = a8, 63 = h1)
const PST_PAWN = [
  0, 0, 0, 0, 0, 0, 0, 0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
  5, 5, 10, 27, 27, 10, 5, 5,
  0, 0, 0, 24, 24, 0, 0, 0,
  5, -5, -10, 0, 0, -10, -5, 5,
  5, 10, 10, -20, -20, 10, 10, 5,
  0, 0, 0, 0, 0, 0, 0, 0
]

const PST_KNIGHT = [
  -50, -40, -30, -30, -30, -30, -40, -50,
  -40, -20, 0, 0, 0, 0, -20, -40,
  -30, 0, 10, 15, 15, 10, 0, -30,
  -30, 5, 15, 20, 20, 15, 5, -30,
  -30, 0, 15, 20, 20, 15, 0, -30,
  -30, 5, 10, 15, 15, 10, 5, -30,
  -40, -20, 0, 5, 5, 0, -20, -40,
  -50, -40, -30, -30, -30, -30, -40, -50
]

const PST_BISHOP = [
  -20, -10, -10, -10, -10, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 5, 10, 10, 5, 0, -10,
  -10, 5, 5, 10, 10, 5, 5, -10,
  -10, 0, 10, 10, 10, 10, 0, -10,
  -10, 10, 10, 10, 10, 10, 10, -10,
  -10, 5, 0, 0, 0, 0, 5, -10,
  -20, -10, -10, -10, -10, -10, -10, -20
]

const PST_ROOK = [
  0, 0, 0, 0, 0, 0, 0, 0,
  5, 10, 10, 10, 10, 10, 10, 5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  0, 0, 0, 5, 5, 0, 0, 0
]

const PST_QUEEN = [
  -20, -10, -10, -5, -5, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 5, 5, 5, 5, 0, -10,
  -5, 0, 5, 5, 5, 5, 0, -5,
  0, 0, 5, 5, 5, 5, 0, -5,
  -10, 5, 5, 5, 5, 5, 0, -10,
  -10, 0, 5, 0, 0, 0, 0, -10,
  -20, -10, -10, -5, -5, -10, -10, -20
]

const PST_KING_MID = [
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -20, -30, -30, -40, -40, -30, -30, -20,
  -10, -20, -20, -20, -20, -20, -20, -10,
  20, 20, 0, 0, 0, 0, 20, 20,
  20, 30, 10, 0, 0, 10, 30, 20
]

const PST_KING_END = [
  -50, -40, -30, -20, -20, -30, -40, -50,
  -30, -20, -10, 0, 0, -10, -20, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -30, 0, 0, 0, 0, -30, -30,
  -50, -30, -30, -30, -30, -30, -30, -50
]

export function oppositeColor(color: Color): Color {
  return color === 'w' ? 'b' : 'w'
}

export function squareToAlg(sq: number): string {
  const row = sq >> 3
  const col = sq & 7
  return `${FILES[col]}${8 - row}`
}

export function algToSquare(alg: string): number {
  if (alg.length !== 2) return -1
  const col = FILES.indexOf(alg[0].toLowerCase())
  const rank = Number(alg[1])
  if (col < 0 || !Number.isInteger(rank) || rank < 1 || rank > 8) return -1
  return (8 - rank) * 8 + col
}

export function parseFen(fen: string): ChessState {
  const parts = fen.trim().split(/\s+/)
  if (parts.length < 2) throw new Error('FEN inválido: campos insuficientes.')
  const rows = parts[0].split('/')
  if (rows.length !== 8) throw new Error('FEN inválido: o tabuleiro precisa ter 8 fileiras.')

  const board: (Piece | null)[] = new Array(64).fill(null)
  for (let r = 0; r < 8; r++) {
    let c = 0
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '8') {
        c += Number(ch)
      } else {
        const lower = ch.toLowerCase() as PieceType
        if (!['p', 'n', 'b', 'r', 'q', 'k'].includes(lower)) {
          throw new Error(`FEN inválido: peça desconhecida "${ch}".`)
        }
        if (c >= 8) throw new Error('FEN inválido: excesso de casas na fileira.')
        board[r * 8 + c] = { color: ch === ch.toUpperCase() ? 'w' : 'b', type: lower }
        c++
      }
    }
    if (c !== 8) throw new Error(`FEN inválido: fileira ${8 - r} incompleta.`)
  }

  const turn: Color = parts[1] === 'b' ? 'b' : 'w'
  const castleStr = parts[2] || '-'
  const castling: CastlingRights = {
    K: castleStr.includes('K'),
    Q: castleStr.includes('Q'),
    k: castleStr.includes('k'),
    q: castleStr.includes('q')
  }
  const epStr = parts[3] || '-'
  const enPassant = epStr === '-' ? null : algToSquare(epStr)
  const halfmove = Math.max(0, Number.parseInt(parts[4] || '0', 10) || 0)
  const fullmove = Math.max(1, Number.parseInt(parts[5] || '1', 10) || 1)

  return { board, turn, castling, enPassant: enPassant !== null && enPassant >= 0 ? enPassant : null, halfmove, fullmove }
}

export function toFen(state: ChessState): string {
  const rows: string[] = []
  for (let r = 0; r < 8; r++) {
    let empty = 0
    let rowStr = ''
    for (let c = 0; c < 8; c++) {
      const p = state.board[r * 8 + c]
      if (!p) {
        empty++
      } else {
        if (empty > 0) {
          rowStr += String(empty)
          empty = 0
        }
        rowStr += p.color === 'w' ? p.type.toUpperCase() : p.type
      }
    }
    if (empty > 0) rowStr += String(empty)
    rows.push(rowStr)
  }
  const castle =
    `${state.castling.K ? 'K' : ''}${state.castling.Q ? 'Q' : ''}${state.castling.k ? 'k' : ''}${state.castling.q ? 'q' : ''}` ||
    '-'
  const ep = state.enPassant !== null ? squareToAlg(state.enPassant) : '-'
  return `${rows.join('/')} ${state.turn} ${castle} ${ep} ${state.halfmove} ${state.fullmove}`
}

export function positionKey(state: ChessState): string {
  return toFen(state).split(' ').slice(0, 4).join(' ')
}

export function findKing(board: (Piece | null)[], color: Color): number {
  for (let i = 0; i < 64; i++) {
    const p = board[i]
    if (p && p.color === color && p.type === 'k') return i
  }
  return -1
}

const KNIGHT_OFFSETS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1]
]

const KING_OFFSETS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1]
]

const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]]
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]]

export function isSquareAttacked(board: (Piece | null)[], sq: number, byColor: Color): boolean {
  const r = sq >> 3
  const c = sq & 7

  // Pawn attacks: a white pawn attacks upward (from r+1), a black pawn attacks downward (from r-1)
  const pawnRow = byColor === 'w' ? r + 1 : r - 1
  if (pawnRow >= 0 && pawnRow < 8) {
    if (c > 0) {
      const p = board[pawnRow * 8 + (c - 1)]
      if (p && p.color === byColor && p.type === 'p') return true
    }
    if (c < 7) {
      const p = board[pawnRow * 8 + (c + 1)]
      if (p && p.color === byColor && p.type === 'p') return true
    }
  }

  // Knight attacks
  for (const [dr, dc] of KNIGHT_OFFSETS) {
    const nr = r + dr
    const nc = c + dc
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr * 8 + nc]
      if (p && p.color === byColor && p.type === 'n') return true
    }
  }

  // King attacks
  for (const [dr, dc] of KING_OFFSETS) {
    const nr = r + dr
    const nc = c + dc
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr * 8 + nc]
      if (p && p.color === byColor && p.type === 'k') return true
    }
  }

  // Diagonal sliders (bishop / queen)
  for (const [dr, dc] of BISHOP_DIRS) {
    let nr = r + dr
    let nc = c + dc
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr * 8 + nc]
      if (p) {
        if (p.color === byColor && (p.type === 'b' || p.type === 'q')) return true
        break
      }
      nr += dr
      nc += dc
    }
  }

  // Orthogonal sliders (rook / queen)
  for (const [dr, dc] of ROOK_DIRS) {
    let nr = r + dr
    let nc = c + dc
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr * 8 + nc]
      if (p) {
        if (p.color === byColor && (p.type === 'r' || p.type === 'q')) return true
        break
      }
      nr += dr
      nc += dc
    }
  }

  return false
}

export function isInCheck(state: ChessState, color: Color = state.turn): boolean {
  const kingSq = findKing(state.board, color)
  if (kingSq < 0) return false
  return isSquareAttacked(state.board, kingSq, oppositeColor(color))
}

function generatePseudoMoves(state: ChessState): Move[] {
  const moves: Move[] = []
  const { board, turn, castling, enPassant } = state
  const enemy = oppositeColor(turn)
  const dir = turn === 'w' ? -1 : 1
  const startRow = turn === 'w' ? 6 : 1
  const promoRow = turn === 'w' ? 0 : 7
  const promos: PromoType[] = ['q', 'r', 'b', 'n']

  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq]
    if (!p || p.color !== turn) continue
    const r = sq >> 3
    const c = sq & 7

    if (p.type === 'p') {
      const nr = r + dir
      if (nr >= 0 && nr < 8) {
        const oneStep = nr * 8 + c
        if (!board[oneStep]) {
          if (nr === promoRow) {
            for (const pr of promos) moves.push({ from: sq, to: oneStep, piece: 'p', promotion: pr })
          } else {
            moves.push({ from: sq, to: oneStep, piece: 'p' })
            if (r === startRow) {
              const twoStep = (r + 2 * dir) * 8 + c
              if (!board[twoStep]) {
                moves.push({ from: sq, to: twoStep, piece: 'p' })
              }
            }
          }
        }
        for (const dc of [-1, 1]) {
          const nc = c + dc
          if (nc < 0 || nc >= 8) continue
          const capSq = nr * 8 + nc
          const target = board[capSq]
          if (target && target.color === enemy) {
            if (nr === promoRow) {
              for (const pr of promos) {
                moves.push({ from: sq, to: capSq, piece: 'p', captured: target.type, promotion: pr })
              }
            } else {
              moves.push({ from: sq, to: capSq, piece: 'p', captured: target.type })
            }
          } else if (enPassant !== null && capSq === enPassant) {
            moves.push({ from: sq, to: capSq, piece: 'p', captured: 'p', isEnPassant: true })
          }
        }
      }
    } else if (p.type === 'n') {
      for (const [dr, dc] of KNIGHT_OFFSETS) {
        const nr = r + dr
        const nc = c + dc
        if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) continue
        const to = nr * 8 + nc
        const target = board[to]
        if (!target || target.color === enemy) {
          moves.push({ from: sq, to, piece: 'n', captured: target?.type })
        }
      }
    } else if (p.type === 'b' || p.type === 'r' || p.type === 'q') {
      const dirs = p.type === 'b' ? BISHOP_DIRS : p.type === 'r' ? ROOK_DIRS : [...BISHOP_DIRS, ...ROOK_DIRS]
      for (const [dr, dc] of dirs) {
        let nr = r + dr
        let nc = c + dc
        while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
          const to = nr * 8 + nc
          const target = board[to]
          if (!target) {
            moves.push({ from: sq, to, piece: p.type })
          } else {
            if (target.color === enemy) {
              moves.push({ from: sq, to, piece: p.type, captured: target.type })
            }
            break
          }
          nr += dr
          nc += dc
        }
      }
    } else if (p.type === 'k') {
      for (const [dr, dc] of KING_OFFSETS) {
        const nr = r + dr
        const nc = c + dc
        if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) continue
        const to = nr * 8 + nc
        const target = board[to]
        if (!target || target.color === enemy) {
          moves.push({ from: sq, to, piece: 'k', captured: target?.type })
        }
      }

      // Castling
      if (turn === 'w' && sq === 60) {
        if (
          castling.K &&
          !board[61] &&
          !board[62] &&
          board[63]?.color === 'w' &&
          board[63]?.type === 'r' &&
          !isSquareAttacked(board, 60, 'b') &&
          !isSquareAttacked(board, 61, 'b') &&
          !isSquareAttacked(board, 62, 'b')
        ) {
          moves.push({ from: 60, to: 62, piece: 'k', isCastle: 'K' })
        }
        if (
          castling.Q &&
          !board[59] &&
          !board[58] &&
          !board[57] &&
          board[56]?.color === 'w' &&
          board[56]?.type === 'r' &&
          !isSquareAttacked(board, 60, 'b') &&
          !isSquareAttacked(board, 59, 'b') &&
          !isSquareAttacked(board, 58, 'b')
        ) {
          moves.push({ from: 60, to: 58, piece: 'k', isCastle: 'Q' })
        }
      } else if (turn === 'b' && sq === 4) {
        if (
          castling.k &&
          !board[5] &&
          !board[6] &&
          board[7]?.color === 'b' &&
          board[7]?.type === 'r' &&
          !isSquareAttacked(board, 4, 'w') &&
          !isSquareAttacked(board, 5, 'w') &&
          !isSquareAttacked(board, 6, 'w')
        ) {
          moves.push({ from: 4, to: 6, piece: 'k', isCastle: 'K' })
        }
        if (
          castling.q &&
          !board[3] &&
          !board[2] &&
          !board[1] &&
          board[0]?.color === 'b' &&
          board[0]?.type === 'r' &&
          !isSquareAttacked(board, 4, 'w') &&
          !isSquareAttacked(board, 3, 'w') &&
          !isSquareAttacked(board, 2, 'w')
        ) {
          moves.push({ from: 4, to: 2, piece: 'k', isCastle: 'Q' })
        }
      }
    }
  }

  return moves
}

export function applyMove(state: ChessState, move: Move): ChessState {
  const board = state.board.slice()
  const moving = board[move.from]
  const color = state.turn
  board[move.from] = null
  board[move.to] = { color, type: move.promotion || moving?.type || move.piece }

  if (move.isEnPassant) {
    const capSq = color === 'w' ? move.to + 8 : move.to - 8
    board[capSq] = null
  }

  if (move.isCastle) {
    if (color === 'w') {
      if (move.isCastle === 'K') {
        board[61] = board[63]
        board[63] = null
      } else {
        board[59] = board[56]
        board[56] = null
      }
    } else {
      if (move.isCastle === 'K') {
        board[5] = board[7]
        board[7] = null
      } else {
        board[3] = board[0]
        board[0] = null
      }
    }
  }

  const castling: CastlingRights = { ...state.castling }
  if (move.piece === 'k') {
    if (color === 'w') {
      castling.K = false
      castling.Q = false
    } else {
      castling.k = false
      castling.q = false
    }
  }
  if (move.from === 63 || move.to === 63) castling.K = false
  if (move.from === 56 || move.to === 56) castling.Q = false
  if (move.from === 7 || move.to === 7) castling.k = false
  if (move.from === 0 || move.to === 0) castling.q = false

  let enPassant: number | null = null
  if (move.piece === 'p' && Math.abs(move.to - move.from) === 16) {
    enPassant = (move.from + move.to) >> 1
  }

  const halfmove = move.piece === 'p' || move.captured ? 0 : state.halfmove + 1
  const fullmove = color === 'b' ? state.fullmove + 1 : state.fullmove

  return {
    board,
    turn: oppositeColor(color),
    castling,
    enPassant,
    halfmove,
    fullmove
  }
}

export function generateLegalMoves(state: ChessState): Move[] {
  const pseudo = generatePseudoMoves(state)
  const legal: Move[] = []
  const enemy = oppositeColor(state.turn)

  for (const m of pseudo) {
    const next = applyMove(state, m)
    const kingSq = findKing(next.board, state.turn)
    if (kingSq >= 0 && !isSquareAttacked(next.board, kingSq, enemy)) {
      legal.push(m)
    }
  }
  return legal
}

export function moveToUci(move: Move): string {
  return `${squareToAlg(move.from)}${squareToAlg(move.to)}${move.promotion || ''}`
}

export function findMoveByUci(state: ChessState, uci: string): Move | null {
  const clean = uci.trim().toLowerCase()
  const legal = generateLegalMoves(state)
  return legal.find((m) => moveToUci(m) === clean) || null
}

export function moveToSan(state: ChessState, move: Move, legalMoves?: Move[]): string {
  const legal = legalMoves || generateLegalMoves(state)
  let san = ''

  if (move.isCastle === 'K') {
    san = 'O-O'
  } else if (move.isCastle === 'Q') {
    san = 'O-O-O'
  } else {
    const isCapture = Boolean(move.captured)
    if (move.piece === 'p') {
      if (isCapture) san += FILES[move.from & 7] + 'x'
      san += squareToAlg(move.to)
      if (move.promotion) san += '=' + move.promotion.toUpperCase()
    } else {
      san += move.piece.toUpperCase()
      const peers = legal.filter(
        (m) => m.from !== move.from && m.to === move.to && m.piece === move.piece
      )
      if (peers.length > 0) {
        const sameFile = peers.some((m) => (m.from & 7) === (move.from & 7))
        const sameRank = peers.some((m) => (m.from >> 3) === (move.from >> 3))
        if (!sameFile) {
          san += FILES[move.from & 7]
        } else if (!sameRank) {
          san += String(8 - (move.from >> 3))
        } else {
          san += squareToAlg(move.from)
        }
      }
      if (isCapture) san += 'x'
      san += squareToAlg(move.to)
    }
  }

  const next = applyMove(state, move)
  if (isInCheck(next, next.turn)) {
    const nextLegal = generateLegalMoves(next)
    san += nextLegal.length === 0 ? '#' : '+'
  }

  return san
}

export function findMoveBySan(state: ChessState, sanInput: string): Move | null {
  const normalize = (s: string) => s.trim().replace(/[+#!?]+$/g, '').replace(/0-0-0/g, 'O-O-O').replace(/0-0/g, 'O-O')
  const target = normalize(sanInput)
  const legal = generateLegalMoves(state)
  for (const m of legal) {
    if (normalize(moveToSan(state, m, legal)) === target) return m
  }
  return null
}

export function isInsufficientMaterial(board: (Piece | null)[]): boolean {
  const minors: { color: Color; type: PieceType; sq: number }[] = []
  for (let i = 0; i < 64; i++) {
    const p = board[i]
    if (!p || p.type === 'k') continue
    if (p.type === 'p' || p.type === 'r' || p.type === 'q') return false
    minors.push({ color: p.color, type: p.type, sq: i })
  }
  if (minors.length <= 1) return true
  if (minors.length === 2 && minors[0].type === 'b' && minors[1].type === 'b') {
    const color0 = ((minors[0].sq >> 3) + (minors[0].sq & 7)) % 2
    const color1 = ((minors[1].sq >> 3) + (minors[1].sq & 7)) % 2
    if (color0 === color1) return true
  }
  return false
}

export function getGameStatus(state: ChessState, historyKeys: string[] = []): GameStatus {
  const legal = generateLegalMoves(state)
  const check = isInCheck(state, state.turn)
  if (legal.length === 0) {
    return check ? 'checkmate' : 'stalemate'
  }
  if (state.halfmove >= 100) return 'draw_50'
  if (isInsufficientMaterial(state.board)) return 'draw_material'
  if (historyKeys.length > 0) {
    const key = positionKey(state)
    let count = 0
    for (const k of historyKeys) {
      if (k === key) count++
    }
    if (count >= 3) return 'draw_repetition'
  }
  return check ? 'check' : 'playing'
}

export function getMaterialBalance(state: ChessState): {
  white: number
  black: number
  diff: number
  capturedByWhite: PieceType[]
  capturedByBlack: PieceType[]
} {
  const startCounts: Record<PieceType, number> = { q: 1, r: 2, b: 2, n: 2, p: 8, k: 1 }
  const wCounts: Record<PieceType, number> = { q: 0, r: 0, b: 0, n: 0, p: 0, k: 0 }
  const bCounts: Record<PieceType, number> = { q: 0, r: 0, b: 0, n: 0, p: 0, k: 0 }

  let white = 0
  let black = 0
  for (const p of state.board) {
    if (!p) continue
    if (p.color === 'w') {
      wCounts[p.type]++
      white += MATERIAL_POINTS[p.type]
    } else {
      bCounts[p.type]++
      black += MATERIAL_POINTS[p.type]
    }
  }

  const order: PieceType[] = ['q', 'r', 'b', 'n', 'p']
  const capturedByWhite: PieceType[] = []
  const capturedByBlack: PieceType[] = []
  for (const t of order) {
    for (let i = bCounts[t]; i < startCounts[t]; i++) capturedByWhite.push(t)
    for (let i = wCounts[t]; i < startCounts[t]; i++) capturedByBlack.push(t)
  }

  return { white, black, diff: white - black, capturedByWhite, capturedByBlack }
}

// Evaluate position in centipawns from White's perspective
export function evaluatePosition(state: ChessState): number {
  let score = 0
  let whiteBishops = 0
  let blackBishops = 0
  let nonPawnMaterial = 0

  for (let sq = 0; sq < 64; sq++) {
    const p = state.board[sq]
    if (!p) continue
    if (p.type !== 'p' && p.type !== 'k') nonPawnMaterial += PIECE_VALUES[p.type]
  }
  const isEndgame = nonPawnMaterial <= 2600

  for (let sq = 0; sq < 64; sq++) {
    const p = state.board[sq]
    if (!p) continue
    const idx = p.color === 'w' ? sq : (7 - (sq >> 3)) * 8 + (sq & 7)
    let val = PIECE_VALUES[p.type]

    switch (p.type) {
      case 'p':
        val += PST_PAWN[idx]
        break
      case 'n':
        val += PST_KNIGHT[idx]
        break
      case 'b':
        val += PST_BISHOP[idx]
        if (p.color === 'w') whiteBishops++
        else blackBishops++
        break
      case 'r':
        val += PST_ROOK[idx]
        break
      case 'q':
        val += PST_QUEEN[idx]
        break
      case 'k':
        val += isEndgame ? PST_KING_END[idx] : PST_KING_MID[idx]
        break
    }

    score += p.color === 'w' ? val : -val
  }

  if (whiteBishops >= 2) score += 30
  if (blackBishops >= 2) score -= 30

  return score
}

function scoreMoveOrder(m: Move): number {
  let s = 0
  if (m.captured) s += 10 * PIECE_VALUES[m.captured] - PIECE_VALUES[m.piece]
  if (m.promotion) s += PIECE_VALUES[m.promotion] * 8
  if (m.isCastle) s += 60
  return s
}

const MATE_SCORE = 100000

export function findBestMove(
  state: ChessState,
  options: { depth?: number; level?: AiLevel; timeLimitMs?: number } = {}
): SearchResult {
  const level = options.level || 'club'
  const levelDepth: Record<AiLevel, number> = {
    beginner: 1,
    casual: 2,
    club: 3,
    master: 4
  }
  const targetDepth = options.depth ?? levelDepth[level]
  const timeLimitMs = options.timeLimitMs ?? (level === 'master' ? 750 : 450)
  const startTime = Date.now()
  let nodes = 0
  let aborted = false

  const legalRoot = generateLegalMoves(state)
  if (legalRoot.length === 0) {
    return { bestMove: null, scoreCp: 0, nodes: 0, depthReached: 0, topLines: [] }
  }

  const sideSign = state.turn === 'w' ? 1 : -1

  function quiesce(s: ChessState, alpha: number, beta: number, qDepth: number): number {
    nodes++
    if ((nodes & 2047) === 0 && Date.now() - startTime > timeLimitMs) {
      aborted = true
      return 0
    }
    const sign = s.turn === 'w' ? 1 : -1
    const standPat = evaluatePosition(s) * sign
    if (standPat >= beta) return beta
    if (standPat > alpha) alpha = standPat
    if (qDepth <= 0) return alpha

    const captures = generateLegalMoves(s)
      .filter((m) => m.captured || m.promotion)
      .sort((a, b) => scoreMoveOrder(b) - scoreMoveOrder(a))

    for (const m of captures) {
      const score = -quiesce(applyMove(s, m), -beta, -alpha, qDepth - 1)
      if (aborted) return 0
      if (score >= beta) return beta
      if (score > alpha) alpha = score
    }
    return alpha
  }

  function negamax(s: ChessState, depth: number, alpha: number, beta: number, ply: number): number {
    nodes++
    if ((nodes & 2047) === 0 && Date.now() - startTime > timeLimitMs) {
      aborted = true
      return 0
    }
    const moves = generateLegalMoves(s)
    if (moves.length === 0) {
      if (isInCheck(s, s.turn)) return -MATE_SCORE + ply
      return 0
    }
    if (s.halfmove >= 100 || isInsufficientMaterial(s.board)) return 0
    if (depth <= 0) {
      return level === 'beginner'
        ? evaluatePosition(s) * (s.turn === 'w' ? 1 : -1)
        : quiesce(s, alpha, beta, 3)
    }

    moves.sort((a, b) => scoreMoveOrder(b) - scoreMoveOrder(a))

    let best = -Infinity
    for (const m of moves) {
      const score = -negamax(applyMove(s, m), depth - 1, -beta, -alpha, ply + 1)
      if (aborted) return 0
      if (score > best) best = score
      if (score > alpha) alpha = score
      if (alpha >= beta) break
    }
    return best
  }

  let bestMove: Move = legalRoot[0]
  let bestScore = -Infinity
  let depthReached = 0
  let scoredRoot: Array<{ move: Move; score: number }> = []

  // Iterative deepening so time limit always yields a clean complete depth
  for (let d = 1; d <= targetDepth; d++) {
    aborted = false
    const currentScored: Array<{ move: Move; score: number }> = []
    const ordered =
      scoredRoot.length > 0
        ? scoredRoot.map((x) => x.move)
        : legalRoot.slice().sort((a, b) => scoreMoveOrder(b) - scoreMoveOrder(a))

    let alpha = -Infinity
    const beta = Infinity

    for (const m of ordered) {
      const score = -negamax(applyMove(state, m), d - 1, -beta, -alpha, 1)
      if (aborted && d > 1) break
      currentScored.push({ move: m, score })
      if (score > alpha) alpha = score
    }

    if (!aborted || d === 1) {
      currentScored.sort((a, b) => b.score - a.score)
      scoredRoot = currentScored
      bestMove = currentScored[0].move
      bestScore = currentScored[0].score
      depthReached = d
      if (Math.abs(bestScore) > MATE_SCORE - 100) break
    } else {
      break
    }
  }

  // Slight human-like variety for lower difficulty levels
  if (level === 'beginner' && scoredRoot.length > 1) {
    const pool = scoredRoot.slice(0, Math.min(4, scoredRoot.length))
    const pick = pool[Math.floor(Math.random() * pool.length)]
    bestMove = pick.move
    bestScore = pick.score
  } else if (level === 'casual' && scoredRoot.length > 1) {
    const nearBest = scoredRoot.filter((x) => x.score >= scoredRoot[0].score - 45)
    const pick = nearBest[Math.floor(Math.random() * Math.min(3, nearBest.length))]
    bestMove = pick.move
    bestScore = pick.score
  }

  const toWhiteScore = (s: number) => s * sideSign
  const toMateIn = (s: number): number | undefined => {
    if (Math.abs(s) > MATE_SCORE - 500) {
      const plies = MATE_SCORE - Math.abs(s)
      const moves = Math.max(1, Math.ceil(plies / 2))
      return s * sideSign > 0 ? moves : -moves
    }
    return undefined
  }

  const topLines: CandidateLine[] = scoredRoot.slice(0, 3).map((entry) => ({
    move: entry.move,
    san: moveToSan(state, entry.move, legalRoot),
    scoreCp: toWhiteScore(entry.score),
    mateIn: toMateIn(entry.score)
  }))

  return {
    bestMove,
    scoreCp: toWhiteScore(bestScore),
    mateIn: toMateIn(bestScore),
    nodes,
    depthReached,
    topLines
  }
}

export function parsePgn(pgn: string): {
  headers: Record<string, string>
  initialFen: string
  moves: Array<{ move: Move; san: string; fenAfter: string }>
} {
  const headers: Record<string, string> = {}
  const headerRegex = /\[([A-Za-z0-9_]+)\s+"([^"]*)"\]/g
  let match: RegExpExecArray | null
  while ((match = headerRegex.exec(pgn)) !== null) {
    headers[match[1]] = match[2]
  }

  const initialFen = headers.FEN || INITIAL_FEN
  let state = parseFen(initialFen)

  const body = pgn
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\$\d+/g, ' ')
    .replace(/\d+\.(\.\.)?/g, ' ')
    .replace(/(1-0|0-1|1\/2-1\/2|\*)/g, ' ')
    .trim()

  const tokens = body ? body.split(/\s+/) : []
  const moves: Array<{ move: Move; san: string; fenAfter: string }> = []

  for (const token of tokens) {
    if (!token) continue
    const move = findMoveBySan(state, token)
    if (!move) {
      throw new Error(`Lance inválido no PGN: "${token}" na jogada ${state.fullmove}.`)
    }
    const san = moveToSan(state, move)
    state = applyMove(state, move)
    moves.push({ move, san, fenAfter: toFen(state) })
  }

  return { headers, initialFen, moves }
}

export function exportPgn(
  headers: Record<string, string>,
  sans: string[],
  result = '*'
): string {
  const lines = Object.entries(headers).map(([k, v]) => `[${k} "${v}"]`)
  if (!headers.Result) lines.push(`[Result "${result}"]`)
  const moveParts: string[] = []
  for (let i = 0; i < sans.length; i += 2) {
    const num = Math.floor(i / 2) + 1
    moveParts.push(sans[i + 1] ? `${num}. ${sans[i]} ${sans[i + 1]}` : `${num}. ${sans[i]}`)
  }
  moveParts.push(result)
  return `${lines.join('\n')}\n\n${moveParts.join(' ')}`
}

export function boardToAscii(state: ChessState): string {
  const lines: string[] = ['  +---+---+---+---+---+---+---+---+']
  for (let r = 0; r < 8; r++) {
    let row = `${8 - r} |`
    for (let c = 0; c < 8; c++) {
      const p = state.board[r * 8 + c]
      const ch = p ? (p.color === 'w' ? p.type.toUpperCase() : p.type) : '.'
      row += ` ${ch} |`
    }
    lines.push(row)
    lines.push('  +---+---+---+---+---+---+---+---+')
  }
  lines.push('    a   b   c   d   e   f   g   h')
  return lines.join('\n')
}
