// AI 書きのタイプ（pages/ai-written.ts）: AI でない者は、そのタイプのページを作れず、中身（タイプの fields）を変えられない。名前・設定を変える・写すはできる
import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../web/src/core/actor"
import type { CoreCatalog } from "../../../web/src/core/core-catalog"
import { withSystemFolders } from "../../../web/src/core/entries"
import { withChanges } from "../../../web/src/core/folders-changes"
import { type PerformedIn, performIn, type World } from "../../../web/src/core/perform-world"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { AI_WRITTEN, isAiWritten } from "../../../web/src/plugins/base/pages"
import { MARKDOWN, SLIDE, testBook, testPage } from "../../lineup"
import { CORE_CATALOG, libraryWith, sequence } from "../../support"

// マークダウンのタイプを AI 書きのタイプにした機能台帳
const markdown = CORE_CATALOG.pageTypes.get(MARKDOWN)
if (!markdown) throw new Error("no markdown")
const CATALOG: CoreCatalog = {
  ...CORE_CATALOG,
  pageTypes: new Map(CORE_CATALOG.pageTypes).set(MARKDOWN, { ...markdown, aiWritten: true }),
}
const AI: Actor = { kind: "ai", workroom: { id: "r" } }

// systemFolders: システムフォルダ（ドキュメントなど）も足す
function world(systemFolders = false, catalog = CATALOG, inWindowOnly = false) {
  const library = libraryWith([testBook("b1", "B", [testPage(MARKDOWN, "m1", { title: "M", text: "# AI" })])])
  let w: World = { ...library, settings: {}, annotations: {}, records: {}, counters: {} }
  if (systemFolders) w = { ...w, folders: withSystemFolders(w, CATALOG, sequence("sf"))!.next.folders }
  let n = 0
  const act = (actor: Actor, action: string, args: unknown, on?: { book: string } | { page: string }) => {
    const done = performIn(w, `@matomezu/base:${action}`, args, on, {
      catalog,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      newId: () => `n${++n}`,
      now: "2026-12-02T00:00:00.000Z",
      today: "2026-12-02",
      actor,
      ...(inWindowOnly ? { inWindowOnly } : {}),
    }) as PerformedIn
    if (done.ok && done.changes) w = { ...w, ...withChanges(w, done.changes) }
    return done
  }
  return { act }
}

const denied = { ok: false, reason: "denied", permission: AI_WRITTEN.id }

test("AI でない者は AI 書きのタイプのページを作れない（ブックにも書庫にも）。AI は作れる", () => {
  const { act } = world()
  expect(act(USER, "page-add", { type: MARKDOWN, title: "足す" }, { book: "b1" })).toMatchObject(denied)
  expect(act(USER, "page-create", { type: MARKDOWN, title: "外", folder: "library-home" })).toMatchObject(denied)
  expect(act(AI, "page-add", { type: MARKDOWN, title: "足す" }, { book: "b1" }).ok).toBe(true)
})

test("windowOnly のアクションは、利用者が行っても AI 書きのタイプの新しいページを作れる。今あるページの中身は変えられない", () => {
  const actions = new Map(CATALOG.actions)
  for (const id of ["@matomezu/base:page-add", "@matomezu/base:page-update"]) {
    const def = actions.get(id)
    if (!def) throw new Error(`no ${id}`)
    actions.set(id, { ...def, windowOnly: true })
  }
  const { act } = world(false, { ...CATALOG, actions }, true)
  expect(act(USER, "page-add", { type: MARKDOWN, title: "足す" }, { book: "b1" }).ok).toBe(true)
  expect(act(USER, "page-update", { fields: { text: "利用者" } }, { page: "m1" })).toMatchObject(denied)
})

test("AI でない者は中身を変えられない。名前・紙の色・写すはできる。AI は中身を変えられる", () => {
  const { act } = world()
  expect(act(USER, "page-update", { fields: { text: "利用者" } }, { page: "m1" })).toMatchObject(denied)
  expect(act(USER, "page-update", { title: "改名" }, { page: "m1" }).ok).toBe(true)
  expect(
    act(USER, "page-update", { settings: { "@matomezu/base:page-paper-color": "#ffeedd" } }, { page: "m1" }).ok,
  ).toBe(true)
  expect(act(USER, "page-duplicate", { page: "m1" }, { book: "b1" }).ok).toBe(true)
  expect(act(AI, "page-update", { fields: { text: "AI" } }, { page: "m1" }).ok).toBe(true)
})

test("答えの形を書いたタイプは、aiWritten を書かなくても AI 書きのタイプ", () => {
  const slide = CORE_CATALOG.pageTypes.get(SLIDE)
  if (!slide) throw new Error("no slide")
  const withAnswer = { pageTypes: new Map([[SLIDE, { ...slide, answer: { schema: {} as never } }]]) }
  expect(isAiWritten(withAnswer, SLIDE)).toBe(true)
  expect(isAiWritten(CATALOG, MARKDOWN)).toBe(true)
  expect(isAiWritten(CORE_CATALOG, MARKDOWN)).toBe(false)
})

test("AI でない者も、AI 書きのタイプの作例は写せる（写すのは複製と同じに扱い、新しく作るのとして止めない）", () => {
  const { act } = world(true)
  expect(CATALOG.pageTypes.get("@matomezu/html:html")?.aiWritten).toBe(true)
  expect(act(USER, "example-copy", { example: "@matomezu/html:status-report" }).ok).toBe(true)
})
