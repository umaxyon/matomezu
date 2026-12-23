// 変更提案郵便（base の郵便の種類 proposal）: 送るときに乗せた変更を試し、当たる物の値を郵便にしまう。反映は乗せた変更を順に 1 つのアクションで行い、
// 送ったあとに当たる物が変わっていたら断る。反映した・失敗したは郵便に一度だけ残す

import { expect, test } from "bun:test"
import { AI, USER } from "../../../web/src/core/actor"
import { pagesOf } from "../../../web/src/core/book"
import { NO_CONTROL_CENTER } from "../../../web/src/core/def/action"
import type { Library } from "../../../web/src/core/folders"
import { performIn } from "../../../web/src/core/perform-world"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { MAIL, mailboxOf } from "../../../web/src/plugins/base/mail"
import type { Mail } from "../../../web/src/plugins/base/mail/mail"
import { proposalChanged } from "../../../web/src/plugins/base/mail/proposal"
import type { ProposalProps } from "../../../web/src/plugins/base/mail/proposal-props"
import { worldOf } from "../../../web/src/store/world"
import { boxLabel, placeBox, renameArgs } from "../../boxes"
import { DRAWING, drawingPage, testBinder } from "../../lineup"
import { CORE_CATALOG, libraryWith, newStore, unmarked } from "../../support"

const SEND = "@matomezu/base:proposal-send"
const APPLY = "@matomezu/base:proposal-apply"
const SETTLE = "@matomezu/base:proposal-settle"

function ready() {
  const store = newStore()
  const perform = store.actions.perform as (
    id: string,
    args: unknown,
    on?: { book: string } | { page: string } | { record: string },
  ) => {
    ok: boolean
    result?: unknown
    reason?: string
    detail?: string
    kind?: string
  }
  const on = { book: "b1" }
  const shapeOf = (item: string) => pagesOf(store.state.getState().books.b1!)[0]?.items?.find(i => i.id === item)
  const place = (x: number, label: string) =>
    (placeBox(store, { at: { x, y: 100 } }, label, { page: "p1" }) as { result: { item: string } }).result.item
  const one = place(100, "一")
  const two = place(400, "二")
  // 箱 item の名前（最初のブロック）を変える変更（無い箱なら、無いブロックを変える変更）
  const rename = (item: string, label: string) => {
    const shape = shapeOf(item)
    const change = shape ? renameArgs(shape, item, label) : renameArgs({ blocks: [{ id: "nothing" }] }, item, label)
    return { ...change, on: { page: "p1" } }
  }
  const send = (changes: object[]) =>
    perform(SEND, { from: "E51", title: "名前を直す", book: "b1", page: "p1", changes })
  const mail = (): Mail => mailboxOf(store.state.getState().records).at(-1) as Mail
  const props = () => mail().props as ProposalProps
  const apply = (extra: object = {}) =>
    perform(
      APPLY,
      {
        page: "p1",
        changes: props().changes,
        snapshot: props().snapshot,
        ...(props().defVersions ? { defVersions: props().defVersions } : {}),
        ...extra,
      },
      on,
    )
  const caption = (item: string) => boxLabel(shapeOf(item))
  // 名前を変える変更が当たる物（箱の最初のブロック）
  const named = (item: string) => (shapeOf(item) as { blocks: { id: string }[] }).blocks[0]!.id
  return { store, perform, on, one, two, rename, send, mail, props, apply, caption, named }
}

test("送ると、乗せた変更と、当たる物の送った時の値と、行き先（ページと当たる物）を持つ郵便が届く。ブックは変わらない", () => {
  const { send, mail, props, one, rename, caption, named } = ready()
  const done = send([rename(one, "AI")])
  expect(done).toMatchObject({ ok: true, result: { mail: expect.any(String) } })
  expect(mail()).toMatchObject({
    mail: "@matomezu/base:proposal",
    to: { book: "b1", page: "p1", ids: [named(one)] },
  })
  expect(props().snapshot).toEqual({ p1: { [named(one)]: expect.anything() } })
  expect(caption(one)).toBe("一")
})

