// 画面が中身を持っていない行を読むアクションは、画面で先に行わずに常駐へ送る（id は常駐が振り、結果は confirmed で常駐の答えを待つ）。
// 同じアクションバルクの後ろのアクションも送る。ホストが無ければ断る。行い直しは、送ったアクションの手前までを残す

import { expect, test } from "bun:test"
import { z } from "zod"
import { pagesOf } from "../../web/src/core/book"
import { pageMetaRowOf } from "../../web/src/core/folders"
import { LIBRARY_HISTORY } from "../../web/src/core/history"
import { defineMessages } from "../../web/src/core/i18n/messages"
import type { AnyPage } from "../../web/src/core/schema/book"
import { carriedOf } from "../../web/src/host-client/carried"
import { BUILTIN } from "../../web/src/plugins"
import { REVERT_UNCHANGED } from "../../web/src/plugins/base/history/restore"
import { NO_DENIED_BY, NO_REFUSAL_KIND, SENT_TO_HOST } from "../../web/src/store/actions"
import { pluginKit } from "../../web/src/store/kit"
import type { DoneBulk, HostAnswer } from "../../web/src/store/state"
import { NEST_BOX } from "../boxes"
import { drawingPage, testBook } from "../lineup"
import { type newStore, settled, sizedStore, worldRows } from "../support"

const PLACE = "@matomezu/paper:item-place"
const UPDATE = "@matomezu/base:page-update"
type Store = ReturnType<typeof newStore>
// 置いた箱の名前（どの箱かは置いた x で見分ける）
const NAMES: Record<number, string> = { 40: "一", 300: "二", 560: "三" }
const captionsOf = (store: Store) =>
  (pagesOf(store.state.getState().books.b1!)[0]?.items ?? []).map(i => NAMES[(i as { x: number }).x])
const place = (store: Store, x: number, _name: string) =>
  store.actions.perform(PLACE, { item: NEST_BOX, at: { x, y: 40 } }, { page: "p1" })
const rename = (store: Store) => store.actions.perform(UPDATE, { title: "改" }, { page: "q1" })

// b1 は中身を持ち、b2 の q1 はページメタだけの状態
function worldWithMeta(store: Store) {
  const rows = worldRows([store.state.getState().books.b1, testBook("b2", "B", [drawingPage("q1", { title: "設計" })])])
  return {
    pages: rows.pages.map(p => ((p as { id: string }).id === "q1" ? pageMetaRowOf(p as AnyPage) : p)),
    folders: rows.folders,
    settings: {},
  }
}

// 自分だけのアクションバルクで送る（bulk: "alone"）、引数のブックを読むレコードのアクション（追加プラグインの見本）
const kit = pluginKit("touches", defineMessages({ touched: { en: "Touched", ja: "触った" } }))
const TOUCHED = kit.defineSubject({
  id: "touched",
  title: "touched",
  aiDescription: "A touched mark.",
  record: z.strictObject({ id: z.string() }),
})
const TOUCH = kit.defineAction({
  id: "touch",
  title: "touched",
  aiDescription: "Touch the mark.",
  target: TOUCHED.id,
  bulk: "alone",
  args: z.strictObject({ book: z.string() }),
  readsLibrary: (args: { book: string }) => [args.book],
  run: (now: unknown) => (now === "none" ? null : { next: now, result: { touched: true } }),
  // 機能台帳の型（core/catalog.ts）に書き足さない、試しのプラグインの種類なので、型は通さない
} as never)
const touches = kit.plugin({ subjects: [TOUCHED], actions: [TOUCH] })

function observed(answer: (bulk: DoneBulk) => HostAnswer = () => ({ ok: true })) {
  const sent: DoneBulk[] = []
  const store = sizedStore({
    observe: (bulk: DoneBulk) => {
      sent.push(bulk)
      return Promise.resolve(answer(bulk))
    },
    plugins: BUILTIN,
    added: [touches],
  } as never)
  store.receive(worldWithMeta(store), [])
  return { store, sent }
}

