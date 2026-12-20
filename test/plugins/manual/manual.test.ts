import { expect, test } from "bun:test"
import { z } from "zod"
import { defineAction } from "../../../web/src/core/def/action"
import { withBackyards } from "../../../web/src/core/entries"
import { withChanges } from "../../../web/src/core/folders-changes"
import { brokenIn } from "../../../web/src/core/perform-library"
import { runAction } from "../../../web/src/core/perform-run"
import { performIn } from "../../../web/src/core/perform-world"
import { BUILTIN } from "../../../web/src/plugins"
import { CODEX, DISTRIBUTE, MANUAL } from "../../../web/src/plugins/manual"
import { assemble, definePlugin } from "../../../web/src/store/plugin"
import { yardWorld } from "../../backyard"
import { drawingPage, testBook } from "../../lineup"
import { actionCtx, CORE_CATALOG, NAMING } from "../../support"

function deliver(catalog = CORE_CATALOG, args = {}, catalogValue: string | undefined = CODEX.id) {
  const w = yardWorld()
  return performIn(
    { ...w, ...withBackyards(w, catalog) },
    DISTRIBUTE.id,
    args,
    undefined,
    actionCtx({ catalog, catalogValue, lang: "ja" }),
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
