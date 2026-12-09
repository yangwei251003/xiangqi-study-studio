import fs from 'node:fs'
import { createServer } from 'vite'

const path = process.argv[2] || 'public/voice/xiaoxiao/index.json'
const dictionary = JSON.parse(fs.readFileSync(path))
const missing = new Map()
function check(text, where) {
  for (const key of phrases(text)) {
    const bits = fragments(key)
    if (!dictionary[key] && !(bits.length && bits.every((t) => dictionary[t])))
      missing.set(key, where)
  }
}
const server = await createServer({
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true },
  appType: 'custom',
})
const { phrases, fragments } = await server.ssrLoadModule('/src/narration.ts')
try {
  const { featured } = await server.ssrLoadModule('/src/featured.ts')
  const { Game, START_FEN, positionExplanation } =
    await server.ssrLoadModule('/src/chess.ts')
  const studies = [
    featured,
    ...fs
      .readdirSync('public/data')
      .filter((x) => x.endsWith('.json'))
      .flatMap((x) => JSON.parse(fs.readFileSync('public/data/' + x))),
  ]
  let plies = 0
  for (const study of studies) {
    check(study.summary, study.id)
    for (const line of study.lines) {
      if (line.intro) check(line.intro, study.id)
      for (const note of line.notes || []) check(note, study.id)
      const g = new Game(study.fen || START_FEN)
      for (const m of line.moves) {
        check(positionExplanation(g.fen, m), study.id)
        g.moveUcci(m)
        plies++
      }
    }
  }
  if (missing.size)
    throw Error(
      'Missing recordings: ' + JSON.stringify([...missing].slice(0, 30)),
    )
  if (!process.argv[2]) {
    const banks = new Set()
    for (const [key, [name, start, duration]] of Object.entries(dictionary)) {
      if (!/^[0-9a-f]{14}$/.test(name) || start < 0 || !(duration > 0))
        throw Error('Invalid voice clip ' + key)
      banks.add(name)
    }
    for (const name of banks)
      if (!fs.statSync('public/voice/xiaoxiao/' + name + '.mp3').size)
        throw Error('Empty voice bank ' + name)
  }
  console.log(
    'Microsoft Xiaoxiao coverage:',
    Object.keys(dictionary).length,
    'phrases;',
    plies,
    'verified position explanations.',
  )
} finally {
  await server.close()
}