test("中身を持っていない行を読むアクションは、状態を変えずに、id を空にして送り、SENT_TO_HOST を返す", async () => {
  const { store, sent } = observed()
  const before = store.state.getState().pages
  const history = store.state.getState().history
  const done = rename(store)
  expect(done).toMatchObject({ ok: true, result: SENT_TO_HOST })
  expect(store.state.getState().pages).toBe(before)
  await settled()
  // 送っただけのバルクは、画面の履歴に段を残さない
  expect(store.state.getState().history).toEqual(history)
  expect(sent).toHaveLength(1)
  expect(sent[0]![0]).toMatchObject({ action: UPDATE, ids: [], on: { page: "q1" } })
})

test("同じ流れで送ったアクションの後ろは、画面で行えるアクションも先に行わずに送る（手前は先に行う）", async () => {
  const { store, sent } = observed()
  expect(place(store, 40, "一")).toMatchObject({ ok: true })
  expect(rename(store)).toMatchObject({ result: SENT_TO_HOST })
  expect(place(store, 300, "二")).toMatchObject({ ok: true, result: SENT_TO_HOST })
  expect(captionsOf(store)).toEqual(["一"])
  await settled()
  expect(sent.map(b => b.map(d => d.action))).toEqual([[PLACE, UPDATE, PLACE]])
  // 次の流れは、また画面で先に行う
  expect(place(store, 560, "三").ok && captionsOf(store)).toEqual(["一", "三"])
})

test("confirmed は、常駐が返したそのアクションの結果で答え、常駐が断れば断りで答える", async () => {
  const ok = observed(bulk => ({ ok: true, results: bulk.map((_, i) => ({ at: i })) }))
  place(ok.store, 40, "一")
  const done = rename(ok.store)
  if (!done.ok || !("confirmed" in done)) throw new Error("not sent")
  expect(await done.confirmed).toEqual({ ok: true, result: { at: 1 } as never })
  const ng = observed(() => ({ ok: false, reason: "refused" }))
  const refused = rename(ng.store)
  if (!refused.ok || !("confirmed" in refused)) throw new Error("not sent")
  expect(await refused.confirmed).toEqual({
    ok: false,
    reason: "refused",
    kind: NO_REFUSAL_KIND,
    permission: NO_DENIED_BY,
    by: "host",
  })
  expect(await ng.store.actions.performConfirmed(UPDATE, { title: "改" }, { page: "q1" })).toMatchObject({
    ok: false,
    by: "host",
  })
})

test("先に行わずに送ったアクションの答えを待つ間は処理中（busy）で、断られても、答えが来れば終わる。画面で先に行えた物では処理中にならない", async () => {
  const { store } = observed(() => ({ ok: false, reason: "refused" }))
  const busy = () => store.state.getState().busy
  place(store, 40, "一")
  expect(busy()).toBe(false)
  const done = rename(store)
  expect(busy()).toBe(true)
  if (done.ok && "confirmed" in done) await done.confirmed
  await settled()
  expect(busy()).toBe(false)
})

test("ホストが無ければ、中身を持っていない行を読むアクションは断る", () => {
  const store = sizedStore()
  store.receive(worldWithMeta(store), [])
  expect(rename(store)).toMatchObject({ ok: false, reason: "refused" })
})

test("行い直しは、送ったアクションで止まったバルクの手前を残す", async () => {
  const { store, sent } = observed()
  const world = worldWithMeta(store)
  place(store, 40, "一")
  rename(store)
  await settled()
  store.receive(world, [sent[0]!])
  expect(captionsOf(store)).toEqual(["一"])
})

