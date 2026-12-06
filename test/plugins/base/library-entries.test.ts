// 書庫のエントリのアクション: folder-create はフォルダを作り、entry-move は動かし（同じ名前は断るか、番号を付ける）、entry-rename は名前を変え、
// book-create の into は置くフォルダを決める。フォルダは、中身ごとゴミ箱に出入りし、消える。ロックした物は動かせるが、名前は変えられず、フォルダごとでもゴミ箱に入らない

import { expect, test } from "bun:test"
import { HOME_ID, TRASH_ID } from "../../../web/src/core/folders"
import { idInText } from "../../../web/src/core/id-in-text"
import { numbered, REMOVES, removeCheck, unreadHolderDeclined } from "../../../web/src/plugins/base/library/entries"
import { FOLDER_CREATE } from "../../../web/src/plugins/base/library/entry-move"
import { yardWorld } from "../../backyard"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { libraryWith, NAMING, newStore } from "../../support"

const NOW = "2026-11-18T01:00:00.000Z"
const taken = { ok: false, reason: "refused", kind: "title-taken" }

function setup() {
  const store = newStore({ now: () => NOW })
  const { perform } = store.actions
  const lineup = (id: string) => store.state.getState().folders[id]?.lineup.map(r => r.id)
  const title = (id: string) => (store.state.getState().folders[id] as { title?: string } | undefined)?.title
  const folder = (name: string, into?: string) => {
    const done = perform(FOLDER_CREATE.id, { title: name, into: into ?? HOME_ID })
    if (!done.ok) throw new Error(`folder-create ${name}: ${JSON.stringify(done)}`)
    return (done.result as { folder: string }).folder
  }
  const book = (name: string, into?: string) => {
    const done = perform("@matomezu/base:book-create", { into: HOME_ID, title: name, ...(into ? { into } : {}) })
    if (!done.ok) throw new Error(`book-create ${name}: ${JSON.stringify(done)}`)
    return (done.result as { book: string }).book
  }
  return { store, perform, lineup, title, folder, book }
}

test("folder-create は書庫ホームか言ったフォルダの末尾にフォルダを作る。同じ名前・ブックの中・無いフォルダは断る", () => {
  const { perform, lineup, folder } = setup()
  const a = folder("仕事")
  expect(lineup(HOME_ID)?.at(-1)).toBe(a)
  const b = folder("2026", a)
  expect(lineup(a)).toEqual([b])
  expect(perform("@matomezu/base:folder-create", { title: "仕事", into: HOME_ID })).toMatchObject(taken)
  expect(folder("仕事", a)).toBeString()
  expect(perform("@matomezu/base:folder-create", { title: "x", into: "b1" }).ok).toBe(false)
  expect(perform("@matomezu/base:folder-create", { title: "x", into: "nowhere" }).ok).toBe(false)
  expect(perform("@matomezu/base:folder-create", { title: "x", into: TRASH_ID }).ok).toBe(false)
})

test("book-create の into は、そのフォルダの先頭（at が last なら末尾）にブックを置く（書庫ホームには並ばない）", () => {
  const { perform, lineup, folder, book } = setup()
  const a = folder("仕事")
  const made = book("議事録", a)
  expect(lineup(a)).toEqual([made])
  expect(lineup(HOME_ID)).not.toContain(made)
  const first = book("週報", a)
  expect(lineup(a)).toEqual([first, made])
  const done = perform("@matomezu/base:book-create", { title: "月報", into: a, at: "last" })
  expect(lineup(a)).toEqual([first, made, done.ok ? (done.result as { book: string }).book : ""])
  // into を言わなければ書庫ホームの先頭か末尾
  const top = book("一番前")
  expect(lineup(HOME_ID)?.[0]).toBe(top)
  const tail = perform("@matomezu/base:book-create", { into: HOME_ID, title: "一番後ろ", at: "last" })
  expect(lineup(HOME_ID)?.at(-1)).toBe(tail.ok ? (tail.result as { book: string }).book : "")
})

