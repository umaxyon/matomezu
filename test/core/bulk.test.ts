// アクションバルク（core/bulk.ts の performBulk）: 順に行い、変わった物を 1 つに合わせる。どれかが断られたら何も変えない。前のアクションが書いたレコードは、あとのアクションから見える
import { expect, test } from "bun:test"
import { USER } from "../../web/src/core/actor"
import {
  type BulkAction,
  bulkActionOf,
  laterThan,
  localDateOf,
  performBulk,
  withResults,
} from "../../web/src/core/bulk"
import type { World } from "../../web/src/core/perform-world"
import { sourceOf } from "../../web/src/core/record-source"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { MAIL } from "../../web/src/plugins/base/mail"
import { worldOf } from "../../web/src/store/world"
import { CORE_CATALOG, newStore, sequence } from "../support"

const CTX = {
  catalog: CORE_CATALOG,
  controlCenter: BUILTIN_CONTROL_CENTER,
  lang: "ja" as const,
  actor: USER,
}
const ids = sequence("n")
const step = (action: string, args: unknown, on?: BulkAction["on"]): BulkAction => ({
  action,
  args,
  ...(on ? { on } : {}),
  newId: ids,
  now: "2026-11-17T00:00:00.000Z",
  today: "2026-11-17",
})
const X: Record<string, number> = { 一: 100, 二: 400 }
const place = (caption: string) =>
  step(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: X[caption] ?? 100, y: 100 }, props: { caption } },
    { page: "p1" },
  )
const send = (title: string) => step("@matomezu/base:mail-send", { from: "test", title })
const world = (): World => worldOf(newStore().state.getState())
const itemsIn = (row: unknown) =>
  ((row as { items?: { props: { caption: string } }[] }).items ?? []).map(i => i.props.caption)

test("ページを変えるアクションとレコードを作るアクションは、順に行い、ページは最後の後、レコードは作った物を 1 つの結果に合わせる", () => {
  const done = performBulk(world(), [place("一"), place("二"), send("届いた")], CTX)
  if (!done.ok) throw new Error(done.reason)
  expect(done.results.length).toBe(3)
  expect(itemsIn(done.changes?.pages.p1)).toEqual(["一", "二"])
  expect(done.records?.map(r => r.subject)).toEqual([MAIL.id])
  expect(JSON.stringify(done.records?.[0]?.record)).toContain("届いた")
})

test("途中の 1 つが断られたら、何番目かと断りを返し、前のアクションの変更も返さない", () => {
  const done = performBulk(
    world(),
    [place("一"), step("@matomezu/base:page-update", { title: "x" }, { page: "无" })],
    CTX,
  )
  expect(done).toMatchObject({ ok: false, reason: "no-page", at: 1 })
  expect("changes" in done).toBe(false)
})

test("バルクの中で作って消したページは、変更に持たない", () => {
  const fixed = (id: string) => () => id
  const add = {
    ...step("@matomezu/base:page-add", { type: "@matomezu/drawing:drawing" }, { book: "b1" }),
    newId: fixed("np"),
  }
  const added = performBulk(world(), [add], CTX)
  if (!added.ok) throw new Error(added.reason)
  const page = (added.results[0] as { page: string }).page
  const both = performBulk(world(), [add, step("@matomezu/base:page-remove", { page }, { book: "b1" })], CTX)
  if (!both.ok) throw new Error(both.reason)
  expect(Object.keys(added.changes?.pages ?? {})).toContain(page)
  expect(Object.keys(both.changes?.pages ?? {})).not.toContain(page)
})

test("前のアクションが作ったレコード・消したレコードは、ホストの読み口（受けたレコードの外から引く）でも、あとのアクションから見える", () => {
  // ホストのエンジンと同じく、受けたレコードは空で、読み口が置き場所（ここでは空）から引く
  const host: World = { ...world(), records: {}, source: sourceOf({}) }
  const sent = performBulk(host, [send("一")], CTX)
  if (!sent.ok) throw new Error(sent.reason)
  const mail = (sent.results[0] as { mail: string }).mail
  // 同じ id の振り方で作り直し、続けて既読にする
  const again = (more: BulkAction[]) => {
    const fixed = [mail]
    return performBulk(host, [{ ...send("一"), newId: () => fixed.shift() ?? ids() }, ...more], CTX)
  }
  const seen = again([step("@matomezu/base:mail-seen", {}, { record: mail })])
  expect(seen.ok).toBe(true)
  if (!seen.ok) return
  expect(seen.records?.length).toBe(1)
  expect(seen.records?.[0]?.record).toMatchObject({ seenAt: expect.any(String) })
  const gone = again([
    step("@matomezu/base:mail-remove", {}, { record: mail }),
    step("@matomezu/base:mail-seen", {}, { record: mail }),
  ])
  expect(gone).toMatchObject({ ok: false, reason: "no-record", at: 2 })
  // 作って消したレコードは、変更に持たない
  const removed = again([step("@matomezu/base:mail-remove", {}, { record: mail })])
  expect(removed.ok).toBe(true)
  expect(removed.ok && removed.records).toBeUndefined()
})