test("行い直しは、待つ間に行が揃っても、先に行わずに送ったアクションを窓の中で行わない（手前は残す）", async () => {
  const { store, sent } = observed()
  const b2 = testBook("b2", "B", [drawingPage("q1", { title: "設計" })])
  const full = { ...worldRows([store.state.getState().books.b1, b2]), settings: {} }
  place(store, 40, "一")
  rename(store)
  place(store, 300, "二")
  await settled()
  // 先に行わずに送った物だけのバルク
  rename(store)
  place(store, 560, "三")
  await settled()
  // 窓を読み直すと、JSON にして運んだ物から行い直す
  const carried = JSON.stringify({
    unconfirmed: { dataVersion: 1, bulks: sent.map((done, i) => ({ key: `k${i}`, done })) },
  })
  const bulks = carriedOf(carried).unconfirmed?.bulks.map(b => b.done)
  expect(bulks).toEqual(sent)
  store.receive(full, bulks!)
  expect(captionsOf(store)).toEqual(["一"])
  expect(pagesOf(store.state.getState().books.b2!)[0]?.title).toBe("設計")
})

test("自分だけのアクションバルクのアクションも送り、開いているアクションバルクの後ろに回し、confirmed はその 1 つ目の結果で答える", async () => {
  const { store, sent } = observed(bulk => ({ ok: true, results: bulk.map(d => ({ of: d.action })) }))
  place(store, 40, "一")
  const done = (store.actions.perform as (id: string, args: unknown, on: unknown) => unknown)(
    TOUCH.id,
    { book: "b2" },
    { record: "m1" },
  )
  if (!(done as { ok: boolean }).ok || !(typeof done === "object" && done !== null && "confirmed" in done))
    throw new Error("not sent")
  expect(await (done as { confirmed: Promise<unknown> }).confirmed).toEqual({ ok: true, result: { of: TOUCH.id } })
  expect(sent.map(b => b.map(d => d.action))).toEqual([[PLACE], [TOUCH.id]])
  expect(sent[1]![0]).toMatchObject({ ids: [], on: { record: "m1" } })
})

// 先に行わずに送ったバルクの書庫の履歴の段は、常駐が答えた前と後で入れる（画面のページメタを前の値にしない）
const TRASH = "@matomezu/base:entry-trash"
// 常駐の答えと、それを待った続き（次の書庫の履歴の段の置き直しの答えも）が済むまで待つ
const answered = () => new Promise(done => setTimeout(done, 0))
const libraryHistory = (store: Store) => store.state.getState().history[LIBRARY_HISTORY] ?? { undo: [], redo: [] }
const trashed = (bulk: DoneBulk): HostAnswer => ({
  ok: true,
  results: bulk.map(() => ({})),
  library: {
    pages: { q1: { before: { id: "q1", body: "常駐の中身" }, after: { id: "q1", body: "常駐の中身", trashed: true } } },
    folders: {},
  },
})

test("送ったバルクの書庫の履歴の段は、常駐の答えを待ち、常駐が答えた前と後で書庫の履歴に入れる", async () => {
  const { store, sent } = observed(trashed)
  expect(store.actions.perform(TRASH, { entry: "b2" })).toMatchObject({ ok: true, result: SENT_TO_HOST })
  expect(libraryHistory(store).undo).toEqual([])
  await settled()
  await settled()
  expect(sent.map(b => b.map(d => d.action))).toEqual([[TRASH]])
  expect(libraryHistory(store).undo).toMatchObject([
    {
      by: "user",
      pages: { q1: { before: { body: "常駐の中身" }, after: { trashed: true } } },
      folders: {},
    },
  ])
})

test("画面で先に行ったブックの変更の後ろに書庫の操作を送ったバルクは、画面の履歴の段を閉じたときに、書庫の履歴の段を常駐の答えで入れる", async () => {
  const { store } = observed(trashed)
  place(store, 40, "一")
  expect(store.actions.perform(TRASH, { entry: "b2" })).toMatchObject({ result: SENT_TO_HOST })
  await settled()
  expect(store.state.getState().history.b1?.undo).toHaveLength(1)
  await answered()
  const [step] = libraryHistory(store).undo
  expect(step?.seq).toBe(store.state.getState().history.b1?.undo[0]?.seq)
  expect(step?.pages.q1).toMatchObject({ before: { body: "常駐の中身" } })
})

