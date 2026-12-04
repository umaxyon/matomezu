// ワーカーブックの認可ステップ（base の worker-book）: tickets-history のブックを書けるのは、そのブックがワーカーブックのワークルームの AI と利用者だけ。
// 新しく作るワーカーブックは、名前がその workKey のワーカーブックの名前でなければ止める。
// ステップは宣言した種類のレコードだけを読む口と、ブックのバックヤードの印と workKey を受ける（core が行う文脈の世界から渡す）
import { describe, expect, test } from "bun:test"
import { type Actor, AI, AI_NOT_JOINED, USER } from "../../../web/src/core/actor"
import type { CoreCatalog } from "../../../web/src/core/core-catalog"
import type { ActionDef } from "../../../web/src/core/def/action"
import { type BackyardEntry, HOME_ID } from "../../../web/src/core/folders"
import { performIn } from "../../../web/src/core/perform-world"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import type { Records } from "../../../web/src/core/records"
import { TICKETS_HISTORY } from "../../../web/src/plugins/base/library/backyards"
import { WORK_SUBJECTS_CHECK } from "../../../web/src/plugins/base/participant"
import { workerBookOf } from "../../../web/src/plugins/base/participant/worker-book"
import { WORKER_BOOK } from "../../../web/src/plugins/base/participant/worker-book-permission"
import { WORKROOM } from "../../../web/src/plugins/base/participant/workroom"
import { roomKey, YARD, yardCtx, yardWorld } from "../../backyard"
import { drawingPage, testBook } from "../../lineup"
import { CORE_CATALOG } from "../../support"

// ワークルーム自身のワーカーブックを書くと、欠けていたノートのページ 2 枚（workroomPages）が、同じ書き込みでブックの先頭に足される
const NOTE_PAGES = [expect.any(String), expect.any(String)]

describe("認可ステップを直に問う", () => {
  // 種類 s が、レコード w（id はワークルーム）の ticket を作業中のチケット（種類 t。workClosed を持つ）として答える機能台帳
  const catalog = {
    ...CORE_CATALOG,
    subjects: new Map<string, unknown>([
      ["t", { workClosed: () => false }],
      [
        "s",
        {
          workroomWorkReads: ["w"],
          workroomWorkSubjects: ["t"],
          workroomWork: (room: string, read: { record(s: string, id: string): unknown }) => {
            const w = read.record("w", room) as { ticket?: string }
            return w?.ticket
              ? { kind: "working", key: { subject: "t", id: w.ticket }, afterSwitch: "start" }
              : { kind: "idle" }
          },
        },
      ],
    ]),
  } as unknown as CoreCatalog
  const records = { w: { room: { ticket: "t1" } } } as unknown as Records
  const input = { catalog, read: readerOf(catalog, sourceOf(records), WORKER_BOOK.readsSubjects?.(catalog) ?? []) }
  const action = CORE_CATALOG.actions.get("@matomezu/base:page-add") as ActionDef
  const book = testBook("b1", "T1", [drawingPage("p1")])
  const entry = (subject: string, id: string, backyard: string = TICKETS_HISTORY.id): BackyardEntry => ({
    backyard,
    workKey: { subject, id },
  })
  const denies = (actor: Actor, backyardEntry?: BackyardEntry) =>
    WORKER_BOOK.denies(
      { kind: "folder", action, folder: book, actor, ...(backyardEntry ? { backyardEntry } : {}) },
      input,
    )
  const keeps = (actor: Actor, before?: BackyardEntry, after?: BackyardEntry) =>
    WORKER_BOOK.keeps?.(
      {
        kind: "folder",
        action,
        before: book,
        after: book,
        changes: { gone: false, place: "same", added: false, fields: [], lineup: false, pages: [] },
        backyardEntry: { ...(before ? { before } : {}), ...(after ? { after } : {}) },
        actor,
      },
      input,
    )

  test("作業中のワークルームの AI は、そのチケットのブックを書ける。ほかの AI・確定していない AI は止まり、利用者は通る", () => {
    const own = entry("t", "t1")
    const other = { kind: "ai", workroom: { id: "other" } } as const
    expect([denies({ kind: "ai", workroom: { id: "room" } }, own), denies(other, own)]).toEqual([false, true])
    expect([denies(AI_NOT_JOINED, own), denies(USER, own)]).toEqual([true, false])
    expect([keeps(AI, own, own), keeps(other, own, own), keeps(other, undefined, own), keeps(USER, own, own)]).toEqual([
      true,
      false,
      false,
      true,
    ])
  })

  test("作業中のワークルームの AI も、ワークルーム自身のブックを書ける。ほかのワークルーム自身のブックは止まる", () => {
    const working = { kind: "ai", workroom: { id: "room" } } as const
    const own = entry(WORKROOM.id, "room")
    expect([denies(working, own), keeps(working, own, own)]).toEqual([false, true])
    expect(denies(working, entry(WORKROOM.id, "other"))).toBe(true)
  })

  test("空きのワークルームの AI は、ワークルーム自身のブックを書ける。バックヤードに無いブックと、ほかのバックヤードのブックは止めない", () => {
    const idle = { kind: "ai", workroom: { id: "idle" } } as const
    expect([denies(idle, entry(WORKROOM.id, "idle")), denies(idle, entry("t", "t1"))]).toEqual([false, true])
    expect([denies(idle), denies(idle, entry("t", "t1", "@x/y:yard"))]).toEqual([false, false])
  })

  test("新しく作るワーカーブックは、名前がその workKey のワーカーブックの名前（引けなければ id）でなければ止まる。利用者も同じ", () => {
    const made = (title: string, actor: Actor) =>
      WORKER_BOOK.keeps?.(
        {
          kind: "folder",
          action,
          before: undefined,
          after: testBook("b2", title, []),
          changes: { gone: false, place: "same", added: true, fields: [], lineup: false, pages: [] },
          backyardEntry: { after: entry("t", "t1") },
          actor,
        },
        input,
      )
    expect([made("t1", AI), made("T1", AI), made("t1", USER), made("ほか", USER)]).toEqual([true, false, true, false])
  })

  test("読むのは、ワークルームの作業を答える種類が宣言した種類とワークルームだけ", () => {
    expect(WORKER_BOOK.readsSubjects?.(catalog)).toEqual(["w", WORKROOM.id])
  })
})