test("断る所 check は、アクションごとにその前と後の世界を受け、断れば何も変えない", () => {
  const seen: number[] = []
  const done = performBulk(world(), [place("一"), place("二")], CTX, (i, before, after) => {
    seen.push(i)
    expect(before).not.toBe(after)
    return i === 1 ? { ok: false as const, reason: "being-edited" as const } : undefined
  })
  expect(seen).toEqual([0, 1])
  expect(done).toMatchObject({ ok: false, reason: "being-edited", at: 1 })
})

test("書庫の履歴に入るアクションが変えたページとフォルダは、library に挙げる（ブックが対象・置き直しのアクションの分は挙げない）", () => {
  const rename = step("@matomezu/base:entry-rename", { entry: "b1", title: "別の名前" })
  const mixed = performBulk(world(), [place("一"), rename], CTX)
  if (!mixed.ok) throw new Error(mixed.reason)
  expect(Object.keys(mixed.changes?.pages ?? {})).toEqual(["p1"])
  // 前と後は、名前を変えたアクションの前と後（ページを足した分は入らない）
  expect(mixed.library?.pages).toEqual({})
  expect(Object.keys(mixed.library?.folders ?? {})).toEqual(["b1"])
  const sides = mixed.library?.folders.b1 as { before: { title: string }; after: { title: string } }
  expect(sides.after.title).toBe("別の名前")
  expect({ ...sides.after, title: sides.before.title }).toEqual(sides.before)
  // ブックが対象のアクションだけなら、持たない
  const inBook = performBulk(world(), [place("一")], CTX)
  expect(inBook.ok && inBook.library).toBeUndefined()
  // 置き直し（書庫が対象で、画面の履歴に入れない）の分も、挙げない
  const revert = step("@matomezu/base:library-revert", {
    pages: {},
    folders: { b1: { fields: { title: { set: "置き直した名前", was: newStore().state.getState().books.b1?.title } } } },
  })
  const reverted = performBulk(world(), [revert], CTX)
  if (!reverted.ok) throw new Error(reverted.reason)
  expect(Object.keys(reverted.changes?.folders ?? {})).toEqual(["b1"])
  expect(reverted.library).toBeUndefined()
})

test("書庫が対象・ブックが対象・書庫が対象の順に同じブックを変えても、library の後の値に、間のブックが対象のアクションの分は入らない", () => {
  const add = step(
    "@matomezu/base:page-add",
    { type: "@matomezu/drawing:drawing", title: "足したページ" },
    { book: "b1" },
  )
  const rename = (title: string) => step("@matomezu/base:entry-rename", { entry: "b1", title })
  const done = performBulk(world(), [rename("一回目"), add, rename("二回目")], CTX)
  if (!done.ok) throw new Error(done.reason)
  const lineupOf = (row: unknown) => (row as { lineup: unknown[] }).lineup
  const sides = done.library?.folders.b1
  if (!sides) throw new Error("no library rows")
  expect((sides.after as { title?: string }).title).toBe("二回目")
  expect(lineupOf(sides.after)).toEqual(lineupOf(sides.before))
  // バルクの全部の後の値には、足したページが入っている
  expect(lineupOf(done.changes?.folders.b1)).toHaveLength(lineupOf(sides.before).length + 1)
})

// 時点の書き方を変えずに、ここの時間帯だけを替えて fn を行う
const inZone = (zone: string, fn: () => void) => {
  const was = process.env.TZ
  process.env.TZ = zone
  try {
    fn()
  } finally {
    if (was === undefined) delete process.env.TZ
    else process.env.TZ = was
  }
}

test("日付（ctx.today）は、時点のここの暦の日付（UTC の日付ではない）", () => {
  inZone("Asia/Tokyo", () => expect(localDateOf("2026-11-18T23:30:00.000Z")).toBe("2026-11-19"))
  inZone("America/Los_Angeles", () => expect(localDateOf("2026-11-19T03:30:00.000Z")).toBe("2026-11-18"))
})

