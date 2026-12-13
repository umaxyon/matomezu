// クリップボードの包み: 常駐とプラグインの種類で包んで書き、読むときに確かめる（core/clipboard.ts）

import { expect, test } from "bun:test"
import {
  CLIP_FORMAT,
  clipboardOn,
  NO_CLIP_DATA,
  NO_CLIP_EVENT,
  NO_CLIPBOARD,
  NO_WINDOW_CLIP,
  OTHER_HOST,
  OTHER_VERSION,
  OUTSIDE_EVENT,
  TEXT_FORMAT,
  type WindowClip,
  windowClipOf,
} from "../../web/src/core/clipboard"

const carried = (text?: string) => {
  const data = new Map<string, string>(text === undefined ? [] : [[CLIP_FORMAT, text]])
  return {
    getData: (f: string) => data.get(f) ?? "",
    setData: (f: string, v: string) => void data.set(f, v),
    files: [] as File[],
  }
}
const on = (t: ReturnType<typeof carried>, host = "h", owner = "@a/p", versions: Record<string, number> = {}) =>
  clipboardOn({ transfer: t, host }, owner, "copy", {
    toWindow: () => {},
    defVersions: versions,
    passFiles: () => false,
    passClip: () => false,
  })

test("書いた物は、同じ常駐・同じプラグインの同じ種類で読める。ほかの常駐なら OTHER_HOST", () => {
  const t = carried()
  on(t).write("clip", { n: 1 }, "")
  expect(on(t).read("clip")).toEqual({ n: 1 })
  expect(on(t, "other").read("clip")).toBe(OTHER_HOST)
})

test("種類の違い・ほかのプラグイン・壊れた JSON・data 無し・空は NO_CLIP_DATA", () => {
  const t = carried()
  on(t).write("clip", 1, "")
  expect(on(t).read("other")).toBe(NO_CLIP_DATA)
  expect(on(t, "h", "@b/q").read("clip")).toBe(NO_CLIP_DATA)
  expect(on(carried("{")).read("clip")).toBe(NO_CLIP_DATA)
  expect(on(carried(JSON.stringify({ host: "h", kind: "@a/p:clip" }))).read("clip")).toBe(NO_CLIP_DATA)
  expect(on(carried()).read("clip")).toBe(NO_CLIP_DATA)
})

test("写した物の文字は text/plain にも書き、空なら書かない", () => {
  const t = carried()
  on(t).write("clip", 1, "箱\n\nリスト")
  expect(t.getData(TEXT_FORMAT)).toBe("箱\n\nリスト")
  const empty = carried()
  on(empty).write("clip", 1, "")
  expect(empty.getData(TEXT_FORMAT)).toBe("")
  expect(empty.getData(CLIP_FORMAT)).not.toBe("")
})

test("イベントの外では matomezuクリップ置き場に置くだけで、文字は持たない", () => {
  const kept: WindowClip[] = []
  clipboardOn(OUTSIDE_EVENT, "@a/p", "copy", {
    toWindow: c => void kept.push(c),
    defVersions: { "@a/p:box": 2 },
    passFiles: () => false,
    passClip: () => false,
  }).write("clip", 1, "箱")
  expect(kept).toEqual([{ kind: "@a/p:clip", data: 1, defVersions: { "@a/p:box": 2 } }])
})

test("文字は、イベントの中なら text/plain をそのまま読み、イベントの外と NO_CLIPBOARD では NO_CLIP_EVENT", () => {
  const t = carried()
  t.setData(TEXT_FORMAT, "1\t2\n3\t4")
  expect(on(t).readText()).toBe("1\t2\n3\t4")
  expect(on(carried()).readText()).toBe("")
  const outside = clipboardOn(OUTSIDE_EVENT, "@a/p", "paste", {
    toWindow: () => {},
    defVersions: {},
    passFiles: () => false,
    passClip: () => false,
  })
  expect(outside.readText()).toBe(NO_CLIP_EVENT)
  expect(NO_CLIPBOARD.readText()).toBe(NO_CLIP_EVENT)
})

test("写した時と今で、両方の機能台帳に在る定義の版が違えば OTHER_VERSION。片方にしか無い定義・定義の版を持たない写しは比べない", () => {
  const t = carried()
  on(t, "h", "@a/p", { "@a/p:box": 1, "@a/p:gone": 1 }).write("clip", { n: 1 }, "")
  expect(on(t, "h", "@a/p", { "@a/p:box": 2 }).read("clip")).toBe(OTHER_VERSION)
  expect(on(t, "h", "@a/p", { "@a/p:box": 1, "@a/p:new": 3 }).read("clip")).toEqual({ n: 1 })
  expect(on(t, "other", "@a/p", { "@a/p:box": 2 }).read("clip")).toBe(OTHER_HOST)
  expect(
    on(carried(JSON.stringify({ host: "h", kind: "@a/p:clip", data: 1 })), "h", "@a/p", { "@a/p:box": 2 }).read("clip"),
  ).toBe(1)
})

test("matomezuクリップ置き場の物も、置いた時と今で定義の版が違えば OTHER_VERSION", () => {
  const clip: WindowClip = { kind: "@a/p:clip", data: 1, defVersions: { "@a/p:box": 1 } }
  expect(windowClipOf(clip, "@a/p", "clip", { "@a/p:box": 1 })).toBe(1)
  expect(windowClipOf(clip, "@a/p", "clip", { "@a/p:box": 2 })).toBe(OTHER_VERSION)
  expect(windowClipOf(clip, "@a/p", "other", { "@a/p:box": 1 })).toBe(NO_CLIP_DATA)
  expect(windowClipOf(NO_WINDOW_CLIP, "@a/p", "clip", {})).toBe(NO_CLIP_DATA)
})
