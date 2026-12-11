// フォローステップ: レコードの変わりに、ほかのプラグインが同じアクションの変わりとして応じる（core/mediator/follow.ts）。
// 応じた変わりは records に載り、followed に名指される。依る順に当て、あとの段は前の段が応じたあとの値を読む。
// きっかけのアクターの認可ステップには止められず、followed を持つ認可ステップ（ロック）だけがかかる
import { expect, test } from "bun:test"
import { z } from "zod"
import { USER } from "../../web/src/core/actor"
import { performBulk } from "../../web/src/core/bulk"
import type { ActionDef } from "../../web/src/core/def/action"
import type { FollowStepDef } from "../../web/src/core/def/follow-step"
import type { SubjectDef } from "../../web/src/core/def/subject"
import { HOME_ID } from "../../web/src/core/folders"
import { type PerformedIn, performIn, type World } from "../../web/src/core/perform-world"
import { RECORDS_MAX, REMOVED } from "../../web/src/core/records"
import { BUILTIN } from "../../web/src/plugins"
import { assemble, defineBuiltin, type Plugin } from "../../web/src/store/plugin"
import { drawingPage, testBook } from "../lineup"
import { libraryWith } from "../support"

const CARD = "@ex/card:card"
const TALLY = "@ex/tally:tally"
const ECHO = "@ex/echo:echo"
const CENTER = "@ex/card:center"
const title = "@matomezu/base:Language" as never

const subject = (id: string, over: Record<string, unknown> = {}): SubjectDef =>
  ({
    id,
    title,
    aiDescription: id,
    record: z.strictObject({ id: z.string().min(1), label: z.string(), locked: z.literal(true).optional() }),
    ...over,
  }) as never
const action = (id: string, over: Record<string, unknown>): ActionDef =>
  ({ id: `@ex/card:${id}`, title, aiDescription: id, target: CARD, args: z.strictObject({}), ...over }) as never

// カードの名前を変える・消す。peek はタリーを読んで、その名前を返す（バルクのあとのアクションが、応じた後の値を見るか）
const RENAME = action("card-rename", {
  args: z.strictObject({ label: z.string() }),
  run: ((now: { id: string }, args: { label: string }) => ({
    next: { ...now, label: args.label },
    result: {},
  })) as never,
})
const REMOVE = action("card-remove", { run: (() => ({ next: REMOVED, result: {} })) as never })
const PEEK = action("card-peek", {
  reads: ((_a: unknown, _b: unknown, on: string) => [{ subject: TALLY, id: `t-${on}` }]) as never,
  run: ((now: unknown, _args: unknown, ctx: { records: Record<string, Record<string, { label: string }>> }) => ({
    next: now,
    result: { tally: Object.values(ctx.records[TALLY] ?? {})[0]?.label },
  })) as never,
})

// 書庫が対象のアクション: 書庫を変えずに、カードの名前を変える（writes に書いた種類だけ others で変えられる）。stray は writes を書かずに変える
const SHELVE = action("card-shelve", {
  target: "library",
  permissionScope: "unknown",
  writes: [CARD],
  run: ((library: unknown) => ({
    next: library,
    result: {},
    others: [{ subject: CARD, id: "c1", record: { id: "c1", label: "shelved" } }],
  })) as never,
})
const STRAY = action("card-stray", { ...SHELVE, id: "@ex/card:card-stray", writes: undefined })

// タリー: カードごとに 1 件、カードの今の名前を（読む物から）写す。名前が bad なら形に合わない物を返す
const FOLLOW_CARD: FollowStepDef = {
  watches: CARD as never,
  writes: [TALLY as never],
  reads: c => [{ subject: CARD, id: c.id } as never],
  follow: (c, ctx) => {
    const id = `t-${c.id}`
    if (c.after === "removed") return { records: [{ subject: TALLY, id, record: "removed" } as never] }
    const card = ctx.records[CARD]?.[c.id] as { label: string }
    return {
      records: [
        { subject: TALLY, id, record: card.label === "bad" ? { id, label: 1 } : { id, label: card.label } } as never,
      ],
    }
  },
}
// エコー: タリーの変わりに応じて写す（2 段目）。タリーは、前の段が応じたあとの値を読む
const FOLLOW_TALLY: FollowStepDef = {
  watches: TALLY as never,
  writes: [ECHO as never],
  reads: c => [{ subject: TALLY, id: c.id } as never],
  follow: (c, ctx) => {
    const id = `e-${c.id}`
    const tally = ctx.records[TALLY]?.[c.id] as { label: string } | undefined
    return {
      records: [{ subject: ECHO, id, record: tally ? { id, label: `echo ${tally.label}` } : "removed" } as never],
    }
  },
}
// どのレコードもタリーを変えさせない認可ステップ（followed を持たないので、応じた変わりは止めない）
const NO_TALLY = {
  id: "@ex/tally:no-tally",
  title,
  aiDescription: "no tally",
  denies: () => false,
  keeps: (c: { kind: string; subject?: string }) => c.kind !== "record" || c.subject !== TALLY,
}

