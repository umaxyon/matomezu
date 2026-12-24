// 郵便添付の中身（base の mail/carry.ts）: 書庫の物を、描くのに使う物ごとまとめ、ほかの書庫に新しい id で置く。
// 足りないプラグイン・新しい版・形の壊れた中身は、何も置かずに断る
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { recordCarryFiles } from "../../../web/src/core/assets"
import type { ActionContext } from "../../../web/src/core/def/action"
import { HOME_ID, type Library } from "../../../web/src/core/folders"
import { treeHolds } from "../../../web/src/core/folders-tree"
import { perform } from "../../../web/src/core/perform"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { DOCUMENTS } from "../../../web/src/plugins/base/library/system-folders"
import { MAIL_LETTER } from "../../../web/src/plugins/base/mail/actions"
import {
  cardToSend,
  lackingPlugins,
  MailAttachmentSchema,
  TOGETHER_MAX,
} from "../../../web/src/plugins/base/mail/attachment"
import {
  CARRY_IS_NEWER,
  CARRY_LACKS_PLUGIN,
  CARRY_UNREADABLE,
  packedForMail,
  placedCarried,
} from "../../../web/src/plugins/base/mail/carry"
import { LETTER_BODY_MAX, LETTER_TITLE_MAX } from "../../../web/src/plugins/base/mail/mail"
import { MAIL } from "../../../web/src/plugins/base/mail/subject"
import { DATASETS } from "../../../web/src/plugins/page-types/data/dataset/dataset"
import { CORE_CATALOG, libraryWith, NAMING, sequence } from "../../support"

type Lineup = { lineup: { kind: string; id: string }[]; title?: string }
const act = perform as unknown as (
  library: Library,
  action: string,
  args: object,
  c: object,
) => { ok: boolean; next?: Library; result?: Record<string, string> }
const ctx = (prefix: string) =>
  ({
    catalog: CORE_CATALOG,
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja" as const,
    newId: sequence(prefix),
    now: "2026-12-07T00:00:00.000Z",
    today: "2026-12-07",
    actor: USER,
    naming: NAMING,
  }) as unknown as ActionContext

// ドキュメントとデータセットのシステムフォルダだけの書庫
function emptyLibrary(): Library {
  const base = libraryWith([])
  const home = base.folders[HOME_ID]!
  const folder = (id: string, systemFolder: string) => ({ folderRole: "folder", id, systemFolder, lineup: [] })
  return {
    ...base,
    folders: {
      ...base.folders,
      docs: folder("docs", DOCUMENTS.id),
      sets: folder("sets", DATASETS.id),
      [HOME_ID]: { ...home, lineup: [...home.lineup, ...["docs", "sets"].map(id => ({ kind: "folder", id }))] },
    },
  } as unknown as Library
}

function done(library: Library, action: string, args: object, prefix: string) {
  const out = act(library, action, args, ctx(prefix))
  if (!out.ok || !out.next) throw new Error(JSON.stringify(out))
  return { library: out.next, result: out.result! }
}
const copied = (example: string) => done(emptyLibrary(), "@matomezu/base:example-copy", { example }, "a")

function packed(library: Library, entry: string) {
  const out = packedForMail(CORE_CATALOG, library, entry, [entry])
  if (!("file" in out)) throw new Error(JSON.stringify(out))
  return out
}
const linesOf = (library: Library, id: string) => (library.folders[id] as unknown as Lineup).lineup

const COMPARE = "@matomezu/drawing:compare-options" // グラフのある図面（表のページを使う）

test("グラフのあるページは、使う表のページも一緒に入り、置くと写しどうしがつながる", () => {
  const { library, result } = copied(COMPARE)
  const pack = packed(library, result.page!)
  expect(pack.attachment).toMatchObject({
    kind: "page",
    type: "@matomezu/drawing:drawing",
    pages: 1,
    images: 0,
    together: [{ type: "@matomezu/data:dataset", title: "案の評価" }],
  })
  const placed = placedCarried(emptyLibrary(), pack.file, ctx("b"))
  if ("declined" in placed) throw new Error(placed.declined)
  expect(treeHolds(placed.next)).toBe(true)
  expect(placed.entry.id).not.toBe(result.page)
  const again = packed(placed.next, placed.entry.id)
  const { uses: _, ...rest } = pack.attachment
  expect(again.attachment).toMatchObject(rest)
  // 表はデータセットのフォルダへ、図面は今日の日付のフォルダへ
  expect(linesOf(placed.next, "sets")).toHaveLength(1)
  const [day] = linesOf(placed.next, "docs")
  expect((placed.next.folders[day!.id] as unknown as Lineup).title).toBe("2026-12-07")
  expect(linesOf(placed.next, day!.id).map(e => e.id)).toEqual([placed.entry.id])
})