test("続けて決める時点は、時計が後ろへ戻っても同じ時点でも、前の時点の 1ms 後になり、時計が前の時点を越えたら時計のまま", () => {
  const last = "2026-11-18T01:00:10.000Z"
  expect(laterThan(last, "2026-11-18T01:00:08.400Z")).toBe("2026-11-18T01:00:10.001Z")
  expect(laterThan(last, last)).toBe("2026-11-18T01:00:10.001Z")
  expect(laterThan(last, "2026-11-18T01:00:10.002Z")).toBe("2026-11-18T01:00:10.002Z")
})

test("送られた日付は行い直しでもそのまま使い、無ければ同じアクションの時点から決める（時点と日付は同じ時点から）", () => {
  inZone("Asia/Tokyo", () => {
    const sent = { action: "a", args: {}, now: "2026-11-18T23:30:00.000Z" }
    // 画面が決めた日付は、ここの暦と違っても変えない
    expect(bulkActionOf({ ...sent, today: "2026-11-18" }, ids, "2026-12-01T00:00:00.000Z")).toMatchObject({
      now: "2026-11-18T23:30:00.000Z",
      today: "2026-11-18",
    })
    // 日付が無ければ、送られた時点の日付
    expect(bulkActionOf(sent, ids, "2026-12-01T00:00:00.000Z")).toMatchObject({ today: "2026-11-19" })
    // 時点も無ければ、ここで決めた時点とその日付
    expect(bulkActionOf({ action: "a", args: {} }, ids, "2026-11-30T15:00:00.000Z")).toMatchObject({
      now: "2026-11-30T15:00:00.000Z",
      today: "2026-12-01",
    })
  })
})

test("引数の中の {$result, path} は、前のアクションの結果（path をたどった値）に置き換わる。入れ子・並びの中も、並びの番号も指せる", () => {
  const results = [{ page: "np", list: [{ id: "a" }, { id: "b" }] }, "x"]
  expect(
    withResults(
      { page: { $result: 0, path: "page" }, deep: [{ v: { $result: 0, path: "list.1.id" } }], all: { $result: 1 } },
      results,
    ),
  ).toEqual({ args: { page: "np", deep: [{ v: "b" }], all: "x" } })
  // 指す物の無い引数は、そのまま
  expect(withResults({ a: 1, b: [null, "s"] }, results)).toEqual({ args: { a: 1, b: [null, "s"] } })
})

test("前に無い番号（自分・あと・負）、形の違い、たどれない path、結果を返さなかったアクションを指すと断る", () => {
  const results = [{ page: "np" }, undefined]
  const refusedBy = (args: unknown) => "refused" in withResults(args, results)
  expect(refusedBy({ p: { $result: 2 } })).toBe(true)
  expect(refusedBy({ p: { $result: -1 } })).toBe(true)
  expect(refusedBy({ p: { $result: 0.5 } })).toBe(true)
  expect(refusedBy({ p: { $result: "0" } })).toBe(true)
  expect(refusedBy({ p: { $result: 0, path: 1 } })).toBe(true)
  expect(refusedBy({ p: { $result: 0, other: 1 } })).toBe(true)
  expect(refusedBy({ p: { $result: 0, path: "book" } })).toBe(true)
  expect(refusedBy({ p: { $result: 0, path: "page.x" } })).toBe(true)
  expect(refusedBy({ p: { $result: 1 } })).toBe(true)
  expect("refused" in withResults({ p: { $result: 0 } }, [])).toBe(true)
})

test("自由な引数の中でも、$result の鍵を持つ物は前の結果を指す物として扱う", () => {
  expect(withResults({ data: { free: { $result: 0 } } }, [7])).toEqual({ args: { data: { free: 7 } } })
})

test("バルクの中で、前のアクションが作ったページの id を、あとのアクションの引数で指せる。指せなければ、そのアクションの番号で断る", () => {
  const add = step("@matomezu/base:page-add", { type: "@matomezu/drawing:drawing" }, { book: "b1" })
  const remove = (page: unknown) => step("@matomezu/base:page-remove", { page }, { book: "b1" })
  const both = performBulk(world(), [add, remove({ $result: 0, path: "page" })], CTX)
  if (!both.ok) throw new Error(both.reason)
  const page = (both.results[0] as { page: string }).page
  expect(Object.keys(both.changes?.pages ?? {})).not.toContain(page)
  expect(performBulk(world(), [add, remove({ $result: 1, path: "page" })], CTX)).toMatchObject({
    ok: false,
    reason: "refused",
    at: 1,
  })
  // 宛先（on）の中では指せない
  const onRef = step("@matomezu/base:page-remove", { page: "p1" }, {
    book: { $result: 0 },
  } as unknown as BulkAction["on"])
  expect(performBulk(world(), [add, onRef], CTX)).toMatchObject({ ok: false, reason: "refused", at: 1 })
})