test("送ったバルクを常駐が断ったら、書庫の履歴の段を入れない", async () => {
  const { store } = observed(() => ({ ok: false, reason: "refused" }))
  store.actions.perform(TRASH, { entry: "b2" })
  await settled()
  await settled()
  expect(libraryHistory(store).undo).toEqual([])
})

test("送ったバルクの書庫の履歴の段は、答えを待つ間に入れた書庫の履歴の段より前に、始めた順の位置で入る", async () => {
  let release: (a: HostAnswer) => void = () => {}
  const sent: DoneBulk[] = []
  const store = sizedStore({
    observe: (bulk: DoneBulk) => {
      sent.push(bulk)
      return sent.length === 1 ? new Promise<HostAnswer>(r => (release = r)) : Promise.resolve(trashed(bulk))
    },
    plugins: BUILTIN,
    added: [touches],
  } as never)
  store.receive(worldWithMeta(store), [])
  store.actions.perform(TRASH, { entry: "b2" })
  await settled()
  store.actions.perform(TRASH, { entry: "b2" })
  await settled()
  await settled()
  const later = libraryHistory(store).undo
  expect(later).toHaveLength(1)
  release(trashed(sent[0]!))
  await settled()
  await settled()
  const undo = libraryHistory(store).undo
  expect(undo).toHaveLength(2)
  expect(undo[1]).toBe(later[0]!)
  expect(undo[0]!.seq).toBeLessThan(undo[1]!.seq)
})

// 書庫の画面の元に戻す（library-undo）を押す。置き直し（library-revert）も、ページメタがあるので先に行わずに送る
const libraryUndo = (store: Store) => store.actions.command("s1", "@matomezu/base:library-undo")
const REVERT = "@matomezu/base:library-revert"
// ゴミ箱に 2 回入れて、書庫の履歴の段を 2 つ入れた窓（answer は、置き直しへの常駐の答え）
async function twoTrashed(answer: (bulk: DoneBulk) => HostAnswer) {
  const { store, sent } = observed(bulk => (bulk[0]?.action === REVERT ? answer(bulk) : trashed(bulk)))
  for (const _ of [1, 2]) {
    store.actions.perform(TRASH, { entry: "b2" })
    await settled()
    await settled()
  }
  const [older, newer] = libraryHistory(store).undo
  return { store, sent, older: older!, newer: newer! }
}

test("送った置き直しは、常駐が行えたと答えてから書庫の履歴の段をやり直せる側へ動かす", async () => {
  const { store, sent, older, newer } = await twoTrashed(bulk => ({ ok: true, results: bulk.map(() => ({})) }))
  expect(libraryUndo(store)).toBe(true)
  expect(libraryHistory(store)).toMatchObject({ undo: [older, newer], redo: [] })
  await answered()
  expect(sent.at(-1)?.map(d => d.action)).toEqual([REVERT])
  expect(libraryHistory(store)).toMatchObject({ undo: [older], redo: [newer] })
})

test("送った置き直しが、置き直しても変わらないと断られたら、その書庫の履歴の段は動かして飛ばし、次の書庫の履歴の段を置き直す", async () => {
  let reverts = 0
  const { store, sent, older, newer } = await twoTrashed(bulk => {
    reverts++
    return reverts === 1
      ? { ok: false, reason: "refused", kind: REVERT_UNCHANGED }
      : { ok: true, results: bulk.map(() => ({})) }
  })
  libraryUndo(store)
  await answered()
  expect(sent.filter(b => b[0]?.action === REVERT)).toHaveLength(2)
  expect(libraryHistory(store)).toMatchObject({ undo: [], redo: [newer, older] })
})

