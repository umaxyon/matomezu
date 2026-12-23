// AI の上書きの頼み（entry-move-over を proposal-ask に乗せる）: 動かす物の場所と消える物と一緒に起きる事が郵便に入り、
// 許すと 1 度だけ行う。送ったあとに名前・場所・中の物が変われば行わない
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { performBulk } from "../../../web/src/core/bulk"
import { HOME_ID } from "../../../web/src/core/folders"
import { performIn, type World } from "../../../web/src/core/perform-world"
import { withRecords } from "../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { ENTRY_MOVE_OVER } from "../../../web/src/plugins/base/library/entry-move"
import type { AskProps } from "../../../web/src/plugins/base/mail/proposal-props"
import { PRINT_PREVIEW_FLOW } from "../../../web/src/plugins/base/print-preview/settings"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { ai, world } from "../../project-world"
import { CORE_CATALOG, libraryWith } from "../../support"

const B = (id: string) => `@matomezu/base:${id}`
const plain = (id: string, title: string, ...books: string[]) => ({
  folderRole: "folder" as const,
  id,
  title,
  lineup: books.map(b => ({ kind: "book" as const, id: b })),
})

// 「下書き」に「企画書」（new）、「資料」に同じ名前の「企画書」（old）が在る書庫
function setup(extra: (w: World) => World = w => w) {
  const x = world()
  const link = { ai: "claude", model: "opus", env: "wsl", sessionName: "b", link: "link-b" }
  const who = x.act(USER, B("participant-request"), link).result?.participant as string
  expect(x.act(USER, B("participant-accept"), { workroom: x.b }, { record: who }).ok).toBe(true)
  const books = [
    testBook("new", "企画書", [drawingPage("n1", { title: "表" })]),
    testBook("old", "企画書", [drawingPage("o1", { title: "古い表" }), drawingPage("o2", { title: "予算" })]),
    testBook("other", "ほか", [drawingPage("p1", { title: "一" })]),
  ]
  const library = libraryWith(books)
  const now = x.now()
  let n = 0
  let w: World = extra({
    ...now,
    pages: { ...now.pages, ...library.pages },
    folders: {
      ...now.folders,
      ...library.folders,
      drafts: plain("drafts", "下書き", "new"),
      docs: plain("docs", "資料", "old"),
      [HOME_ID]: {
        folderRole: "home",
        id: HOME_ID,
        lineup: [
          { kind: "folder", id: "drafts" },
          { kind: "folder", id: "docs" },
          { kind: "book", id: "other" },
        ],
      },
    } as World["folders"],
  })
  const at = () => ({ newId: () => `m${++n}`, now: "2026-12-24T00:00:00.000Z", today: "2026-12-24" })
  const ctx = { catalog: CORE_CATALOG, controlCenter: BUILTIN_CONTROL_CENTER as never, lang: "ja" as const }
  const over = { entry: "new", into: "docs", replaces: "old" as string | undefined }
  const ask = (args: object = over) => {
    const done = performIn(
      w,
      B("proposal-ask"),
      { from: "b", title: "上書き", body: "新しい版です", change: { action: ENTRY_MOVE_OVER.id, args } },
      undefined,
      { ...ctx, ...at(), actor: ai(x.b) },
    )
    if (done.ok && done.records) w = { ...w, records: withRecords(w.records, done.records) }
    return done
  }
  const mail = () => Object.values(w.records[B("mail")] ?? {}).at(-1) as { id: string; props: AskProps }
  const allow = () => {
    const on = { record: mail().id }
    const { asked } = mail().props
    return performBulk(
      w,
      [
        { action: B("proposal-check"), args: { change: asked }, on },
        { action: asked.action, args: asked.args },
        { action: B("proposal-settle"), args: { outcome: "applied" }, on },
      ].map(a => ({ ...a, ...at() })) as never,
      { ...ctx, actor: USER },
    )
  }
  return { ask, mail, allow, change: (f: (w: World) => World) => (w = f(w)) }
}
const followsOf = (p: AskProps) =>
  p.proposed.flatMap(c => ("follows" in c ? [(c.follows as { message: string }).message] : []))

