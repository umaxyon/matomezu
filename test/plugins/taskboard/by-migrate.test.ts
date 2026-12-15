// 書いた者（by.ts）の版の移し替え: チケット・ストーリー・履歴の行の版 1 は、AI のワークルームの写しの鳥と配色を頭の無い名前で持つ
import { expect, test } from "bun:test"
import { migrated } from "../../../web/src/core/def/migrate"
import { migrateByIn } from "../../../web/src/plugins/taskboard/by"
import { STORY } from "../../../web/src/plugins/taskboard/story"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket"
import { HISTORY } from "../../../web/src/plugins/taskboard/ticket-history/history"

const OLD_AI = { kind: "ai", workroom: { id: "w", name: "A", bird: "suzume", palette: "navy" } }
const NOW_AI = {
  kind: "ai",
  workroom: {
    id: "w",
    name: "A",
    bird: "@matomezu/base:bird-kind-suzume",
    palette: "@matomezu/base:bird-palette-navy",
  },
}

test("版 1 の書いた者の鳥と配色を、値の id にする。利用者・今の id・形の違う物はそのまま", () => {
  const ofBy = migrateByIn("by")
  expect(ofBy({ id: "h", by: OLD_AI })).toEqual({ id: "h", by: NOW_AI })
  expect(ofBy({ id: "h", by: NOW_AI })).toEqual({ id: "h", by: NOW_AI })
  expect(ofBy({ id: "h", by: { kind: "user" } })).toEqual({ id: "h", by: { kind: "user" } })
  expect(ofBy({ id: "h" })).toEqual({ id: "h" })
  expect(ofBy("x")).toBe("x")
})

test("チケット・ストーリーは起票した者を、履歴の行は書いた者を、版 1 から 2 に移し替える", () => {
  expect(migrated(TICKET, 1, { id: "t", createdBy: OLD_AI })).toEqual({ id: "t", createdBy: NOW_AI })
  expect(migrated(STORY, 1, { id: "s", createdBy: OLD_AI })).toEqual({ id: "s", createdBy: NOW_AI })
  expect(migrated(HISTORY, 1, { id: "h", by: OLD_AI })).toEqual({ id: "h", by: NOW_AI })
})