const plugins = (tally: Partial<Plugin> = {}, echo: Partial<Plugin> = {}) => [
  ...BUILTIN,
  defineBuiltin({
    id: "@ex/card",
    subjects: [subject(CARD)],
    actions: [RENAME, REMOVE, PEEK, SHELVE, STRAY],
    controlCenters: [{ id: CENTER, actions: [SHELVE.id, STRAY.id], subjects: "all" }],
  } as never),
  defineBuiltin({
    id: "@ex/tally",
    subjects: [subject(TALLY, { lockable: true })],
    permissions: [NO_TALLY],
    followSteps: [FOLLOW_CARD],
    ...tally,
  } as never),
  defineBuiltin({ id: "@ex/echo", subjects: [subject(ECHO)], followSteps: [FOLLOW_TALLY], ...echo } as never),
]
// 台帳の並びを逆にしても、依る順（タリーが先）に当てる
const catalog = assemble(plugins().reverse(), [], CENTER).catalog.core

const world = (records: World["records"] = {}): World => ({
  pages: {},
  folders: {},
  settings: {},
  annotations: {},
  counters: {},
  records: { [CARD]: { c1: { id: "c1", label: "a" } }, ...records },
})
const ctx = { catalog, controlCenter: CENTER, lang: "en" as const, actor: USER }
const at = { newId: () => "z", now: "2026-11-22T00:00:00.000Z", today: "2026-11-22" }
const run = (w: World, id: string, args: unknown = {}): PerformedIn =>
  performIn(w, `@ex/card:${id}`, args, { record: "c1" }, { ...ctx, ...at })

test("アクションが変えたレコードに、フォローステップが依る順に応じ、応じた変わりが records に載って followed に名指される", () => {
  expect(run(world(), "card-rename", { label: "b" })).toEqual({
    ok: true,
    result: {},
    records: [
      { subject: CARD, id: "c1", record: { id: "c1", label: "b" } },
      { subject: TALLY, id: "t-c1", record: { id: "t-c1", label: "b" } },
      { subject: ECHO, id: "e-t-c1", record: { id: "e-t-c1", label: "echo b" } },
    ],
    followed: [
      { subject: TALLY, id: "t-c1" },
      { subject: ECHO, id: "e-t-c1" },
    ],
  })
})

test("書庫が対象のアクションが others で変えたレコードにも応じる。writes に無い種類を変えれば断る", () => {
  const shelve = (id: string) =>
    performIn({ ...world(), ...libraryWith([]) }, `@ex/card:${id}`, {}, undefined, { ...ctx, ...at })
  expect(shelve("card-shelve")).toMatchObject({
    ok: true,
    records: [
      { subject: CARD, id: "c1", record: { id: "c1", label: "shelved" } },
      { subject: TALLY, id: "t-c1", record: { id: "t-c1", label: "shelved" } },
      { subject: ECHO, id: "e-t-c1", record: { id: "e-t-c1", label: "echo shelved" } },
    ],
    followed: [
      { subject: TALLY, id: "t-c1" },
      { subject: ECHO, id: "e-t-c1" },
    ],
  })
  expect(shelve("card-stray")).toMatchObject({ ok: false, reason: "refused" })
})

test("消したレコードにも応じる。前と同じ値に戻った物は変わりに載らない", () => {
  const had = world({ [TALLY]: { "t-c1": { id: "t-c1", label: "a" } } })
  expect(run(had, "card-remove")).toMatchObject({
    ok: true,
    records: [
      { subject: CARD, id: "c1", record: REMOVED },
      { subject: TALLY, id: "t-c1", record: REMOVED },
    ],
  })
  // 応じる側が今と同じ値を返したら載らない（エコーの段も動かない）
  expect(run(had, "card-rename", { label: "a" })).toEqual({
    ok: true,
    result: {},
    records: [{ subject: CARD, id: "c1", record: { id: "c1", label: "a" } }],
  })
})

