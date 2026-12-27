// ホストのエンジンが、行の鍵で前に受けた行を使い回すこと（engine/kept-rows.ts）と、使い回した行を書き換えずに同じ答えを返すこと

import { expect, test } from "bun:test"
import { HOME_ID, type PageRow, pageMetaRowOf } from "../../web/src/core/folders"
import { deepFreeze } from "../../web/src/core/freeze"
import { perform } from "../../web/src/engine/host-perform"
import { KEPT, keptRows, rowsOfKeys, withKeptRows } from "../../web/src/engine/kept-rows"
import { checkBookLines, settleLibraryOf } from "../../web/src/engine/library"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { assemble } from "../../web/src/store/plugin"
import { NEST_BOX } from "../boxes"
import { drawingPage, testBook } from "../lineup"
import { worldRows } from "../support"

const ASSEMBLED = assemble(BUILTIN, [], BUILTIN_CONTROL_CENTER)
const NOW = "2026-11-20T00:00:00.000Z"

test("同じ鍵の行は前に受けた物に替え、鍵の無い行は替えない", () => {
  const kept = keptRows()
  const first = { id: "p1", title: "前" }
  expect(withKeptRows(kept, [first], ["k1"])[0]).toBe(first)
  expect(withKeptRows(kept, [{ id: "p1", title: "前" }], ["k1"])[0]).toBe(first)
  const unkeyed = { id: "p1", title: "前" }
  expect(withKeptRows(kept, [unkeyed], undefined)[0]).toBe(unkeyed)
  // 鍵の並びの長さが合わなければ、どれも替えない
  expect(withKeptRows(kept, [unkeyed, { id: "p2" }], ["k1"])[0]).toBe(unkeyed)
})

test("同じ id の行が別の鍵で来たら、新しい物を使い、前の鍵の物は捨てる（消して同じ id で作り直した行も）", () => {
  const kept = keptRows()
  withKeptRows(kept, [{ id: "p1", title: "前" }], ["k1"])
  const next = { id: "p1", title: "後" }
  expect(withKeptRows(kept, [next], ["k2"])[0]).toBe(next)
  expect(kept.byKey.has("k1")).toBe(false)
  const again = { id: "p1", title: "前" }
  expect(withKeptRows(kept, [again], ["k1"])[0]).toBe(again)
})

// ブック 2 冊（b1 は箱 a を置いた図面 p1、b2 は図面 p2）の行に、本文で決まる鍵を付けた頼み
function inputOf(actions: (typeof BULKS)[string]) {
  const box = { id: "a", item: NEST_BOX, x: 100, y: 100, props: {} }
  const rows = worldRows([
    testBook("b1", "一", [drawingPage("p1", { items: [box] })]),
    testBook("b2", "二", [drawingPage("p2")]),
  ])
  const keys = (list: readonly unknown[]) => list.map(r => JSON.stringify(r))
  return {
    actions: actions.map(a => ({ now: NOW, ...a })),
    settings: {},
    ...rows,
    pageKeys: keys(rows.pages),
    folderKeys: keys(rows.folders),
    actor: { kind: "user" as const },
  }
}

const BULKS: Record<string, readonly { action: string; args: unknown; on?: { page: string }; ids?: string[] }[]> = {
  フォルダを作る: [{ action: "@matomezu/base:folder-create", args: { title: "新", into: HOME_ID }, ids: ["f1"] }],
  ブックの名前を変える: [{ action: "@matomezu/base:entry-rename", args: { entry: "b1", title: "改" } }],
  ページの名前を変える: [{ action: "@matomezu/base:page-update", args: { title: "改" }, on: { page: "p1" } }],
  アイテムを動かす: [
    { action: "@matomezu/paper:item-move", args: { items: ["a"], by: { x: 10, y: 10 } }, on: { page: "p1" } },
  ],
  "ブックの名前を変えてから、そのページを変える": [
    { action: "@matomezu/base:entry-rename", args: { entry: "b1", title: "改" } },
    { action: "@matomezu/paper:item-move", args: { items: ["a"], by: { x: 10, y: 10 } }, on: { page: "p1" } },
  ],
}

for (const [name, actions] of Object.entries(BULKS))
  test(`覚えた行を凍らせて使い回しても、同じ答えを返す（${name}）`, () => {
    const first = inputOf(actions)
    deepFreeze(first.pages)
    deepFreeze(first.folders)
    const before = perform(ASSEMBLED, first)
    expect(before.ok).toBe(true)
    // 2 回目は中身の無い行を渡すが、鍵が同じなので、1 回目の凍った行が使われる
    const second = inputOf(actions)
    const hollow = (rows: readonly unknown[]) => rows.map(r => ({ id: (r as { id: string }).id }))
    expect(perform(ASSEMBLED, { ...second, pages: hollow(second.pages), folders: hollow(second.folders) })).toEqual(
      before,
    )
  })

test("ブックの確かめも、アクションを行うときと同じ行の覚えを使う（確かめたブックの行は、アクションの側で前に読んだ物に替わる）", () => {
  const rows = worldRows([testBook("c1", "確", [drawingPage("q1")])])
  const keys = (list: readonly unknown[]) => list.map(r => `check:${JSON.stringify(r)}`)
  const given = { ...rows, pageKeys: keys(rows.pages), folderKeys: keys(rows.folders) }
  expect(JSON.parse(checkBookLines(ASSEMBLED, JSON.stringify(given)))).toEqual([])
  const copy = structuredClone(rows)
  const pages = withKeptRows(KEPT.pages, copy.pages, given.pageKeys)
  const folders = withKeptRows(KEPT.folders, copy.folders, given.folderKeys)
  expect(pages.every((p, i) => p !== copy.pages[i])).toBe(true)
  expect(folders.every((f, i) => f !== copy.folders[i])).toBe(true)
})

