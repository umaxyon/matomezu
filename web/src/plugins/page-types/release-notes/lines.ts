// リリースノートの行: リリースノートのページの行は、ページのデータでなく、ページのブックが在るバックヤードの持ち主のプラグインが、
// バックヤードの拡張ポイント notes（このプラグインが書き足す）で、ブックの workKey と読み口から答える。ビューと AI の read_page が同じ行を並べる
import type { CoreCatalog, RecordReader, WorkKey } from "../../../plugin-api"
import { kit } from "./kit"

// 行 1 つ: どのレコードの行か（押すとそのレコードを開く）・時点（日ごとに分けるのに使う）・番号などの短い見せ方（AI に見せる）・まとまり（ストーリーなど。無ければ NO_GROUP）・文
export interface ReleaseNoteLine {
  record: { subject: string; id: string }
  at: string
  label: string
  group: { id: string; name: string; order: number } | typeof NO_GROUP
  text: string
}

// まとまりの無い行
export const NO_GROUP = "none"

// バックヤードの拡張ポイントに書く物: 読む種類と、workKey のブックの行を答える関数（順は問わない）
export interface ReleaseNotesSource {
  reads: readonly string[]
  linesOf(key: WorkKey, read: RecordReader): readonly ReleaseNoteLine[]
}

const NOTES = kit.name("notes")

declare module "../../../core/catalog" {
  interface BackyardExtras {
    // 中のブックのリリースノートの行を答える（ブックの持ち主のプラグインが書く）
    "@matomezu/release-notes:notes"?: ReleaseNotesSource
  }
}

// 機能台帳 catalog で、バックヤード backyard のブックの行を答える物（無ければ undefined）
export const notesSourceOf = (catalog: CoreCatalog, backyard: string): ReleaseNotesSource | undefined =>
  catalog.backyards.get(backyard)?.[NOTES]

// 1 日の行のまとまり: 日付（YYYY-MM-DD）と、まとまりの無い行・まとまりごとの行
export interface ReleaseNoteDay {
  date: string
  loose: readonly ReleaseNoteLine[]
  groups: readonly { group: { id: string; name: string }; lines: readonly ReleaseNoteLine[] }[]
}

// 行 lines を、日付（dateOf で時点から決める）の新しい順に分け、日の中はまとまりの無い行を先に、続けてまとまりの順（order）に並べる。行は時点の新しい順
export function daysOf(lines: readonly ReleaseNoteLine[], dateOf: (at: string) => string): ReleaseNoteDay[] {
  const sorted = [...lines].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.label.localeCompare(b.label))
  const byDate = new Map<string, ReleaseNoteLine[]>()
  for (const line of sorted) {
    const date = dateOf(line.at)
    byDate.set(date, [...(byDate.get(date) ?? []), line])
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, dayLines]) => {
      const groups = new Map<string, { group: { id: string; name: string; order: number }; lines: ReleaseNoteLine[] }>()
      for (const line of dayLines) {
        if (line.group === NO_GROUP) continue
        const found = groups.get(line.group.id) ?? { group: line.group, lines: [] }
        found.lines.push(line)
        groups.set(line.group.id, found)
      }
      return {
        date,
        loose: dayLines.filter(l => l.group === NO_GROUP),
        groups: [...groups.values()]
          .sort((a, b) => a.group.order - b.group.order)
          .map(g => ({ group: { id: g.group.id, name: g.group.name }, lines: g.lines })),
      }
    })
}
