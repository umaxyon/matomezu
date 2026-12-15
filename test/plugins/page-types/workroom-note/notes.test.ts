// ワークルームのノート: 行はワークルームとノートの区分で書き、ワークルーム自身のワーカーブックに 2 枚のノートのページが無ければ同じ書き込みで足す。
// 字数の上限は書いたあとに超えて増えるときだけ断り、消すこと・超えたノートから移すこと・縮める直しは通す。書けるのはそのワークルームの AI と利用者。ページは消せない
import { describe, expect, test } from "bun:test"
import { type Actor, USER } from "../../../../web/src/core/actor"
import { bookOf } from "../../../../web/src/core/folders-books"
import { type PerformedIn, performIn, type World } from "../../../../web/src/core/perform-world"
import { sourceOf } from "../../../../web/src/core/record-source"
import { REMOVED, withRecords } from "../../../../web/src/core/records"
import { aiDrawnOfPage, joinedBriefingIn, NO_AI_DRAWN } from "../../../../web/src/plugins/base"
import { WORKROOM } from "../../../../web/src/plugins/base/participant/workroom"
import { NOTE_LINE, type NoteLine } from "../../../../web/src/plugins/page-types/workroom-note/line"
import { WORKROOM_NOTE } from "../../../../web/src/plugins/page-types/workroom-note/note"
import { WORKROOM_NOTE_LIMIT } from "../../../../web/src/plugins/page-types/workroom-note/settings"
import { YARD, yardCtx, yardWorld } from "../../../backyard"
import { CORE_CATALOG, sequence, unmarked } from "../../../support"

const A = (id: string) => `@matomezu/workroom-note:${id}`
const ai = (room: string): Actor => ({ kind: "ai", workroom: { id: room } })
type Done = PerformedIn & { result?: Record<string, unknown>; detail?: string; kind?: string }

const withRows = <T>(rows: Record<string, T>, changes: Record<string, unknown> | undefined) => {
  const next = { ...rows }
  for (const [id, row] of Object.entries(changes ?? {})) {
    if (row === REMOVED) delete next[id]
    else next[id] = row as T
  }
  return next
}

// ワークルーム r1 自身のワーカーブック b1（ページ p1）の在る状態で、行って書いた物を重ねていく
function notes(settings: Record<string, unknown> = {}) {
  let w: World = { ...yardWorld(), settings }
  const newId = sequence("n")
  let clock = 0
  const act = (actor: Actor, action: string, args: unknown, at = `2026-12-0${++clock}T00:00:00.000Z`) => {
    const done = performIn(w, action.includes(":") ? action : A(action), args, undefined, {
      ...yardCtx(actor),
      newId,
      now: at,
    }) as Done
    if (done.ok)
      w = {
        ...w,
        pages: withRows(w.pages, done.changes?.pages as Record<string, unknown> | undefined),
        folders: withRows(w.folders, done.changes?.folders as Record<string, unknown> | undefined),
        ...(done.records ? { records: withRecords(w.records, done.records) } : {}),
      }
    return done
  }
  const lines = () => Object.values(w.records[NOTE_LINE.id] ?? {}) as NoteLine[]
  const line = (id: string) => w.records[NOTE_LINE.id]?.[id] as NoteLine | undefined
  // ブック book のノートのページ（区分 → id）
  const pagesIn = (book: string) => {
    const lineup = (w.folders[book] as { lineup: readonly { id: string }[] } | undefined)?.lineup ?? []
    return Object.fromEntries(
      lineup.flatMap(e => {
        const p = w.pages[e.id] as { type?: string; which?: string } | undefined
        return p?.type === WORKROOM_NOTE.id ? [[p.which, e.id]] : []
      }),
    ) as Record<string, string>
  }
  return { act, lines, line, pagesIn, world: () => w }
}

