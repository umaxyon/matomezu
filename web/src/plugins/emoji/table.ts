// 絵文字の表: プラグインが配る data.json（scripts/emoji.ts が emojibase-data から作る）の行の形と、行から作る表・探す・入力サジェストの当たり・肌色・最近使った物の並び
import { z } from "zod"

// 表の 1 行: [文字, 種類の番号, GitHub の名前, 日本語の名前, 日本語の検索語, 英語の名前, 英語の検索語, 肌色の違いの文字]
export const EmojiRow = z.tuple([
  z.string().min(1),
  z.number().int(),
  z.array(z.string()),
  z.string(),
  z.array(z.string()),
  z.string(),
  z.array(z.string()),
  z.array(z.string()),
])
export type EmojiRow = z.infer<typeof EmojiRow>

const EmojiRows = z.array(EmojiRow)

// 絵文字 1 つ
export interface Emoji {
  char: string
  group: number // 種類の番号（emojibase の group。部品の 2 は表に無い）
  names: readonly string[] // GitHub の流儀の名前（無い物もある）
  ja: string
  jaTags: readonly string[]
  en: string
  enTags: readonly string[]
  skins: readonly string[] // 肌色の違い（無ければ空）
}

export interface EmojiTable {
  emojis: readonly Emoji[] // 表の順（種類ごとに並ぶ）
  byChar: ReadonlyMap<string, Emoji> // 字（肌色の違いの字も）から絵文字
}

// data.json の中身から表を作る（形に合わなければ投げる）
export function parseEmojiTable(json: unknown): EmojiTable {
  const emojis = EmojiRows.parse(json).map(
    ([char, group, names, ja, jaTags, en, enTags, skins]): Emoji => ({
      char,
      group,
      names,
      ja,
      jaTags,
      en,
      enTags,
      skins,
    }),
  )
  return { emojis, byChar: new Map(emojis.flatMap(e => [e.char, ...e.skins].map(c => [c, e] as const))) }
}

// 入力サジェストを出す前の字: : と英字 2 字以上で終わり、: の前が英数字・:・/ でない（10:30pm・http://・C:Users には出さない。日本語の直後には出す）
const COLON_QUERY = /(?:^|[^A-Za-z0-9_:/])(:[A-Za-z0-9_+-]{2,})$/

// 書いている所の前の字 before の終わりの、: で始まる書きかけの名前（: を含む）。無ければ null
export function colonQuery(before: string): string | null {
  return COLON_QUERY.exec(before)?.[1] ?? null
}

const lower = (s: string) => s.toLowerCase()

// 書きかけの名前 query（: を含む）に当たる絵文字を、GitHub の名前の頭が合う物 → GitHub の名前の途中 → 英語の名前と検索語の順に、max まで
export function suggestEmoji(table: EmojiTable, query: string, max: number): Emoji[] {
  const q = lower(query.replace(/^:/, ""))
  const ranks: Emoji[][] = [[], [], []]
  for (const e of table.emojis) {
    const names = e.names.map(lower)
    if (names.some(n => n.startsWith(q))) ranks[0]?.push(e)
    else if (names.some(n => n.includes(q))) ranks[1]?.push(e)
    else if ([e.en, ...e.enTags].some(w => lower(w).includes(q))) ranks[2]?.push(e)
  }
  return ranks.flat().slice(0, max)
}

// 探す入力Formの字 text に当たる絵文字（日本語・英語の名前と検索語・GitHub の名前のどれかに、空白で分けた語が全部入る物）。空なら全部
export function searchEmoji(table: EmojiTable, text: string): readonly Emoji[] {
  const words = lower(text)
    .split(/\s+/)
    .filter(w => w !== "")
  if (words.length === 0) return table.emojis
  return table.emojis.filter(e => {
    const hay = [e.ja, ...e.jaTags, e.en, ...e.enTags, ...e.names].map(lower)
    return words.every(w => hay.some(h => h.includes(w)))
  })
}

// 肌色: 0 は指定なし、1〜5 は明るい物から暗い物（U+1F3FB〜U+1F3FF）
const TONE_MARKS = ["\u{1F3FB}", "\u{1F3FC}", "\u{1F3FD}", "\u{1F3FE}", "\u{1F3FF}"] as const

// 絵文字 e を肌色 tone で書いた字。肌色の違いの中から、肌色の印が全部その色の物を選ぶ（2 人の組は 2 人とも同じ色）。無ければ元の字
export function withSkinTone(e: Emoji, tone: number): string {
  const mark = TONE_MARKS[tone - 1]
  if (mark === undefined) return e.char
  const others = TONE_MARKS.filter(m => m !== mark)
  return e.skins.find(s => s.includes(mark) && others.every(m => !s.includes(m))) ?? e.char
}

// 最近使った物の並び recent の頭に char を置いた並び（同じ字は前から外し、max で切る）
export function recentWith(recent: readonly string[], char: string, max: number): string[] {
  return [char, ...recent.filter(c => c !== char)].slice(0, max)
}

// 絵文字 e の、言語 lang で出す名前（日本語なら ja、ほかは en）
export const nameIn = (e: Emoji, lang: string): string => (lang === "ja" ? e.ja : e.en)
