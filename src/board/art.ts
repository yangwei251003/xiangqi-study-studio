import type { BoardSettings, BoardState } from '../types'

export const W = 9.58,
  H = 10.64
export const initialFen =
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w'
export const defaults: BoardSettings = {
  skin: 'wood',
  coordinates: true,
  paths: true,
  guides: true,
  sound: true,
  coachVoice: true,
  demoVoice: true,
  reduced: false,
  rotate: false,
}
export const symbols: Record<string, string> = {
  r: '車',
  n: '馬',
  b: '象',
  a: '士',
  k: '將',
  c: '砲',
  p: '卒',
  R: '車',
  N: '馬',
  B: '相',
  A: '仕',
  K: '帥',
  C: '炮',
  P: '兵',
}
export function position(fen: string) {
  const pieces = new Map<string, string>()
  fen
    .trim()
    .split(/\s+/)[0]
    .split('/')
    .slice(0, 10)
    .forEach((rank, row) => {
      let col = 0
      for (const raw of rank) {
        if (/^[1-9]$/.test(raw)) {
          col += Number(raw)
          continue
        }
        const code = raw.replace(
          /[hHeE]/g,
          (l) => ({ h: 'n', H: 'N', e: 'b', E: 'B' })[l]!,
        )
        if (col < 9 && symbols[code])
          pieces.set(String.fromCharCode(97 + col) + (9 - row), code)
        col++
      }
    })
  return pieces
}
export function coords(square: string): [number, number] {
  return [square.charCodeAt(0) - 101, 4.5 - Number(square[1])]
}
export function squareAt(x: number, z: number) {
  const col = Math.round(x + 4),
    row = Math.round(4.5 - z)
  return col >= 0 && col < 9 && row >= 0 && row < 10
    ? String.fromCharCode(97 + col) + row
    : undefined
}
export function makeCanvas(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas
}
function grain(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  metal: boolean,
) {
  let seed = 173
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let i = 0; i < height * 0.95; i++) {
    const y = rand() * height,
      slit = rand(),
      slope = metal ? 0 : rand() * height * 0.027
    const start = -width * 0.3 + rand() * width * 0.42,
      end = start + width * (0.25 + rand() * 1.18)
    const bend = metal ? 0 : Math.sin((y / height) * 10.2) * height * 0.017
    ctx.beginPath()
    ctx.moveTo(start, y)
    ctx.bezierCurveTo(
      width * 0.25,
      y + slope + bend,
      width * 0.42,
      y - slope + bend,
      end,
      y + bend,
    )
    ctx.lineWidth = 0.27 + rand() * (metal ? 0.6 : 1.05)
    ctx.strokeStyle =
      slit > 0.5
        ? 'rgba(77,39,20,' + (0.014 + rand() * 0.04) + ')'
        : 'rgba(255,246,218,' + (0.02 + rand() * 0.07) + ')'
    ctx.stroke()
  }
}
/** Top view shared by the PBR board map, the page turn and the no-WebGL view. */
export function paintBoard(skin: BoardSettings['skin'], coordinates: boolean) {
  const unit = 112,
    canvas = makeCanvas(Math.round(W * unit), Math.round(H * unit)),
    ctx = canvas.getContext('2d')!
  const { width, height } = canvas,
    metal = skin === 'metal'
  const base = ctx.createLinearGradient(0, 0, width, height)
  base.addColorStop(0, metal ? '#d1d7d2' : '#f1cea1')
  base.addColorStop(0.55, metal ? '#aebcb7' : '#e6bb85')
  base.addColorStop(1, metal ? '#c3ccc3' : '#e1ad79')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, width, height)
  grain(ctx, width, height, metal)
  ctx.translate(width / 2, height / 2)
  ctx.scale(unit, unit)
  const ink = metal ? '#435650' : '#69452f'
  ctx.strokeStyle = ink
  ctx.lineWidth = 0.018
  ctx.strokeRect(-4.09, -4.59, 8.18, 9.18)
  ctx.beginPath()
  const line = (x: number, z: number, X: number, Z: number) => {
    ctx.moveTo(x, z)
    ctx.lineTo(X, Z)
  }
  for (let y = 0; y < 10; y++) line(-4, y - 4.5, 4, y - 4.5)
  for (let x = -4; x <= 4; x++) {
    if (Math.abs(x) === 4) line(x, -4.5, x, 4.5)
    else {
      line(x, -4.5, x, -0.5)
      line(x, 0.5, x, 4.5)
    }
  }
  for (const y of [-4.5, 2.5]) {
    line(-1, y, 1, y + 2)
    line(1, y, -1, y + 2)
  }
  for (const y of [-2.5, -1.5, 1.5, 2.5])
    for (const x of Math.abs(y) === 2.5 ? [-3, 3] : [-4, -2, 0, 2, 4])
      for (const sx of [-1, 1])
        for (const sy of [-1, 1]) {
          if (Math.abs(x + sx * 0.2) > 4) continue
          ctx.moveTo(x + sx * 0.2, y + sy * 0.075)
          ctx.lineTo(x + sx * 0.075, y + sy * 0.075)
          ctx.lineTo(x + sx * 0.075, y + sy * 0.2)
        }
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = metal ? '#596b65' : '#855d3c'
  ctx.font = '0.40px KaiTi, STKaiti, SimSun, serif'
  ctx.fillText('楚　河', -2, 0.01)
  ctx.fillText('漢　界', 2, 0.01)
  if (coordinates) {
    ctx.font = '0.24px Georgia, SimSun, serif'
    ctx.fillStyle = ink
    for (let x = 0; x < 9; x++) {
      ctx.fillText(String(x + 1), x - 4, -5.18)
      ctx.fillText('九八七六五四三二一'[x], x - 4, 5.16)
    }
  }
  return canvas
}
export function paintFace(code: string, skin: BoardSettings['skin']) {
  const canvas = makeCanvas(256, 256),
    ctx = canvas.getContext('2d')!,
    metal = skin === 'metal',
    red = code === code.toUpperCase()
  const fill = ctx.createRadialGradient(90, 60, 12, 128, 125, 145)
  fill.addColorStop(0, metal ? '#f2eee1' : '#fff2d7')
  fill.addColorStop(0.72, metal ? '#cfcec3' : '#f1d5a8')
  fill.addColorStop(1, metal ? '#9da69f' : '#cc9c68')
  ctx.fillStyle = fill
  ctx.fillRect(0, 0, 256, 256)
  grain(ctx, 256, 256, metal)
  const ink = red ? '#9f3025' : '#262d28'
  for (const [r, lw] of [
    [119, 3.8],
    [110, 1.5],
  ]) {
    ctx.strokeStyle = ink
    ctx.lineWidth = lw
    ctx.beginPath()
    ctx.arc(128, 128, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = 'bold 166px "KaiTi", "Kaiti SC", "STKaiti", "SimSun", serif'
  ctx.fillStyle = metal ? '#f7ece0' : '#fff2d0'
  ctx.fillText(symbols[code], 129, 134)
  ctx.fillStyle = ink
  ctx.fillText(symbols[code], 128, 132)
  return canvas
}
export function markSquare(s: BoardState) {
  if (s.marker === 'check' || s.marker === 'mate') {
    const redToMove = !['b', 'black'].includes(s.fen.trim().split(/\s+/)[1])
    return [...position(s.fen)].find(
      ([, code]) => code === (redToMove ? 'K' : 'k'),
    )?.[0]
  }
  return s.last?.slice(2, 4)
}
export function lastSquares(last?: string) {
  return last?.match(/[a-i][0-9]/g) ?? []
}