test("物を足す変更・利用者だけの変更・行えない変更・何も変えない変更は送らず、理由を返す", () => {
  const { send, one, rename } = ready()
  const add = {
    action: "@matomezu/paper:item-place",
    args: { item: "@matomezu/box:shape-nest-box", at: { x: 700, y: 100 } },
    on: { page: "p1" },
  }
  expect(send([add])).toMatchObject({ ok: false, detail: expect.stringContaining("adds things") })
  expect(send([{ action: "@matomezu/base:history-revert", args: {} }])).toMatchObject({
    ok: false,
    detail: expect.stringContaining("only actions that change a book"),
  })
  expect(send([rename("nothing", "AI")])).toMatchObject({ ok: false, detail: expect.stringContaining("refused") })
  expect(send([rename(one, "一")])).toMatchObject({ ok: false, detail: "the changes change nothing" })
})

test("反映すると乗せた変更を順に行い、画面の履歴の段は 1 つ。反映したを一度だけ残す", () => {
  const { store, perform, send, mail, apply, one, two, rename, caption } = ready()
  send([rename(one, "AI 一"), rename(two, "AI 二")])
  const steps = store.state.getState().history.b1?.undo.length ?? 0
  expect(apply()).toMatchObject({ ok: true })
  expect([caption(one), caption(two)]).toEqual(["AI 一", "AI 二"])
  return Promise.resolve().then(() => {
    expect(store.state.getState().history.b1?.undo).toHaveLength(steps + 1)
    expect(perform(SETTLE, { outcome: "applied" }, { record: mail().id }).ok).toBe(true)
    expect(mail().props).toMatchObject({ appliedAt: expect.any(String) })
    expect(perform(SETTLE, { outcome: "failed" }, { record: mail().id }).ok).toBe(false)
  })
})

test("送ったあとに当たる物が変わっていたら反映を断り（proposal-changed）、変わった物が分かる。ほかの物が変わっていても反映できる", () => {
  const { store, perform, send, props, apply, one, two, rename, caption, named } = ready()
  send([rename(one, "AI")])
  perform(rename(two, "利用者").action, rename(two, "利用者").args, { page: "p1" })
  expect(apply()).toMatchObject({ ok: true })
  send([rename(one, "AI 2")])
  perform(rename(one, "利用者").action, rename(one, "利用者").args, { page: "p1" })
  expect(apply()).toMatchObject({ ok: false, kind: "@matomezu/base:proposal-changed" })
  expect(caption(one)).toBe("利用者")
  expect(proposalChanged(store.state.getState().books.b1 as never, props().snapshot)).toEqual([named(one)])
})

test("送った時の、変えるページの物の定義の版を持ち、今の版と違えば反映を断る（proposal-outdated）。ページは変わらない", () => {
  const { send, props, apply, one, rename, caption } = ready()
  send([rename(one, "AI")])
  const versions = props().defVersions ?? {}
  expect(Object.values(versions).length).toBeGreaterThan(0)
  expect(versions["@matomezu/drawing:drawing"]).toBe(2)
  const outdated = Object.fromEntries(Object.entries(versions).map(([id, v]) => [id, v + 1]))
  expect(apply({ defVersions: outdated })).toMatchObject({ ok: false, kind: "@matomezu/base:proposal-outdated" })
  expect(caption(one)).toBe("一")
  expect(apply()).toMatchObject({ ok: true })
})

test("乗せた変更の途中が断られたら、全部取り消す（proposal-refused）", () => {
  const { send, props, apply, one, two, rename, caption, perform, on } = ready()
  send([rename(one, "AI 一"), rename(two, "AI 二")])
  const { changes, snapshot } = props()
  // 二つ目の変更だけが断られる形にする（無い物の名前を直す）
  const broken = [changes[0], rename("nothing", "AI")]
  expect(perform(APPLY, { page: "p1", changes: broken, snapshot }, on)).toMatchObject({
    ok: false,
    kind: "@matomezu/base:proposal-refused",
  })
  expect([caption(one), caption(two)]).toEqual(["一", "二"])
  expect(apply()).toMatchObject({ ok: true })
})

