// 使い方のツアー「ページの直し方」のブックを作るアクション（windowOnly）を、ホストのエンジンは行わない
import { expect, test } from "bun:test"
import { backyardIdOf, pageMetaRowOf } from "../../web/src/core/folders"
import "../../web/src/engine/engine"
import type { AnyPage } from "../../web/src/core/schema/book"
import { PAGE_TOUR, PAGE_TOUR_BOOK_MAKE, TOUR_BOOK } from "../../web/src/plugins/base/usage-tour/page-tour"
import { SAMPLE_BOOKS } from "../sample-books"
import { worldRows } from "../support"

const engine = globalThis as unknown as { matomezuPerform(input: string): string }
const NOW = "2026-12-15T00:00:00.000Z"
const ids = Array.from({ length: 200 }, (_, i) => `tour-${i}`)

function made(has: "held" | "metas") {
  const { pages, folders } = worldRows(SAMPLE_BOOKS)
  const yard = { folderRole: "backyard", id: backyardIdOf(TOUR_BOOK.id), backyard: TOUR_BOOK.id, lineup: [] }
  const action = { action: PAGE_TOUR_BOOK_MAKE.id, args: { tour: PAGE_TOUR.id }, now: NOW, ids }
  const input = {
    actions: [action],
    settings: {},
    ...(has === "held"
      ? { pages, folders: [...folders, yard] }
      : { pages: [], metaPages: (pages as AnyPage[]).map(pageMetaRowOf), folders: [...folders, yard] }),
    actor: { kind: "user" },
  }
  return JSON.parse(engine.matomezuPerform(JSON.stringify(input)))
}

test("窓の中だけの書き込みの間だけ行えるアクションなので、常駐のエンジンは、ページの中身を持っていても持たなくても断る", () => {
  for (const has of ["held", "metas"] as const) expect(made(has)).toMatchObject({ ok: false, reason: "refused" })
})
