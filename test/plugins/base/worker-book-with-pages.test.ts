// ページの在るワーカーブック（participant/worker-book.ts の workerBookWithPagesOf。使い方のツアーが開いて見せる）:
// 今の作業のブックにページが在ればそれ、無ければワークルーム自身のブック、どちらにも無ければ NO_WORKER_BOOK
import { expect, test } from "bun:test"
import type { CoreCatalog } from "../../../web/src/core/core-catalog"
import { backyardIdOf, type Folder, type Folders } from "../../../web/src/core/folders"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import type { Records } from "../../../web/src/core/records"
import { TICKETS_HISTORY } from "../../../web/src/plugins/base/library/backyards"
import { NO_WORKER_BOOK, workerBookWithPagesOf } from "../../../web/src/plugins/base/participant/worker-book"
import { WORKROOM } from "../../../web/src/plugins/base/participant/workroom"
import { CORE_CATALOG } from "../../support"

// 種類 s が、レコード w（id はワークルーム）の ticket を作業中のチケット（種類 t）として答える機能台帳
const catalog = {
  ...CORE_CATALOG,
  subjects: new Map<string, unknown>([
    ["t", { workClosed: () => false }],
    [
      "s",
      {
        workroomWorkReads: ["w"],
        workroomWorkSubjects: ["t"],
        workroomWork: (room: string, read: { record(s: string, id: string): unknown }) => {
          const w = read.record("w", room) as { ticket?: string }
          return w?.ticket
            ? { kind: "working", key: { subject: "t", id: w.ticket }, afterSwitch: "start" }
            : { kind: "idle" }
        },
      },
    ],
  ]),
} as unknown as CoreCatalog
const records = { w: { r1: { ticket: "t1" } } } as unknown as Records
const read = readerOf(catalog, sourceOf(records), ["w", "s", "t", WORKROOM.id])

const YARD = backyardIdOf(TICKETS_HISTORY.id)
const book = (id: string, pages: readonly string[]) =>
  ({ folderRole: "book", id, title: id, lineup: pages.map(p => ({ kind: "page", id: p })) }) as unknown as Folder
// 作業のブック work（チケット t1）とワークルーム r1 自身のブック own を、ページ workPages・ownPages で置いた書庫の表
function foldersWith(workPages: readonly string[] | null, ownPages: readonly string[] | null): Folders {
  const lineup = [
    ...(workPages ? [{ kind: "book", id: "work", workKey: { subject: "t", id: "t1" } }] : []),
    ...(ownPages ? [{ kind: "book", id: "own", workKey: { subject: WORKROOM.id, id: "r1" } }] : []),
  ]
  return {
    [YARD]: { folderRole: "backyard", id: YARD, backyard: TICKETS_HISTORY.id, lineup } as unknown as Folder,
    ...(workPages ? { work: book("work", workPages) } : {}),
    ...(ownPages ? { own: book("own", ownPages) } : {}),
  }
}

test("今の作業のブックにページが在れば、それ", () => {
  expect(workerBookWithPagesOf(catalog, read, foldersWith(["p1"], ["n1"]), "r1")).toEqual({
    book: "work",
    pages: ["p1"],
  })
})

test("今の作業のブックにページが無ければ、ワークルーム自身のブック", () => {
  expect(workerBookWithPagesOf(catalog, read, foldersWith([], ["n1"]), "r1")).toEqual({ book: "own", pages: ["n1"] })
  expect(workerBookWithPagesOf(catalog, read, foldersWith(null, ["n1"]), "r1")).toEqual({ book: "own", pages: ["n1"] })
})

test("どちらにもページが無ければ NO_WORKER_BOOK", () => {
  expect(workerBookWithPagesOf(catalog, read, foldersWith([], []), "r1")).toBe(NO_WORKER_BOOK)
  expect(workerBookWithPagesOf(catalog, read, foldersWith(null, null), "r1")).toBe(NO_WORKER_BOOK)
})
