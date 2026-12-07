// クエスチョンの質問文の字: AI が改行を文字どおりの \n（バックスラッシュと n）で書くことがあるので、読む前に本当の改行にする。
// 直した字と原文の字の位置を写し合えば、描いた字を原文のフィールドの字のアンカーにできる
// 文 text の、文字どおりの \n を本当の改行にした物
export const questionMarkdown = (text: string): string => text.replace(/\\n/g, "\n")

// 文 source を questionMarkdown で直した字と、source の字の位置を写し合う関数
export function questionOffsets(source: string): {
  toSource: (at: number) => number
  toText: (at: number) => number
} {
  const toSource: number[] = [] // 直した字の位置 → source の位置
  const toText: number[] = [] // source の位置 → 直した字の位置（\n の 2 字の間は、その改行の後ろ）
  for (let at = 0; at < source.length; ) {
    toSource.push(at)
    toText[at] = toSource.length - 1
    const pair = source.startsWith("\\n", at)
    if (pair) toText[at + 1] = toSource.length
    at += pair ? 2 : 1
  }
  toSource.push(source.length)
  toText[source.length] = toSource.length - 1
  const clamp = (list: number[], at: number) => list[Math.max(0, Math.min(at, list.length - 1))] ?? 0
  return { toSource: at => clamp(toSource, at), toText: at => clamp(toText, at) }
}