test("送った置き直しが、ぶつかって断られたら、トーストで知らせて書庫の履歴の段を捨てる", async () => {
  const { store, older } = await twoTrashed(() => ({ ok: false, reason: "refused" }))
  const toasts = store.state.getState().toasts.length
  libraryUndo(store)
  await answered()
  expect(store.state.getState().toasts).toHaveLength(toasts + 1)
  expect(store.state.getState().toasts.at(-1)).toMatchObject({ kind: "warn" })
  // 続く書庫の履歴の段の置き直しは、ページメタを読むので行わずに確かめられず、残す（次に押したときに置き直す）
  expect(libraryHistory(store)).toMatchObject({ undo: [older], redo: [] })
})

// 送ったアクションの答えを待つ間に呼ばれた元に戻す・やり直す（whileSent: "waits"）は、1 つだけ並べて、答えが来てから行う
// （answer は、ゴミ箱に入れるのを除く送った物への常駐の答え。release を呼ぶまで、ゴミ箱に入れるのへの答えを止める）
function holding(answer: (bulk: DoneBulk) => HostAnswer = bulk => ({ ok: true, results: bulk.map(() => ({})) })) {
  const releases: ((a: HostAnswer) => void)[] = []
  const sent: DoneBulk[] = []
  const store = sizedStore({
    observe: (bulk: DoneBulk) => {
      sent.push(bulk)
      if (bulk[0]?.action !== TRASH) return Promise.resolve(answer(bulk))
      return new Promise<HostAnswer>(r => releases.push(r))
    },
    plugins: BUILTIN,
    added: [touches],
  } as never)
  store.receive(worldWithMeta(store), [])
  const release = async (a: (bulk: DoneBulk) => HostAnswer = trashed) => {
    const bulk = sent.filter(b => b[0]?.action === TRASH)[releases.length - 1]!
    releases.shift()!(a(bulk))
    await answered()
  }
  return { store, sent, release }
}
const reverts = (sent: DoneBulk[]) => sent.filter(b => b[0]?.action === REVERT)

test("送った物の答えを待つ間に押した書庫の元に戻すは、答えが来てから、送った操作の書庫の履歴の段を戻す", async () => {
  const { store, sent, release } = holding()
  store.actions.perform(TRASH, { entry: "b2" })
  await settled()
  expect(libraryUndo(store)).toBe(true)
  await answered()
  expect(reverts(sent)).toHaveLength(0)
  await release()
  const history = libraryHistory(store)
  expect(reverts(sent)).toHaveLength(1)
  expect(history.undo).toEqual([])
  expect(history.redo[0]?.pages.q1).toMatchObject({ before: { body: "常駐の中身" } })
})

test("送った置き直しの答えを待つ間に続けて押した元に戻すは、1 回だけ並べ、同じ書庫の履歴の段を送り直さずにその前の段を戻す（それより後の分は捨てる）", async () => {
  let release: () => void = () => {}
  let first = true
  const sent: DoneBulk[] = []
  const store = sizedStore({
    observe: (bulk: DoneBulk) => {
      sent.push(bulk)
      const a: HostAnswer = bulk[0]?.action === REVERT ? { ok: true, results: bulk.map(() => ({})) } : trashed(bulk)
      if (bulk[0]?.action !== REVERT || !first) return Promise.resolve(a)
      first = false
      return new Promise<HostAnswer>(r => (release = () => r(a)))
    },
    plugins: BUILTIN,
    added: [touches],
  } as never)
  store.receive(worldWithMeta(store), [])
  for (const _ of [1, 2, 3]) {
    store.actions.perform(TRASH, { entry: "b2" })
    await answered()
  }
  const [oldest, older, newer] = libraryHistory(store).undo
  for (const _ of [1, 2, 3]) expect(libraryUndo(store)).toBe(true)
  await answered()
  expect(reverts(sent)).toHaveLength(1)
  release()
  await answered()
  expect(reverts(sent)).toHaveLength(2)
  expect(reverts(sent)[0]).not.toEqual(reverts(sent)[1])
  expect(libraryHistory(store)).toMatchObject({ undo: [oldest], redo: [newer, older] })
})