test("反映と結果を残すのは利用者だけ。送るのは AI もできる", () => {
  const { store, send, one, rename } = ready()
  send([rename(one, "AI")])
  const world = { ...store.state.getState(), books: store.state.getState().books }
  const ctx = {
    catalog: CORE_CATALOG,
    controlCenter: NO_CONTROL_CENTER,
    lang: "ja" as const,
    newId: () => "x",
    now: "t",
    today: "2026-01-01",
    actor: AI,
  }
  const settle = performIn(world as never, SETTLE, { outcome: "applied" }, { record: "m" }, ctx)
  expect(settle).toMatchObject({ ok: false })
})

test("送るときに読むのは、引数 book のブック 1 冊だけ（readsLibrary）。送ると AI 編集チケットを作り、結果を残すと閉じる・失敗にする", () => {
  const { store, send, one, rename, mail } = ready()
  const s = store.state.getState()
  const def = CORE_CATALOG.actions.get(SEND)
  expect(def?.readsLibrary?.({ book: "b1" } as never, CORE_CATALOG as never)).toEqual(["b1"])
  // 読んだブックを見張る: ほかのブックは ctx.library に入らない
  const seen: string[][] = []
  const watching = {
    ...CORE_CATALOG,
    actions: new Map<string, unknown>([
      ...CORE_CATALOG.actions,
      [
        SEND,
        {
          ...def,
          run: (now: never, args: never, ctx: { library?: Library }) => {
            seen.push(Object.values(ctx.library?.folders ?? {}).flatMap(f => (f.folderRole === "book" ? [f.id] : [])))
            return (def as { run: (...a: unknown[]) => unknown }).run(now, args, ctx)
          },
        },
      ],
    ]),
  }
  const world = {
    pages: s.pages,
    folders: s.folders,
    settings: s.settings,
    annotations: s.annotations,
    records: s.records,
    counters: s.counters,
  }
  const ctx = {
    catalog: watching as never,
    controlCenter: BUILTIN_CONTROL_CENTER as never,
    lang: "ja" as const,
    newId: () => "fresh-mail-1",
    now: "t",
    today: "2026-01-01",
    actor: AI,
  }
  const done = performIn(
    world as never,
    SEND,
    { from: "E51", title: "名前", book: "b1", page: "p1", changes: [rename(one, "AI")] },
    undefined,
    ctx,
  )
  expect(seen).toEqual([["b1"]])
  expect(done).toMatchObject({
    ok: true,
    records: [{ subject: MAIL.id, id: "freshmail1" }],
    aiEditTickets: [{ book: "b1", key: "freshmail1", outcome: "open" }],
  })
  send([rename(one, "AI 2")])
  const settled = performIn(
    { ...world, records: store.state.getState().records } as never,
    SETTLE,
    { outcome: "failed", changed: [one] },
    { record: mail().id },
    { ...ctx, catalog: CORE_CATALOG, actor: USER },
  )
  expect(settled).toMatchObject({
    ok: true,
    aiEditTickets: [{ book: "b1", key: mail().id, outcome: "failed", changed: [one] }],
  })
})

// 郵便のレコード（id・種類・届いた順と、中身 props。seen なら見た郵便）
const mailRecord = (id: string, order: number, kind: string, props: object, seen = false): Mail => ({
  id,
  mail: kind,
  senderKind: "ai",
  from: "E94",
  sentAt: "t",
  ...(seen ? { seenAt: "t" } : {}),
  props,
  order,
})
// ブック book への変更提案郵便の中身（extra は反映した・失敗したの時点など）
const proposalProps = (book: string, extra: object = {}) => ({
  title: "提案",
  body: "",
  book,
  changes: [{ action: "@matomezu/paper:item-update", args: {} }],
  snapshot: {},
  ...extra,
})
const PROPOSAL = "@matomezu/base:proposal"
const LETTER = "@matomezu/base:letter"

