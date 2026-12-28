// リリースノートの行: リリースノートのページの行は、ページのデータでなく、ページのブックが在るバックヤードの持ち主のプラグインが、
// バックヤードの拡張ポイント notes（このプラグインが書き足す）で、ブックの workKey と読み口から答える。ビューと AI の read_page が同じ行を並べる
import type { BackyardEntry, CoreCatalog, RecordReader, WorkKey } from "../../../plugin-api"
import { kit } from "./kit"

// 行 1 つ: 行の id（行のアンカーと AI の read_page の item。持ち主が決める）・どのレコードの行か（その種類に開き方があれば、押すとそのレコードを開く）・時点（日ごとに分けるのに使う）・番号などの短い見せ方（AI に見せる）・まとまり（ストーリーなど。無ければ NO_GROUP）・文
export interface ReleaseNoteLine {
  id: string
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
const notesSourceOf = (catalog: CoreCatalog, backyard: string): ReleaseNotesSource | undefined =>
  catalog.backyards.get(backyard)?.[NOTES]

// 1 日の行のまとまり: 日付（YYYY-MM-DD）と、まとまりの無い行・まとまりごとの行
export interface ReleaseNoteDay {
  date: string
  loose: readonly ReleaseNoteLine[]
  groups: readonly { group: { id: string; name: string }; lines: readonly ReleaseNoteLine[] }[]
}

// 行 lines を、日付（dateOf で時点から決める）の新しい順に分け、日の中はまとまりの無い行を先に、続けてまとまりの順（order）に並べる。行は時点の新しい順
export function daysOf(lines: readonly ReleaseNoteLine[], dateOf: (at: string) => string): ReleaseNoteDay[] {
  const sorted = lines
    .map(line => ({ line, time: Date.parse(line.at) }))
    .sort((a, b) => b.time - a.time || a.line.label.localeCompare(b.line.label))
  const byDate = new Map<string, ReleaseNoteLine[]>()
  for (const { line } of sorted) {
    const date = dateOf(line.at)
    const found = byDate.get(date)
    if (found) found.push(line)
    else byDate.set(date, [line])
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

const pad = (n: number) => String(n).padStart(2, "0")

// 時点 at の、このコンピュータの暦の日付（YYYY-MM-DD。画面は利用者の、AI に見せるのはホストの）
export const localDateOf = (at: string): string => {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return at.slice(0, 10)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// 時点 at の、このコンピュータの時刻（HH:MM）
export const localTimeOf = (at: string): string => {
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// バックヤードのエントリ entry のブックの行を読むのに要る、レコードの種類（持ち主が答えなければ空）
export const notesReadsOf = (catalog: CoreCatalog, entry: BackyardEntry): readonly string[] =>
  notesSourceOf(catalog, entry.backyard)?.reads ?? []

// バックヤードのエントリ entry のブックの、日ごとの行（ビューと AI の read_page が同じ物を並べる。持ち主が答えなければ空）
export function releaseNoteDaysOf(catalog: CoreCatalog, entry: BackyardEntry, read: RecordReader): ReleaseNoteDay[] {
  const source = notesSourceOf(catalog, entry.backyard)
  return source ? daysOf(source.linesOf(entry.workKey, read), localDateOf) : []
}