test("応じる側が形に合わない物を返したら、きっかけのアクションごと、そのプラグインの名前を添えて断る", () => {
  const done = run(world(), "card-rename", { label: "bad" })
  expect(done).toMatchObject({ ok: false, reason: "refused" })
  expect((done as { detail: string }).detail).toContain("@ex/tally")
})

test("応じた変わりは、きっかけのアクターの認可ステップに止められない。ロック（followed を持つ）には止められる", () => {
  // NO_TALLY はタリーを変える物を止めるが、応じた変わりは止めない
  expect(run(world(), "card-rename", { label: "b" })).toMatchObject({ ok: true })
  const locked = world({ [TALLY]: { "t-c1": { id: "t-c1", label: "a", locked: true } } })
  expect(run(locked, "card-rename", { label: "b" })).toMatchObject({
    ok: false,
    reason: "denied",
    permission: "@matomezu/base:lock",
  })
})

test("アクションバルクのあとのアクションは、前のアクションに応じた後の値を見る。同じカードを 2 回変えても、そのたびに応じる", () => {
  const steps = ["b", "c"].map(label => ({
    action: "@ex/card:card-rename",
    args: { label },
    on: { record: "c1" },
    ...at,
  }))
  const done = performBulk(
    world(),
    [...steps, { action: "@ex/card:card-peek", args: {}, on: { record: "c1" }, ...at }],
    ctx,
  )
  expect(done).toMatchObject({
    ok: true,
    results: [{}, {}, { tally: "c" }],
    records: [
      { subject: CARD, id: "c1", record: { id: "c1", label: "c" } },
      { subject: TALLY, id: "t-c1", record: { id: "t-c1", label: "c" } },
      { subject: ECHO, id: "e-t-c1", record: { id: "e-t-c1", label: "echo c" } },
    ],
    followed: [
      { subject: TALLY, id: "t-c1" },
      { subject: ECHO, id: "e-t-c1" },
    ],
  })
})

test("台帳アセンブルは、自分のでない種類・台帳に無い種類を書くフォローステップと、輪を断る（自分が書く種類を自分で見るのは輪でない）。見る種類が無ければ warning", () => {
  const broken =
    (tally: Partial<Plugin>, echo: Partial<Plugin> = {}) =>
    () =>
      assemble(plugins(tally, echo), [], CENTER)
  expect(broken({ followSteps: [{ ...FOLLOW_CARD, writes: [ECHO as never] }] })).toThrow(/E078|not its own/)
  expect(broken({ followSteps: [{ ...FOLLOW_CARD, writes: ["@ex/tally:none" as never] }] })).toThrow(/E079/)
  expect(broken({ subjects: [subject(TALLY, { numbered: true })], followSteps: [FOLLOW_CARD] })).not.toThrow()
  expect(broken({ followSteps: [FOLLOW_CARD, { ...FOLLOW_CARD, watches: TALLY as never }] })).not.toThrow()
  // エコーがタリーの変わりにエコーを書き、タリーがエコーの変わりにタリーを書く輪
  expect(
    broken({ followSteps: [FOLLOW_CARD, { ...FOLLOW_CARD, watches: ECHO as never }] }, { followSteps: [FOLLOW_TALLY] }),
  ).toThrow(/E080/)
  const unwatched = assemble(plugins({ followSteps: [{ ...FOLLOW_CARD, watches: "@ex/gone:x" as never }] }), [], CENTER)
  expect(unwatched.catalog.core.warnings.map(w => w.code)).toContain("W034")
  expect(unwatched.catalog.core.followSteps.map(f => f.plugin).filter(p => p.startsWith("@ex/"))).toEqual(["@ex/echo"])
})