test("表の行がまだ渡っていなければ、要る物の id を答える。頼んでも無ければ、つながりが切れていると断る", () => {
  const { library, result } = copied(COMPARE)
  const table = linesOf(library, linesOf(library, "sets")[0]!.id)[0]!.id
  const { [table]: _, ...pages } = library.pages
  const without = { ...library, pages } as Library
  expect(packedForMail(CORE_CATALOG, without, result.page!, [result.page!])).toEqual({ needs: [table] })
  expect(packedForMail(CORE_CATALOG, without, result.page!, [result.page!, table])).toEqual({ refused: "broken" })
  expect(packedForMail(CORE_CATALOG, library, "gone", [])).toEqual({ needs: ["gone"] })
  expect(packedForMail(CORE_CATALOG, library, "gone", ["gone"])).toEqual({ refused: "no-entry" })
  // フォルダは添えられない
  expect(packedForMail(CORE_CATALOG, library, "docs", ["docs"])).toEqual({ refused: "no-entry" })
})

test("写せないタイプのページは、一緒に送る物の中にあっても送れない（送れたのに相手が置けない、とならない）", () => {
  const { library, result } = copied(COMPARE)
  const table = linesOf(library, linesOf(library, "sets")[0]!.id)[0]!.id
  const type = [...CORE_CATALOG.pageTypes.values()].find(t => t.duplicatesPages !== true)!.id
  const pages = { ...library.pages, [table]: { ...library.pages[table]!, type } }
  expect(packedForMail(CORE_CATALOG, { ...library, pages } as Library, result.page!, [result.page!])).toEqual({
    refused: "type",
  })
})

test("バインダは中のページごと置く。中のスライド 1 枚だけを送れば、新しいバインダに入れて置く", () => {
  const { library, result } = copied("@matomezu/slide-page:three-points")
  const binder = linesOf(library, result.folder!)[0]!.id
  const whole = placedCarried(emptyLibrary(), packed(library, binder).file, ctx("b"))
  if ("declined" in whole) throw new Error(whole.declined)
  expect(whole.entry.kind).toBe("binder")
  expect(linesOf(whole.next, whole.entry.id)).toHaveLength(1)
  const one = placedCarried(emptyLibrary(), packed(library, result.page!).file, ctx("c"))
  if ("declined" in one) throw new Error(one.declined)
  expect(one.entry.kind).toBe("binder")
  expect(one.entry.id).not.toBe(binder)
  expect(treeHolds(one.next)).toBe(true)
})

test("ブックは参照エントリの指すページも一緒に入り、写しの参照エントリは写しを指す。同じ名前があれば番号を付ける", () => {
  const start = copied(COMPARE)
  const made = done(start.library, "@matomezu/base:book-create", { title: "まとめ" }, "k")
  const book = made.result.book!
  const row = made.library.folders[book] as unknown as Lineup
  const library = {
    ...made.library,
    folders: {
      ...made.library.folders,
      [book]: { ...row, lineup: [{ kind: "reference", id: "ref1", of: { kind: "page", id: start.result.page } }] },
    },
  } as unknown as Library
  const pack = packed(library, book)
  expect(pack.attachment.kind).toBe("book")
  expect(pack.attachment.together).toHaveLength(2) // 参照エントリの指す図面と、その図面が使う表
  const first = placedCarried(emptyLibrary(), pack.file, ctx("b"))
  if ("declined" in first) throw new Error(first.declined)
  const [entry] = linesOf(first.next, first.entry.id) as unknown as { id: string; of: { id: string } }[]
  expect(entry!.id).not.toBe("ref1")
  expect(first.next.pages[entry!.of.id]).toBeDefined()
  expect(entry!.of.id).not.toBe(start.result.page)
  const second = placedCarried(first.next, pack.file, ctx("c"))
  if ("declined" in second) throw new Error(second.declined)
  expect((second.next.folders[second.entry.id] as unknown as Lineup).title).toBe("まとめ 2")
})