test("上限で反映していない提案が消えると、送ったアクションの結果に、新しい提案の open と消えた提案の removed（cause limit）が 1 回で入る（ほかのブックの提案も）", () => {
  const { store, one, rename } = ready()
  const s = store.state.getState()
  // 上限を 1 通超えた郵便箱（送ると、見た郵便の 2 通が消える）
  const mails: Mail[] = [
    mailRecord("old1", 1, PROPOSAL, proposalProps("b1"), true),
    mailRecord("old2", 2, PROPOSAL, proposalProps("b2"), true),
    ...Array.from({ length: 199 }, (_, i) => mailRecord(`l${i}`, i + 3, LETTER, { title: `t${i}`, body: "" })),
  ]
  const done = performIn(
    {
      ...worldOf(s),
      records: { ...s.records, [MAIL.id]: Object.fromEntries(mails.map(m => [m.id, m])) },
      counters: { [MAIL.id]: { mail: 202 } },
    } as never,
    SEND,
    { from: "E94", title: "名前", book: "b1", page: "p1", changes: [rename(one, "AI")] },
    undefined,
    {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      newId: () => "fresh-mail-1",
      now: "t",
      today: "2026-01-01",
      actor: AI,
    },
  )
  expect(done.ok && done.records?.map(c => [c.id, c.record === "removed"])).toEqual([
    ["freshmail1", false],
    ["old1", true],
    ["old2", true],
  ])
  expect(done.ok && done.aiEditTickets).toEqual([
    { book: "b1", key: "freshmail1", outcome: "open" },
    // 上限で消すのは base のフォローステップで、チケットの種類（郵便）を添えて返す
    { subject: MAIL.id, book: "b1", key: "old1", outcome: "removed", cause: "limit" },
    { subject: MAIL.id, book: "b2", key: "old2", outcome: "removed", cause: "limit" },
  ])
})

test("利用者が消すと、反映していない提案だけが removed（cause user）を返す。反映した・失敗した提案と手紙は AI 編集チケットを直さない", () => {
  const { store } = ready()
  const s = store.state.getState()
  const mails: Mail[] = [
    mailRecord("applied", 1, PROPOSAL, proposalProps("b1", { appliedAt: "t" })),
    mailRecord("failed", 2, PROPOSAL, proposalProps("b1", { failedAt: "t", changed: [] })),
    mailRecord("letter", 3, LETTER, { title: "手紙", body: "" }),
    mailRecord("open", 4, PROPOSAL, proposalProps("b1")),
  ]
  const world = { ...worldOf(s), records: { ...s.records, [MAIL.id]: Object.fromEntries(mails.map(m => [m.id, m])) } }
  const remove = (id: string) =>
    performIn(
      world as never,
      "@matomezu/base:mail-remove",
      {},
      { record: id },
      {
        catalog: CORE_CATALOG,
        controlCenter: BUILTIN_CONTROL_CENTER as never,
        lang: "ja",
        newId: () => "x",
        now: "t",
        today: "2026-01-01",
        actor: USER,
      },
    )
  for (const id of ["applied", "failed", "letter"]) {
    const done = remove(id)
    expect(done.ok).toBe(true)
    expect(done.ok && done.aiEditTickets).toBeUndefined()
  }
  expect(remove("open")).toMatchObject({
    ok: true,
    aiEditTickets: [{ book: "b1", key: "open", outcome: "removed", cause: "user" }],
  })
})

test("参加した AI に、そのワークルームが送り、反映も失敗もしていない変更提案郵便を添える。ほかのワークルームの物・反映した物・手紙は添えない", () => {
  const sender = (workroom: string) => ({ sender: { participant: "p", workroom } })
  const records = {
    [MAIL.id]: {
      m1: { ...mailRecord("m1", 1, PROPOSAL, proposalProps("b1")), ...sender("w1") },
      m2: { ...mailRecord("m2", 2, PROPOSAL, proposalProps("b2")), ...sender("w2") },
      m3: { ...mailRecord("m3", 3, PROPOSAL, proposalProps("b3", { appliedAt: "t" })), ...sender("w1") },
      m4: { ...mailRecord("m4", 4, LETTER, { title: "手紙", body: "" }), ...sender("w1") },
    },
  }
  const joined = (workroom: string) =>
    MAIL.aiJoinedWorkroom?.(workroom, readerOf(CORE_CATALOG, sourceOf(records), MAIL.aiJoinedWorkroomReads ?? []))
  expect(unmarked(joined("w1") ?? "")).toContain(`mail m1 "提案" on book b1`)
  expect(joined("w1")).not.toContain("m3")
  expect(joined("w1")).not.toContain("m4")
  expect(joined("w3")).toBeUndefined()
})

