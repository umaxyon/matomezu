// entry-duplicate の写す先（into・index）: バックヤードの中のブック（ワーカーブック）から書庫へ写し出す・書庫からワーカーブックへ写し入れる・ブックごと写す・断る場合
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { enumValuesOf } from "../../../web/src/core/enum"
import { backyardIdOf, HOME_ID } from "../../../web/src/core/folders"
import type { World } from "../../../web/src/core/perform-world"
import { performIn } from "../../../web/src/core/perform-world"
import { TICKETS_HISTORY } from "../../../web/src/plugins/base/library/backyards"
import { MANUAL, ORIGINALS } from "../../../web/src/plugins/manual"
import { roomKey, YARD, yardCtx } from "../../backyard"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { CORE_CATALOG, libraryWith } from "../../support"

// 書庫ホーム > ブック b2（q1・p1 と同じ名前のページ「一枚」）・フォルダ docs。バックヤードにワーカーブック b1（p1「一枚」・バインダ bd〈s1〉）
function world(): World {
  const library = libraryWith([
    testBook("b1", "r1", [
      { ...drawingPage("p1"), title: "一枚" },
      testBinder("bd", "束", SLIDE, testPage(SLIDE, "s1", { title: "s1" })),
    ]),
    testBook("b2", "二", [drawingPage("q1"), { ...drawingPage("q2"), title: "一枚" }]),
  ])
  return {
    pages: library.pages,
    folders: {
      ...library.folders,
      [HOME_ID]: {
        folderRole: "home",
        id: HOME_ID,
        lineup: [
          { kind: "book", id: "b2" },
          { kind: "folder", id: "docs" },
        ],
      },
      docs: { folderRole: "folder", id: "docs", title: "Documents", lineup: [] },
      [YARD]: {
        folderRole: "backyard",
        id: YARD,
        backyard: TICKETS_HISTORY.id,
        lineup: [{ kind: "book", id: "b1", workKey: roomKey("r1") }],
      },
    },
    settings: {},
    annotations: {},
    records: {},
    counters: {},
  }
}

const copy = (args: Record<string, unknown>) =>
  performIn(world(), "@matomezu/base:entry-duplicate", args, undefined, yardCtx(USER))

type Changes = {
  pages?: Record<string, { title?: string } | null>
  folders?: Record<string, { lineup?: { id: string }[]; title?: string; folderRole?: string } | null>
}
const changesOf = (done: ReturnType<typeof copy>): Changes => (done.ok ? (done.changes ?? {}) : {}) as Changes
const lineupOf = (done: ReturnType<typeof copy>, folder: string) =>
  changesOf(done).folders?.[folder]?.lineup?.map(r => r.id)
const entryOf = (done: ReturnType<typeof copy>) => (done.ok ? (done.result as { entry: string }).entry : "")

test("ワーカーブックのページを、書庫のブックへ写し出す。元のブックは変わらず、名前は写す先で重なれば番号を付ける", () => {
  const done = copy({ entry: "p1", into: "b2" })
  expect(done.ok).toBe(true)
  const made = entryOf(done)
  expect(lineupOf(done, "b2")).toEqual(["q1", "q2", made])
  expect(changesOf(done).pages?.[made]?.title).toBe("一枚 2")
  expect(changesOf(done).folders?.b1).toBeUndefined()
})

test("index は写す先の並びの位置（言わなければ末尾）", () => {
  const done = copy({ entry: "p1", into: "b2", index: 0 })
  expect(lineupOf(done, "b2")).toEqual([entryOf(done), "q1", "q2"])
})

test("名前が重ならない先へは、元の名前のまま写す", () => {
  const done = copy({ entry: "bd", into: "b2" })
  expect(done.ok).toBe(true)
  const made = entryOf(done)
  expect(lineupOf(done, "b2")).toEqual(["q1", "q2", made])
  expect(changesOf(done).folders?.[made]).toMatchObject({ folderRole: "binder", title: "束" })
})

test("まとまるタイプのページをフォルダへ写すと、そのページだけのバインダを作り binder で返す", () => {
  const done = copy({ entry: "s1", into: "docs" })
  expect(done.ok).toBe(true)
  const { entry, binder } = done.ok ? (done.result as { entry: string; binder: string }) : { entry: "", binder: "" }
  expect(lineupOf(done, "docs")).toEqual([binder])
  expect(changesOf(done).folders?.[binder]?.lineup?.map(r => r.id)).toEqual([entry])
  expect(changesOf(done).pages?.[entry]?.title).toBe("s1")
})

test("ワーカーブックをブックごと、書庫のフォルダへ写す", () => {
  const done = copy({ entry: "b1", into: "docs" })
  expect(done.ok).toBe(true)
  const made = entryOf(done)
  expect(lineupOf(done, "docs")).toEqual([made])
  expect(changesOf(done).folders?.[made]).toMatchObject({ folderRole: "book", title: "r1" })
  expect(changesOf(done).folders?.[YARD]).toBeUndefined()
})

