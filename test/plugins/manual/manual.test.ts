import { expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { z } from "zod"
import { defineAction } from "../../../web/src/core/def/action"
import { withBackyards } from "../../../web/src/core/entries"
import { withChanges } from "../../../web/src/core/folders-changes"
import { brokenIn } from "../../../web/src/core/perform-library"
import { runAction } from "../../../web/src/core/perform-run"
import { performIn } from "../../../web/src/core/perform-world"
import { withRecords } from "../../../web/src/core/records"
import { BUILTIN } from "../../../web/src/plugins"
import { CODEX, DISTRIBUTE, INTRO, MANUAL } from "../../../web/src/plugins/manual"
import { INTRO_IMAGES } from "../../../web/src/plugins/manual/intro"
import { assemble, definePlugin } from "../../../web/src/store/plugin"
import { yardWorld } from "../../backyard"
import { drawingPage, testBook } from "../../lineup"
import { actionCtx, CORE_CATALOG, NAMING } from "../../support"

function deliver(catalog = CORE_CATALOG, args = {}, catalogValue: string | undefined = CODEX.id, lang = "ja") {
  const w = yardWorld()
  return performIn(
    { ...w, ...withBackyards(w, catalog) },
    DISTRIBUTE.id,
    args,
    undefined,
    actionCtx({ catalog, catalogValue, lang }),
  )
}

test("配布元は常駐だけが選び、引数では指定できない", () => {
  expect(deliver().ok).toBe(true)
  expect(deliver(CORE_CATALOG, { id: CODEX.id }).ok).toBe(false)
  expect(deliver(CORE_CATALOG, {}, "").ok).toBe(false)
})
test("追加プラグインは常駐に自動操作を頼めない", () => {
  const extra = definePlugin({
    id: "docs",
    actions: [{ ...DISTRIBUTE, id: "docs:apply", runsOnCatalog: MANUAL.id }],
  } as never)
  expect(() => assemble(BUILTIN, [extra])).toThrow(/E346/)
})
test("同じ原稿内でページ名が重なるときは初回から断る", () => {
  const page = { id: "intro", title: "intro", type: "@matomezu/markdown:markdown", fields: { text: "a" } }
  const enumValues = new Map(CORE_CATALOG.enumValues)
  enumValues.set(CODEX.id, { ...CODEX, data: { version: 1, editions: { en: { title: "test", pages: [page, page] } } } })
  expect(deliver({ ...CORE_CATALOG, enumValues }).ok).toBe(false)
})
test("追加の言語パックで同じ見出しを訳しても原本の本文と書名は変わらない", () => {
  const extra = definePlugin({
    id: "docs",
    languages: [{ id: "docs:ja", lang: "ja", name: "日本語", messages: { "@matomezu/manual:Codex settings": "偽物" } }],
  } as never)
  const done = deliver(assemble(BUILTIN, [extra]).catalog.core)
  expect(done.ok).toBe(true)
  expect(JSON.stringify(done)).toContain("Codex の設定")
  expect(JSON.stringify(done)).not.toContain("偽物")
})

test("フォローステップは付箋をきっかけにしても原本の名前を変えられない", () => {
  const w = yardWorld()
  const d = deliver()
  if (!d.ok || !d.changes) throw Error("manual missing")
  const before = withChanges(withBackyards(w, CORE_CATALOG), d.changes)
  const row = Object.values(before.folders).find(f => f.folderRole === "book" && f.title === "Codex の設定")
  if (row?.folderRole !== "book") throw Error("manual missing")
  const after = { ...before, folders: { ...before.folders, [row.id]: { ...row, title: "other" } } }
  for (const id of ["@matomezu/base:entry-rename", "@matomezu/base:note-add"]) {
    const action = CORE_CATALOG.actions.get(id)
    if (!action) throw Error(id)
    expect(brokenIn({ ...actionCtx(), naming: NAMING }, action, before, after, "follow")).toMatchObject({
      permission: "@matomezu/manual:read-only",
    })
  }
})

test("別のブックの操作から配布を代行させられない", () => {
  const delegate = defineAction({
    id: "docs:delegate",
    title: "@matomezu/base:Change pages",
    aiDescription: "",
    target: "book",
    attach: { books: true },
    permissionScope: "book",
    args: z.strictObject({}),
    run: (book, _args, ctx) => ({ next: book, result: ctx.delegate.perform(book, DISTRIBUTE.id, {}) }),
  })
  expect(
    runAction(delegate as never, testBook("b", "book", [drawingPage("p")]), {}, { ...actionCtx(), naming: NAMING }),
  ).toMatchObject({ result: { ok: false } })
})

test.each([
  ["ja", "matomezu紹介スライド", ["紹介スライド（日本語）", "Intro slides (English)"]],
  ["en", "matomezu intro slides", ["Intro slides (English)", "紹介スライド（日本語）"]],
])("紹介スライドは両方の言語版を 1 冊に収め、ホストの言語の版を先に置く: %s", (lang, title, binders) => {
  const made = deliver(CORE_CATALOG, {}, INTRO.id, lang)
  if (!made.ok || !made.changes) throw Error("manual missing")
  const { folders } = withChanges(withBackyards(yardWorld(), CORE_CATALOG), made.changes)
  const book = Object.values(folders).find(f => f?.folderRole === "book" && f.title === title)
  if (book?.folderRole !== "book") throw Error("book missing")
  const found = book.lineup.map(e => {
    const binder = folders[e.id]
    return binder?.folderRole === "binder" ? [binder.title, binder.lineup.length] : []
  })
  expect(found).toEqual(binders.map(b => [b, 16]))
})

test("紹介スライドの画像のファイルが揃っている", () => {
  for (const file of Object.keys(INTRO_IMAGES))
    expect(existsSync(`${import.meta.dir}/../../../web/src/plugins/manual/files/${file}.webp`)).toBe(true)
})

test("原本のスライドは同じ配布元が登録した画像だけを指せる", () => {
  const type = "@matomezu/slide-page:slide"
  const images = ["guide:photo", "other:photo"].map(id => ({
    id,
    enum: "@matomezu/bundled-image:image",
    title: CODEX.title,
    aiDescription: "Photo",
    data: { file: "photo.png" },
  }))
  function distribute(image: string) {
    const values = new Map(CORE_CATALOG.enumValues)
    for (const v of images) values.set(v.id, v)
    const slide = [
      {
        id: "picture",
        x: 5,
        y: 10,
        item: "@matomezu/bundled-image:shape-bundled-image",
        props: { image, area: { x: 20, y: 30, w: 200, h: 100 }, scale: 0.5 },
      },
    ]
    const page = { id: "one", title: "Intro", type, fields: { slide } }
    const pages = [{ id: "slides", title: "Slides", pageType: type, pages: [page] }]
    const article = { ...CODEX, id: "guide:manual", data: { version: 1, editions: { en: { title: "Guide", pages } } } }
    values.set(article.id, article)
    return deliver({ ...CORE_CATALOG, enumValues: values }, {}, article.id)
  }
  expect(distribute("guide:photo").ok).toBe(true)
  for (const id of ["other:photo", "guide:missing", "https://example.org/image.png", "../other", "a".repeat(64)]) {
    expect(distribute(id).ok).toBe(false)
  }
})

test("スライドの再配布で自動のバインダ背景を取り替えず、本文を更新する", () => {
  const type = "@matomezu/slide-page:slide"
  const catalogFor = (title: string) => {
    const values = new Map(CORE_CATALOG.enumValues)
    const pages = [{ id: "slides", title: "Slides", pageType: type, pages: [{ id: "one", title, type, fields: {} }] }]
    values.set(CODEX.id, { ...CODEX, data: { version: 1, editions: { en: { title: "Guide", pages } } } })
    return { ...CORE_CATALOG, enumValues: values }
  }
  const first = deliver(catalogFor("First"))
  if (!first.ok || !first.changes || !first.records) throw Error("manual missing")
  const w = yardWorld()
  const world = {
    ...w,
    ...withChanges(withBackyards(w, CORE_CATALOG), first.changes),
    records: withRecords(w.records, first.records),
  }
  const again = performIn(
    world,
    DISTRIBUTE.id,
    {},
    undefined,
    actionCtx({ catalog: catalogFor("Updated"), catalogValue: CODEX.id, lang: "ja" }),
  )
  expect(again.ok).toBe(true)
  expect(JSON.stringify(again)).toContain("Updated")
})
