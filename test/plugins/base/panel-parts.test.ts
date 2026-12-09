// 一覧の行の時刻の形（utils/shown-time.ts）・伝言が読まれた知らせ（note/ReadNotice.tsx）・左サイドパネルのタブの定義（left-side-panel/ui.ts）

import { expect, test } from "bun:test"
import type { Annotation } from "../../../web/src/core/annotation"
import { defineLeftSidePanelTab, opensOf, tabEntry } from "../../../web/src/plugins/base/left-side-panel/ui"
import { annotationListsOf, newlyRead } from "../../../web/src/plugins/base/note/ReadNotice"
import { shownTime } from "../../../web/src/plugins/base/utils/shown-time"

const note = (id: string): Annotation => ({
  id,
  annotation: "@matomezu/base:note",
  anchors: ["a"],
  props: { workroom: "w", text: id, bubble: true, addedAt: "t", removeOnRead: false },
})

test("時刻は、同じ日なら時:分、ほかの日は月/日 時:分", () => {
  const now = new Date(2026, 10, 5, 15, 0)
  expect(shownTime(new Date(2026, 10, 5, 9, 5).toISOString(), now)).toBe("9:05")
  expect(shownTime(new Date(2026, 10, 4, 23, 30).toISOString(), now)).toBe("11/4 23:30")
  expect(shownTime("x", now)).toBe("")
})

test("伝言が読まれた知らせは、前に未読だった伝言が読まれたときだけ", () => {
  const unread = note("n1")
  const read = { ...unread, props: { ...(unread.props as object), readAt: "u" } }
  expect(newlyRead(new Set(["n1"]), [[read]])).toBe(true)
  expect(newlyRead(new Set(["n1"]), [[unread]])).toBe(false)
  expect(newlyRead(new Set(), [[read]])).toBe(false)
})

test("伝言が読まれた知らせは、ページ・レコード・ブックの伝言を見る", () => {
  const unread = note("n1")
  const read = { ...unread, props: { ...(unread.props as object), readAt: "u" } }
  expect(newlyRead(new Set(["n1"]), annotationListsOf({}, { "@x/s:t": { r1: [read] } }, {}))).toBe(true)
  expect(newlyRead(new Set(["n1"]), annotationListsOf({}, {}, { b1: [read] }))).toBe(true)
  expect(newlyRead(new Set(["n1"]), annotationListsOf({ p1: [read] }, {}, {}))).toBe(true)
  expect(newlyRead(new Set(["n1"]), annotationListsOf({}, {}, { b1: [unread] }))).toBe(false)
})

test("左サイドパネルのタブはどのスロットにも置かず、開く側が渡す。開くスロットは opensOf で開く側に足せる", () => {
  const tab = defineLeftSidePanelTab<"@x/t:tab", { n: number }>({
    id: "@x/t:tab",
    title: "@matomezu/base:Wide search",
    opens: ["@matomezu/base:wide-search-modes"],
    view: () => null,
  })
  expect(tab.slots).toEqual([])
  expect(tabEntry(tab, { n: 1 })).toEqual({ tab: "@x/t:tab", props: { n: 1 } })
  expect(opensOf(tab, { opens: ["@matomezu/base:mail-actions"] }, tab)).toEqual([
    "@matomezu/base:wide-search-modes",
    "@matomezu/base:mail-actions",
  ])
})