test("コントロールセンターは、変える種類に応じるフォローステップが書く種類を数えない（アクションの対象と writes の種類だけを見る）", () => {
  const only = (subjects: string[]) =>
    assemble(
      (plugins() as Plugin[]).map(p =>
        (p.id as string) === "@ex/card"
          ? ({ ...p, controlCenters: [{ id: CENTER, actions: [], subjects: subjects as never }] } as never)
          : p,
      ),
      [],
      CENTER,
    ).catalog.core
  const renameIn = (catalog: ReturnType<typeof only>) =>
    performIn(world(), "@ex/card:card-rename", { label: "b" }, { record: "c1" }, { ...ctx, ...at, catalog })
  expect(renameIn(only([CARD]))).toMatchObject({ ok: true })
  expect(renameIn(only([TALLY]))).toMatchObject({ ok: false, reason: "not-allowed" })
})

test("応じる側の返す物が決まりに外れたら、きっかけのアクションごと断る（数・書かない種類・同じ物を 2 回・作る id の食い違い）", () => {
  const giving = (out: unknown[]) => {
    const catalog = assemble(
      plugins({
        followSteps: [{ ...FOLLOW_CARD, writes: [TALLY as never], follow: () => ({ records: out as never }) }],
      }),
      [],
      CENTER,
    ).catalog.core
    const done = performIn(
      world(),
      "@ex/card:card-rename",
      { label: "b" },
      { record: "c1" },
      { ...ctx, ...at, catalog },
    )
    return done.ok ? "ok" : (done as { detail: string }).detail
  }
  const tally = (id: string, label = "x") => ({ subject: TALLY, id, record: { id, label } })
  expect(giving(Array.from({ length: RECORDS_MAX + 1 }, (_, i) => tally(`t${i}`)))).toContain("more than")
  expect(giving([{ subject: ECHO, id: "e", record: { id: "e", label: "x" } }])).toContain("does not write")
  expect(giving([tally("t"), tally("t", "y")])).toContain("twice")
  expect(giving([{ subject: TALLY, id: "t", record: { id: "u", label: "x" } }])).toContain("another id")
  expect(giving([tally("t")])).toBe("ok")
})

test("応じる側が、アクションの前と同じ値を作り直して返したら、変わりに載らない", () => {
  const had = world({ [TALLY]: { "t-c1": { id: "t-c1", label: "b" }, "t-x": { id: "t-x", label: "x" } } })
  const catalog = assemble(
    plugins({
      followSteps: [
        {
          ...FOLLOW_CARD,
          follow: () => ({ records: [{ subject: TALLY, id: "t-x", record: { id: "t-x", label: "x" } }] as never }),
        },
      ],
    }),
    [],
    CENTER,
  ).catalog.core
  const done = performIn(had, "@ex/card:card-rename", { label: "b" }, { record: "c1" }, { ...ctx, ...at, catalog })
  expect(done).toEqual({
    ok: true,
    result: {},
    records: [{ subject: CARD, id: "c1", record: { id: "c1", label: "b" } }],
  })
})

// バックヤードの中に行う事: カードを消したら、自分のバックヤードの、そのカードの workKey のブックを完全に消す
const YARD_DEF = "@ex/tally:yard"
const PURGE_CARD: FollowStepDef = {
  watches: CARD as never,
  writes: [],
  backyards: [YARD_DEF],
  follow: c =>
    c.after === "removed"
      ? { backyard: [{ backyard: YARD_DEF, key: { subject: CARD, id: c.id }, does: "purge" }] }
      : {},
}
const yardPlugins = (step: FollowStepDef) => plugins({ backyards: [{ id: YARD_DEF }], followSteps: [step] } as never)

test("フォローステップが書くバックヤードは、自分のプラグインが定義した物だけ（台帳アセンブルで E320）", () => {
  const others = plugins(
    { followSteps: [{ ...PURGE_CARD, backyards: ["@ex/echo:yard"] }] } as never,
    {
      backyards: [{ id: "@ex/echo:yard" }],
    } as never,
  )
  expect(() => assemble(others, [], CENTER)).toThrow(/E320/)
  expect(() => assemble(yardPlugins({ ...PURGE_CARD, backyards: ["@ex/card:none"] }), [], CENTER)).toThrow(/E320/)
})

test("宣言に無いバックヤードの中に行う事を返したら、きっかけのアクションごと断る", () => {
  const step: FollowStepDef = { ...PURGE_CARD, backyards: [] }
  const c = assemble(plugins({ backyards: [{ id: YARD_DEF }], followSteps: [step] } as never), [], CENTER).catalog.core
  expect(performIn(world(), "@ex/card:card-remove", {}, { record: "c1" }, { ...ctx, catalog: c, ...at })).toMatchObject(
    {
      ok: false,
      reason: "refused",
    },
  )
})

