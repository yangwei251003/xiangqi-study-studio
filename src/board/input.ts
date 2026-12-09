import type { BoardSettings, BoardState } from '../types'
import { beatTitle } from './motion'
import { symbols } from './art'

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
export function makeBadge(host: HTMLElement) {
  const badge = document.createElement('span')
  badge.className = 'board-callout'
  badge.hidden = true
  const frame = host.closest('.boardframe') ?? host
  frame.appendChild(badge)
  return {
    set(state?: BoardState, victim?: string) {
      const label =
        (state && beatTitle(state)) || (victim ? '吃' + symbols[victim] : '')
      if (badge.textContent !== label) badge.textContent = label
      badge.hidden = !label
      badge.dataset.kind = state?.marker || (victim ? 'capture' : '')
    },
    impact(state: BoardState, reduced: boolean, victim?: string) {
      this.set(state, victim)
      if (!reduced && (state.marker || victim) && badge.animate)
        badge.animate(
          [
            { opacity: 0, transform: 'translate(-50%, 4px) scale(.91)' },
            {
              opacity: 1,
              transform: 'translate(-50%, 0) scale(1.04)',
              offset: 0.52,
            },
            { opacity: 1, transform: 'translate(-50%, 0) scale(1)' },
          ],
          { duration: state.marker === 'mate' ? 510 : 310, easing: 'ease-out' },
        )
    },
    dispose: () => badge.remove(),
  }
}
