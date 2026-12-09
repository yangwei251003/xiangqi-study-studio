import type { BoardSettings, BoardState } from '../types'
import { lastSquares } from './art'

export function bindInput(
  canvas: HTMLCanvasElement,
  pick: (event: PointerEvent) => string | undefined,
  onSquare: (s: string) => void,
  getState: () => BoardState,
  getSettings: () => BoardSettings,
  resumeAudio: () => void,
) {
  const events = new AbortController(),
    pointers = new Set<number>()
  let start: { x: number; y: number; square?: string; id: number } | undefined,
    multiple = false,
    focus = 'e0'
  canvas.tabIndex = 0
  canvas.setAttribute('role', 'application')
  canvas.setAttribute(
    'aria-label',
    '中国象棋棋盘。方向键移动交叉点，空格或回车选点。',
  )
  const status = document.createElement('span')
  status.setAttribute('aria-live', 'polite')
  status.style.cssText =
    'position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden'
  canvas.after(status)
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return
      pointers.add(e.pointerId)
      resumeAudio()
      if (pointers.size > 1) {
        multiple = true
        return
      }
      start = { x: e.clientX, y: e.clientY, square: pick(e), id: e.pointerId }
      multiple = false
      canvas.setPointerCapture?.(e.pointerId)
    },
    { signal: events.signal },
  )
  canvas.addEventListener(
    'pointerup',
    (e) => {
      pointers.delete(e.pointerId)
      if (start?.id === e.pointerId && !multiple) {
        const end = pick(e),
          drag = Math.hypot(e.clientX - start.x, e.clientY - start.y) > 7
        if (end && !drag) {
          focus = end
          onSquare(end)
        }
        if (
          end &&
          drag &&
          !getSettings().rotate &&
          start.square &&
          end !== start.square
        ) {
          if (getState().selected !== start.square) onSquare(start.square)
          onSquare(end)
        }
      }
      if (!pointers.size) {
        start = undefined
        multiple = false
      }
    },
    { signal: events.signal },
  )
  canvas.addEventListener(
    'pointercancel',
    (e) => {
      pointers.delete(e.pointerId)
      start = undefined
    },
    { signal: events.signal },
  )
  canvas.addEventListener(
    'keydown',
    (e) => {
      let x = focus.charCodeAt(0) - 97,
        rank = Number(focus[1])
      if (e.key === 'ArrowUp') rank++
      else if (e.key === 'ArrowDown') rank--
      else if (e.key === 'ArrowLeft') x--
      else if (e.key === 'ArrowRight') x++
      else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        resumeAudio()
        onSquare(focus)
        return
      } else return
      e.preventDefault()
      focus =
        String.fromCharCode(97 + Math.max(0, Math.min(x, 8))) +
        Math.max(0, Math.min(rank, 9))
      status.textContent = focus
    },
    { signal: events.signal },
  )
  return () => {
    events.abort()
    status.remove()
  }
}
export function createSound() {
  let audio: AudioContext | undefined
  return {
    wake(allow: boolean) {
      if (!allow) return
      try {
        audio ??= new AudioContext()
        if (audio.state === 'suspended') void audio.resume().catch(() => {})
      } catch {}
    },
    play(s: BoardState, allow: boolean, capture: boolean) {
      if (
        !allow ||
        !audio ||
        audio.state !== 'running' ||
        !lastSquares(s.last).length
      )
        return
      const tones =
        s.marker === 'mate'
          ? [460, 580, 710]
          : s.marker === 'check'
            ? [460, 585]
            : s.marker === 'key'
              ? [435, 615]
              : [capture ? 238 : 335]
      tones.forEach((hz, i) => {
        const ctx = audio!,
          now = ctx.currentTime + i * 0.083,
          osc = ctx.createOscillator(),
          gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(hz, now)
        osc.frequency.exponentialRampToValueAtTime(hz * 0.64, now + 0.1)
        gain.gain.setValueAtTime(0.0001, now)
        gain.gain.exponentialRampToValueAtTime(0.095, now + 0.006)
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(now)
        osc.stop(now + 0.17)
        osc.onended = () => {
          osc.disconnect()
          gain.disconnect()
        }
      })
    },
    dispose() {
      if (audio) void audio.close().catch(() => {})
    },
  }
}
export function makeBadge(host: HTMLElement) {
  const badge = document.createElement('span')
  badge.style.cssText =
    'position:absolute;left:50%;top:8%;transform:translateX(-50%);z-index:1;font:600 15px/1.6 "Microsoft YaHei",sans-serif;padding:1px 12px;border-radius:3px;box-shadow:0 2px 9px #0002;pointer-events:none'
  host.appendChild(badge)
  badge.hidden = true
  return {
    set(mark: BoardState['marker']) {
      badge.hidden = !mark
      badge.textContent =
        mark === 'mate'
          ? '绝杀'
          : mark === 'check'
            ? '将军'
            : mark === 'key'
              ? '妙手'
              : ''
      badge.style.background =
        mark === 'mate' ? '#e9c46c' : mark === 'check' ? '#993e30' : '#355f85'
      badge.style.color = mark === 'mate' ? '#3e311b' : '#fff'
    },
    dispose: () => badge.remove(),
  }
}