test("動かす物の場所と、消える物と中のページの名前と、一緒に起きる事が郵便に入り、許すと上書きする", () => {
  const x = setup()
  expect(x.ask()).toMatchObject({ ok: true })
  const { props } = x.mail()
  expect(props.proposed.slice(0, 2)).toEqual([
    {
      where: [{ text: "企画書" }, { message: B("Location") }],
      before: { list: [{ message: B("Library") }, { text: "下書き" }] },
      after: { list: [{ message: B("Library") }, { text: "資料" }] },
    },
    { where: [{ message: B("Deleted book") }], before: { text: "企画書\n　古い表\n　予算" }, after: { text: "" } },
  ])
  expect(followsOf(props)).toEqual([
    B("It does not go to the trash (undo in the library brings it back)"),
    B("Notes and marks on what is deleted do not come back with undo"),
  ])
  const done = x.allow()
  expect(done).toMatchObject({ ok: true })
  expect((done as { changes?: { folders?: object } }).changes?.folders).toMatchObject({ old: "removed" })
})

test("ほかのブックの参照と、結び付いた記録が在れば、消える・外れることも添える", () => {
  const x = setup(w => ({
    ...w,
    folders: {
      ...w.folders,
      other: {
        ...w.folders.other,
        lineup: [
          ...(w.folders.other as unknown as { lineup: object[] }).lineup,
          { kind: "reference", id: "r1", of: { kind: "page", id: "o1" } },
        ],
      },
    } as World["folders"],
    records: { ...w.records, "@matomezu/favorites:favorite": { f1: { id: "f1", entry: "old", order: 1 } } },
  }))
  expect(x.ask()).toMatchObject({ ok: true })
  expect(followsOf(x.mail().props)).toContain(B("References to it in other books are removed"))
  expect(followsOf(x.mail().props)).toContain(B("Records tied to it, such as favorites, are deleted"))
})

test("送ったあとに中のページが増えるか、消える物の名前が変われば、許しても行わない。中身の書き換えだけなら行う", () => {
  const added = setup()
  added.ask()
  added.change(w => ({
    ...w,
    pages: { ...w.pages, o3: { ...w.pages.o1, id: "o3", title: "足した" } } as World["pages"],
    folders: {
      ...w.folders,
      old: {
        ...w.folders.old,
        lineup: [...(w.folders.old as unknown as { lineup: object[] }).lineup, { kind: "page", id: "o3" }],
      },
    } as World["folders"],
  }))
  expect(added.allow()).toMatchObject({ ok: false, kind: B("proposal-changed") })
  const renamed = setup()
  renamed.ask()
  renamed.change(w => ({ ...w, folders: { ...w.folders, old: { ...w.folders.old, title: "別" } } as World["folders"] }))
  expect(renamed.allow()).toMatchObject({ ok: false, kind: B("proposal-changed") })
  const edited = setup()
  edited.ask()
  edited.change(w => ({ ...w, pages: { ...w.pages, o1: { ...w.pages.o1, items: [] } } as World["pages"] }))
  expect(edited.allow()).toMatchObject({ ok: true })
})

test("消す物を言わない・違う・同じ名前の物が無い頼みは断り、entry-move を案内する", () => {
  const x = setup()
  expect(x.ask({ entry: "new", into: "docs" })).toMatchObject({
    ok: false,
    detail: expect.stringContaining("replaces"),
  })
  expect(x.ask({ entry: "new", into: "docs", replaces: "other" })).toMatchObject({ ok: false })
  expect(x.ask({ entry: "other", into: "docs", replaces: "old" })).toMatchObject({
    ok: false,
    detail: expect.stringContaining("entry-move"),
  })
})

// ブックの外のページ・バインダを、ブック・バインダの中の同じ名前の物へ上書きする書庫
const HELD = { [PRINT_PREVIEW_FLOW.id]: "row" }
const outside = (settings: object = {}) =>
  setup(w => {
    const rows = libraryWith(
      [testBook("into", "先", [drawingPage("old1", { title: "表" })]), testBook("refs", "参照", [drawingPage("r0")])],
      [
        drawingPage("x1", { title: "表", settings } as never),
        testBinder("from", "元の束", SLIDE, testPage(SLIDE, "s1", { title: "扉" })),
        testBinder(
          "to",
          "先の束",
          SLIDE,
          testPage(SLIDE, "t1", { title: "扉" }),
          testPage(SLIDE, "t2", { title: "二" }),
        ),
      ],
    )
    return { ...w, pages: rows.pages, folders: rows.folders }
  })