describe("行うときに core が渡す物", () => {
  const add = (actor: Actor) =>
    performIn(
      yardWorld(),
      "@matomezu/base:page-add",
      { type: "@matomezu/drawing:drawing" },
      { book: "b1" },
      yardCtx(actor),
    )

  test("ワーカーブックのワークルームの AI と利用者はページを足せ、ほかの AI は worker-book で断られる", () => {
    expect(add({ kind: "ai", workroom: { id: "r1" } }).ok).toBe(true)
    expect(add(USER).ok).toBe(true)
    expect(add({ kind: "ai", workroom: { id: "r2" } })).toMatchObject({
      ok: false,
      reason: "denied",
      permission: "@matomezu/base:worker-book",
    })
  })
})

describe("アノテーションは止めない", () => {
  const note = {
    id: "n1",
    annotation: "@matomezu/base:note",
    anchors: ["a"],
    props: { workroom: "r2", text: "見て", bubble: true, addedAt: "2026-11-21T00:00:00.000Z", removeOnRead: false },
  }
  const world = yardWorld()
  const box = { id: "a", item: "@matomezu/box:shape-nest-box", x: 0, y: 0, props: { caption: "a", body: "" } }
  const readNote = (actor: Actor) =>
    performIn(
      {
        ...world,
        pages: { ...world.pages, p1: drawingPage("p1", { items: [box] }) },
        annotations: { p1: [note] },
      } as never,
      "@matomezu/base:note-read",
      { note: "n1" },
      { page: "p1" },
      yardCtx(actor),
    )

  test("ほかのワークルームの AI も、自分に送られたワーカーブックの伝言に答えられる", () => {
    expect(readNote({ kind: "ai", workroom: { id: "r2" } })).toMatchObject({ ok: true })
  })

  test("問いと確かめを直に問っても、アノテーションが対象のアクションは止めない", () => {
    const action = CORE_CATALOG.actions.get("@matomezu/base:note-read") as ActionDef
    const book = testBook("b1", "T1", [drawingPage("p1")])
    const other: Actor = { kind: "ai", workroom: { id: "other" } }
    const input = { catalog: CORE_CATALOG, read: readerOf(CORE_CATALOG, sourceOf({} as Records), []) }
    const backyardEntry: BackyardEntry = { backyard: TICKETS_HISTORY.id, workKey: { subject: "t", id: "t1" } }
    expect(WORKER_BOOK.denies({ kind: "folder", action, folder: book, actor: other, backyardEntry }, input)).toBe(false)
    expect(
      WORKER_BOOK.keeps?.(
        {
          kind: "folder",
          action,
          before: book,
          after: book,
          changes: { gone: false, place: "same", added: false, fields: [], lineup: false, pages: [] },
          backyardEntry: { before: backyardEntry, after: backyardEntry },
          actor: other,
        },
        input,
      ),
    ).toBe(true)
  })
})

