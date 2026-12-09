import { coords } from './art'

// All lengths are in board squares. The same artwork is projected with the 3D board.
export function paintRecommendation(
  ctx: CanvasRenderingContext2D,
  move: string,
) {
  const [x, z] = coords(move.slice(0, 2)),
    [u, v] = coords(move.slice(2))
  const length = Math.hypot(u - x, v - z)
  if (!length) return
  ctx.save()
  ctx.translate(x, z)
  ctx.rotate(Math.atan2(v - z, u - x))
  const jade = '#006553',
    cream = '#fff4cb'
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  function ring(center: number, radius: number, width: number) {
    ctx.beginPath()
    ctx.arc(center, 0, radius, 0, Math.PI * 2)
    ctx.strokeStyle = cream
    ctx.lineWidth = width + 0.055
    ctx.stroke()
    ctx.strokeStyle = jade
    ctx.lineWidth = width
    ctx.stroke()
  }
  ring(0, 0.465, 0.052)
  ring(length, 0.48, 0.086)
  const tip = length - 0.27,
    start = 0.29,
    head = Math.min(0.39, (tip - start) * 0.56)
  const neck = tip - head,
    wing = Math.min(0.245, head * 0.76),
    half = 0.066
  ctx.beginPath()
  ctx.moveTo(start, -half)
  ctx.lineTo(neck, -half)
  ctx.lineTo(neck, -wing)
  ctx.lineTo(tip, 0)
  ctx.lineTo(neck, wing)
  ctx.lineTo(neck, half)
  ctx.lineTo(start, half)
  ctx.closePath()
  ctx.strokeStyle = cream
  ctx.lineWidth = 0.064
  ctx.stroke()
  ctx.fillStyle = jade
  ctx.fill()
  ctx.restore()
}

export function impactWaves(after: number, capture: boolean) {
  const second = Math.max(0, (after - 0.2) / 0.8)
  return {
    radius: 0.44 + (capture ? 0.7 : 0.34) * (1 - (1 - after) ** 2),
    opacity: 0.92 * (1 - after),
    secondRadius: 0.45 + 0.53 * second,
    secondOpacity:
      capture && after > 0.2 ? 0.82 * Math.sin(Math.PI * second) ** 0.7 : 0,
    sparkRadius: 0.48 + 0.72 * (1 - (1 - after) ** 2),
    sparkLength: 0.21 * (1 - after),
    sparkOpacity: capture ? Math.min(1, after * 16) * (1 - after) ** 1.4 : 0,
  }
}
