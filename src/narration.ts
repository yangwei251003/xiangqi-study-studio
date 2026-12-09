// The same phrasing is used for the recording script and for playback.
const numbers = '零一二三四五六七八九'
const movePattern =
  /(?:[前中后][车马炮兵卒相象仕士将帅]|[车马炮兵卒相象仕士将帅][一二三四五六七八九1-9]|[一二三四五][兵卒])[进退平][一二三四五六七八九1-9]/g
export const keyText = (text: string) =>
  text
    .trim()
    .replace(/[（(][a-i]\d[）)]/gi, '')
    .replace(
      /([车马炮兵卒相象仕士将帅进退平])([1-9])/g,
      (_, p, n) => p + numbers[Number(n)],
    )
    .replace(/\s+/g, ' ')
    .trim()

export const voiceText = (text: string) =>
  text
    .replace(/[車车]/g, '居')
    .replace(/着法/g, '招法')
    .replace(/([这此一上几每首])着/g, '$1招')
    .replace(
      /([a-i])([0-9])/gi,
      (_, f, n) => f.toUpperCase() + ' ' + numbers[Number(n)] + ' ',
    )
    .replace(/[。！？!?；;]/g, '，')
    .replace(/[，、：:·\s]+$/, '')

export function phrases(text: string): string[] {
  const parts: string[] = []
  for (let sentence of text.split(/[。！？!?；;\n]+/)) {
    sentence = keyText(sentence)
      .replace(/^你的应法\s*·\s*/, '')
      .replace(/^误应复盘\s*·\s*/, '')
    if (!sentence) continue
    const cue = /^(红方|黑方)，([^，]+)((?:，.*)?)$/.exec(sentence)
    if (cue && cue[2].match(movePattern)?.[0] === cue[2]) {
      parts.push(cue[1], cue[2], ...cue[3].split('，').filter(Boolean))
      continue
    }
    if (
      /^(本线续|可试演|本线可试|其他有据应法[：:]|其他候选着[：:])/.test(
        sentence,
      )
    ) {
      const moves = sentence.match(movePattern)
      if (moves?.length) {
        parts.push(
          sentence.startsWith('本线可试')
            ? '本线可试'
            : sentence.startsWith('其他')
              ? '其他应法还有'
              : '接下来可以试走',
          ...moves,
        )
        continue
      }
    }
    if (/^.+\s*·\s*深度\s*\d+$/.test(sentence)) {
      parts.push('引擎建议')
      continue
    }
    if (
      sentence.startsWith('这枚子的可达点从') &&
      sentence.includes('处增至')
    ) {
      parts.push('这步棋给这枚子打开了新的活动路线')
      continue
    }
    if (
      sentence.startsWith('落子后新形成对') ||
      sentence.startsWith('原本受攻的')
    ) {
      const targets = sentence.match(/[车马炮]/g) || []
      if (targets.length) {
        const threat = sentence.startsWith('落子后')
        parts.push(
          threat ? '这步棋新攻击到对方的' : '这步棋让受攻的',
          ...targets,
          threat ? '留意对手能否反先或兑子' : '脱离了攻击线',
        )
        continue
      }
    }
    parts.push(sentence)
  }
  return parts
}

export function fragments(key: string): string[] {
  const match = key.match(movePattern)
  if (match?.[0] === key) return [key.slice(0, -2), key.slice(-2)]
  return []
}
