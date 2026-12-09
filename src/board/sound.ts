import type { BoardState } from '../types'

// A short noise attack and damped resonances give the pieces a wooden contact.
export function createSound(allowed: () => boolean) {
  let audio: AudioContext | undefined
  let noise: AudioBuffer | undefined
  let output: GainNode | undefined
  const events = new AbortController()
  function wake() {
    if (!allowed()) return
    try {
      audio ??= new AudioContext()
      if (audio.state !== 'running') void audio.resume().catch(() => {})
    } catch {
      /* Text and movement remain available on silent devices. */
    }
  }
  for (const event of ['pointerdown', 'keydown', 'click'])
    document.addEventListener(event, wake, {
      capture: true,
      signal: events.signal,
    })
  function bus() {
    if (!output) {
      output = audio!.createGain()
      output.connect(audio!.destination)
    }
    return output
  }
  function sync() {
    if (output && audio)
      output.gain.setTargetAtTime(allowed() ? 1 : 0, audio.currentTime, 0.012)
  }
  function tone(
    hz: number,
    end: number,
    level: number,
    delay: number,
    length: number,
  ) {
    const ctx = audio!,
      at = ctx.currentTime + delay
    const osc = ctx.createOscillator(),
      env = ctx.createGain()
    osc.frequency.setValueAtTime(hz, at)
    osc.frequency.exponentialRampToValueAtTime(end, at + length)
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(level, at + 0.003)
    env.gain.exponentialRampToValueAtTime(0.0001, at + length)
    osc.connect(env).connect(bus())
    osc.start(at)
    osc.stop(at + length)
    osc.onended = () => {
      osc.disconnect()
      env.disconnect()
    }
  }
  function knock(heavy: boolean, offset: number) {
    const ctx = audio!,
      t = ctx.currentTime + offset
    if (!noise) {
      noise = ctx.createBuffer(
        1,
        Math.ceil(ctx.sampleRate * 0.055),
        ctx.sampleRate,
      )
      const data = noise.getChannelData(0)
      for (let i = 0; i < data.length; i++)
        data[i] = (Math.random() * 2 - 1) * Math.exp((-7 * i) / data.length)
    }
    const src = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      gain = ctx.createGain()
    src.buffer = noise
    filter.type = 'bandpass'
    filter.frequency.value = heavy ? 1350 : 2100
    gain.gain.value = heavy ? 0.33 : 0.22
    src.connect(filter).connect(gain).connect(bus())
    src.start(t)
    src.onended = () => {
      src.disconnect()
      filter.disconnect()
      gain.disconnect()
    }
    tone(
      heavy ? 320 : 490,
      heavy ? 175 : 265,
      heavy ? 0.22 : 0.14,
      offset,
      0.12,
    )
    tone(heavy ? 790 : 1040, heavy ? 590 : 780, 0.08, offset, 0.055)
  }
  return {
    wake,
    sync,
    play(mark: BoardState['marker'], capture: boolean) {
      if (!allowed() || audio?.state !== 'running') return
      knock(capture, 0)
      if (capture) knock(false, 0.069)
      if (mark === 'check') {
        tone(590, 576, 0.1, 0.09, 0.23)
        tone(833, 813, 0.105, 0.18, 0.39)
      } else if (mark === 'mate') {
        for (const [i, hz] of [196, 293.66, 392, 493.88].entries()) {
          tone(hz, hz * 0.993, 0.115 - i * 0.014, 0.095 + i * 0.084, 0.76)
          tone(hz * 2.52, hz * 2.49, 0.032, 0.095 + i * 0.084, 0.26)
        }
      }
    },
    dispose() {
      events.abort()
      if (audio) void audio.close().catch(() => {})
    },
  }
}
