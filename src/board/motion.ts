import type { BoardState } from '../types'
import { coords, position } from './art'

export const contact = 0.72
const clamp = (n: number) => Math.max(0, Math.min(1, n))
const smooth = (n: number) => n * n * (3 - 2 * n)

export interface MoveBeat {
  from: string
  to: string
  piece: string
  victim?: string
  duration: number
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
  return {
    from,
    to,
    piece,
    victim,
    onLand,
    duration: (490 + Math.min(7, distance) * 36 + (victim ? 140 : 0)) / rate,
    height: leap ? 0.58 : victim ? 0.34 : 0.18,
  }
}

export function pose(beat: MoveBeat, t: number) {
  const approach = clamp(t / contact),
    after = clamp((t - contact) / (1 - contact))
  const recoil = Math.sin(Math.PI * after) * (1 - after)
  return {
    travel: smooth(approach),
    lift: Math.sin(Math.PI * approach) * beat.height + recoil * 0.055,
    fade: smooth(after),
    squash: recoil * 0.065,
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
