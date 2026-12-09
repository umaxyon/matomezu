// 状態の中の、アクションが変えるもの全部（ページの表とフォルダの表は、ゴミ箱のブックの分も）。行うときと、行えるかを問うときで同じ物を使う

import { bookAnnotationsIn } from "../core/book-annotation"
import type { World } from "../core/perform-world"
import { recordAnnotationsIn, recordAnnotationsList } from "../core/record-annotation"
import type { MatomezuState } from "./state"

export const worldOf = (
  s: Pick<
    MatomezuState,
    "pages" | "folders" | "settings" | "annotations" | "recordAnnotations" | "bookAnnotations" | "records" | "counters"
  >,
): World => ({
  pages: s.pages,
  folders: s.folders,
  settings: s.settings,
  annotations: s.annotations,
  records: s.records,
  counters: s.counters,
  recordAnnotations: recordAnnotationsIn(s.recordAnnotations),
  allRecordAnnotations: () => recordAnnotationsList(s.recordAnnotations),
  bookAnnotations: bookAnnotationsIn(s.bookAnnotations),
  allBookAnnotations: () => s.bookAnnotations,
})
