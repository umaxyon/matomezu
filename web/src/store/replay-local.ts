// 窓の中で行い直す: 常駐から読み直した値の上で、まだ確かめられていない本物の書き込みと、窓の中だけで行った物（ビジターの窓の物・窓の中だけの書き込み）を、
// アクションバルクごとに行い直す（local-writes.ts の replay）

import { withAnnotations } from "../core/annotation"
import { bulkActionOf, performBulk } from "../core/bulk"
import type { CoreCatalog } from "../core/core-catalog"
import type { ActionContext } from "../core/def/action"
import { settledOn, withChanges } from "../core/folders-changes"
import { withRecordAnnotations } from "../core/record-annotation"
import { withCounters, withRecords } from "../core/records"
import type { DoneBulk, MatomezuState } from "./state"
import { worldOf } from "./world"

// 状態の中の、アクションが変える物（窓の中で行い直す値）
export type DataTables = Pick<
  MatomezuState,
  "pages" | "folders" | "settings" | "annotations" | "recordAnnotations" | "bookAnnotations" | "records" | "counters"
>

export const dataOf = (s: DataTables): DataTables => ({
  pages: s.pages,
  folders: s.folders,
  settings: s.settings,
  annotations: s.annotations,
  recordAnnotations: s.recordAnnotations,
  bookAnnotations: s.bookAnnotations,
  records: s.records,
  counters: s.counters,
})

// 値 data の上で、アクションバルクの並び bulks を前から行い直した値と、断られた（投げた）アクションバルク。
// 断られた物は飛ばしてあとを続ける。先に行わずに送ったアクション（notAhead）は、待つ間に行が揃っても行わず、その手前までを行い直す（id は常駐が振るので、ここで行うと違う id の物ができる）。
// 先に行ったアクションでも、今は中身を持っていない行を読んで止まったら、その手前までを行い直す。
// 表は今の状態 now に寄せる（中身の同じページ・フォルダは今の値のまま）。行い直すアクションは、行ったときに振った id と時点を使う
export function replayedOn(
  data: DataTables,
  bulks: readonly DoneBulk[],
  now: DataTables,
  deps: {
    catalog: CoreCatalog
    controlCenter: ActionContext["controlCenter"]
    lang: ActionContext["lang"]
    actor: ActionContext["actor"]
    newId: () => string
    inWindowOnly?: true // bulks が、窓の中だけの書き込みの間に行った物か
  },
): { data: DataTables; refused: ReadonlySet<DoneBulk> } {
  let next = data
  const refused = new Set<DoneBulk>()
  for (const bulk of bulks) {
    const sentFrom = bulk.findIndex(done => done.notAhead)
    const ahead = sentFrom < 0 ? bulk : bulk.slice(0, sentFrom)
    if (ahead.length === 0) continue
    const again = (steps: readonly DoneBulk[number][]) => {
      try {
        return performBulk(
          worldOf(next),
          steps.map(done => bulkActionOf(done, deps.newId, done.now, done.lang)),
          {
            catalog: deps.catalog,
            controlCenter: deps.controlCenter,
            lang: steps[0]?.lang ?? deps.lang,
            actor: deps.actor,
            ...(deps.inWindowOnly ? { inWindowOnly: true } : {}),
          },
        )
      } catch {
        return null
      }
    }
    const whole = again(ahead)
    const done =
      whole && !whole.ok && whole.reason === "needs-rows" && whole.at > 0 ? again(ahead.slice(0, whole.at)) : whole
    if (!done?.ok) {
      refused.add(bulk)
      continue
    }
    const tables = done.changes
      ? settledOn(withChanges({ pages: next.pages, folders: next.folders }, done.changes), now)
      : { pages: next.pages, folders: next.folders }
    next = {
      pages: tables.pages,
      folders: tables.folders,
      settings: done.settings ?? next.settings,
      records: done.records ? withRecords(next.records, done.records) : next.records,
      counters: withCounters(next.counters, done.counters),
      annotations: withAnnotations(next.annotations, done.annotations),
      recordAnnotations: withRecordAnnotations(next.recordAnnotations, done.recordAnnotations),
      bookAnnotations: withAnnotations(next.bookAnnotations, done.bookAnnotations),
    }
  }
  return { data: next, refused }
}
