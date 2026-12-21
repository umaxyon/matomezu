// 印刷範囲の計算（見た目を持たない）: 右サイドパネルの印刷範囲のチェックで、並びのエントリが範囲に入っているか、チェックを替えた範囲

import type { LineupEntry } from "../../../core/schema/book"
import { type PrintRange, WHOLE_RANGE } from "../../../core/stage"

// 並び lineup から印刷範囲を選べるか（選べる物が 2 つ以上: 並びのエントリが 2 つ以上か、ただ 1 つのバインダにページが 2 枚以上）
export function hasRangeChoice(lineup: readonly LineupEntry[]): boolean {
  const only = lineup.length === 1 ? lineup[0] : undefined
  return only === undefined ? lineup.length > 1 : only.kind === "binder" && only.lineup.length > 1
}

// エントリが範囲に入っているか: on は全部、some はバインダの中の一部のページだけ、off は入っていない
export type RangeCheck = "on" | "some" | "off"

// 並び lineup の中のエントリ entry（並びのエントリか、バインダの中のページ）が、印刷範囲 range に入っているか
export function checkOf(lineup: readonly LineupEntry[], range: PrintRange, entry: string): RangeCheck {
  const chosen = chosenOf(lineup, range)
  for (const e of lineup) {
    const c = chosen.get(e.id)
    if (e.id === entry) return c === undefined ? "off" : c === ALL ? "on" : "some"
    if (e.kind === "binder" && e.lineup.some(p => p.id === entry)) return c === ALL || c?.has(entry) ? "on" : "off"
  }
  return "off"
}

// 並び lineup の中のエントリ entry のチェックを on にした（on が false なら外した）印刷範囲。並びのエントリが全部入れば WHOLE_RANGE。
// バインダはまるごと替え、バインダの中のページはそのページだけを替える（バインダのページが全部入れば、そのバインダの id にまとめる）
export function toggled(lineup: readonly LineupEntry[], range: PrintRange, entry: string, on: boolean): PrintRange {
  const chosen = chosenOf(lineup, range)
  for (const e of lineup) {
    if (e.id === entry) {
      if (on) chosen.set(e.id, ALL)
      else chosen.delete(e.id)
    } else if (e.kind === "binder" && e.lineup.some(p => p.id === entry)) {
      const now = chosen.get(e.id)
      const pages = new Set(now === ALL ? e.lineup.map(p => p.id) : (now ?? []))
      if (on) pages.add(entry)
      else pages.delete(entry)
      if (pages.size === 0) chosen.delete(e.id)
      else chosen.set(e.id, pages.size === e.lineup.length ? ALL : pages)
    }
  }
  if (lineup.every(e => chosen.get(e.id) === ALL)) return WHOLE_RANGE
  return lineup.flatMap(e => {
    const c = chosen.get(e.id)
    if (c === undefined) return []
    if (c === ALL || e.kind !== "binder") return [e.id]
    return e.lineup.flatMap(p => (c.has(p.id) ? [p.id] : []))
  })
}

// 並びのエントリの id → 範囲に入っている物（ALL はまるごと、バインダのページの id の集まりはその一部）。範囲に入っていないエントリは持たない
const ALL = "all"
function chosenOf(lineup: readonly LineupEntry[], range: PrintRange): Map<string, typeof ALL | Set<string>> {
  const ids = range === WHOLE_RANGE ? null : new Set(range)
  const chosen = new Map<string, typeof ALL | Set<string>>()
  for (const e of lineup) {
    if (ids === null || ids.has(e.id)) chosen.set(e.id, ALL)
    else if (e.kind === "binder") {
      const pages = new Set(e.lineup.flatMap(p => (ids.has(p.id) ? [p.id] : [])))
      if (pages.size > 0) chosen.set(e.id, pages.size === e.lineup.length ? ALL : pages)
    }
  }
  return chosen
}