test("足りないプラグイン・新しい版・壊れた中身は、何も置かずに断る", () => {
  const { library, result } = copied("@matomezu/flowchart:branch")
  const { file } = packed(library, result.page!)
  const edited = (edit: (body: { main: { page: Record<string, unknown> } }) => void) => {
    const body = JSON.parse(file)
    edit(body)
    return placedCarried(emptyLibrary(), JSON.stringify(body), ctx("b"))
  }
  expect(
    edited(b => {
      b.main.page.type = "someone-tool:board"
    }),
  ).toMatchObject({ kind: CARRY_LACKS_PLUGIN })
  expect(
    edited(b => {
      b.main.page.defVersions = { "@matomezu/flowchart:flowchart": 999 }
    }),
  ).toMatchObject({ kind: CARRY_IS_NEWER })
  expect(
    edited(b => {
      b.main.page.items = "broken"
    }),
  ).toMatchObject({ kind: CARRY_UNREADABLE })
  // 送る側が入れない物（送れないタイプのページ・隠しページ・持ち主を言えない定義）は、相手が書いても置かない
  // 中身は同じまま、タイプだけが写せない物だったとき
  const chart = CORE_CATALOG.pageTypes.get("@matomezu/flowchart:flowchart")!
  const pageTypes = new Map(CORE_CATALOG.pageTypes).set(chart.id, { ...chart, duplicatesPages: undefined } as never)
  expect(placedCarried(emptyLibrary(), file, ctx("b"))).toHaveProperty("entry")
  expect(
    placedCarried(emptyLibrary(), file, { ...ctx("b"), catalog: { ...CORE_CATALOG, pageTypes } } as ActionContext),
  ).toMatchObject({ kind: CARRY_UNREADABLE })
  expect(
    edited(b => {
      b.main.page.hidden = true
    }),
  ).toMatchObject({ kind: CARRY_UNREADABLE })
  expect(
    edited(b => {
      b.main.page.type = "board"
    }),
  ).toMatchObject({ kind: CARRY_UNREADABLE })
  expect(placedCarried(emptyLibrary(), "{}", ctx("b"))).toMatchObject({ kind: CARRY_UNREADABLE })
  expect(placedCarried(emptyLibrary(), "not json", ctx("b"))).toMatchObject({ kind: CARRY_UNREADABLE })
  expect(lackingPlugins(CORE_CATALOG, { "someone-tool:board": 1, "@matomezu/flowchart:flowchart": 999 })).toEqual({
    missing: ["someone-tool"],
    older: ["@matomezu/flowchart"],
  })
})

test("ロックを付けて書かれた中身も、ロックを外して置く", () => {
  const { library, result } = copied(COMPARE)
  const body = JSON.parse(packed(library, result.page!).file)
  body.main.page.locked = true
  const placed = placedCarried(emptyLibrary(), JSON.stringify(body), ctx("b"))
  if ("declined" in placed) throw new Error(placed.declined)
  expect(placed.next.pages[placed.entry.id]).toBeDefined()
  expect(placed.next.pages[placed.entry.id]).not.toHaveProperty("locked")
})

test("一緒に送る物の名前がいくら多くても、送る 1 通は、ほかのホストへ運べる大きさに収まる", () => {
  const long = "あ".repeat(500)
  const uses = Object.fromEntries([...CORE_CATALOG.pageTypes.keys(), ...CORE_CATALOG.items.keys()].map(id => [id, 1]))
  const card = MailAttachmentSchema.parse({
    file: "a".repeat(64),
    kind: "book",
    title: long,
    pages: 9999,
    size: 50 << 20,
    images: 1000,
    together: Array.from({ length: TOGETHER_MAX }, () => ({ type: "@matomezu/data:dataset", title: long })),
    togetherCount: 9999,
    uses,
    attachedAt: "2026-12-07T00:00:00.000Z",
  })
  const args = {
    title: "あ".repeat(LETTER_TITLE_MAX),
    body: "あ".repeat(LETTER_BODY_MAX),
    attachment: cardToSend(card),
  }
  // 封筒の上限（internal/server/peer_message.go の envelopeBodyMax）から、引数の外の分を引いた大きさ
  expect(Buffer.byteLength(JSON.stringify(args))).toBeLessThan((64 - 8) << 10)
})

test("届いた手紙の運搬ファイルは、手紙が在る間は指されている（ほかの種類の郵便の値は見ない）", () => {
  const file = "a".repeat(64)
  const mail = { mail: MAIL_LETTER.id, props: { title: "", body: "", attachment: { file } } }
  expect(recordCarryFiles(CORE_CATALOG, MAIL.id, mail)).toEqual({ ids: [file], sure: true })
  expect(recordCarryFiles(CORE_CATALOG, MAIL.id, { ...mail, mail: "someone:letter" }).ids).toEqual([])
})
