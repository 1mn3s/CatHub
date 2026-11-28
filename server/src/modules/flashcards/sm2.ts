export type ReviewRating = 1 | 2 | 3 | 4 // 1=Errei, 2=Difícil, 3=Bom, 4=Fácil

export type Sm2State = {
  easeFactor: number
  intervalDays: number
  repetitions: number
  lapses: number
}

export type Sm2Result = Sm2State & {
  dueAt: string
  previewLabel: string
}

const MIN_EASE = 1.3
const MAX_INTERVAL = 3650

function formatIntervalLabel(days: number, rating: ReviewRating): string {
  if (days <= 0) return rating === 1 ? '10 min' : '12 h'
  if (days === 1) return '1 dia'
  if (days < 30) return `${days} dias`
  if (days < 365) {
    const months = Math.round((days / 30) * 10) / 10
    return `${months} ${months === 1 ? 'mês' : 'meses'}`
  }
  const years = Math.round((days / 365) * 10) / 10
  return `${years} ${years === 1 ? 'ano' : 'anos'}`
}

export function scheduleReview(
  state: Sm2State,
  rating: ReviewRating,
  nowMs = Date.now()
): Sm2Result {
  let ease = Number.isFinite(state.easeFactor) ? Math.max(MIN_EASE, state.easeFactor) : 2.5
  let reps = Math.max(0, Math.floor(state.repetitions || 0))
  let interval = Math.max(0, Math.floor(state.intervalDays || 0))
  let lapses = Math.max(0, Math.floor(state.lapses || 0))

  if (rating === 1) {
    // Again / Errei: reset repetitions, increment lapses, review again in 10 minutes
    reps = 0
    lapses += 1
    interval = 0
    ease = Math.max(MIN_EASE, Number((ease - 0.2).toFixed(2)))
    return {
      easeFactor: ease,
      intervalDays: 0,
      repetitions: reps,
      lapses,
      dueAt: new Date(nowMs + 10 * 60 * 1000).toISOString(),
      previewLabel: formatIntervalLabel(0, rating)
    }
  }

  if (rating === 2) {
    // Hard / Difícil
    ease = Math.max(MIN_EASE, Number((ease - 0.15).toFixed(2)))
    if (reps === 0) {
      interval = 1
      reps = 1
    } else {
      interval = Math.max(interval + 1, Math.round(interval * 1.2))
      reps += 1
    }
  } else if (rating === 3) {
    // Good / Bom
    if (reps === 0) interval = 1
    else if (reps === 1) interval = 6
    else interval = Math.max(interval + 1, Math.round(interval * ease))
    reps += 1
  } else {
    // Easy / Fácil
    ease = Number((ease + 0.15).toFixed(2))
    if (reps === 0) interval = 4
    else if (reps === 1) interval = 10
    else interval = Math.max(interval + 2, Math.round(interval * ease * 1.3))
    reps += 1
  }

  interval = Math.min(MAX_INTERVAL, Math.max(1, interval))
  const dueAt = new Date(nowMs + interval * 86_400_000).toISOString()
  return {
    easeFactor: ease,
    intervalDays: interval,
    repetitions: reps,
    lapses,
    dueAt,
    previewLabel: formatIntervalLabel(interval, rating)
  }
}

export function previewIntervals(state: Sm2State, nowMs = Date.now()) {
  return {
    1: scheduleReview(state, 1, nowMs).previewLabel,
    2: scheduleReview(state, 2, nowMs).previewLabel,
    3: scheduleReview(state, 3, nowMs).previewLabel,
    4: scheduleReview(state, 4, nowMs).previewLabel
  }
}