describe("行を足す（note-line-add）", () => {
  test("ワークルーム自身のブックにノートのページ 2 枚を足し、区分のページに結んだ行を作る", () => {
    const n = notes()
    const done = n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "答え待ち" })
    expect(done.ok).toBe(true)
    const pages = n.pagesIn("b1")
    expect(Object.keys(pages).sort()).toEqual(["operations", "workroom"])
    const id = done.result?.line as string
    expect(n.line(id)).toEqual({
      id,
      workroom: "r1",
      page: pages.workroom!,
      text: "答え待ち",
      at: "2026-12-01T00:00:00.000Z",
    })
    // 2 度目はページを足さない
    n.act(ai("r1"), "note-line-add", { kind: "operations", text: "決まり" })
    expect(n.pagesIn("b1")).toEqual(pages)
    expect(n.lines().map(l => l.page)).toEqual([pages.workroom!, pages.operations!])
  })

  test("ブックが無いワークルームでは、ノートのページと一緒にブックを作る", () => {
    const n = notes()
    expect(n.act(ai("r2"), "note-line-add", { kind: "workroom", text: "x" }).ok).toBe(true)
    const made = (n.world().folders[YARD] as { lineup: readonly { id: string; workKey: { id: string } }[] }).lineup
    const book = made.find(e => e.workKey.id === "r2")?.id ?? ""
    expect(Object.keys(n.pagesIn(book)).sort()).toEqual(["operations", "workroom"])
  })

  test("ワークルームを作ると、同じ書き込みでそのワークルーム自身のブックとノートのページ 2 枚が現れる（利用者の言語の名前で）", () => {
    const n = notes({ "@matomezu/base:lang": "matomezu:ja" })
    const done = n.act(USER, "@matomezu/base:workroom-add", {
      name: "新しい部屋",
      bird: "@matomezu/base:bird-kind-inko",
    })
    expect(done.ok).toBe(true)
    const room = done.result?.workroom as string
    const made = (n.world().folders[YARD] as { lineup: readonly { id: string; workKey: { id: string } }[] }).lineup
    const book = made.find(e => e.workKey.id === room)?.id ?? ""
    expect((n.world().folders[book] as { title?: string } | undefined)?.title).toBe("新しい部屋")
    const pages = n.pagesIn(book)
    expect(Object.keys(pages).sort()).toEqual(["operations", "workroom"])
    expect((n.world().pages[pages.workroom!] as { title?: string }).title).toBe("ワークルームノート")
    // 書いてもページは増えない
    expect(n.act(ai(room), "note-line-add", { kind: "workroom", text: "x" }).ok).toBe(true)
    expect(n.pagesIn(book)).toEqual(pages)
  })

  test("ブックの無い前から在るワークルームは、ワークルームが変わったときにブックとノートのページが現れ、在るブックは変えない", () => {
    const w: World = {
      ...yardWorld(),
      records: {
        [WORKROOM.id]: {
          r1: { id: "r1", name: "r1", bird: "@matomezu/base:bird-kind-inko", createdAt: "t" },
          r2: { id: "r2", name: "r2", bird: "@matomezu/base:bird-kind-inko", createdAt: "t" },
        },
      },
    }
    const update = (room: string) =>
      performIn(
        w,
        "@matomezu/base:workroom-update",
        { name: `${room}x`, bird: "@matomezu/base:bird-kind-inko" },
        { record: room },
        {
          ...yardCtx(USER),
          newId: sequence("u"),
        },
      ) as Extract<PerformedIn, { ok: true }>
    const made = update("r2")
    expect(made.ok).toBe(true)
    const yard = made.changes?.folders[YARD] as { lineup: readonly { id: string; workKey: { id: string } }[] }
    const book = yard.lineup.find(e => e.workKey.id === "r2")?.id ?? ""
    expect(made.changes?.folders[book]).toMatchObject({ folderRole: "book", title: "r2x" })
    // r1 のブック b1 は在るので、名前だけ直す
    const kept = update("r1")
    expect(kept.changes?.folders[YARD]).toBeUndefined()
    expect(kept.changes?.folders.b1).toMatchObject({ title: "r1x" })
  })

  test("AI はほかのワークルームのノートを名指せず、利用者はワークルームを名指して書く", () => {
    const n = notes()
    expect(n.act(ai("r2"), "note-line-add", { kind: "workroom", text: "x", workroom: "r1" })).toMatchObject({
      ok: false,
    })
    expect(n.act(USER, "note-line-add", { kind: "workroom", text: "x" })).toMatchObject({ ok: false })
    expect(n.act(USER, "note-line-add", { kind: "workroom", text: "x", workroom: "r1" }).ok).toBe(true)
    expect(n.lines()[0]?.workroom).toBe("r1")
  })
})

