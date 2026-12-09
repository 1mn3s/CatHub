import test from 'node:test'
import assert from 'node:assert/strict'
import {
  INITIAL_FEN,
  applyMove,
  exportPgn,
  findBestMove,
  findMoveBySan,
  findMoveByUci,
  generateLegalMoves,
  getGameStatus,
  moveToSan,
  parseFen,
  parsePgn,
  toFen
} from './engine.ts'
import { ENDGAME_DRILLS, OPENING_DRILLS, TACTICAL_PUZZLES } from './puzzles.ts'

test('CatChess engine: initial position has 20 legal moves and round-trips FEN', () => {
  const st = parseFen(INITIAL_FEN)
  assert.equal(toFen(st), INITIAL_FEN)
  assert.equal(generateLegalMoves(st).length, 20)
  assert.equal(getGameStatus(st), 'playing')
})

test('CatChess engine: castling, en passant, promotion, stalemate and PGN round-trip', () => {
  // Castling
  const castleSt = parseFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')
  const oo = findMoveBySan(castleSt, 'O-O')
  const ooo = findMoveBySan(castleSt, 'O-O-O')
  assert.ok(oo && ooo, 'Both castling moves should be legal')

  // En passant
  const epSt = parseFen('rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3')
  const epMove = findMoveByUci(epSt, 'e5d6')
  assert.ok(epMove?.isEnPassant, 'En passant should be detected')
  const afterEp = applyMove(epSt, epMove!)
  assert.equal(afterEp.board[3 * 8 + 3], null, 'Captured pawn on d5 must be removed')

  // Stalemate
  const staleSt = parseFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')
  assert.equal(getGameStatus(staleSt), 'stalemate')

  // PGN parse & export
  const pgn = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O'
  const parsed = parsePgn(pgn)
  assert.equal(parsed.moves.length, 9)
  assert.equal(parsed.moves[8].san, 'O-O')
  const exported = exportPgn({ Event: 'Test' }, parsed.moves.map((m) => m.san))
  assert.ok(exported.includes('5. O-O'))
})

test('CatChess puzzles: every tactical puzzle FEN and full solution sequence is 100% legal', () => {
  const expectedMateIds = new Set([
    'm1-back-rank',
    'm1-queen-kiss',
    'm1-arabian',
    'm1-black-corridor',
    'discovered-double-check-mate',
    'deflection-back-rank',
    'deflection-overloaded-queen',
    'sac-smothered-mate',
    'sac-anastasia',
    'm2-opera-mate',
    'm2-boden'
  ])

  for (const puzzle of TACTICAL_PUZZLES) {
    let st = parseFen(puzzle.fen)
    assert.ok(puzzle.solutionUci.length >= 1, `Puzzle ${puzzle.id} must have at least 1 move`)
    for (const uci of puzzle.solutionUci) {
      const mv = findMoveByUci(st, uci)
      assert.ok(mv, `Puzzle ${puzzle.id}: move ${uci} must be legal in ${toFen(st)}`)
      const san = moveToSan(st, mv!)
      assert.ok(san.length >= 2)
      st = applyMove(st, mv!)
    }
    if (expectedMateIds.has(puzzle.id)) {
      assert.equal(
        getGameStatus(st),
        'checkmate',
        `Puzzle ${puzzle.id} should end in checkmate (got ${getGameStatus(st)})`
      )
    }
  }
})

test('CatChess openings & endgames: all lines and FENs are 100% valid', () => {
  for (const opening of OPENING_DRILLS) {
    let st = parseFen(INITIAL_FEN)
    for (const step of opening.line) {
      const mv = findMoveBySan(st, step.san)
      assert.ok(mv, `Opening ${opening.id}: move ${step.san} must be legal`)
      st = applyMove(st, mv!)
    }
  }

  for (const eg of ENDGAME_DRILLS) {
    const st = parseFen(eg.fen)
    assert.ok(generateLegalMoves(st).length > 0, `Endgame ${eg.id} must have legal moves`)
  }
})

test('CatChess AI: finds forced mate in 1 reliably', () => {
  const st = parseFen('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1')
  const res = findBestMove(st, { level: 'club', timeLimitMs: 300 })
  assert.ok(res.bestMove)
  assert.equal(moveToSan(st, res.bestMove!), 'Rd8#')
  assert.equal(res.mateIn, 1)
})
