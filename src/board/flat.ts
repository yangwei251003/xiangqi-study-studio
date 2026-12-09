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
import { bindInput, makeBadge } from './input'

import { createSound } from './sound'
import { flightClock, pose, type MoveBeat } from './motion'
import { impactWaves, paintRecommendation } from './feedback'

export function flatBoard(
  host: HTMLElement,
  onSquare: (s: string) => void,
): BoardView {
  const systemGentle = matchMedia('(prefers-reduced-motion: reduce)')
  let state: BoardState = { fen: initialFen },
    settings = { ...defaults },
    ratio = 1,
    offX = 0,
    offY = 0
  let art = paintBoard(settings.skin, settings.coordinates)
  const faces = new Map<string, HTMLCanvasElement>(),
    sound = createSound(() => settings.sound),
    canvas = document.createElement('canvas')
  host.appendChild(canvas)
  canvas.dataset.renderer = '2d'
  canvas.style.cssText =
    'display:block;width:100%;height:100%;touch-action:none'
  const ctx = canvas.getContext('2d')!,
    badge = makeBadge(host)
  let flight: MoveBeat | undefined,
    frameTime = flightClock(),
    landed = false,
    frame = 0,
    pulse = -Infinity
  function land() {
    if (!flight || landed) return
    landed = true
    host.dataset.phase = 'impact'
    sound.play(state.marker, Boolean(flight.victim))
    badge.impact(state, settings.reduced || systemGentle.matches, flight.victim)
    pulse = performance.now()
    flight.onLand()
  }
  function render() {
    cancelAnimationFrame(frame)
    const time = performance.now()
    const t = flight ? frameTime(time, flight.duration) : 1
    const phase = flight && pose(flight, t, settings.reduced)
    if (flight && t >= flight.contact) land()
    const elapsed = time - pulse
    const wave =
      !settings.reduced &&
      !systemGentle.matches &&
      elapsed >= 0 &&
      elapsed < 900
        ? Math.sin((Math.PI * elapsed) / 900)
        : 0
    const width = host.clientWidth || 320,
      height = host.clientHeight || 350,
      dpr = Math.min(devicePixelRatio || 1, 2)
    if (canvas.width !== Math.floor(width * dpr))
      canvas.width = Math.floor(width * dpr)
    if (canvas.height !== Math.floor(height * dpr))
      canvas.height = Math.floor(height * dpr)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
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
    function drawStone(
      code: string,
      x: number,
      z: number,
      scale = 1,
      alpha = 1,
      tilt = 0,
      squash = 0,
    ) {
      if (!faces.has(code)) faces.set(code, paintFace(code, settings.skin))
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.translate(x, z)
      ctx.rotate(tilt)
      ctx.scale(scale * (1 + squash), scale * (1 - squash))
      x = z = 0
      ctx.beginPath()
      ctx.arc(x, z, 0.43, 0, 7)
      ctx.clip()
      ctx.drawImage(faces.get(code)!, x - 0.43, z - 0.43, 0.86, 0.86)
      ctx.restore()
    }
    const pieces = position(state.fen)
    const general = markSquare(state)
    for (const [sq, code] of pieces) {
      if (flight?.to === sq) continue
      const [x, z] = coords(sq)
      const shake =
        wave && sq === general && state.marker === 'check'
          ? Math.sin(elapsed * 0.038) * wave * 0.052
          : 0
      drawStone(code, x + shake, z)
    }
    if (flight && phase) {
      const [x, z] = coords(flight.from),
        [u, v] = coords(flight.to)
      const dx = u - x,
        dz = v - z,
        distance = Math.hypot(dx, dz) || 1
      if (flight.victim && phase.fade < 1)
        drawStone(
          flight.victim,
          u + ((dx * 0.78 - dz * 0.3) / distance) * phase.kick,
          v +
            ((dz * 0.78 + dx * 0.3) / distance) * phase.kick -
            0.13 * Math.sin(Math.PI * phase.kick),
          1 - phase.fade * 0.4,
          1 - phase.fade,
          phase.kick * 0.32,
        )
      const cx = x + dx * phase.travel,
        cz = z + dz * phase.travel
      ctx.save()
      ctx.fillStyle = '#271b14'
      ctx.globalAlpha = 0.37 - phase.lift * 0.095
      ctx.beginPath()
      ctx.ellipse(
        cx + 0.04 + phase.lift * 0.12,
        cz + 0.06 + phase.lift * 0.16,
        0.42 + phase.lift * 0.04,
        0.32 + phase.lift * 0.05,
        0,
        0,
        Math.PI * 2,
      )
      ctx.fill()
      ctx.restore()
      drawStone(
        flight.piece,
        cx,
        cz - phase.lift * 0.7,
        phase.scale,
        1,
        (phase.tilt * dx) / distance,
        phase.squash,
      )
      if (landed) {
        ctx.save()
        const waves = impactWaves(phase.after, Boolean(flight.victim))
        ctx.globalAlpha = waves.opacity
        ring(flight.to, '#ffe19a', waves.radius)
        if (flight.victim && !settings.reduced && !systemGentle.matches) {
          ctx.globalAlpha = waves.secondOpacity
          ring(flight.to, '#c4572f', waves.secondRadius)
          ctx.globalAlpha = waves.sparkOpacity
          ctx.strokeStyle = '#fff0bf'
          ctx.lineWidth = 0.05
          ctx.lineCap = 'round'
          ctx.beginPath()
          for (let i = 0; i < 8; i++) {
            const angle = (i * Math.PI) / 4 + 0.16,
              ax = Math.cos(angle),
              az = Math.sin(angle)
            ctx.moveTo(u + ax * waves.sparkRadius, v + az * waves.sparkRadius)
            ctx.lineTo(
              u + ax * (waves.sparkRadius + waves.sparkLength),
              v + az * (waves.sparkRadius + waves.sparkLength),
            )
          }
          ctx.stroke()
        }
        ctx.restore()
      }
    }
    if (settings.paths)
      for (const s of lastSquares(state.last)) ring(s, '#436d54', 0.46)
    if (settings.guides)
      for (const value of state.annotated ?? [])
        if (value.slice(2) !== state.recommended?.slice(2))
          ring(value.slice(2), '#649399', 0.45)
    if (state.selected) ring(state.selected, '#327a69', 0.47)
    for (const s of state.targets ?? []) ring(s, '#3c8068', 0.11, true)
    const s = markSquare(state)
    if (state.marker === 'mate' && (!flight || landed)) {
      ctx.fillStyle = 'rgba(242,187,76,' + (0.08 + 0.13 * wave) + ')'
      ctx.fillRect(-W / 2, -H / 2, W, H)
    }
    if (s && settings.guides && (!flight || landed)) {
      for (const line of state.checks ?? []) {
        const from = line.slice(0, 2),
          to = line.slice(2, 4),
          [x, z] = coords(from),
          [u, v] = coords(to)
        ctx.save()
        ctx.strokeStyle = state.marker === 'mate' ? '#bd882f' : '#b04739'
        ctx.setLineDash([0.13, 0.13])
        ctx.lineWidth = 0.034
        ctx.beginPath()
        ctx.moveTo(x, z)
        ctx.lineTo(u, v)
        ctx.stroke()
        ctx.restore()
        ring(from, state.marker === 'mate' ? '#bd882f' : '#b04739', 0.45)
      }
    }
    if (s && state.marker && (!flight || landed))
      ring(
        s,
        state.marker === 'mate'
          ? '#b08820'
          : state.marker === 'check'
            ? '#b7312c'
            : '#3476a2',
        0.49 + 0.13 * wave,
      )
    if (state.recommended) paintRecommendation(ctx, state.recommended)
    badge.set(
      flight && !landed ? undefined : state,
      landed && t < 1 ? flight?.victim : undefined,
    )
    if (flight && t === 1) {
      const finished = flight.onFinish
      flight = undefined
      host.dataset.phase = 'idle'
      finished?.()
    }
    if (
      flight ||
      (state.marker &&
        !settings.reduced &&
        !systemGentle.matches &&
        elapsed < 900)
    )
      frame = requestAnimationFrame(render)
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
    sound.wake,
  )
  const observer = new ResizeObserver(render)
  observer.observe(host)
  render()
  return {
    setPosition(s) {
      if (s.fen !== state.fen || s.transition !== 'move') {
        flight = s.fen !== state.fen ? s.beat : undefined
        frameTime = flightClock()
        pulse = -Infinity
        landed = false
        host.dataset.phase = flight ? 'travel' : 'idle'
      }
      state = s
      render()
    },
    configure(o) {
      if (o.skin !== settings.skin || o.coordinates !== settings.coordinates) {
        art = paintBoard(o.skin, o.coordinates)
        faces.clear()
      }
      settings = { ...o }
      sound.sync()
      render()
    },
    resetCamera: render,
    dispose() {
      cancelAnimationFrame(frame)
      remove()
      observer.disconnect()
      sound.dispose()
      badge.dispose()
      canvas.remove()
    },
  }
}