describe("字数の上限（利用者の設定）", () => {
  const limited = () => notes({ [WORKROOM_NOTE_LIMIT.id]: 200 })

  test("書いたあとに上限を超えるなら、今の字数と上限と古い行の id を添えて断る", () => {
    const n = limited()
    const first = n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "あ".repeat(150) })
    expect(n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "い".repeat(50) }).ok).toBe(true)
    const over = n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "う" })
    expect(over).toMatchObject({ ok: false, kind: A("over-limit") })
    expect(unmarked(over.detail ?? "")).toContain("201 characters, over its limit of 200 (it has 200 now)")
    expect(unmarked(over.detail ?? "")).toContain(`${first.result?.line as string} (150)`)
    // 上限は区分ごと（運用ノートは既定の 2000）
    expect(n.act(ai("r1"), "note-line-add", { kind: "operations", text: "う".repeat(300) }).ok).toBe(true)
  })

  test("上限を超えたノートでも、消す・ほかのノートへ移す・縮める直しは通り、増やす直しは断る", () => {
    const n = notes()
    const a = n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "あ".repeat(150) }).result?.line as string
    const b = n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "い".repeat(150) }).result?.line as string
    const c = n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "う".repeat(150) }).result?.line as string
    // 上限を 200 に下げた状態で続ける（450 字で超えている）
    const low = { ...n.world(), settings: { [WORKROOM_NOTE_LIMIT.id]: 200 } }
    const run = (args: unknown, action: string) =>
      performIn(low, A(action), args, undefined, { ...yardCtx(ai("r1")), newId: sequence("m") }) as Done
    expect(run({ line: a, text: "あ".repeat(160) }, "note-line-update")).toMatchObject({ ok: false })
    expect(run({ line: a, text: "あ" }, "note-line-update").ok).toBe(true)
    expect(run({ line: b, kind: "operations" }, "note-line-update").ok).toBe(true)
    expect(run({ line: c }, "note-line-remove").ok).toBe(true)
  })
})

describe("行を直す・移す・消す", () => {
  test("区分を変えると、もう片方のノートのページに結び直し、日付を直す", () => {
    const n = notes()
    const id = n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "長く効く" }).result?.line as string
    expect(n.act(ai("r1"), "note-line-update", { line: id, kind: "operations" }).ok).toBe(true)
    expect(n.line(id)).toMatchObject({
      page: n.pagesIn("b1").operations,
      text: "長く効く",
      at: "2026-12-02T00:00:00.000Z",
    })
    expect(n.act(ai("r1"), "note-line-update", { line: id, text: "直した" }).ok).toBe(true)
    expect(n.line(id)).toMatchObject({ page: n.pagesIn("b1").operations, text: "直した" })
  })

  test("ほかのワークルームの AI は直せず消せない。利用者はできる", () => {
    const n = notes()
    const id = n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "x" }).result?.line as string
    expect(n.act(ai("r2"), "note-line-update", { line: id, text: "y" }).ok).toBe(false)
    expect(n.act(ai("r2"), "note-line-remove", { line: id }).ok).toBe(false)
    expect(n.act(USER, "note-line-update", { line: id, text: "y" }).ok).toBe(true)
    expect(n.act(USER, "note-line-remove", { line: id }).ok).toBe(true)
    expect(n.lines()).toEqual([])
  })
})