const refTo = (of: { kind: "page" | "binder"; id: string }) => (w: World) => ({
  ...w,
  folders: {
    ...w.folders,
    refs: {
      ...w.folders.refs,
      lineup: [...(w.folders.refs as unknown as { lineup: object[] }).lineup, { kind: "reference", id: "ref1", of }],
    },
  } as unknown as World["folders"],
})
const RESET = B("Its print settings go back to the defaults")
const REFS_MOVED = B("References in other books to what is moved are removed")
const EMPTIED = B("The binder {name} it leaves empty is deleted too")

test("印刷の設定を持つブックの外のページを、ブックの中の同じ名前のページへ上書きすると、設定が既定に戻る事も添える", () => {
  const over = { entry: "x1", into: "into", replaces: "old1" }
  const held = outside(HELD)
  expect(held.ask(over)).toMatchObject({ ok: true })
  expect(followsOf(held.mail().props)).toContain(RESET)
  expect(held.mail().props.proposed[1]).toMatchObject({
    where: [{ message: B("Deleted page") }],
    before: { text: "表" },
  })
  expect(held.allow()).toMatchObject({ ok: true })
  const plainPage = outside()
  plainPage.ask(over)
  expect(followsOf(plainPage.mail().props)).not.toContain(RESET)
})

test("最後の 1 枚を動かすと空になる元のバインダと、動かす物を指す参照が外れる事も添え、許すとそのとおりになる", () => {
  const x = outside()
  x.change(refTo({ kind: "binder", id: "from" }))
  expect(x.ask({ entry: "s1", into: "to", replaces: "t1" })).toMatchObject({ ok: true })
  const { proposed } = x.mail().props
  expect(proposed).toContainEqual({ follows: { message: EMPTIED, params: { name: "元の束" } } })
  // 元のバインダも消えるので、それを指す参照は、消える物への参照
  expect(followsOf(x.mail().props)).toContain(B("References to it in other books are removed"))
  const done = x.allow() as { ok: boolean; changes?: { folders?: Record<string, unknown> } }
  expect(done).toMatchObject({ ok: true })
  expect(done.changes?.folders).toMatchObject({ from: "removed" })
})

test("ブックの外のページを、それへの参照を持つブックへ入れて、参照が外れるなら、その事も添える", () => {
  const x = setup(w => {
    const rows = libraryWith(
      [testBook("refs", "参照", [drawingPage("r0")]), testBook("into", "先", [drawingPage("old1", { title: "表" })])],
      [drawingPage("x1", { title: "表" })],
    )
    return refTo({ kind: "page", id: "x1" })({ ...w, pages: rows.pages, folders: rows.folders })
  })
  // 参照を持つブックそのものへ入れると、参照は残れない
  x.change(w => ({
    ...w,
    pages: { ...w.pages, r1: { ...w.pages.old1, id: "r1" } } as World["pages"],
    folders: {
      ...w.folders,
      refs: {
        ...w.folders.refs,
        lineup: [...(w.folders.refs as unknown as { lineup: object[] }).lineup, { kind: "page", id: "r1" }],
      },
    } as unknown as World["folders"],
  }))
  expect(x.ask({ entry: "x1", into: "refs", replaces: "r1" })).toMatchObject({ ok: true })
  expect(followsOf(x.mail().props)).toContain(REFS_MOVED)
  expect(x.ask({ entry: "x1", into: "into", replaces: "old1" })).toMatchObject({ ok: true })
  expect(followsOf(x.mail().props)).not.toContain(REFS_MOVED)
})

test("並びの末尾を超える位置と、新しいバインダを作る移動は、頼むときに断る", () => {
  const x = outside()
  expect(x.ask({ entry: "x1", into: "into", index: 9, replaces: "old1" })).toMatchObject({ ok: false })
  expect(x.ask({ entry: "t1", into: HOME_ID, replaces: "x1" })).toMatchObject({ ok: false })
})
