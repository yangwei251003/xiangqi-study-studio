import type { BoardState } from '../types'
import { coords, position } from './art'

const clamp = (n: number) => Math.max(0, Math.min(1, n))
const smooth = (n: number) => n * n * (3 - 2 * n)

export interface MoveBeat {
  from: string
  to: string
  piece: string
  victim?: string
  duration: number
  anticipation: number
  contact: number
  height: number
  onLand: () => void
}

export function moveBeat(
  before: string,
  move: string,
  rate: number,
  onLand: () => void,
): MoveBeat | undefined {
  const from = move.slice(0, 2),
    to = move.slice(2, 4)
  const pieces = position(before),
    piece = pieces.get(from)
  if (!piece) return
  const [x, y] = coords(from),
    [u, v] = coords(to)
  const distance = Math.hypot(x - u, y - v),
    victim = pieces.get(to)
  const leap =
    piece.toLowerCase() === 'n' || (piece.toLowerCase() === 'c' && victim)
  const gather = 180
  const flight = 940 + Math.min(7, distance) * 75 + (victim ? 130 : 0)
  const total = gather + flight + (victim ? 1050 : 400)
  return {
    from,
    to,
    piece,
    victim,
    onLand,
    duration: total / rate,
    anticipation: gather / total,
    contact: (gather + flight) / total,
    height:
      1.03 +
      Math.min(distance, 6) * 0.1 +
      (victim ? 0.23 : 0) +
      (leap ? 0.12 : 0),
  }
}

export function pose(beat: MoveBeat, t: number) {
  const prep = clamp(t / beat.anticipation)
  const air = clamp(
    (t - beat.anticipation) / (beat.contact - beat.anticipation),
  )
  const after = clamp((t - beat.contact) / (1 - beat.contact))
  const crest = 4 * air * (1 - air)
  const rebound = Math.sin(Math.PI * clamp(after / 0.42)) * (1 - after)
  const kick = 1 - (1 - clamp(after / 0.76)) ** 2
  return {
    travel: smooth(air),
    lift: crest * beat.height + rebound * 0.085,
    scale: 1 + crest * 0.23,
    tilt: crest * Math.cos(Math.PI * air) * 0.23,
    squash: Math.sin(Math.PI * prep) * 0.09 + rebound * 0.105,
    kick,
    fade: smooth(clamp((after - 0.22) / 0.74)),
    after,
  }
}

export function beatTitle(s: BoardState) {
  const side = s.fen.split(/\s+/)[1] === 'b' ? '红方' : '黑方'
  return s.marker === 'mate'
    ? '绝杀 · ' + side + '胜'
    : s.marker === 'check'
      ? '将军'
      : s.marker === 'key'
        ? '妙手'
        : ''
}