describe("ノートのページ", () => {
  test("消せない（page-stays）。区分は直せない", () => {
    const n = notes()
    n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "x" })
    const page = n.pagesIn("b1").workroom!
    const removed = performIn(n.world(), "@matomezu/base:page-remove", { page }, { book: "b1" }, yardCtx(USER))
    expect(removed).toMatchObject({ ok: false, permission: "@matomezu/base:page-stays" })
    const renamed = performIn(
      n.world(),
      "@matomezu/base:page-update",
      { page, fields: { which: "operations" } },
      { book: "b1" },
      yardCtx(USER),
    )
    expect(renamed.ok).toBe(false)
  })

  test("AI の read_page には、行を新しい順に、日数と字数を添えて見せる", () => {
    const n = notes()
    n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "古い" })
    n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "新しい" })
    const w = n.world()
    const page = {
      ...(w.pages[n.pagesIn("b1").workroom!] as Record<string, unknown>),
      id: n.pagesIn("b1").workroom!,
      type: WORKROOM_NOTE.id,
    }
    // 日数は渡した時点から数える（行は 12-01 と 12-02 に書いた）
    const later = new Date("2026-12-05T12:00:00")
    const drawn = aiDrawnOfPage(CORE_CATALOG, sourceOf(w.records), w.folders, "b1", page, later)
    expect(drawn).not.toBe(NO_AI_DRAWN)
    if (drawn === NO_AI_DRAWN) return
    const all = drawn.all as { characters: number; lines: { text: string; daysAgo: number }[] }
    expect(all.characters).toBe(5)
    expect(all.lines.map(l => l.text)).toEqual(["新しい", "古い"])
    expect(all.lines.map(l => l.daysAgo)).toEqual([3, 4])
  })
})