test("バックヤードの行は在るが、ブックの行を持っていなければ needs-rows でそのブックを名指す。ブックが無ければ何もしない", () => {
  const c = assemble(yardPlugins(PURGE_CARD), [], CENTER).catalog.core
  const yardId = `library-backyard-${YARD_DEF}`
  const w = (lineup: unknown[]): World => ({
    ...world(),
    folders: { [yardId]: { folderRole: "backyard", id: yardId, backyard: YARD_DEF, lineup } as never },
  })
  const remove = (x: World) => performIn(x, "@ex/card:card-remove", {}, { record: "c1" }, { ...ctx, catalog: c, ...at })
  expect(remove(w([{ kind: "book", id: "b1", workKey: { subject: CARD, id: "c1" } }]))).toEqual({
    ok: false,
    reason: "needs-rows",
    books: ["b1"],
  })
  expect(remove(w([]))).toMatchObject({ ok: true })
})

test("見る種類をメソッドで指すと、そのメソッドを持つ種類の全部を見る。答える種類が無くても warning を出さない", () => {
  const seen: string[] = []
  const step: FollowStepDef = {
    watches: { having: "workClosed" },
    writes: [],
    follow: c => {
      seen.push(c.subject)
      return {}
    },
  }
  const none = assemble(plugins({ followSteps: [step] } as never), [], CENTER).catalog.core
  expect(none.warnings.filter(x => x.code === "W034")).toEqual([])
  const having = assemble(
    [
      ...plugins({ followSteps: [step] } as never).filter(p => (p.id as string) !== "@ex/card"),
      defineBuiltin({
        id: "@ex/card",
        subjects: [subject(CARD, { workClosed: () => false })],
        actions: [RENAME, REMOVE, PEEK],
        controlCenters: [{ id: CENTER, actions: [], subjects: "all" }],
      } as never),
    ],
    [],
    CENTER,
  ).catalog.core
  performIn(world(), "@ex/card:card-rename", { label: "b" }, { record: "c1" }, { ...ctx, catalog: having, ...at })
  expect(seen).toEqual([CARD])
})

// バックヤード YARD_DEF に、c1 のブック b1（ページ p1。伝言 1 つ）を置いた状態
const yardWorld = (): World => {
  const yardId = `library-backyard-${YARD_DEF}`
  const library = libraryWith([testBook("b1", "B1", [drawingPage("p1")])])
  return {
    ...world(),
    pages: library.pages,
    folders: {
      ...library.folders,
      [HOME_ID]: { folderRole: "home", id: HOME_ID, lineup: [] },
      [yardId]: {
        folderRole: "backyard",
        id: yardId,
        backyard: YARD_DEF,
        lineup: [{ kind: "book", id: "b1", workKey: { subject: CARD, id: "c1" } }],
      } as never,
    },
    annotations: {
      p1: [{ id: "n1", kind: "@matomezu/base:note", anchors: [], text: "x", by: "user", at: "t" }] as never,
    },
  }
}
const CLEAR_CARD: FollowStepDef = {
  ...PURGE_CARD,
  follow: c =>
    c.after === "removed"
      ? {}
      : { backyard: [{ backyard: YARD_DEF, key: { subject: CARD, id: c.id }, does: "clear-annotations" }] },
}

test("purge はブックと中のページを消してバックヤードの並びから外し、clear-annotations はページのアノテーションだけを消す", () => {
  const purge = assemble(yardPlugins(PURGE_CARD), [], CENTER).catalog.core
  const purged = performIn(yardWorld(), "@ex/card:card-remove", {}, { record: "c1" }, { ...ctx, catalog: purge, ...at })
  expect(purged).toMatchObject({
    ok: true,
    changes: { pages: { p1: REMOVED }, folders: { b1: REMOVED, [`library-backyard-${YARD_DEF}`]: { lineup: [] } } },
    annotations: { p1: [] },
  })
  const clear = assemble(yardPlugins(CLEAR_CARD), [], CENTER).catalog.core
  const cleared = performIn(
    yardWorld(),
    "@ex/card:card-rename",
    { label: "b" },
    { record: "c1" },
    { ...ctx, catalog: clear, ...at },
  )
  expect(cleared).toMatchObject({ ok: true, annotations: { p1: [] } })
  expect((cleared as { changes?: unknown }).changes).toBeUndefined()
})