test("待つ間にほかのコマンドを行ったら、並べた元に戻すは捨てる", async () => {
  const { store, sent, release } = holding()
  store.actions.perform(TRASH, { entry: "b2" })
  await settled()
  libraryUndo(store)
  store.actions.command("s1", "@matomezu/base:stage-split")
  await release()
  expect(reverts(sent)).toHaveLength(0)
  expect(libraryHistory(store).undo).toHaveLength(1)
})

test("待つ間に利用者の操作が履歴に入ったら、並べた元に戻すは捨てる", async () => {
  const { store, sent, release } = holding()
  store.actions.perform(TRASH, { entry: "b2" })
  await settled()
  libraryUndo(store)
  place(store, 40, "一")
  await settled()
  await release()
  expect(reverts(sent)).toHaveLength(0)
  expect(store.state.getState().history.b1?.undo).toHaveLength(1)
})

test("待っていた操作を常駐が断っても、並べた元に戻すは答えのあとに行う（その前の書庫の履歴の段を戻す）", async () => {
  const { store, sent, release } = holding()
  store.actions.perform(TRASH, { entry: "b2" })
  await settled()
  await release()
  const [older] = libraryHistory(store).undo
  store.actions.perform(TRASH, { entry: "b2" })
  await settled()
  libraryUndo(store)
  await release(() => ({ ok: false, reason: "not-saved" }))
  expect(reverts(sent)).toHaveLength(1)
  expect(libraryHistory(store)).toMatchObject({ undo: [], redo: [older] })
})

test("whileSent の無いコマンドは、送った物の答えを待つ間も、並べずにその場で行う", async () => {
  const { store } = holding()
  store.actions.perform(TRASH, { entry: "b2" })
  await settled()
  const before = store.state.getState().window
  expect(store.actions.command("s1", "@matomezu/base:stage-split")).toBe(true)
  expect(store.state.getState().window).not.toBe(before)
})

test("送った物の答えを待つ間に押したステージの元に戻すも、答えが来てから行う", async () => {
  const { store, sent, release } = holding()
  place(store, 40, "一")
  await settled()
  store.actions.perform(TRASH, { entry: "b2" })
  await settled()
  const restores = () => sent.filter(b => b[0]?.action === "@matomezu/base:history-revert")
  expect(store.actions.command("s1", "@matomezu/base:undo")).toBe(true)
  await answered()
  expect(restores()).toHaveLength(0)
  await release()
  // 置き直しも、ページメタがあるので先に行わずに送る
  expect(restores()).toHaveLength(1)
  expect(store.state.getState().history.b1).toMatchObject({ undo: [], redo: [{}] })
})

test("ほかのブックの中身を持たない窓でも、持っているブックの元に戻す・やり直すは画面で先に行う（すぐ後の編集は、戻したあとの状態の上で行う）", async () => {
  const { store, sent } = observed()
  place(store, 40, "一")
  await settled()
  expect(store.actions.command("s1", "@matomezu/base:undo")).toBe(true)
  expect(captionsOf(store)).toEqual([])
  expect(store.state.getState().busy).toBe(false)
  place(store, 300, "二")
  expect(captionsOf(store)).toEqual(["二"])
  await settled()
  expect(sent.map(b => b[0]?.action)).toEqual([PLACE, "@matomezu/base:history-revert", PLACE])
  expect(sent[1]![0]?.notAhead).toBeUndefined()
})

test("画面で先に行った元に戻すを常駐が断ったら、画面の履歴の段は戻せる側に戻る", async () => {
  const { store } = observed(bulk =>
    bulk[0]?.action === "@matomezu/base:history-revert" ? { ok: false, reason: "refused" } : { ok: true },
  )
  place(store, 40, "一")
  await settled()
  const [step] = store.state.getState().history.b1!.undo
  store.actions.command("s1", "@matomezu/base:undo")
  expect(store.state.getState().history.b1).toMatchObject({ undo: [], redo: [step] })
  await answered()
  expect(store.state.getState().history.b1).toMatchObject({ undo: [step], redo: [] })
})
