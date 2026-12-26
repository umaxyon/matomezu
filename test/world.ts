// 操作を順に試すための初期状態と、成功した操作の変更を反映した次の状態
import { withAnnotations } from "../web/src/core/annotation"
import type { Library } from "../web/src/core/folders"
import { withChanges } from "../web/src/core/folders-changes"
import type { PerformedIn, World } from "../web/src/core/perform-world"
import { withCounters, withRecords } from "../web/src/core/records"

export const worldOf = (library: Library, annotations: World["annotations"] = {}): World => ({
  ...library,
  settings: {},
  annotations,
  records: {},
  counters: {},
})

type Written = Pick<Extract<PerformedIn, { ok: true }>, "changes" | "annotations" | "settings" | "records" | "counters">

export function afterAction(w: World, done: Written): World {
  return {
    ...w,
    ...(done.changes ? withChanges(w, done.changes) : {}),
    settings: done.settings ?? w.settings,
    annotations: withAnnotations(w.annotations, done.annotations),
    records: withRecords(w.records, done.records ?? []),
    counters: withCounters(w.counters, done.counters),
  }
}
