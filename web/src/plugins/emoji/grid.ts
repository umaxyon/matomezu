// 絵文字パネルの一覧: 節（最近使った物・種類ごと・探した結果）の並びと、矢印のキーでマスを動かす先。一覧は COLUMNS 列のマスで、節ごとに行を折る
import type { MessageKey } from "../../plugin-api"
import { kit } from "./kit"
import { type Emoji, type EmojiTable, searchEmoji, withSkinTone } from "./table"

const COLUMNS = 8
export const RECENT_MAX = 16

// マス 1 つ: 挿す字と、その絵文字（名前を出す。最近使った物で表に無い字は NO_EMOJI）
export const NO_EMOJI: unique symbol = Symbol("no emoji")
export interface Cell {
  char: string
  emoji: Emoji | typeof NO_EMOJI
}
export interface Section {
  id: string // 種類のタブが送る先（recent・g0〜g9・found）
  title: MessageKey
  cells: readonly Cell[]
}

// 種類の番号（emojibase の group）の見出し
const GROUP_TITLES: Readonly<Record<number, MessageKey>> = {
  0: kit.message("Smileys & emotion"),
  1: kit.message("People & body"),
  3: kit.message("Animals & nature"),
  4: kit.message("Food & drink"),
  5: kit.message("Travel & places"),
  6: kit.message("Activities"),
  7: kit.message("Objects"),
  8: kit.message("Symbols"),
  9: kit.message("Flags"),
}

// 種類のタブ: 絵と送る先の節
export const TABS: readonly { icon: string; section: string; title: MessageKey }[] = [
  { icon: "🕘", section: "recent", title: kit.message("Recently used") },
  { icon: "😀", section: "g0", title: kit.message("Smileys & emotion") },
  { icon: "🐶", section: "g3", title: kit.message("Animals & nature") },
  { icon: "🍎", section: "g4", title: kit.message("Food & drink") },
  { icon: "✈️", section: "g5", title: kit.message("Travel & places") },
  { icon: "⚽", section: "g6", title: kit.message("Activities") },
  { icon: "💡", section: "g7", title: kit.message("Objects") },
  { icon: "🔣", section: "g8", title: kit.message("Symbols") },
  { icon: "🏁", section: "g9", title: kit.message("Flags") },
]

const cellOf = (table: EmojiTable, char: string): Cell => ({ char, emoji: table.byChar.get(char) ?? NO_EMOJI })

// 一覧の節: 探す字 search が空なら、最近使った物（あれば）と種類ごと。空でなければ探した結果だけ（無ければ節は無い）。字は肌色 tone で書く
export function panelSections(table: EmojiTable, recent: readonly string[], search: string, tone: number): Section[] {
  const toned = (e: Emoji): Cell => ({ char: withSkinTone(e, tone), emoji: e })
  if (search.trim() !== "") {
    const found = searchEmoji(table, search)
    return found.length === 0 ? [] : [{ id: "found", title: kit.message("Search"), cells: found.map(toned) }]
  }
  const groups = new Map<number, Emoji[]>()
  for (const e of table.emojis) groups.set(e.group, [...(groups.get(e.group) ?? []), e])
  const recentCells = recent.slice(0, RECENT_MAX).map(c => cellOf(table, c))
  return [
    ...(recentCells.length > 0 ? [{ id: "recent", title: kit.message("Recently used"), cells: recentCells }] : []),
    ...[...groups].flatMap(([group, emojis]) => {
      const title = GROUP_TITLES[group]
      return title ? [{ id: `g${group}`, title, cells: emojis.map(toned) }] : []
    }),
  ]
}

// 一覧の中の位置（節の番号と、節の中のマスの番号）
export interface At {
  section: number
  index: number
}
// 一覧から上へ出た（探す入力Formへ戻る）
export const TO_SEARCH: unique symbol = Symbol("to search")

// 矢印のキー key で、位置 at から動く先。←→ は節をまたいで 1 つ、↑↓ は同じ列の上・下の行（節をまたぐときは、隣の節の端の行の同じ列か、その行の最後）。
// 一番上の行から ↑ は TO_SEARCH。動けなければ at のまま
export function movedAt(
  sections: readonly Section[],
  at: At,
  key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown",
): At | typeof TO_SEARCH {
  const len = (s: number) => sections[s]?.cells.length ?? 0
  const col = at.index % COLUMNS
  if (key === "ArrowRight") {
    if (at.index + 1 < len(at.section)) return { section: at.section, index: at.index + 1 }
    return at.section + 1 < sections.length ? { section: at.section + 1, index: 0 } : at
  }
  if (key === "ArrowLeft") {
    if (at.index > 0) return { section: at.section, index: at.index - 1 }
    return at.section > 0 ? { section: at.section - 1, index: len(at.section - 1) - 1 } : at
  }
  if (key === "ArrowDown") {
    const below = at.index + COLUMNS
    if (below < len(at.section)) return { section: at.section, index: below }
    // 同じ節の最後の行の手前で、下の行が短いなら、その行の最後
    const lastRow = Math.floor((len(at.section) - 1) / COLUMNS)
    if (Math.floor(at.index / COLUMNS) < lastRow) return { section: at.section, index: len(at.section) - 1 }
    if (at.section + 1 >= sections.length) return at
    return { section: at.section + 1, index: Math.min(col, len(at.section + 1) - 1) }
  }
  if (at.index >= COLUMNS) return { section: at.section, index: at.index - COLUMNS }
  if (at.section === 0) return TO_SEARCH
  const above = len(at.section - 1)
  const lastRowStart = Math.floor((above - 1) / COLUMNS) * COLUMNS
  return { section: at.section - 1, index: Math.min(lastRowStart + col, above - 1) }
}