test("ページメタだけの行で行っても、前に受けた本物の行の覚えは追い出さない", () => {
  const real = inputOf(BULKS.フォルダを作る ?? [])
  expect(perform(ASSEMBLED, real).ok).toBe(true)
  const at = real.pages.findIndex(p => (p as { id?: unknown }).id === "p1")
  const key = real.pageKeys[at] as string
  expect(KEPT.pages.byKey.has(key)).toBe(true)
  const meta = {
    ...real,
    actions: [{ now: NOW, action: "@matomezu/base:settings-set", args: { values: {}, only: "unset" } }],
    // 名前を見るためだけの行は、鍵の無い metaPages・metaFolders で受ける（ブックの行も。書庫ホームなどは鍵付きの folders のまま）
    pages: [],
    pageKeys: [],
    folders: real.folders.filter(f => (f as { folderRole?: unknown }).folderRole === "home"),
    folderKeys: real.folderKeys.filter((_, i) => (real.folders[i] as { folderRole?: unknown }).folderRole === "home"),
    metaPages: real.pages.map(p => pageMetaRowOf(p as PageRow)),
    metaFolders: real.folders.filter(f => (f as { folderRole?: unknown }).folderRole !== "home"),
  }
  expect(perform(ASSEMBLED, meta).ok).toBe(true)
  expect(KEPT.pages.byKey.has(key)).toBe(true)
  expect(KEPT.pages.keyOf.get("p1")).toBe(key)
})

test("鍵だけを受けたら、覚えに無い行の本文だけを引く。変わらない行の 2 回目は引かない", () => {
  const host = globalThis as { matomezuHostRows?: (keys: string) => string }
  const bodies: Record<string, unknown> = { k1: { id: "p1" }, k2: { id: "p2" }, k3: { id: "p2", title: "後" } }
  const asked: string[][] = []
  host.matomezuHostRows = keys => {
    asked.push(JSON.parse(keys) as string[])
    return JSON.stringify((JSON.parse(keys) as string[]).map(k => bodies[k]))
  }
  try {
    const kept = keptRows()
    const first = rowsOfKeys(kept, [], ["k1", "k2"])
    expect(first).toEqual([{ id: "p1" }, { id: "p2" }])
    const again = rowsOfKeys(kept, [], ["k1", "k2"])
    expect(again[0]).toBe(first[0])
    expect(asked).toEqual([["k1", "k2"]])
    // 変わった行だけを引く
    expect(rowsOfKeys(kept, [], ["k1", "k3"])).toEqual([{ id: "p1" }, { id: "p2", title: "後" }])
    expect(asked).toEqual([["k1", "k2"], ["k3"]])
  } finally {
    delete host.matomezuHostRows
  }
})

test("常駐が頭の分だけを答えたら、残りの鍵で引き直し、鍵の順に並べる", () => {
  const host = globalThis as { matomezuHostRows?: (keys: string) => string }
  const asked: string[][] = []
  host.matomezuHostRows = keys => {
    asked.push(JSON.parse(keys) as string[])
    return JSON.stringify((JSON.parse(keys) as string[]).slice(0, 2).map(k => ({ id: `id-${k}` })))
  }
  try {
    const got = rowsOfKeys(keptRows(), [], ["k1", "k2", "k3", "k4", "k5"])
    expect(got).toEqual(["k1", "k2", "k3", "k4", "k5"].map(k => ({ id: `id-${k}` })))
    expect(asked).toEqual([["k1", "k2", "k3", "k4", "k5"], ["k3", "k4", "k5"], ["k5"]])
  } finally {
    delete host.matomezuHostRows
  }
})

test("書庫を整えるときも、使い回す行を書き換えない（読めない物を移し、古い版のページを移し替えても）", () => {
  const rows = worldRows(
    [],
    [
      drawingPage("settle-old"),
      drawingPage("settle-bad", { items: [{ id: "a", item: NEST_BOX, x: 0, y: 0, props: { bogus: 1 } }] }),
    ],
  )
  const keysOf = (kind: string, given: readonly unknown[]) => given.map((_, i) => `settle-${kind}-${i}`)
  const pages = keysOf("page", rows.pages)
  const folders = keysOf("folder", rows.folders)
  for (const row of [...rows.pages, ...rows.folders]) deepFreeze(row)
  withKeptRows(KEPT.pages, rows.pages, pages)
  withKeptRows(KEPT.folders, rows.folders, folders)
  const host = globalThis as { matomezuHostRows?: (keys: string) => string }
  const asked: string[] = []
  host.matomezuHostRows = keys => {
    asked.push(keys)
    return "[]"
  }
  try {
    const done = JSON.parse(settleLibraryOf(ASSEMBLED, JSON.stringify(pages), JSON.stringify(folders), "{}", NOW))
    expect(done.moved.map((u: { id: string }) => u.id)).toEqual(["settle-bad"])
    expect(done.migrated).not.toEqual([])
    expect(asked).toEqual([])
  } finally {
    delete host.matomezuHostRows
  }
})
