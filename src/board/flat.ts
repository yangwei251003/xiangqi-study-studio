import type { BoardSettings, BoardState, BoardView } from '../types'
import {
  W,
  H,
  coords,
  squareAt,
  paintBoard,
  paintFace,
  position,
  initialFen,
  defaults,
  markSquare,
  lastSquares,
} from './art'
import { bindInput, createSound, makeBadge } from './input'

export function flatBoard(
  host: HTMLElement,
  onSquare: (s: string) => void,
): BoardView {
  let state: BoardState = { fen: initialFen },
    settings = { ...defaults },
    ratio = 1,
    offX = 0,
    offY = 0
  let art = paintBoard(settings.skin, settings.coordinates)
  const faces = new Map<string, HTMLCanvasElement>(),
    sound = createSound(),
    canvas = document.createElement('canvas')
  host.appendChild(canvas)
  canvas.dataset.renderer = '2d'
  canvas.style.cssText =
    'display:block;width:100%;height:100%;touch-action:none'
  const ctx = canvas.getContext('2d')!,
    badge = makeBadge(host)
  function render() {
    const width = host.clientWidth || 320,
      height = host.clientHeight || 350,
      dpr = Math.min(devicePixelRatio || 1, 2)
    canvas.width = width * dpr
    canvas.height = height * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ratio = Math.min(width / (W + 0.15), height / (H + 0.15))
    offX = (width - W * ratio) / 2
    offY = (height - H * ratio) / 2
    ctx.drawImage(art, offX, offY, W * ratio, H * ratio)
    ctx.translate(width / 2, height / 2)
    ctx.scale(ratio, ratio)
    function ring(s: string, color: string, r: number, fill = false) {
      const [x, z] = coords(s)
      ctx.beginPath()
      ctx.arc(x, z, r, 0, 7)
      ctx.strokeStyle = ctx.fillStyle = color
      ctx.lineWidth = 0.048
      fill ? ctx.fill() : ctx.stroke()
    }
    for (const [sq, code] of position(state.fen)) {
      if (!faces.has(code)) faces.set(code, paintFace(code, settings.skin))
      const [x, z] = coords(sq)
      ctx.save()
      ctx.beginPath()
      ctx.arc(x, z, 0.43, 0, 7)
      ctx.clip()
      ctx.drawImage(faces.get(code)!, x - 0.43, z - 0.43, 0.86, 0.86)
      ctx.restore()
    }
    if (settings.paths)
      for (const s of lastSquares(state.last)) ring(s, '#436d54', 0.46)
    if (settings.guides)
      for (const value of state.annotated ?? [])
        for (const s of lastSquares(value)) ring(s, '#5186a8', 0.45)
    if (state.selected) ring(state.selected, '#327a69', 0.47)
    for (const s of state.targets ?? []) ring(s, '#3c8068', 0.11, true)
    const s = markSquare(state)
    if (s && state.marker)
      ring(
        s,
        state.marker === 'mate'
          ? '#b08820'
          : state.marker === 'check'
            ? '#b7312c'
            : '#3476a2',
        0.49,
      )
    badge.set(state.marker)
  }
  const remove = bindInput(
    canvas,
    (e) => {
      const r = canvas.getBoundingClientRect()
      return squareAt(
        (e.clientX - r.left - offX) / ratio - W / 2,
        (e.clientY - r.top - offY) / ratio - H / 2,
      )
    },
    onSquare,
    () => state,
    () => settings,
    () => sound.wake(settings.sound),
  )
  const observer = new ResizeObserver(render)
  observer.observe(host)
  render()
  return {
    setPosition(s) {
      if (s.fen !== state.fen) sound.play(s, settings.sound, false)
      state = s
      render()
    },
    configure(o) {
      if (o.skin !== settings.skin || o.coordinates !== settings.coordinates) {
        art = paintBoard(o.skin, o.coordinates)
        faces.clear()
      }
      settings = { ...o }
      render()
    },
    resetCamera: render,
    dispose() {
      remove()
      observer.disconnect()
      sound.dispose()
      badge.dispose()
      canvas.remove()
    },
  }
}
