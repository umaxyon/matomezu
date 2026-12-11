// perform の断りの順: 道ごと（ブック・ページ・書庫が対象の道と、ほかのレコードを変えない 4 つの道: ブックの外のページ・ブックの外のバインダ・レコードのアノテーション・ブックのアノテーション）が、
// 認可ステップの止め（denied）→ 引数の形（bad-args）→ run の断り（refused）→ ほかのレコードを変えた断り（refused）の順で返すことを、宛先ごとの表で固める
import { expect, test } from "bun:test"
import { z } from "zod"
import { USER } from "../../web/src/core/actor"
import { bookAnnotationsIn } from "../../web/src/core/book-annotation"
import { performIn, type World } from "../../web/src/core/perform-world"
import { recordAnnotationsIn } from "../../web/src/core/record-annotation"
import type { AnyPage } from "../../web/src/core/schema/book"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { DRAWING, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { CORE_CATALOG, libraryWith, newStore, sequence } from "../support"

const LOCK = "@matomezu/base:lock"
const NOTE = "@matomezu/base:note"
const TICKET = "@matomezu/taskboard:ticket"
const NOTE_ADD = "@matomezu/base:note-add"
const NOTE_GOOD = { workroom: "w", anchors: ["n1"], text: "x", removeOnRead: false }
const SILENT_WORD = "refused it without saying why"

// 表の 1 行は 1 つの道。アクションの対象（target）ごとに、そのまま成り立つ・わけを言わずに断る・ほかのレコードも変えるの 3 つのテスト用アクションを作る
type Row = {
  name: string
  target: "book" | "page" | "library" | "annotations"
  on: unknown
  // 認可ステップが止める宛先（作れない宛先は undefined）
  deniedOn?: unknown
  // 認可ステップが止めるのに、そのアクションの代わりに使うアクション（宛先のロックでは止まらない宛先用）と、その形に合う引数・合わない引数
  denier?: { id: string; good: unknown; bad: unknown }
  // 宛先は同じで、引数が合えば run の許可スコープが止める（引数が合わないと止められないので、止めが先かは確かめない）
  deniedByScope?: true
  // 止める宛先で、引数が形に合わないときの答え（既定は denied。ブックの外のバインダは、引数が合わないと、止めるページを決められない）
  badOnDenied?: string
  // run が others を返したときの断りの文の対象（ほかのレコードを変えない 4 つの道だけ）
  others?: string
  world: () => World
  catalog?: unknown
}

const FAMILY = (target: Row["target"]) => `test:order-${target}`
const idOf = (target: Row["target"], kind: "plain" | "silent" | "others") => `${FAMILY(target)}-${kind}`

const ARGS = z.strictObject({ n: z.number() })
const GOOD = { n: 1 }
const BAD = { n: "x" }

const slide = (id: string, title: string, rest: object = {}) => testPage(SLIDE, id, { title, ...rest }) as AnyPage

// 書庫: 使えるブック b1・ロックしたブック bl（ページ p1・pl）、ブックの外のページ x1・ロックしたページ xl、ブックの外のバインダ n1・ロックしたページを持つバインダ nl
const OUTSIDE_PAGE = testPage(DRAWING, "x1", { title: "外 1" }) as AnyPage
const OUTSIDE_LOCKED = testPage(DRAWING, "xl", { title: "外 2", locked: true }) as AnyPage
const library = () =>
  libraryWith(
    [
      testBook("b1", "ブック", [testPage(DRAWING, "p1", { title: "1" }) as AnyPage]),
      { ...testBook("bl", "ロック", [testPage(DRAWING, "pl", { title: "2" }) as AnyPage]), locked: true },
    ],
    [
      OUTSIDE_PAGE,
      OUTSIDE_LOCKED,
      testBinder("n1", "束", SLIDE, slide("s1", "1")),
      testBinder("nl", "ロック束", SLIDE, slide("s2", "2", { locked: true })),
    ],
  )
const libraryWorld = (): World => ({ ...library(), settings: {}, annotations: {}, records: {}, counters: {} })
const bookNotesWorld = (): World => ({
  ...libraryWorld(),
  bookAnnotations: bookAnnotationsIn({}),
  allBookAnnotations: () => ({}),
})

// レコード（チケット）の状態
const store = newStore()
const perform = store.actions.perform as unknown as (id: string, args: unknown) => { result: Record<string, string> }
const project = perform("@matomezu/taskboard:project-add", { name: "P", prefix: "P-" }).result.project as string
const ticket = perform("@matomezu/taskboard:ticket-add", { project, name: "widget", lane: "unsorted" }).result
  .ticket as string
const recordWorld = (): World => {
  const s = store.state.getState()
  return {
    pages: {},
    folders: {},
    settings: s.settings,
    annotations: {},
    records: s.records,
    counters: s.counters,
    recordAnnotations: recordAnnotationsIn({}),
  }
}

const attachOf = (target: Row["target"]) =>
  target === "book"
    ? { books: true }
    : target === "page"
      ? { pages: true }
      : target === "annotations"
        ? { annotations: [NOTE] }
        : {}

// ほかのレコードを変える run の返り値（next は、受けた物のまま）
const WITH_OTHERS = (given: unknown) => ({
  next: given,
  result: {},
  others: [{ subject: "x", id: "y", next: {} }],
})

// 許可スコープ: ブックは全部のページ、ページはそのページ、書庫は n が 2 ならロックしたブック bl を、それ以外は b1 を変える物、アノテーションは宛先
const scopeOf = (target: Row["target"]) =>
  target === "library"
    ? (args: { n: number }) => ({ books: [{ book: args.n === 2 ? "bl" : "b1", where: {} }], creates: [] })
    : target === "page"
      ? "page"
      : target === "book"
        ? () => ({ allPages: true })
        : undefined

function actionOf(target: Row["target"], kind: "plain" | "silent" | "others") {
  return {
    id: idOf(target, kind),
    title: "@matomezu/base:Change pages",
    aiDescription: "",
    target,
    attach: attachOf(target),
    ...(scopeOf(target) === undefined ? {} : { permissionScope: scopeOf(target) }),
    args: ARGS,
    run: (given: unknown) =>
      kind === "silent" ? null : kind === "others" ? WITH_OTHERS(given) : { next: given, result: {} },
  }
}

const targets: Row["target"][] = ["book", "page", "library", "annotations"]
// 書庫のアクションは、コントロールセンターに並べないと使えない（ブックの外・中のブックやページ・アノテーションの道は、並べなくても行える）
const LIBRARY_IDS = (["plain", "silent", "others"] as const).map(k => idOf("library", k))
const center = CORE_CATALOG.controlCenters.get(BUILTIN_CONTROL_CENTER) as { actions: readonly string[] }
const CENTER = "test:center"
const catalog = {
  ...CORE_CATALOG,
  controlCenters: new Map<string, unknown>([
    ...CORE_CATALOG.controlCenters,
    [CENTER, { ...center, id: CENTER, actions: [...center.actions, ...LIBRARY_IDS] }],
  ]),
  actions: new Map<string, unknown>([
    ...CORE_CATALOG.actions,
    ...targets.flatMap(t => (["plain", "silent", "others"] as const).map(k => [idOf(t, k), actionOf(t, k)] as const)),
  ]),
} as unknown as typeof CORE_CATALOG

const ctxOf = () =>
  ({
    catalog,
    controlCenter: CENTER,
    lang: "en" as const,
    newId: sequence(),
    now: "2026-12-11T00:00:00.000Z",
    today: "2026-12-11",
    actor: USER,
  }) as unknown as Parameters<typeof performIn>[4]

const rows: Row[] = [
  { name: "ブック", target: "book", on: { book: "b1" }, deniedOn: { book: "bl" }, world: libraryWorld },
  { name: "ブックの中のページ", target: "page", on: { page: "p1" }, deniedOn: { page: "pl" }, world: libraryWorld },
  {
    name: "書庫",
    target: "library",
    on: undefined,
    // 変えるブックは引数から決まるので、引数が合わないと認可ステップは止められず、bad-args になる
    deniedByScope: true,
    world: libraryWorld,
  },
  {
    name: "ブックの外のページ",
    target: "page",
    on: { page: "x1" },
    deniedOn: { page: "xl" },
    others: "page",
    world: libraryWorld,
  },
  {
    name: "ブックの外のバインダ",
    target: "book",
    on: { book: "n1" },
    deniedOn: { book: "nl" },
    badOnDenied: "bad-args",
    others: "book",
    world: libraryWorld,
  },
  {
    name: "レコードのアノテーション",
    target: "annotations",
    on: { record: ticket, subject: TICKET },
    // ワークルームが 1 つも無いと、伝言を付けるアクションは認可ステップ（recipient-present）が止める
    denier: { id: NOTE_ADD, good: NOTE_GOOD, bad: { workroom: 1 } },
    deniedOn: { record: ticket, subject: TICKET },
    others: "annotations",
    world: recordWorld,
  },
  {
    name: "ブックのアノテーション",
    target: "annotations",
    on: { book: "b1" },
    // ブックの外のバインダのアノテーションは、中のページに 1 枚ずつ問う（ワークルームが無ければ、伝言を付けるアクションを止める）。
    // ブックのアノテーションを止める認可ステップは、ロックを含め、引数に依らず止める物が無い
    denier: { id: NOTE_ADD, good: NOTE_GOOD, bad: { workroom: 1 } },
    deniedOn: { book: "n1" },
    others: "annotations",
    world: bookNotesWorld,
  },
]

const run = (row: Row, kind: "plain" | "silent" | "others", args: unknown, on: unknown = row.on) =>
  performIn(row.world(), idOf(row.target, kind), args, on as never, ctxOf())

for (const row of rows) {
  test(`断りの順: ${row.name}`, () => {
    // 引数が形に合わなければ bad-args
    expect(run(row, "plain", BAD)).toMatchObject({ ok: false, reason: "bad-args" })
    // run がわけを言わずに断ったら refused
    expect(run(row, "silent", GOOD)).toMatchObject({
      ok: false,
      reason: "refused",
      detail: expect.stringContaining(`${idOf(row.target, "silent")} ${SILENT_WORD}`),
    })
    // ほかのレコードを変えない 4 つの道は、run が others を返したら refused
    if (row.others)
      expect(run(row, "others", GOOD)).toMatchObject({
        ok: false,
        reason: "refused",
        detail: expect.stringContaining(`the rule that an action on ${row.others} changes no other records`),
      })
    // 認可ステップが止める宛先は、引数が形に合わなくても denied が先
    if (row.deniedOn !== undefined) {
      const stopped = { ok: false, reason: "denied" }
      const id = row.denier?.id ?? idOf(row.target, "plain")
      const ask = (args: unknown) => performIn(row.world(), id, args, row.deniedOn as never, ctxOf())
      expect(ask(row.denier?.good ?? GOOD)).toMatchObject(stopped)
      expect(ask(row.denier?.bad ?? BAD)).toMatchObject({ ok: false, reason: row.badOnDenied ?? "denied" })
    }
    if (row.deniedByScope) {
      expect(run(row, "plain", { n: 2 })).toMatchObject({ ok: false, reason: "denied", permission: LOCK })
    }
  })
}