describe("参加した AI に渡す文（joinedBriefingIn）", () => {
  const brief = (w: World, room: string, admin = false, settings: Record<string, unknown> = {}, budget?: number) =>
    joinedBriefingIn(
      CORE_CATALOG,
      {
        source: sourceOf(w.records),
        folders: w.folders,
        bookOf: id => bookOf({ pages: w.pages, folders: w.folders }, id),
        setting: id => settings[id],
        now: new Date("2026-12-04T12:00:00"),
      },
      room,
      admin,
      budget,
    )

  test("ノート 2 枚は行の id と日数を添えて中身ごと、ほかのページは名前と id で渡し、言い直さないよう添える", () => {
    const n = notes()
    n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "答え待ち" }, "2026-12-01T09:00:00")
    n.act(ai("r1"), "note-line-add", { kind: "operations", text: "Mac は眠ると届かない" }, "2026-12-04T09:00:00")
    const w = n.world()
    const text = unmarked(brief(w, "r1"))
    const ids = n.pagesIn("b1")
    const [workLine] = n.lines().filter(l => l.text === "答え待ち")
    expect(text).toContain("Your workroom's own book is b1")
    expect(text).toContain(`page ${ids.workroom}, 4 of 3000 characters`)
    expect(text).toContain(`[${workLine!.id}] 3 days ago: 答え待ち`)
    expect(text).toContain("today: Mac は眠ると届かない")
    expect(text).toMatch(/Its other pages: "[^"]+" \(p1\)\./)
    expect(text).toContain("do not repeat it to the user")
    // 書き方の説明は 1 度だけ指す
    expect(text.split("as note-line-add tells").length).toBe(2)
  })

  test("上限を超えたノートは、中身でなく id と字数だけを渡す", () => {
    const n = notes()
    n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "x".repeat(300) })
    const text = unmarked(brief(n.world(), "r1", false, { [WORKROOM_NOTE_LIMIT.id]: 200 }))
    expect(text).toContain(
      `(page ${n.pagesIn("b1").workroom}) has 300 characters, over its limit of 200: read it with read_page.`,
    )
    expect(text).not.toContain("x".repeat(300))
  })

  test("管理者のワークルームには、各ワークルームの作業とノートの id と字数の一覧を添える", () => {
    const n = notes()
    n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "abc" })
    const w = n.world()
    const rooms = {
      r1: { id: "r1", name: "sub1", bird: "@matomezu/base:bird-kind-suzume", createdAt: "2026-12-01T00:00:00.000Z" },
    }
    const withRooms: World = { ...w, records: { ...w.records, [WORKROOM.id]: rooms } }
    const ids = n.pagesIn("b1")
    expect(brief(withRooms, "r1", false)).not.toContain("as the administrator")
    const text = unmarked(brief(withRooms, "r1", true))
    expect(text).toContain("for you as the administrator")
    expect(text).toContain(`- sub1: `)
    expect(text).toContain(`${ids.workroom} (3 characters)`)
    expect(text).toContain(`${ids.operations} (0 characters)`)
  })

  test("字数が上限に収まらなければ、長いノートから中身を落として id と字数と read_page だけにする", () => {
    const n = notes()
    n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "w".repeat(1000) })
    n.act(ai("r1"), "note-line-add", { kind: "operations", text: "o".repeat(600) })
    const w = n.world()
    const ids = n.pagesIn("b1")
    const full = brief(w, "r1")
    expect(full).toContain("w".repeat(1000))
    // 作業のノートを落とせば収まる
    const one = brief(w, "r1", false, {}, full.length - 500)
    expect([...one].length).toBeLessThanOrEqual(full.length - 500)
    expect(unmarked(one)).toContain(`(page ${ids.workroom}) has 1000 characters: read it with read_page.`)
    expect(one).not.toContain("w".repeat(1000))
    expect(one).toContain("o".repeat(600))
    // 両方を落とす
    const both = brief(w, "r1", false, {}, full.length - 1200)
    expect(both).not.toContain("o".repeat(600))
    expect(unmarked(both)).toContain(`(page ${ids.operations}) has 600 characters: read it with read_page.`)
    expect(both).toContain("do not repeat it to the user")
  })

  test("一覧はノートより先に落とす: 一覧を落として収まれば、長くてもノートは残す", () => {
    const n = notes()
    n.act(ai("r1"), "note-line-add", { kind: "workroom", text: "w".repeat(1000) })
    const w = n.world()
    const rooms = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [
        `r${i + 1}`,
        {
          id: `r${i + 1}`,
          name: `sub${i + 1}`,
          bird: "@matomezu/base:bird-kind-suzume",
          createdAt: "2026-12-01T00:00:00.000Z",
        },
      ]),
    )
    const withRooms: World = { ...w, records: { ...w.records, [WORKROOM.id]: rooms } }
    const full = brief(withRooms, "r1", true)
    expect(full).toContain("- sub20: ")
    // ワークルームの一覧（ノートより短い）を落とせば収まる
    const fit = brief(withRooms, "r1", true, {}, full.length - 300)
    expect([...fit].length).toBeLessThanOrEqual(full.length - 300)
    expect(fit).toContain("w".repeat(1000))
    expect(fit).not.toContain("- sub20: ")
    expect(fit).toContain("The list of the workrooms for you as the administrator")
    // 一覧を落としても足りなければ、ノートも落とす
    const less = brief(withRooms, "r1", true, {}, full.length - 1500)
    expect(less).not.toContain("w".repeat(1000))
  })

  test("ワークルーム自身のブックが無く、添える物も無ければ空（プロジェクトがあれば、まだ無いとは添えない）", () => {
    const n = notes()
    expect(n.act(USER, "@matomezu/taskboard:project-add", { name: "P" }).ok).toBe(true)
    expect(brief(n.world(), "r9")).toBe("")
  })
})
