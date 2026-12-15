// ブックのアノテーションに行うアクション: on.book にブックか、ブックの外のバインダの id を書き、結び付く物はその id だけ。
// 種類の定義が onBooks を名乗った種類だけが付き、ロックしたブックにも付けられる
import { expect, test } from "bun:test"
import { USER } from "../../web/src/core/actor"
import type { Annotation, Annotations } from "../../web/src/core/annotation"
import { bookAnnotationsIn } from "../../web/src/core/book-annotation"
import { bulkActionOf, performBulk } from "../../web/src/core/bulk"
import type { Library } from "../../web/src/core/folders"
import { performIn, permittedIn, type World } from "../../web/src/core/perform-world"
import type { AnyPage } from "../../web/src/core/schema/book"
import { DRAWING, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { actionCtx, CORE_CATALOG, joinedWorkroom, libraryWith, newStore, sequence } from "../support"

const NOTE_ADD = "@matomezu/base:note-add"
const NOTE_READ = "@matomezu/base:note-read"
const NOTE = "@matomezu/base:note"

// 参加した AI のワークルーム ROOM と、空室 EMPTY の在るレコード
const store = newStore()
const ROOM = joinedWorkroom(store)
const EMPTY = (store.actions.perform as unknown as (id: string, args: unknown) => { result: { workroom: string } })(
  "@matomezu/base:workroom-add",
  { name: "空き", bird: "@matomezu/base:bird-kind-inko" },
).result.workroom

const ctxOf = (actor: unknown = USER) =>
  ({ ...actionCtx({ now: "2026-12-09T00:00:00.000Z" }), actor }) as unknown as Parameters<typeof performIn>[4]

const slide = (id: string, title: string) => testPage(SLIDE, id, { title }) as AnyPage

// ブック b1（ページ p1）と、書庫ホームの直下のバインダ n1（スライド s1）の書庫
const library = (locked = false): Library =>
  libraryWith(
    [
      {
        ...testBook("b1", "ブック", [testPage(DRAWING, "p1", { title: "1" }) as AnyPage]),
        ...(locked ? { locked } : {}),
      },
    ],
    [testBinder("n1", "束", SLIDE, slide("s1", "1"))],
  )

const worldOf = (lib: Library = library(), books: Annotations = {}): World => ({
  ...lib,
  settings: store.state.getState().settings,
  annotations: {},
  records: store.state.getState().records,
  counters: store.state.getState().counters,
  bookAnnotations: bookAnnotationsIn(books),
  allBookAnnotations: () => books,
})

const noteOn = (on: string, id = "a1", props: object = {}): Annotation => ({
  id,
  annotation: NOTE,
  anchors: [on],
  props: {
    workroom: ROOM,
    text: "見て",
    bubble: true,
    addedAt: "2026-12-09T00:00:00.000Z",
    removeOnRead: false,
    ...props,
  },
})

const add = (world: World, on: string, anchors: unknown = [on]) =>
  performIn(world, NOTE_ADD, { workroom: ROOM, anchors, text: "見て", removeOnRead: false }, { book: on }, ctxOf())

test("ブックとブックの外のバインダそれ自身に伝言を付けると、その id の並びを返す", () => {
  for (const on of ["b1", "n1"]) {
    const done = add(worldOf(), on)
    if (!done.ok) throw new Error(JSON.stringify(done))
    expect(done.bookAnnotations).toEqual({
      [on]: [
        {
          id: expect.any(String),
          annotation: NOTE,
          anchors: [on],
          props: expect.objectContaining({ workroom: ROOM, text: "見て" }),
        },
      ],
    })
    expect(done.annotations).toBeUndefined()
  }
})

test("ロックしたブックにも付けられる", () => {
  expect(add(worldOf(library(true)), "b1").ok).toBe(true)
})

test("中の物・ほかの id・スパンには付けられず、無いブック・ブックの中のページは no-book", () => {
  const world = worldOf()
  expect(add(world, "b1", ["p1"]).ok).toBe(false)
  expect(add(world, "b1", ["n1"]).ok).toBe(false)
  expect(add(world, "b1", [{ field: "title", from: 0, to: 1 }]).ok).toBe(false)
  const none = add(world, "nothing")
  expect(none.ok ? undefined : none.reason).toBe("no-book")
  const page = add(world, "p1")
  expect(page.ok ? undefined : page.reason).toBe("no-book")
})

test("onBooks を名乗らない種類は付けられない（行う前の問いも同じ）", () => {
  const catalog = {
    ...CORE_CATALOG,
    annotations: new Map(
      [...CORE_CATALOG.annotations].map(([id, def]) => [id, id === NOTE ? { ...def, onBooks: undefined } : def]),
    ),
  }
  const ctx = { ...ctxOf(), catalog }
  const args = { workroom: ROOM, anchors: ["b1"], text: "見て", removeOnRead: false }
  expect(performIn(worldOf(), NOTE_ADD, args, { book: "b1" }, ctx).ok).toBe(false)
  expect(permittedIn(worldOf(), NOTE_ADD, args, { book: "b1" }, ctx).ok).toBe(false)
  expect(permittedIn(worldOf(), NOTE_ADD, args, { book: "b1" }, ctxOf()).ok).toBe(true)
})

test("付いている伝言を既読にでき、バルクの中で付けた物があとのアクションから見える", () => {
  const read = performIn(
    worldOf(library(), { b1: [noteOn("b1")] }),
    NOTE_READ,
    { note: "a1" },
    { book: "b1" },
    ctxOf({ kind: "ai", workroom: { id: ROOM } }),
  )
  if (!read.ok) throw new Error(JSON.stringify(read))
  expect((read.bookAnnotations?.b1?.[0]?.props as { readAt?: string } | undefined)?.readAt).toBeDefined()

  const newId = sequence("x")
  const step = (action: string, args: unknown, on: unknown, fill?: unknown) =>
    bulkActionOf({ action, args, on, ...(fill ? { fill } : {}) } as never, newId, "2026-12-09T00:00:00.000Z")
  const done = performBulk(
    worldOf(),
    [
      step(NOTE_ADD, { workroom: ROOM, anchors: ["n1"], text: "1", removeOnRead: false }, { book: "n1" }),
      step("@matomezu/base:note-remove", {}, { book: "n1" }, [{ into: "args.note", result: 0, path: "note" }]),
    ],
    ctxOf(),
  )
  if (!done.ok) throw new Error(JSON.stringify(done))
  expect(done.bookAnnotations).toEqual({ n1: [] })
})

test("ワークルームが消えると、そのワークルームに送ったブックの伝言も同じ書き込みで消える", () => {
  const world = worldOf(library(), {
    b1: [noteOn("b1", "a1", { workroom: EMPTY }), noteOn("b1", "a2")],
    n1: [noteOn("n1", "a3", { workroom: EMPTY })],
  })
  const done = performIn(world, "@matomezu/base:workroom-remove", {}, { record: EMPTY }, ctxOf())
  if (!done.ok) throw new Error(JSON.stringify(done))
  expect(done.bookAnnotations).toEqual({ b1: [noteOn("b1", "a2")], n1: [] })
})

test("ブック・バインダがブックのアノテーションを持てなくなると、その伝言を同じ書き込みで消す", () => {
  const notes = { b1: [noteOn("b1")], n1: [noteOn("n1", "a2")] }
  const cases: [string, string, unknown, Annotations][] = [
    ["ブックをゴミ箱へ", "@matomezu/base:entry-trash", { entry: "b1" }, { b1: [] }],
    ["バインダをゴミ箱へ", "@matomezu/base:entry-trash", { entry: "n1" }, { n1: [] }],
    ["バインダをブックの中へ", "@matomezu/base:entry-move", { entry: "n1", into: "b1" }, { n1: [] }],
  ]
  for (const [name, action, args, expected] of cases) {
    const done = performIn(worldOf(library(), notes), action, args, undefined, ctxOf())
    if (!done.ok) throw new Error(`${name}: ${JSON.stringify(done)}`)
    expect([name, done.bookAnnotations]).toEqual([name, expected])
  }
  // 名前を変えただけでは消さない
  const renamed = performIn(
    worldOf(library(), notes),
    "@matomezu/base:entry-rename",
    { entry: "b1", title: "別" },
    undefined,
    ctxOf(),
  )
  expect(renamed.ok && renamed.bookAnnotations).toBeUndefined()
})

// 書き込みで新しく指したアセット（付箋の画像）は、在るかの読み口（常駐）があれば、在る物だけを通す。
// 機能台帳に無い種類（外したプラグイン）のアノテーションが付いていても、ほかの付箋の書き込みは止めない
test("ブックの付箋の画像: ホストに無い画像は断る。外したプラグインの付箋が付いていても、ほかの付箋は付けられる", () => {
  const HERE = "a".repeat(64)
  const GONE = "b".repeat(64)
  const gone: Annotation = { id: "g1", annotation: "@ex/gone:pin", anchors: ["b1"], props: {} }
  const world = { ...worldOf(library(), { b1: [gone] }), hasAsset: (id: string) => id === HERE }
  const withImage = (asset: string) =>
    performIn(
      world,
      NOTE_ADD,
      { workroom: ROOM, anchors: ["b1"], text: "見て", removeOnRead: false, images: [asset] },
      { book: "b1" },
      ctxOf(),
    )
  expect(withImage(HERE).ok).toBe(true)
  const refused = withImage(GONE) as { ok: boolean; detail?: string }
  expect(refused.ok).toBe(false)
  expect(refused.detail).toContain("which is not on this host")
})