test("書庫のページを、ワーカーブックの中へ写し入れる", () => {
  const done = copy({ entry: "q1", into: "b1" })
  expect(done.ok).toBe(true)
  expect(lineupOf(done, "b1")).toEqual(["p1", "bd", entryOf(done)])
})

test("写す先が元の入れ物の元のすぐ後ろなら、into を言わないときと同じ", () => {
  const done = copy({ entry: "q1", into: "b2", index: 1 })
  const beside = copy({ entry: "q1" })
  expect(done).toEqual(beside)
})

test("バックヤードそのもの・ブックをブックへ・ゴミ箱・無い先へは写さない。index だけも断る", () => {
  const detail = (args: Record<string, unknown>) => {
    const done = copy(args)
    return done.ok ? "ok" : (done as { detail?: string }).detail
  }
  expect(detail({ entry: "b2", into: YARD })).toContain("is a backyard")
  expect(detail({ entry: "p1", into: YARD })).toContain("is a backyard")
  expect(copy({ entry: "b2", into: "b1" }).ok).toBe(false)
  expect(copy({ entry: "p1", into: "nowhere" }).ok).toBe(false)
  expect(detail({ entry: "p1", index: 0 })).toContain("give into too")
})

test("into を言わなければ、ワーカーブックの中で元のすぐ後ろに写す", () => {
  const done = copy({ entry: "p1" })
  expect(lineupOf(done, "b1")).toEqual(["p1", entryOf(done), "bd"])
})

test("写す先のブックがロックされていれば、写し入れるのを断る（元のブックのロックは止めない）", () => {
  const locked = (book: string) => {
    const w = world()
    return { ...w, folders: { ...w.folders, [book]: { ...w.folders[book], locked: true } } } as World
  }
  const into = performIn(
    locked("b2"),
    "@matomezu/base:entry-duplicate",
    { entry: "p1", into: "b2" },
    undefined,
    yardCtx(USER),
  )
  expect(into.ok).toBe(false)
  const from = performIn(
    locked("b2"),
    "@matomezu/base:entry-duplicate",
    { entry: "q1", into: "b1" },
    undefined,
    yardCtx(USER),
  )
  expect(from).toMatchObject({ ok: true })
})

test("開けないバックヤードのブック（配布元の値が無いマニュアル）からは写し出さず、そこへも写し入れない", () => {
  const w = world()
  const yard = backyardIdOf(ORIGINALS.id)
  const m = libraryWith([testBook("m1", "手引き", [drawingPage("mp")])])
  const hidden = {
    ...w,
    pages: { ...w.pages, ...m.pages },
    folders: {
      ...w.folders,
      m1: m.folders.m1,
      [yard]: {
        folderRole: "backyard",
        id: yard,
        backyard: ORIGINALS.id,
        lineup: [{ kind: "book", id: "m1", workKey: { subject: MANUAL.id, id: "@nobody/none:gone" } }],
      },
    },
  } as World
  const run = (args: Record<string, unknown>) =>
    performIn(hidden, "@matomezu/base:entry-duplicate", args, undefined, yardCtx(USER))
  expect(run({ entry: "mp", into: "docs" }).ok).toBe(false)
  expect(run({ entry: "m1", into: "docs" }).ok).toBe(false)
  expect(run({ entry: "q1", into: "m1" }).ok).toBe(false)
})

test("開けるマニュアル（配布元の値が在る）からは書庫へ写し出せる。マニュアルの中へは、読むだけの認可ステップが写し入れを断る", () => {
  const w = world()
  const yard = backyardIdOf(ORIGINALS.id)
  const value = [...enumValuesOf(CORE_CATALOG, MANUAL.id)][0]?.id as string
  const m = libraryWith([testBook("m1", "手引き", [drawingPage("mp")])])
  const shown = {
    ...w,
    pages: { ...w.pages, ...m.pages },
    folders: {
      ...w.folders,
      m1: m.folders.m1,
      [yard]: {
        folderRole: "backyard",
        id: yard,
        backyard: ORIGINALS.id,
        lineup: [{ kind: "book", id: "m1", workKey: { subject: MANUAL.id, id: value } }],
      },
    },
  } as World
  const run = (args: Record<string, unknown>) =>
    performIn(shown, "@matomezu/base:entry-duplicate", args, undefined, yardCtx(USER))
  expect(run({ entry: "mp", into: "b2" })).toMatchObject({ ok: true })
  expect(run({ entry: "m1", into: "docs" })).toMatchObject({ ok: true })
  expect(run({ entry: "q1", into: "m1" }).ok).toBe(false)
})
