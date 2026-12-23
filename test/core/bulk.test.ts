// アクションバルク（core/bulk.ts の performBulk）: 順に行い、変わった物を 1 つに合わせる。どれかが断られたら何も変えない。前のアクションが書いたレコードは、あとのアクションから見える
import { expect, test } from "bun:test"
import { USER } from "../../web/src/core/actor"
import { type BulkAction, bulkActionOf, filled, laterThan, localDateOf, performBulk } from "../../web/src/core/bulk"
import type { World } from "../../web/src/core/perform-world"
import { sourceOf } from "../../web/src/core/record-source"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { MAIL } from "../../web/src/plugins/base/mail"
import { IMAGE, IMAGES } from "../../web/src/plugins/page-types/image/image"
import { worldOf } from "../../web/src/store/world"
import { CORE_CATALOG, newStore, sequence, settleIn } from "../support"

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
// 置く箱の名前ごとの x（どの箱かは置いた所で見分ける）
const X: Record<string, number> = { 一: 100, 二: 400 }
const place = (name: string) =>
  step(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: X[name] ?? 100, y: 100 } },
    { page: "p1" },
  )
const send = (title: string) => step("@matomezu/base:mail-send", { from: "test", title })
const world = (): World => worldOf(newStore().state.getState())
const itemsIn = (row: unknown) =>
  ((row as { items?: { x: number }[] }).items ?? []).map(i => Object.keys(X).find(k => X[k] === i.x))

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

// 常駐の world は、アクションが要るブックの分のページだけを持ち、書庫に在るかとアセットが在るかは読み口で答える
const SCRAP_BOX = "@matomezu/scrap:shape-scrap-box"
const placeScrap = (page: string) =>
  step(
    "@matomezu/paper:item-place",
    { item: SCRAP_BOX, props: { page, area: { x: 0, y: 0, w: 100, h: 100 }, scale: 1 } },
    { page: "p1" },
  )

test("別のブックのページを指す書き込みを続けて並べても、書庫に在るかの読み口で確かめる", () => {
  const host: World = { ...world(), hasPage: id => id === "far1" || id === "far2" }
  // 前から指していたページは確かめないので、違うページを指す
  expect(performBulk(host, [placeScrap("far1"), placeScrap("far2")], CTX)).toMatchObject({ ok: true })
  expect(performBulk(host, [placeScrap("far1"), placeScrap("nowhere")], CTX)).toMatchObject({
    ok: false,
    reason: "refused",
    detail: expect.stringContaining("which is not in the library"),
    at: 1,
  })
})

test("バルクの中で先に消したページは、読み口がバルクの前の様子で在ると答えても、あとのアクションから指せない。先に作ったページは指せる", () => {
  const host: World = { ...world(), hasPage: id => id in world().pages }
  const add = {
    ...step("@matomezu/base:page-add", { type: "@matomezu/drawing:drawing" }, { book: "b1" }),
    newId: () => "np",
  }
  const made = performBulk(host, [add], CTX)
  if (!made.ok) throw new Error(made.reason)
  const page = (made.results[0] as { page: string }).page
  expect(performBulk(host, [add, placeScrap(page)], CTX).ok).toBe(true)
  // 前から在ったページ page を消す
  const had: World = {
    ...host,
    pages: { ...host.pages, ...(made.changes?.pages as World["pages"]) },
    folders: { ...host.folders, ...(made.changes?.folders as World["folders"]) },
    hasPage: () => true,
  }
  const remove = step("@matomezu/base:page-remove", { page }, { book: "b1" })
  expect(performBulk(had, [placeScrap(page), remove], CTX).ok).toBe(true)
  expect(performBulk(had, [remove, placeScrap(page)], CTX)).toMatchObject({
    ok: false,
    reason: "refused",
    detail: expect.stringContaining("which is not in the library"),
    at: 1,
  })
})

test("前のアクションがページを変えたあとも、在らない画像を指す書き込みは断る", () => {
  const HERE = "a".repeat(64)
  const GONE = "b".repeat(64)
  const store = newStore()
  settleIn(store)
  const settled = worldOf(store.state.getState())
  const folder = Object.values(settled.folders).find(f => "systemFolder" in f && f.systemFolder === IMAGES.id)?.id
  const host: World = { ...settled, hasAsset: id => id === HERE }
  const image = (asset: string) =>
    step("@matomezu/base:page-create", { folder, type: IMAGE.id, fields: { asset, width: 40, height: 20 } })
  expect(performBulk(host, [place("一"), image(HERE)], CTX)).toMatchObject({ ok: true })
  expect(performBulk(host, [place("一"), image(GONE)], CTX)).toMatchObject({
    ok: false,
    reason: "refused",
    detail: expect.stringContaining("which is not on this host"),
    at: 1,
  })
})

