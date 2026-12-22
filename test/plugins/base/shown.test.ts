// 鳥レンジ表示対象を、書庫の物の id・ページを作る先・ステージから引く（utils/shown.ts）。種類の言葉はホスト（Go）の写しとそろう
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { NO_CONTENT, SHOWN_KINDS } from "../../../web/src/core/annotation"
import { HOME_ID } from "../../../web/src/core/folders"
import { NOTHING_OPENED, newStage } from "../../../web/src/core/stage"
import {
  checkedShown,
  libraryShownOf,
  newPageShownOf,
  type ShownContext,
  stageShownOf,
} from "../../../web/src/plugins/base/utils/shown"
import { SAMPLE_BOOKS } from "../../sample-books"
import { libraryWith } from "../../support"

const book = SAMPLE_BOOKS[0]!
const folders = libraryWith(SAMPLE_BOOKS).folders
const pageId = book.lineup.find(e => e.kind === "page")!.id
const STAGE = { kind: SHOWN_KINDS.book, id: book.id }
const ctx: ShownContext = { folders, stage: STAGE }

test.each([
  ["ブック", book.id, { kind: "book", id: book.id }],
  ["書庫ホーム（システムフォルダは folder）", HOME_ID, { kind: "folder", id: HOME_ID }],
  ["ブックの中のページ", pageId, { kind: "page", id: pageId }],
  ["書庫に無い物", "nothing", NO_CONTENT],
] as const)("書庫の物の鳥レンジ表示対象: %s", (_name, id, shown) => {
  expect(libraryShownOf(folders, id)).toEqual(shown)
})

test.each([
  ["バインダに足す", { type: "t", binder: "b1" }, { kind: "binder", id: "b1" }],
  ["書庫のフォルダに作る", { type: "t", folder: HOME_ID }, { kind: "folder", id: HOME_ID }],
  ["ステージのブックに作る", { type: "t" }, STAGE],
] as const)("ページ作成ダイアログの鳥レンジ表示対象: %s", (_name, args, shown) => {
  expect(newPageShownOf(args, ctx)).toEqual(shown)
})

test("ステージの鳥レンジ表示対象は、開いている一番外の物（無ければ NO_CONTENT）", () => {
  const stage = newStage("s1")
  expect(stageShownOf(undefined)).toBe(NO_CONTENT)
  expect(stageShownOf({ ...stage, opened: NOTHING_OPENED })).toBe(NO_CONTENT)
  expect(
    stageShownOf({ ...stage, opened: { kind: "none", outermost: { kind: "binder", id: "b1" } } as never }),
  ).toEqual({ kind: "binder", id: "b1" })
})

test("content が item に page を付けない・ほかに page を付けると E340 で止める", () => {
  expect(checkedShown("dialog", "d", { kind: "item", id: "i", page: "p" })).toEqual({
    kind: "item",
    id: "i",
    page: "p",
  })
  expect(() => checkedShown("dialog", "d", { kind: "item", id: "i" })).toThrow("E340")
  expect(() => checkedShown("dialog", "d", { kind: "page", id: "p", page: "p" })).toThrow("E340")
})

test("鳥レンジ表示対象の種類の言葉は、ホストが名前を添えるときの写し（ai_record_annotations.go）とそろう", () => {
  const go = readFileSync(new URL("../../../internal/server/ai_record_annotations.go", import.meta.url), "utf8")
  const copied = [...go.matchAll(/^\tshown\w+\s*=\s*"([\w-]+)"/gm)].map(m => m[1]).sort()
  expect(copied).toEqual(Object.values(SHOWN_KINDS).sort())
})