test("entry-move はブックとフォルダを別のフォルダへ動かし、同じフォルダの中で並べ替える。自分の中・ブックの中・ゴミ箱へは動かせない", () => {
  const { store, perform, lineup, folder } = setup()
  const a = folder("仕事")
  const b = folder("私用")
  expect(perform("@matomezu/base:entry-move", { entry: "b1", into: a }).ok).toBe(true)
  expect(lineup(a)).toEqual(["b1"])
  expect(lineup(HOME_ID)).not.toContain("b1")
  expect(perform("@matomezu/base:entry-move", { entry: b, into: a, index: 0 }).ok).toBe(true)
  expect(lineup(a)).toEqual([b, "b1"])
  expect(perform("@matomezu/base:entry-move", { entry: "b1", into: a, index: 0 }).ok).toBe(true)
  expect(lineup(a)).toEqual(["b1", b])
  expect(perform("@matomezu/base:entry-move", { entry: a, into: b }).ok).toBe(false)
  expect(perform("@matomezu/base:entry-move", { entry: b, into: "b1" }).ok).toBe(false)
  expect(perform("@matomezu/base:entry-move", { entry: b, into: TRASH_ID }).ok).toBe(false)
  expect(perform("@matomezu/base:entry-move", { entry: HOME_ID, into: a }).ok).toBe(false)
  // ブックの中のページは、ゴミ箱に直には入らない（ブックの外のページにしてから入れる）
  const page = store.state.getState().folders.b1?.lineup[0]?.id as string
  expect(perform("@matomezu/base:entry-trash", { entry: page }).ok).toBe(false)
  expect(perform("@matomezu/base:entry-move", { entry: page, into: b }).ok).toBe(true)
  expect(perform("@matomezu/base:entry-trash", { entry: page }).ok).toBe(true)
})

test("entry-move は、先に同じ名前が在れば断る。onConflict が number なら、番号を付けた名前で入れ、その名前を返す", () => {
  const { perform, title, folder, book } = setup()
  const a = folder("仕事")
  const inside = book("議事録", a)
  const outside = book("議事録")
  expect(perform("@matomezu/base:entry-move", { entry: outside, into: a })).toMatchObject(taken)
  expect(perform("@matomezu/base:entry-move", { entry: outside, into: a, onConflict: "number" })).toEqual({
    ok: true,
    result: { title: "議事録 2" },
  })
  expect(title(outside)).toBe("議事録 2")
  expect(title(inside)).toBe("議事録")
})

test("entry-rename はブックとフォルダの名前を変える。同じフォルダに同じ名前が在れば断る", () => {
  const { perform, title, folder, book } = setup()
  const a = folder("仕事")
  const made = book("議事録")
  expect(perform("@matomezu/base:entry-rename", { entry: a, title: "しごと" }).ok).toBe(true)
  expect(title(a)).toBe("しごと")
  expect(perform("@matomezu/base:entry-rename", { entry: made, title: "記録" }).ok).toBe(true)
  expect(title(made)).toBe("記録")
  expect(perform("@matomezu/base:entry-rename", { entry: made, title: "しごと" })).toMatchObject(taken)
  expect(perform("@matomezu/base:entry-rename", { entry: HOME_ID, title: "x" }).ok).toBe(false)
})

test("ロックしたブックは動かせる。名前は変えられず、入れているフォルダごとでもゴミ箱に入らない", () => {
  const { perform, lineup, folder } = setup()
  const a = folder("仕事")
  perform("@matomezu/base:book-lock", {}, { book: "b1" })
  expect(perform("@matomezu/base:entry-move", { entry: "b1", into: a }).ok).toBe(true)
  expect(lineup(a)).toEqual(["b1"])
  const denied = { ok: false, reason: "denied", permission: "@matomezu/base:lock", book: "b1" } as const
  expect(perform("@matomezu/base:entry-rename", { entry: "b1", title: "x" })).toEqual(denied)
  expect(perform("@matomezu/base:entry-trash", { entry: a })).toEqual(denied)
  // フォルダの名前だけを変えるときは、どのブックにも問わない
  expect(perform("@matomezu/base:entry-rename", { entry: a, title: "しごと" }).ok).toBe(true)
  const b = folder("私用")
  expect(perform("@matomezu/base:entry-move", { entry: a, into: b }).ok).toBe(true)
})