// カードが変わると、そのブックの名前を title にするフォローステップ
const retitleTo = (title: string): FollowStepDef => ({
  ...PURGE_CARD,
  follow: c => ({ backyard: [{ backyard: YARD_DEF, key: { subject: CARD, id: c.id }, does: "retitle", title }] }),
})

test("retitle はブックの名前を変える。今と同じ名前なら変わりに出ず、ブックが無ければ何もせず、空の名前ならきっかけのアクションごと断る", () => {
  const rename = (step: FollowStepDef, w = yardWorld()) =>
    performIn(
      w,
      "@ex/card:card-rename",
      { label: "b" },
      { record: "c1" },
      {
        ...ctx,
        catalog: assemble(yardPlugins(step), [], CENTER).catalog.core,
        ...at,
      },
    )
  expect(rename(retitleTo("B2"))).toMatchObject({ ok: true, changes: { folders: { b1: { title: "B2" } } } })
  expect((rename(retitleTo("B1")) as { changes?: unknown }).changes).toBeUndefined()
  const yardId = `library-backyard-${YARD_DEF}`
  const empty = yardWorld()
  const noBook: World = {
    ...empty,
    folders: { ...empty.folders, [yardId]: { ...empty.folders[yardId], lineup: [] } as never },
  }
  expect((rename(retitleTo("B2"), noBook) as { changes?: { folders: object } }).changes?.folders).not.toHaveProperty(
    "b1",
  )
  expect(rename(retitleTo(""))).toMatchObject({ ok: false, reason: "refused" })
})

test("バックヤードの中に行う事にも、followed を持つ認可ステップの keeps だけをかけ、守らなければきっかけのアクションごと断る", () => {
  const keep = (followed: boolean) => ({
    id: "@ex/tally:keep-books",
    title,
    aiDescription: "keep books",
    denies: () => false,
    keeps: (c: { kind: string }) => c.kind === "record",
    ...(followed ? { followed: true } : {}),
  })
  const run = (followed: boolean) =>
    performIn(
      yardWorld(),
      "@ex/card:card-remove",
      {},
      { record: "c1" },
      {
        ...ctx,
        catalog: assemble(
          plugins({
            backyards: [{ id: YARD_DEF }],
            followSteps: [PURGE_CARD],
            permissions: [NO_TALLY, keep(followed)],
          } as never),
          [],
          CENTER,
        ).catalog.core,
        ...at,
      },
    )
  expect(run(true)).toMatchObject({ ok: false, reason: "denied", permission: "@ex/tally:keep-books" })
  expect(run(false)).toMatchObject({ ok: true })
})

// 書庫が対象のアクション: 書庫を next に変え、others で c1 の名前を変える（remove なら消す）
const fileAction = (next: (library: World) => object, remove: boolean) =>
  action(remove ? "card-file-remove" : "card-file", {
    target: "library",
    permissionScope: "unknown",
    writes: [CARD],
    run: ((library: World) => ({
      next: next(library),
      result: {},
      others: [{ subject: CARD, id: "c1", record: remove ? REMOVED : { id: "c1", label: "filed" } }],
    })) as never,
  })
const filedCatalog = (step: FollowStepDef, file: ActionDef) =>
  assemble(
    [
      ...plugins({ backyards: [{ id: YARD_DEF }], followSteps: [step] } as never).filter(
        p => (p.id as string) !== "@ex/card",
      ),
      defineBuiltin({
        id: "@ex/card",
        subjects: [subject(CARD)],
        actions: [RENAME, REMOVE, PEEK, file],
        controlCenters: [{ id: CENTER, actions: [file.id], subjects: "all" }],
      } as never),
    ],
    [],
    CENTER,
  ).catalog.core

test("書庫が対象のアクションの書庫の変わりと、others に応じたバックヤードの中の変わり・アノテーションを、1 つの結果に重ねる", () => {
  const added = libraryWith([testBook("b2", "B2", [drawingPage("q1")])])
  const file = fileAction(
    library => ({
      pages: { ...library.pages, ...added.pages },
      folders: { ...library.folders, ...added.folders },
    }),
    false,
  )
  const done = performIn(yardWorld(), file.id, {}, undefined, {
    ...ctx,
    ...at,
    catalog: filedCatalog(CLEAR_CARD, file),
  })
  expect(done).toMatchObject({
    ok: true,
    changes: { pages: { q1: expect.anything() }, folders: { b2: expect.anything() } },
    annotations: { p1: [] },
    followedRows: ["p1"],
    records: [{ subject: CARD, id: "c1", record: { id: "c1", label: "filed" } }],
  })
})

