// 一覧の行の時刻の形（utils/shown-time.ts）・伝言が読まれた知らせ（note/ReadNotice.tsx）・左サイドパネルのタブの定義（left-side-panel/ui.ts）

import { expect, test } from "bun:test"
import type { Annotation } from "../../../web/src/core/annotation"
import { defineLeftSidePanelTab, opensOf, tabEntry } from "../../../web/src/plugins/base/left-side-panel/ui"
import { annotationListsOf, newlyRead } from "../../../web/src/plugins/base/note/ReadNotice"
import { dateTimeText, dayText, numberText, shownTime, timeText } from "../../../web/src/plugins/base/utils/shown-time"

const note = (id: string): Annotation => ({
  id,
  annotation: "@matomezu/base:note",
  anchors: ["a"],
  props: { workroom: "w", text: id, bubble: true, addedAt: "t", removeOnRead: false },
})

test("時刻は、同じ日なら時:分、ほかの日は月/日 時:分", () => {
  const now = new Date(2026, 10, 5, 15, 0)
  expect(shownTime(new Date(2026, 10, 5, 9, 5).toISOString(), now, "ja")).toBe("9:05")
  expect(shownTime(new Date(2026, 10, 4, 23, 30).toISOString(), now, "ja")).toBe("11/4 23:30")
  expect(shownTime("x", now, "ja")).toBe("")
  // 画面の言語の書き方で書く
  expect(shownTime(new Date(2026, 10, 4, 23, 30).toISOString(), now, "de")).toBe("4.11., 23:30")
})

test("日時と数は、画面の言語の書き方で書く", () => {
  const at = "2026-11-11T20:00:00.000Z"
  expect(dateTimeText(at, "ja", "Asia/Tokyo")).toBe("2026/11/12 05:00")
  expect(dateTimeText(at, "de", "Asia/Tokyo")).toBe("12.11.2026, 05:00")
  expect(timeText(at, "ja", "Asia/Tokyo")).toBe("05:00")
  expect(dateTimeText("x", "ja")).toBe("")
  expect(numberText(12345, "ja")).toBe("12,345")
  expect(numberText(12345, "de")).toBe("12.345")
  expect(numberText(2, "ja", 1)).toBe("2.0")
  expect(numberText(1.52, "de", 1)).toBe("1,5")
})

test("暦の日は、画面の言語の書き方で書き、UTC より遅れた時刻帯でも前の日にならない", () => {
  const was = process.env.TZ
  process.env.TZ = "America/Los_Angeles"
  try {
    expect(dayText("2026-11-17", "ja")).toBe("2026/11/17")
    expect(dayText("2026-11-17", "en")).toBe("11/17/2026")
    expect(dayText("2026-11-17", "de")).toBe("17.11.2026")
    expect(dayText("x", "ja")).toBe("x")
  } finally {
    if (was === undefined) delete process.env.TZ
    else process.env.TZ = was
  }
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
