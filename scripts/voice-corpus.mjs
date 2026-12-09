import fs from 'node:fs'
import { createServer } from 'vite'
const server = await createServer({
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true },
  appType: 'custom',
})
const { featured } = await server.ssrLoadModule('/src/featured.ts')
const { Game, START_FEN, notation } =
  await server.ssrLoadModule('/src/chess.ts')
const { phrases, voiceText } = await server.ssrLoadModule('/src/narration.ts')
const clips = new Map()
function add(text) {
  for (const p of phrases(text)) if (voiceText(p)) clips.set(p, voiceText(p))
}
const fixed = [
  '红方',
  '黑方',
  '将军',
  '绝杀',
  '红方胜',
  '黑方胜',
  '本线可试',
  '引擎建议',
  '接下来可以试走',
  '其他应法还有',
  '这步棋给这枚子打开了新的活动路线',
  '这步棋新攻击到对方的',
  '这步棋让受攻的',
  '留意对手能否反先或兑子',
  '脱离了攻击线',
  '将死。守方已无合法解将。',
  '困毙。轮到行棋的一方无着可走。',
  '出现重复局面，可回到分岔另行研究。',
  '先独立判断，点指导后可听候选着。',
  '这着偏离所选谱序。可以点「指导」回忆本谱，或切到实战应变比较。',
  '本题记录的达标续着没有这一着。可在自由推演中验证你的方案。',
  '这着形成将军，先核对对方的解将手段。',
  '先化解将军，取得重新安排攻防的机会。',
  '下一拍仍须核对对手的强制手段。',
  '检查对方能否争先，再决定是否继续调子。',
  '比较这着之后对手的主动应法，再判断是否值得交换或继续争先。',
  '可沿棋谱比较后续变化。',
  '自由选择红方着法，电脑将计算当前局面的应手。',
  '个人导入棋谱，可逐着研读或运行引擎复盘。',
  '先看对手下一步能否将军、捉子，再比较双方的出子速度。',
  '和棋',
  '红胜',
  '黑胜',
  '本局已终止：和棋',
  '本局已终止：红胜',
  '本局已终止：黑胜',
]
for (const t of fixed) add(t)
for (const p of '车马炮相象仕士兵卒将帅') {
  for (const t of [
    p,
    '吃' + p,
    '此着调整' + p + '的位置',
    '这着吃去对方的' + p + '，需要连同下一着能否回吃一起衡量',
    '同时吃去对方的' + p,
  ])
    add(t)
  for (const n of '一二三四五六七八九') add(p + n)
  for (const n of '前中后一二三四五') add(n + p)
}
for (const p of ['相象', '将帅', '兵卒']) {
  add('这着吃去对方的' + p + '，需要连同下一着能否回吃一起衡量')
  add('同时吃去对方的' + p)
}
for (const a of '进退平') for (const n of '一二三四五六七八九') add(a + n)
const typed = Array.from(fs.readdirSync('public/data'))
  .filter((f) => f.endsWith('.json'))
  .flatMap((f) => JSON.parse(fs.readFileSync('public/data/' + f)))
for (const s of [featured, ...typed]) {
  add(s.summary)
  for (const l of s.lines) {
    if (l.intro) add(l.intro)
    for (const t of l.notes || []) if (t) add(t)
    const g = new Game(s.fen || START_FEN)
    for (const move of l.moves) {
      add(notation(g.fen, move))
      g.moveUcci(move)
    }
  }
}
await server.close()
fs.writeFileSync(
  process.argv[2],
  JSON.stringify(Object.fromEntries(clips), null, 0),
)
console.log(
  clips.size +
    ' spoken phrases, ' +
    [...clips.values()].join('').length +
    ' characters',
)