test("書庫が対象のアクションが足した行を、応じたフォローステップが消したら、その行は変わりに残さない", () => {
  const grown = libraryWith([testBook("b1", "B1", [drawingPage("p1"), drawingPage("q1", { title: "Q1" } as never)])])
  const file = fileAction(
    library => ({
      pages: { ...library.pages, q1: grown.pages.q1 },
      folders: { ...library.folders, b1: grown.folders.b1 },
    }),
    true,
  )
  const done = performIn(yardWorld(), file.id, {}, undefined, {
    ...ctx,
    ...at,
    catalog: filedCatalog(PURGE_CARD, file),
  })
  expect(done).toMatchObject({ ok: true, changes: { pages: { p1: REMOVED }, folders: { b1: REMOVED } } })
  if (!done.ok) return
  expect(done.changes?.pages).not.toHaveProperty("q1")
})

test("書庫が対象のアクションは、others の種類を省けば断る", () => {
  const bare = action("card-bare", {
    target: "library",
    permissionScope: "unknown",
    writes: [CARD],
    run: ((library: unknown) => ({
      next: library,
      result: {},
      others: [{ id: "c1", record: { id: "c1", label: "x" } }],
    })) as never,
  })
  const done = performIn({ ...world(), ...libraryWith([]) }, bare.id, {}, undefined, {
    ...ctx,
    ...at,
    catalog: filedCatalog(CLEAR_CARD, bare),
  })
  expect(done).toMatchObject({ ok: false, reason: "refused" })
})

// タリーの数を上限 1 件に保つ: タリーが変わったら、ほかのタリーを消す（自分が書く種類を自分で見る。自分が返した変わりには応じない）。
// 消したタリーの AI 編集チケットを外す変え方も返す
const TRIM_TALLY: FollowStepDef = {
  watches: TALLY as never,
  writes: [TALLY as never],
  reads: () => [{ subject: TALLY, where: [] } as never],
  follow: (c, ctx) => {
    if (c.after === "removed") return {}
    const others = Object.keys(ctx.records[TALLY] ?? {}).filter(id => id !== c.id)
    return {
      records: others.map(id => ({ subject: TALLY, id, record: "removed" }) as never),
      aiEditTickets: others.map(id => ({
        subject: TALLY as never,
        book: "b",
        key: id,
        outcome: "removed" as const,
        cause: "limit" as const,
      })),
    }
  },
}

test("番号を振る種類を見て書くフォローステップは、自分の返した変わりに応じず、ほかのレコードを消せて、AI 編集チケットの変え方を返せる。作るのは断られる", () => {
  const trim = (step: FollowStepDef) =>
    assemble(
      plugins({ subjects: [subject(TALLY, { numbered: true })], followSteps: [FOLLOW_CARD, step], permissions: [] }),
      [],
      CENTER,
    ).catalog.core
  const old = { "t-c1": { id: "t-c1", label: "a" }, t1: { id: "t1", label: "old" } }
  const c = { ...ctx, catalog: trim(TRIM_TALLY) }
  expect(
    performIn(world({ [TALLY]: old }), "@ex/card:card-rename", { label: "b" }, { record: "c1" }, { ...c, ...at }),
  ).toEqual({
    ok: true,
    result: {},
    records: expect.anything(),
    followed: expect.arrayContaining([
      { subject: TALLY, id: "t-c1" },
      { subject: TALLY, id: "t1" },
    ]),
    aiEditTickets: [{ subject: TALLY, book: "b", key: "t1", outcome: "removed", cause: "limit" }],
  } as never)
  // 番号を振る種類のレコードを作る（FOLLOW_CARD がタリーを作る）のは断る
  const made = performIn(world(), "@ex/card:card-rename", { label: "b" }, { record: "c1" }, { ...c, ...at })
  expect(made).toMatchObject({ ok: false, reason: "refused", detail: expect.stringMatching(/numbered/) })
})