describe("ワーカーブックにページを足す（worker-page-add）", () => {
  const ai = (room: string): Actor => ({ kind: "ai", workroom: { id: room } })
  const add = (actor: Actor, args: object = {}) =>
    performIn(
      yardWorld(),
      "@matomezu/base:worker-page-add",
      { type: "@matomezu/drawing:drawing", title: "メモ", ...args },
      undefined,
      yardCtx(actor),
    )
  type Rows = Record<string, { lineup: { id: string }[] } | undefined>
  const foldersOf = (done: ReturnType<typeof add>): Rows =>
    done.ok ? ((done.changes?.folders ?? {}) as unknown as Rows) : {}

  test("ブックが在れば、その最後に足す", () => {
    const done = add(ai("r1"))
    expect(done).toMatchObject({ ok: true, result: { book: "b1" } })
    const page = (done as { result: { page: string } }).result.page
    expect(foldersOf(done).b1?.lineup.map(r => r.id)).toEqual([...NOTE_PAGES, "p1", page])
  })

  test("ブックが無ければ、ワークルームの名前で作り、workKey を付けてバックヤードの最後に置く（書庫ホームには入れない）", () => {
    const done = add(ai("r2"))
    expect(done.ok).toBe(true)
    const book = (done as { result: { book: string } }).result.book
    expect(foldersOf(done)[YARD]?.lineup as unknown[]).toEqual([
      { kind: "book", id: "b1", workKey: roomKey("r1") },
      { kind: "book", id: book, workKey: roomKey("r2") },
    ])
    expect(foldersOf(done)[HOME_ID]).toBeUndefined()
  })

  test("利用者はワークルームを渡して足す。AI がほかのワークルームを渡すと worker-book で断られ、ワークルームの無い者は足せない", () => {
    expect(add(USER, { workroom: "r1" })).toMatchObject({ ok: true, result: { book: "b1" } })
    expect(add(ai("r2"), { workroom: "r1" })).toMatchObject({
      ok: false,
      reason: "denied",
      permission: "@matomezu/base:worker-book",
    })
    expect(add(USER).ok).toBe(false)
  })
})

describe("ワーカーブックを持てる作業のレコードの種類", () => {
  // 種類 s が、ワークルームの作業として種類 kind の k1 を答え、workroomWorkSubjects に listed を書いた機能台帳
  // （種類 t は workClosed と workRecordName を持ち、u はどちらも持たず、v は workClosed だけ持つ）
  const catalogWith = (kind: string, listed: readonly string[]) =>
    ({
      ...CORE_CATALOG,
      subjects: new Map<string, unknown>([
        ["t", { id: "t", workClosed: () => false, workRecordName: () => ({ label: "K1", name: "k1" }) }],
        ["u", { id: "u" }],
        ["v", { id: "v", workClosed: () => false }],
        [
          "s",
          {
            id: "s",
            workroomWorkSubjects: listed,
            workroomWork: () => ({ kind: "working", key: { subject: kind, id: "k1" }, afterSwitch: "start" }),
          },
        ],
      ]),
    }) as unknown as CoreCatalog
  const keyOf = (kind: string, listed: readonly string[]) => {
    const catalog = catalogWith(kind, listed)
    return workerBookOf(catalog, readerOf(catalog, sourceOf({}), []), "r1").workKey
  }

  test("workroomWorkSubjects に書いた、workClosed を持つ種類の作業なら、その作業のブック。ほかはワークルーム自身のブック", () => {
    expect(keyOf("t", ["t"])).toEqual({ subject: "t", id: "k1" })
    expect(keyOf("t", [])).toEqual({ subject: WORKROOM.id, id: "r1" })
    expect(keyOf("u", ["u"])).toEqual({ subject: WORKROOM.id, id: "r1" })
  })

  test("workroomWorkSubjects の種類が、台帳に無いか workClosed か workRecordName を持たなければ、台帳アセンブルで E133", () => {
    const codes = (listed: readonly string[]) => WORK_SUBJECTS_CHECK(catalogWith("t", listed)).map(p => p.code)
    expect(codes(["t"])).toEqual([])
    expect(codes(["u", "v", "none"])).toEqual(["E133", "E133", "E133"])
  })
})