// ページ 1 枚だけを名指す提案（book を書かない）
const OUTSIDE_BOX = (id: string, caption: string) => ({
  id,
  item: "@matomezu/box:shape-nest-box",
  x: 100,
  y: 100,
  w: 200,
  h: 100,
  props: {},
  blocks: [{ id: `${id}-b0`, text: caption }],
})
const outsideWorld = (caption: string) => {
  const s = newStore().state.getState()
  const library = libraryWith([], [
    drawingPage("o1", { items: [OUTSIDE_BOX("x1", caption), OUTSIDE_BOX("x2", "隣")] }),
    testBinder("n1", "束", DRAWING, drawingPage("n1a", { items: [OUTSIDE_BOX("y1", caption)] })),
  ] as never)
  return { settings: s.settings, annotations: s.annotations, records: s.records, counters: s.counters, ...library }
}
const ctxOf = (actor: typeof AI | typeof USER) => {
  let n = 0
  return {
    catalog: CORE_CATALOG,
    controlCenter: BUILTIN_CONTROL_CENTER as never,
    lang: "ja" as const,
    newId: () => `fresh-${++n}`,
    now: "t",
    today: "2026-01-01",
    actor,
  }
}
const renameOn = (page: string, item: string, label: string) => ({
  ...renameArgs({ blocks: [{ id: `${item}-b0` }] } as never, item, label),
  on: { page },
})
const sendOn = (page: string, changes: object[], extra: object = {}) =>
  performIn(
    outsideWorld("一") as never,
    SEND,
    { from: "E51", title: "名前", page, changes, ...extra },
    undefined,
    ctxOf(AI),
  )
const APPLY_PAGE = "@matomezu/base:proposal-apply-page"

for (const [page, item, where] of [
  ["o1", "x1", "ブックの外のページ"],
  ["n1a", "y1", "ブックの外のバインダの中のページ"],
] as const)
  test(`ページだけを名指す提案は、${where}に送れて反映でき、変わっていれば断る`, () => {
    const sent = sendOn(page, [renameOn(page, item, "AI")])
    expect(sent).toMatchObject({ ok: true, aiEditTickets: [{ book: page, outcome: "open" }] })
    const mail = (sent as unknown as { records: { record: Mail }[] }).records[0]!.record
    const props = mail.props as ProposalProps
    expect(mail.to).toEqual({ page, ids: [`${item}-b0`] })
    expect(props.book).toBeUndefined()
    const args = {
      changes: props.changes,
      snapshot: props.snapshot,
      ...(props.defVersions ? { defVersions: props.defVersions } : {}),
    }
    const apply = (caption: string, actor: typeof AI | typeof USER) =>
      performIn(outsideWorld(caption) as never, APPLY_PAGE, args, { page }, ctxOf(actor))
    const done = apply("一", USER)
    expect(done).toMatchObject({ ok: true })
    expect(JSON.stringify(done)).toContain("AI")
    expect(apply("人", USER)).toMatchObject({ ok: false, reason: "refused", kind: "@matomezu/base:proposal-changed" })
    expect(apply("一", AI)).toMatchObject({ ok: false })
  })

test("ページだけを名指す提案は、ブックの中のページにも送れて反映できる", () => {
  const { perform, one, rename, mail, props, caption } = ready()
  expect(perform(SEND, { from: "E51", title: "名前", page: "p1", changes: [rename(one, "AI")] })).toMatchObject({
    ok: true,
  })
  expect(mail().to).toMatchObject({ page: "p1" })
  const { changes, snapshot, defVersions } = props()
  const args = { changes, snapshot, ...(defVersions ? { defVersions } : {}) }
  expect(perform(APPLY_PAGE, args, { page: "p1" })).toMatchObject({ ok: true })
  expect(caption(one)).toBe("AI")
})

test("ページだけを名指す提案は、ほかのページの変更・ブックが対象の変更・無いページ・名指しの無い物を送らない", () => {
  expect(sendOn("o1", [renameOn("n1a", "y1", "AI")])).toMatchObject({ ok: false, reason: "refused" })
  expect(sendOn("o1", [{ action: "@matomezu/base:page-remove", args: { page: "o1" } }])).toMatchObject({ ok: false })
  expect(sendOn("none", [renameOn("none", "y1", "AI")])).toMatchObject({ ok: false })
  expect(sendOn(undefined as never, [renameOn("o1", "x1", "AI")])).toMatchObject({ ok: false })
})
