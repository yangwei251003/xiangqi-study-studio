import { duckMusic } from './music'
import { toast } from './ui'
import { phrases, fragments, voiceText } from './narration'

// Recordings and unusual live utterances both use Microsoft's Xiaoxiao voice.
type Clip = [file: string, offset: number, duration: number]
type Library = Record<string, Clip>
const root = new URL(
  import.meta.env.BASE_URL + 'voice/xiaoxiao/',
  document.baseURI,
)
let library: Promise<Library> | undefined
let ctx: AudioContext | undefined
let epoch = 0,
  pending = 0,
  reportAfter = 0
let tail = Promise.resolve(),
  interrupt: (() => void) | undefined
const decoded = new Map<string, Promise<AudioBuffer>>()
const synth = () => window.speechSynthesis
function deviceVoice() {
  return synth()
    ?.getVoices()
    .find((v) => /Microsoft|微软/i.test(v.name) && /xiaoxiao|晓晓/i.test(v.name) && /^zh/i.test(v.lang))
}
function index() {
  return (library ??= fetch(new URL('index.json', root))
    .then(async (r) => {
      if (!r.ok) throw Error('voice index')
      return (await r.json()) as Library
    })
    .catch((e) => {
      library = undefined
      throw e
    }))
}
function loadAudio(file: string) {
  const cached = decoded.get(file)
  if (cached) {
    decoded.delete(file)
    decoded.set(file, cached)
    return cached
  }
  const result = fetch(new URL(file + '.mp3', root))
    .then(async (r) => {
      if (!r.ok || !ctx) throw Error('voice recording')
      return await ctx.decodeAudioData(await r.arrayBuffer())
    })
    .catch((e) => {
      if (decoded.get(file) === result) decoded.delete(file)
      throw e
    })
  decoded.set(file, result)
  if (decoded.size > 3) decoded.delete(decoded.keys().next().value!)
  return result
}
let primed = false
function notify() {
  document.dispatchEvent(new Event('coach-voice-change'))
}
export function warmVoice() {
  try {
    ctx ??= new AudioContext()
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
    if (!primed) {
      primed = true
      void index()
        .then((d) => loadAudio(d['红方'][0]))
        .catch(() => {
          primed = false
        })
      synth()?.getVoices()
    }
  } catch {
    /* A device voice can still be available. */
  }
}
export function stopVoice() {
  epoch++
  const wasSpeaking = pending > 0
  pending = 0
  if (wasSpeaking) notify()
  interrupt?.()
  tail = Promise.resolve()
  duckMusic(false)
}
export function voiceBusy() {
  return pending > 0
}

function native(text: string, voice: SpeechSynthesisVoice): Promise<boolean> {
  return new Promise((resolve) => {
    const utter = new SpeechSynthesisUtterance(text)
    utter.voice = voice
    utter.lang = voice.lang
    utter.rate = 1.09
    let done = false
    let timer = window.setTimeout(() => finish(false, true), 1700)
    function finish(ok: boolean, cancel = false) {
      if (done) return
      done = true
      clearTimeout(timer)
      utter.onend = utter.onstart = utter.onerror = null
      if (cancel) synth()?.cancel()
      interrupt = undefined
      resolve(ok)
    }
    interrupt = () => finish(false, true)
    utter.onstart = () => {
      clearTimeout(timer)
      timer = window.setTimeout(
        () => finish(false, true),
        Math.max(12000, text.length * 620),
      )
    }
    utter.onend = () => finish(true)
    utter.onerror = () => finish(false)
    synth().speak(utter)
  })
}

async function recorded(clip: Clip, token: number) {
  const [file, offset, duration] = clip
  const buffer = await loadAudio(file)
  if (token !== epoch || !ctx || ctx.state !== 'running') return false
  const audio = ctx
  return new Promise<boolean>((resolve) => {
    const node = audio.createBufferSource()
    node.buffer = buffer
    node.connect(audio.destination)
    let done = false
    const timeout = window.setTimeout(
      () => finish(false),
      (duration + 2) * 1000,
    )
    function finish(ok: boolean) {
      if (done) return
      done = true
      clearTimeout(timeout)
      node.onended = null
      try {
        node.stop()
      } catch {}
      node.disconnect()
      interrupt = undefined
      resolve(ok)
    }
    interrupt = () => finish(false)
    node.onended = () => finish(true)
    node.start(0, offset, Math.min(duration, buffer.duration - offset))
  })
}

function selectClips(text: string, data: Library) {
  const list: Clip[] = []
  for (const part of phrases(text)) {
    if (data[part]) {
      list.push(data[part])
      continue
    }
    const smaller = fragments(part)
    if (!smaller.length || smaller.some((p) => !data[p])) return undefined
    list.push(...smaller.map((p) => data[p]))
  }
  return list
}
export function speak(text: string, queue = false, fallback?: string) {
  if (!text.trim()) return
  if (!queue) stopVoice()
  const token = epoch
  pending++
  if (pending === 1) notify()
  tail = tail.then(async () => {
    if (token !== epoch) return
    duckMusic(true)
    let ok = false
    try {
      let clips: Clip[] | undefined
      let data: Library | undefined
      try {
        data = await index()
        clips = selectClips(text, data)
      } catch {}
      if (token !== epoch) return
      const voice = deviceVoice()
      if ((!clips || ctx?.state !== 'running') && voice)
        ok = await native(voiceText(text), voice)
      if (!ok && data && token === epoch) {
        clips ??= selectClips(
          fallback || '先看对手下一步能否将军、捉子，再比较双方的出子速度。',
          data,
        )
        if (clips?.length) {
          ok = true
          for (let i = 0; i < clips.length && token === epoch; i++) {
            if (i + 1 < clips.length)
              void loadAudio(clips[i + 1][0]).catch(() => {})
            if (!(await recorded(clips[i], token))) {
              ok = false
              break
            }
          }
        }
      }
    } catch {
      const voice = deviceVoice()
      if (token === epoch && voice) {
        try {
          ok = await native(voiceText(text), voice)
        } catch {}
      }
    } finally {
      if (token === epoch) {
        if (!ok && Date.now() >= reportAfter) {
          reportAfter = Date.now() + 30000
          toast('晓晓配音暂未播放，点「朗读棋评」重试')
        }
        if (--pending === 0) {
          duckMusic(false)
          notify()
        }
      }
    }
  })
}