describe("引継ぎページを書いて会話をリフレッシュする（refresh-request）", () => {
  const room = (id: string, extra: object = {}) => ({
    id,
    name: id,
    bird: "suzume",
    createdAt: "2026-11-01T00:00:00Z",
    ...extra,
  })
  // r2 の引継ぎ対象チケットは r1 の作業（r1 のワーカーブック b1 が在る）
  const ask = (opts: { target?: boolean; gone?: boolean; action?: string; afterSwitch?: string } = {}) => {
    const rooms = {
      ...(opts.gone ? {} : { r1: room("r1") }),
      r2: room("r2", {
        ...(opts.target === false ? {} : { handoffTarget: roomKey("r1") }),
        ...(opts.afterSwitch ? { afterSwitch: opts.afterSwitch } : {}),
      }),
    }
    return performIn(
      { ...yardWorld(), records: { [WORKROOM.id]: rooms } as never },
      opts.action ?? "@matomezu/base:refresh-request",
      { type: "@matomezu/drawing:drawing", title: "Handoff" },
      undefined,
      yardCtx({ kind: "ai", workroom: { id: "r2" } }),
    )
  }
  const lineupOf = (done: ReturnType<typeof ask>) =>
    done.ok
      ? (
          done.changes?.folders as unknown as Record<string, { lineup: { id: string }[] } | undefined> | undefined
        )?.b1?.lineup.map(e => e.id)
      : undefined

  test("引継ぎ対象チケットのワーカーブックの最後に引継ぎページを足し、そのページを読めと言う文のリフレッシュリクエストを返す", () => {
    const done = ask()
    expect(done.ok).toBe(true)
    const added = lineupOf(done)
    expect(added).toEqual([...NOTE_PAGES, "p1", expect.any(String)])
    if (!done.ok) return
    expect(done.refreshRequest?.text).toContain(`page "${added?.at(-1)}" in book "b1"`)
    expect(done.refreshRequest?.text).toContain('read_folder with folder "my-workdesk"')
    expect(done.refreshRequest?.text).toContain("given again")
  })

  test("引継ぎページに書いた文は、空にしたあとの文にそのまま入れ（読み直させない）、長すぎれば read_page で読ませる", () => {
    const done = (text: string) =>
      performIn(
        { ...yardWorld(), records: { [WORKROOM.id]: { r1: room("r1") } } as never },
        "@matomezu/base:refresh-request",
        { type: "@matomezu/markdown:markdown", title: "Handoff", fields: { text } },
        undefined,
        yardCtx({ kind: "ai", workroom: { id: "r1" } }),
      )
    const short = done("# 引継ぎ\n残りは X")
    if (!short.ok) throw new Error("refused")
    expect(short.refreshRequest?.text).toContain("so do not read it again:\n# 引継ぎ\n残りは X\n")
    expect(short.refreshRequest?.text).not.toContain("read it with read_page")
    const long = done("x".repeat(5000))
    if (!long.ok) throw new Error("refused")
    expect(long.refreshRequest?.text).toContain("read it with read_page")
    expect(long.refreshRequest?.text).not.toContain("x".repeat(5000))
    // 本文を答えないタイプ（ツリー）の引継ぎページは、フィールドの文字列を並べずに read_page で読ませる
    const tree = performIn(
      { ...yardWorld(), records: { [WORKROOM.id]: { r1: room("r1") } } as never },
      "@matomezu/base:refresh-request",
      { type: "@matomezu/tree:tree", title: "Handoff", fields: { root: { caption: "節の名前" } } },
      undefined,
      yardCtx({ kind: "ai", workroom: { id: "r1" } }),
    )
    if (!tree.ok) throw new Error("refused")
    expect(tree.refreshRequest?.text).toContain("read it with read_page")
    expect(tree.refreshRequest?.text).not.toContain("節の名前")
  })

  test("作業を替えた者が始めると決めていたら（afterSwitch が start）、空にしたあとは待たずに今の作業を始めろと言い、afterSwitch も外す。wait なら利用者の指示を待たせる", () => {
    const start = ask({ afterSwitch: "start" })
    if (!start.ok) throw new Error("refused")
    expect(start.refreshRequest?.text).toContain("start your current work")
    expect(start.refreshRequest?.text).not.toContain("given again")
    expect(start.records).toEqual([{ subject: WORKROOM.id, id: "r2", record: room("r2") }])
    const wait = ask({ afterSwitch: "wait" })
    if (!wait.ok) throw new Error("refused")
    expect(wait.refreshRequest?.text).toContain("given again")
  })

  test("書けたら、同じ書き込みでワークルームの引継ぎ対象チケットを外す（ほかの物は残す）", () => {
    const done = ask()
    if (!done.ok) throw new Error("refused")
    expect(done.records).toEqual([{ subject: WORKROOM.id, id: "r2", record: room("r2") }])
  })

  test("ほかのアクションでは、引継ぎ対象チケットのワーカーブックに書けない（worker-page-add は自分のワークルームのブックに書く）", () => {
    expect(lineupOf(ask({ action: "@matomezu/base:worker-page-add" }))).toBeUndefined()
    const direct = performIn(
      {
        ...yardWorld(),
        records: { [WORKROOM.id]: { r1: room("r1"), r2: room("r2", { handoffTarget: roomKey("r1") }) } } as never,
      },
      "@matomezu/base:page-add",
      { type: "@matomezu/drawing:drawing", title: "x" },
      { book: "b1" },
      yardCtx({ kind: "ai", workroom: { id: "r2" } }),
    )
    expect(direct).toMatchObject({ ok: false })
  })

  // r1 の AI が、引継ぎ対象チケットを持たず、今の作業（work）が r1 自身の作業のとき
  const askOnWork = (work: boolean) =>
    performIn(
      { ...yardWorld(), records: { [WORKROOM.id]: { r1: room("r1", work ? { work: roomKey("r1") } : {}) } } as never },
      "@matomezu/base:refresh-request",
      { type: "@matomezu/drawing:drawing", title: "Handoff" },
      undefined,
      yardCtx({ kind: "ai", workroom: { id: "r1" } }),
    )

  test("引継ぎ対象チケットが無ければ、今の作業のワーカーブックに引継ぎページを足し、ワークルームのレコードは変えない", () => {
    const done = askOnWork(true)
    expect(done.ok).toBe(true)
    expect(lineupOf(done)).toEqual([...NOTE_PAGES, "p1", expect.any(String)])
    if (!done.ok) return
    expect(done.records ?? []).toEqual([])
    expect(done.refreshRequest?.text).toContain('in book "b1"')
    expect(done.refreshRequest?.text).not.toContain("given again")
  })

  test("引継ぎ対象チケットと今の作業の両方があれば、引継ぎ対象チケットに書く", () => {
    const done = performIn(
      {
        ...yardWorld(),
        records: {
          [WORKROOM.id]: { r1: room("r1"), r2: room("r2", { handoffTarget: roomKey("r1"), work: roomKey("r2") }) },
        } as never,
      },
      "@matomezu/base:refresh-request",
      { type: "@matomezu/drawing:drawing", title: "Handoff" },
      undefined,
      yardCtx({ kind: "ai", workroom: { id: "r2" } }),
    )
    expect(lineupOf(done)).toEqual([...NOTE_PAGES, "p1", expect.any(String)])
    if (!done.ok) throw new Error("refused")
    expect(done.records).toEqual([{ subject: WORKROOM.id, id: "r2", record: room("r2", { work: roomKey("r2") }) }])
  })

  test("引継ぎ対象チケットも今の作業も無ければ、ワークルーム自身のワーカーブックに書き、文はワークルームの名前で呼ぶ", () => {
    const done = askOnWork(false)
    expect(lineupOf(done)).toEqual([...NOTE_PAGES, "p1", expect.any(String)])
    if (!done.ok) throw new Error("refused")
    expect(done.records ?? []).toEqual([])
    expect(done.refreshRequest?.text).toContain("The handoff page of your workroom r1 is page")
  })

  test("引継ぎ対象チケットのレコードが消えたなら、無いのと同じに今のワーカーブックに書き、引継ぎ対象チケットを外す。利用者には行えない", () => {
    const done = ask({ gone: true })
    if (!done.ok) throw new Error("refused")
    expect(lineupOf(done)).toBeUndefined()
    expect(done.records).toEqual([{ subject: WORKROOM.id, id: "r2", record: room("r2") }])
    expect(done.refreshRequest?.text).toContain("The handoff page of your workroom r2 is page")
    expect(done.refreshRequest?.text).not.toContain("given again")
    const byUser = performIn(
      {
        ...yardWorld(),
        records: { [WORKROOM.id]: { r1: room("r1"), r2: room("r2", { handoffTarget: roomKey("r1") }) } } as never,
      },
      "@matomezu/base:refresh-request",
      { type: "@matomezu/drawing:drawing", title: "x" },
      undefined,
      yardCtx(USER),
    )
    expect(byUser.ok).toBe(false)
  })
})