test("フォルダは中身ごとゴミ箱に入り、戻り、消える。戻す先に同じ名前が在れば断り、number なら番号を付ける", () => {
  const { store, perform, lineup, title, folder, book } = setup()
  const a = folder("仕事")
  const sub = folder("2026", a)
  const made = book("議事録", sub)
  expect(perform("@matomezu/base:entry-trash", { entry: a }).ok).toBe(true)
  // 時計が同じ時点を返し続けると、窓が決める時点は読むたびに 1ms 進む（4 回目のアクション）
  expect(store.state.getState().folders[TRASH_ID]?.lineup).toEqual([
    { kind: "folder", id: a, trashed: "2026-11-18T01:00:00.003Z", from: [HOME_ID] },
  ])
  expect(made in store.state.getState().books).toBe(false)
  expect(store.state.getState().trash[made]?.title).toBe("議事録")
  expect(perform("@matomezu/base:entry-trash", { entry: sub }).ok).toBe(false)
  const again = folder("仕事")
  expect(perform("@matomezu/base:entry-restore", { entry: a })).toMatchObject(taken)
  expect(perform("@matomezu/base:entry-restore", { entry: a, onConflict: "number" })).toEqual({
    ok: true,
    result: { into: HOME_ID },
  })
  expect(title(a)).toBe("仕事 2")
  expect(lineup(HOME_ID)?.slice(-2)).toEqual([again, a])
  expect(made in store.state.getState().books).toBe(true)
  perform("@matomezu/base:entry-trash", { entry: a })
  expect(perform("@matomezu/base:entry-purge", { entries: [a] }).ok).toBe(true)
  const { folders, pages, trash } = store.state.getState()
  expect([a, sub, made].some(id => id in folders)).toBe(false)
  expect(made in trash).toBe(false)
  expect(folders[TRASH_ID]?.lineup).toEqual([])
  expect(Object.keys(pages).length).toBeGreaterThan(0)
})

test("元いたフォルダが無くなっていれば、その上のフォルダへ戻す", () => {
  const { perform, lineup, folder, book } = setup()
  const a = folder("仕事")
  const sub = folder("2026", a)
  const made = book("議事録", sub)
  perform("@matomezu/base:entry-trash", { entry: made })
  perform("@matomezu/base:entry-trash", { entry: sub })
  expect(perform("@matomezu/base:entry-restore", { entry: made })).toEqual({ ok: true, result: { into: a } })
  expect(lineup(a)).toEqual([made])
})

// 書庫ホーム > ブック b1（p1・バインダ bd〈s2〉）・ページ loose・バインダ lb〈s3〉
const looseWorld = () =>
  libraryWith(
    [testBook("b1", "一", [drawingPage("p1"), testBinder("bd", "束", SLIDE, testPage(SLIDE, "s2", { title: "s2" }))])],
    [
      { ...drawingPage("loose"), title: "外" },
      testBinder("lb", "外の束", SLIDE, testPage(SLIDE, "s3", { title: "s3" })),
    ],
  )

test("numbered は、フォルダが無い・名前を持たない物なら、どちらかを言って断る", () => {
  const library = looseWorld()
  expect(numbered(library, "page", "loose", HOME_ID, NAMING)).toBe(library)
  expect(numbered(library, "page", "loose", "nope", NAMING)).toEqual({
    declined: `into: there is no folder ${idInText("nope")}`,
  })
  expect(numbered(library, "folder", "loose", HOME_ID, NAMING)).toEqual({
    declined: `${idInText("loose")} has no title to number`,
  })
})

test("removeCheck は、消す物（REMOVES）か、消さない訳を 1 つ答える", () => {
  const { folders } = looseWorld()
  expect([
    removeCheck(folders, "p1"),
    removeCheck(folders, "s2"),
    removeCheck(folders, "nope"),
    removeCheck(folders, "loose"),
    removeCheck(folders, "lb"),
    removeCheck(folders, "s3"),
  ]).toEqual([REMOVES, REMOVES, "not-placed", "directly-in-folder", "directly-in-folder", "last-in-binder"])
  expect(removeCheck(yardWorld().folders, "b1")).toBe("in-backyard")
})

test("unreadHolderDeclined は、ブックの中ならそのブックを、ブックの外ならバインダを名指す", () => {
  const { folders } = looseWorld()
  expect(unreadHolderDeclined(folders, "s2", "bd")).toEqual({
    declined: `entry: book ${idInText("b1")} holding ${idInText("s2")} cannot be read`,
  })
  expect(unreadHolderDeclined(folders, "s3", "lb")).toEqual({
    declined: `entry: binder ${idInText("lb")} holding ${idInText("s3")} has a page that cannot be read`,
  })
})

test("entry-move の断りは、当たった決まりだけを言う", () => {
  const { perform, folder } = setup()
  const a = folder("あ")
  expect(perform("@matomezu/base:entry-move", { entry: a, into: "b1" })).toMatchObject({
    ok: false,
    detail: `into: ${idInText("b1")} is a book or a binder, and ${idInText(a)} goes only into the library home or a folder`,
  })
})

test("entry-duplicate は、ブック・フォルダを、写さない種類だと言って断る", () => {
  const { perform, folder } = setup()
  const a = folder("あ")
  expect(perform("@matomezu/base:entry-duplicate", { entry: a })).toMatchObject({
    ok: false,
    detail: `entry: ${idInText(a)} is a folder, which is not duplicated`,
  })
})