test("断る所 check は、アクションごとにその前と後の状態を受け、断れば何も変えない", () => {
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

test("fill は、前のアクションの結果（path をたどった値）を、引数の場所（入れ子・並びの中も）か宛先に入れる", () => {
  const results = [{ page: "np", list: [{ id: "a" }, { id: "b" }] }, "x"]
  expect(
    filled(
      { keep: 1, deep: [{ v: 0 }] },
      { book: "b1" },
      [
        { into: "args.page", result: 0, path: "page" },
        { into: "args.deep.0.v", result: 0, path: "list.1.id" },
        { into: "args.made.all", result: 1 },
        { into: "on.page", result: 0, path: "page" },
      ],
      results,
    ),
  ).toEqual({ args: { keep: 1, deep: [{ v: "b" }], page: "np", made: { all: "x" } }, on: { page: "np" } })
  // fill が無ければ、そのまま
  const args = { $result: 0 }
  expect(filled(args, undefined, [], results)).toEqual({ args, on: undefined })
})

test("on.record に入れるときは、宛先に書いた subject（レコードのアノテーションの種類）を残す", () => {
  const results = [{ made: "r1" }]
  const fill = [{ into: "on.record", result: 0, path: "made" }]
  expect(filled({}, { record: "x", subject: "s" }, fill, results)).toEqual({
    args: {},
    on: { record: "r1", subject: "s" },
  })
  expect(filled({}, { record: "x" }, fill, results)).toEqual({ args: {}, on: { record: "r1" } })
  expect(filled({}, undefined, fill, results)).toEqual({ args: {}, on: { record: "r1" } })
})

test("前に無い番号、たどれない path、結果を返さなかったアクション、入れられない場所、宛先に id でない値は断る", () => {
  const results = [{ page: "np", n: 3 }, undefined]
  const refusedBy = (into: string, result: number, path?: string) =>
    "refused" in filled({ s: "t" }, undefined, [{ into, result, ...(path ? { path } : {}) }], results)
  expect(refusedBy("args.p", 2)).toBe(true)
  expect(refusedBy("args.p", 0, "page.x")).toBe(true)
  expect(refusedBy("args.p", 1)).toBe(true)
  expect(refusedBy("args.s.x", 0)).toBe(true)
  expect(refusedBy("args", 0)).toBe(true)
  expect(refusedBy("on.item", 0, "page")).toBe(true)
  expect(refusedBy("on.page", 0, "n")).toBe(true)
  expect("refused" in filled({}, undefined, [{ into: "args.p", result: 0 }], [])).toBe(true)
})

test("バルクの中で、前のアクションが作ったページの id を、あとのアクションの引数と宛先に入れられる。入れられなければ、そのアクションの番号で断る", () => {
  const add = step("@matomezu/base:page-add", { type: "@matomezu/drawing:drawing" }, { book: "b1" })
  const rename = {
    ...step("@matomezu/base:page-update", { title: "足した" }),
    fill: [{ into: "on.page", result: 0, path: "page" }],
  }
  const remove = {
    ...step("@matomezu/base:page-remove", {}, { book: "b1" }),
    fill: [{ into: "args.page", result: 0, path: "page" }],
  }
  const renamed = performBulk(world(), [add, rename], CTX)
  if (!renamed.ok) throw new Error(renamed.reason)
  const page = (renamed.results[0] as { page: string }).page
  expect(JSON.stringify(renamed.changes?.pages[page])).toContain("足した")
  const both = performBulk(world(), [add, rename, remove], CTX)
  if (!both.ok) throw new Error(both.reason)
  expect(Object.keys(both.changes?.pages ?? {})).not.toContain((both.results[0] as { page: string }).page)
  expect(performBulk(world(), [add, { ...remove, fill: [{ into: "args.page", result: 1 }] }], CTX)).toMatchObject({
    ok: false,
    reason: "refused",
    at: 1,
  })
})
