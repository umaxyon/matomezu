// タスクボード（プロジェクトとチケット。レコード）: 作る・直す・断る、AI の権限、番号、閉じたプロジェクト

import { expect, test } from "bun:test"
import { AI, USER } from "../../../web/src/core/actor"
import { performIn, permittedIn } from "../../../web/src/core/perform-world"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { PROJECT } from "../../../web/src/plugins/taskboard/project"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket"
import { CORE_CATALOG, newStore } from "../../support"

const P = PROJECT.id
const T = TICKET.id
const A = (id: string) => `@matomezu/taskboard:${id}`

type Done = { ok: boolean; reason?: string; result?: Record<string, unknown> }
type Project = {
  id: string
  prefix: string
  closed: boolean
  cardSize: string
  lanes: { kind: string; id?: string; name?: string; cardSize?: string }[]
  tags: { id: string; name: string; enabled: boolean }[]
  cardShows: { priority: boolean; volume: boolean }
  laneShows: { count: boolean }
}

function ready() {
  const store = newStore()
  const ctx = (actor: typeof AI | typeof USER) => ({
    catalog: CORE_CATALOG,
    controlCenter: BUILTIN_CONTROL_CENTER as never,
    lang: "ja" as const,
    newId: () => `n${Math.random()}`,
    now: "2026-11-12T00:00:00.000Z",
    today: "2026-11-12",
    actor,
  })
  const run = (actor: typeof AI | typeof USER, action: string, args: unknown, on?: { record: string }) => {
    const s = store.state.getState()
    const world = {
      pages: {},
      folders: {},
      settings: s.settings,
      annotations: {},
      records: s.records,
      counters: s.counters,
    }
    return performIn(world, A(action), args, on, ctx(actor)) as unknown as Done
  }
  // 利用者として行い、結果を store に写す（store.actions.perform は利用者）
  const user = (action: string, args: unknown, on?: { record: string }) =>
    (store.actions.perform as unknown as (id: string, a: unknown, o?: { record: string }) => Done)(A(action), args, on)
  const projects = () => Object.values(store.state.getState().records[P] ?? {}) as Project[]
  const tickets = () =>
    Object.values(store.state.getState().records[T] ?? {}) as {
      id: string
      number: number
      lane: string
      tags: string[]
      priority: string
      volume: string
      assignees: string[]
      updatedAt: string
      project: string
    }[]
  return { store, run, user, projects, tickets }
}

test("プロジェクトを作ると、テンプレのレーン（未着手・作業中・完了と未分類）とタグ（タスク・バグ）が入る", () => {
  const { user, projects } = ready()
  expect(user("project-add", { name: "P" }).ok).toBe(true)
  const [p] = projects()
  expect(p?.prefix).toBe("A-")
  expect(p?.lanes.map(l => l.name ?? l.kind)).toEqual(["未着手", "作業中", "完了", "unsorted"])
  expect(p?.tags.map(t => t.name)).toEqual(["タスク", "バグ"])
  // チケットサイズは L で、レーンは継承、完了のレーンだけ S
  expect(p?.cardSize).toBe("large")
  expect(p?.lanes.map(l => (l.kind === "lane" ? l.cardSize : l.kind))).toEqual([
    "inherit",
    "inherit",
    "small",
    "unsorted",
  ])
})

test("プロジェクトを作るときは名前が要る（既定の名前は無い）", () => {
  const { user, projects } = ready()
  expect(user("project-add", {}).ok).toBe(false)
  expect(user("project-add", { name: " " }).ok).toBe(false)
  expect(projects()).toHaveLength(0)
})

test("参加した AI には、プロジェクトが 1 つも無い（閉じた物も数える）間だけ、まだ無いことを添える", () => {
  const { store, user, projects } = ready()
  const say = () =>
    PROJECT.aiJoinedWorkroom?.(
      "w1",
      readerOf(CORE_CATALOG, sourceOf(store.state.getState().records), PROJECT.aiJoinedWorkroomReads ?? []),
    )
  expect(say()).toContain("There is no project")
  expect(user("project-add", { name: "P" }).ok).toBe(true)
  expect(say()).toBeUndefined()
  const [p] = projects()
  expect(user("project-close", {}, { record: p?.id ?? "" }).ok).toBe(true)
  expect(say()).toBeUndefined()
})

test("チケットプレフィクスは、大文字小文字を分けずに、プロジェクトをまたいで重ならない", () => {
  const { user, projects } = ready()
  user("project-add", { name: "P", prefix: "AB-" })
  expect(user("project-add", { name: "P", prefix: "ab-" }).ok).toBe(false)
  expect(projects()).toHaveLength(1)
})

test("AI はプロジェクトを作る・閉じる・開け直す・チケットを足す・直すはできるが、プロジェクトを直す・チケットを消すはできない", () => {
  const { user, run, projects, tickets } = ready()
  expect(run(AI, "project-add", { name: "P", prefix: "X-" }).ok).toBe(true)
  user("project-add", { name: "P", prefix: "Y-" })
  const p = projects().find(x => x.prefix === "Y-") as Project
  const added = user("ticket-add", { project: p.id, name: "a", lane: "unsorted" })
  expect(added.ok).toBe(true)
  const t = tickets()[0]?.id as string
  expect(run(AI, "ticket-update", { name: "b" }, { record: t }).ok).toBe(true)
  for (const [a, args, on] of [
    ["project-update", { name: "z" }, p.id],
    ["ticket-remove", {}, t],
  ] as const)
    expect(run(AI, a, args, { record: on })).toMatchObject({ ok: false, reason: "not-allowed" })
  expect(run(AI, "project-close", {}, { record: p.id }).ok).toBe(true) // run は store に写さない
  user("project-close", {}, { record: p.id })
  expect(run(AI, "project-reopen", {}, { record: p.id }).ok).toBe(true)
})

test("チケットの番号はプロジェクトごとに続き、消しても使い回さない。レーンに unsorted を指すと未分類、優先度は中、チケットボリュームは見積もっていない", () => {
  const { user, projects, tickets } = ready()
  user("project-add", { name: "P" })
  const p = projects()[0] as Project
  user("ticket-add", { project: p.id, name: "a", lane: "unsorted" })
  user("ticket-add", { project: p.id, name: "b", lane: "unsorted" })
  // 消せるのは完了の物だけ
  user("ticket-complete", {}, { record: tickets()[1]?.id as string })
  user("ticket-remove", {}, { record: tickets()[1]?.id as string })
  user("ticket-add", { project: p.id, name: "c", lane: "unsorted" })
  expect(tickets().map(t => t.number)).toEqual([1, 3])
  expect(tickets()[0]).toMatchObject({ lane: "unsorted", tags: [], priority: "medium", volume: "none" })
})

test("チケットボリュームは ticket-add で選べ、ticket-update で変えられる。同じチケットボリュームなら最終更新は進まない。段に無い値は断る", () => {
  const { user, projects, tickets } = ready()
  user("project-add", { name: "P" })
  const p = projects()[0] as Project
  expect(user("ticket-add", { project: p.id, name: "a", lane: "unsorted", volume: "l" }).ok).toBe(true)
  const t = tickets()[0]?.id as string
  expect(tickets()[0]?.volume).toBe("l")
  const at = tickets()[0]?.updatedAt
  expect(user("ticket-update", { volume: "l" }, { record: t }).ok).toBe(true)
  expect(tickets()[0]?.updatedAt).toBe(at as string)
  expect(user("ticket-update", { volume: "xs" }, { record: t }).ok).toBe(true)
  expect(tickets()[0]?.volume).toBe("xs")
  expect(user("ticket-update", { volume: "huge" }, { record: t }).ok).toBe(false)
  expect(user("ticket-add", { project: p.id, name: "b", lane: "unsorted", volume: "5" }).ok).toBe(false)
})

test("チケットを足すとき、無いレーン・無いタグ・使わないタグは断る", () => {
  const { user, projects, tickets } = ready()
  user("project-add", { name: "P" })
  const p = projects()[0] as Project
  expect(user("ticket-add", { project: p.id, name: "a", lane: "nothing" }).ok).toBe(false)
  expect(user("ticket-add", { project: p.id, name: "a", lane: "unsorted", tags: ["nothing"] }).ok).toBe(false)
  const lane = p.lanes[0]?.id as string
  const tag = p.tags[0]?.id as string
  const bug = p.tags[1]?.id as string
  // 同じタグを 2 回（id と名前でも）は断る
  expect(
    user("ticket-add", { project: p.id, name: "a", lane: "unsorted", tags: [tag, p.tags[0]?.name as string] }).ok,
  ).toBe(false)
  expect(user("ticket-add", { project: p.id, name: "a", lane, tags: [bug, tag] }).ok).toBe(true)
  expect(tickets()[0]?.tags).toEqual([bug, tag])
  const tags = p.tags.map((t, i) => ({ ...t, enabled: i !== 0 }))
  expect(
    user("project-update", { tags: tags.map(t => ({ ...t, color: "primary", prompt: "" })) }, { record: p.id }).ok,
  ).toBe(true)
  expect(user("ticket-add", { project: p.id, name: "b", lane: "unsorted", tags: [tag] }).ok).toBe(false)
  expect(tickets()).toHaveLength(1)
})

test("閉じたプロジェクトにはチケットを足せないが、あるチケットは直せる。開け直すと足せる", () => {
  const { user, projects, tickets } = ready()
  user("project-add", { name: "P" })
  const p = projects()[0] as Project
  user("ticket-add", { project: p.id, name: "a", lane: "unsorted" })
  user("project-close", {}, { record: p.id })
  expect(user("ticket-add", { project: p.id, name: "b", lane: "unsorted" }).ok).toBe(false)
  expect(user("ticket-update", { name: "c" }, { record: tickets()[0]?.id as string }).ok).toBe(true)
  user("project-reopen", {}, { record: p.id })
  expect(user("ticket-add", { project: p.id, name: "b", lane: "unsorted" }).ok).toBe(true)
})

test("プロジェクトを直すと、id の無いレーン・タグは新しく入り、id のある物は残り、省いた物は消える", () => {
  const { user, projects } = ready()
  user("project-add", { name: "P" })
  const p = projects()[0] as Project
  const [todo] = p.lanes
  const [task] = p.tags
  const done = user(
    "project-update",
    {
      name: "新しい名前",
      prefix: "NEW",
      lanes: [
        { kind: "unsorted", shown: true },
        { kind: "lane", id: todo?.id, name: "やる", prompt: "", cardSize: "inherit" },
        { kind: "lane", name: "見直し", prompt: "p", cardSize: "inherit" },
      ],
      tags: [
        { ...task, name: "仕事" },
        { name: "調べ物", color: "success", enabled: false, prompt: "" },
      ],
    },
    { record: p.id },
  )
  expect(done.ok).toBe(true)
  const q = projects()[0] as Project
  expect(q).toMatchObject({ prefix: "NEW" })
  expect(q.lanes.map(l => l.name ?? l.kind)).toEqual(["unsorted", "やる", "見直し"])
  expect(q.lanes[1]?.id).toBe(todo?.id)
  expect(q.lanes[2]?.id).toBeString()
  expect(q.tags.map(t => t.name)).toEqual(["仕事", "調べ物"])
  expect(q.tags[0]?.id).toBe(task?.id)
})

test("新しいプロジェクトのチケットカードは優先度とチケットボリュームを出す。cardShows の priority・volume を 1 つずつ変えられ、省けば今のまま", () => {
  const { user, projects } = ready()
  user("project-add", { name: "P" })
  const p = projects()[0] as Project
  expect(p.cardShows).toEqual({ priority: true, volume: true })
  expect(user("project-update", { cardShows: { priority: false } }, { record: p.id }).ok).toBe(true)
  expect((projects()[0] as Project).cardShows).toEqual({ priority: false, volume: true })
  expect(user("project-update", { cardShows: { volume: false } }, { record: p.id }).ok).toBe(true)
  expect((projects()[0] as Project).cardShows).toEqual({ priority: false, volume: false })
  expect(user("project-update", { name: "別の名前" }, { record: p.id }).ok).toBe(true)
  expect(user("project-update", { cardShows: {} }, { record: p.id }).ok).toBe(true)
  expect((projects()[0] as Project).cardShows).toEqual({ priority: false, volume: false })
})

test("新しいプロジェクトのレーンのタイトル帯は件数を出す。laneShows の count を変えられ、省けば今のまま", () => {
  const { user, projects } = ready()
  user("project-add", { name: "P" })
  const p = projects()[0] as Project
  expect(p.laneShows).toEqual({ count: true })
  expect(user("project-update", { laneShows: { count: false } }, { record: p.id }).ok).toBe(true)
  expect((projects()[0] as Project).laneShows).toEqual({ count: false })
  expect(user("project-update", { name: "別の名前" }, { record: p.id }).ok).toBe(true)
  expect(user("project-update", { laneShows: {} }, { record: p.id }).ok).toBe(true)
  expect((projects()[0] as Project).laneShows).toEqual({ count: false })
})

test("プロジェクトを直すとき、無い id・重なる名前（前後の空白を除いて）・未分類が 1 つでない並び・ほかのプロジェクトと重なるプレフィクス（大文字小文字を問わない）は断る", () => {
  const { user, projects } = ready()
  user("project-add", { name: "P", prefix: "AB-" })
  user("project-add", { name: "P", prefix: "C" })
  const p = projects().find(x => x.prefix === "C") as Project
  const lane = (name: string, id?: string) => ({
    kind: "lane",
    name,
    prompt: "",
    cardSize: "inherit",
    ...(id ? { id } : {}),
  })
  const tag = (name: string, id?: string) => ({
    name,
    color: "primary",
    enabled: true,
    prompt: "",
    ...(id ? { id } : {}),
  })
  const unsorted = { kind: "unsorted", shown: false }
  for (const args of [
    { lanes: [unsorted, lane("a", "nope")] },
    { tags: [tag("a", "nope")] },
    { lanes: [unsorted, lane("a"), lane(" a ")] },
    { tags: [tag("a"), tag("a ")] },
    { lanes: [lane("a")] },
    { lanes: [unsorted, unsorted, lane("a")] },
    { prefix: "ab-" },
    { prefix: "ABCD" },
    { prefix: "A--" },
  ])
    expect(user("project-update", args, { record: p.id }).ok).toBe(false)
  expect(projects().find(x => x.id === p.id)).toMatchObject({ prefix: "C" })
})

test("閉じたプロジェクトは直せない。開け直すと直せる", () => {
  const { user, projects } = ready()
  user("project-add", { name: "P" })
  const p = projects()[0] as Project
  user("project-close", {}, { record: p.id })
  expect(user("project-update", { name: "z" }, { record: p.id }).ok).toBe(false)
  expect(user("project-reopen", {}, { record: p.id }).ok).toBe(true)
  expect(user("project-update", { name: "z" }, { record: p.id }).ok).toBe(true)
})

test("閉じたプロジェクトは、行う前の問いでも、開け直すほかは断る（画面は歯車を出さない）", () => {
  const { user, store, projects } = ready()
  user("project-add", { name: "P" })
  const p = projects()[0] as Project
  user("project-close", {}, { record: p.id })
  const s = store.state.getState()
  const world = {
    pages: {},
    folders: {},
    settings: s.settings,
    annotations: {},
    records: s.records,
    counters: s.counters,
  }
  const asked = (action: string) =>
    permittedIn(
      world,
      A(action) as never,
      {} as never,
      { record: p.id },
      {
        catalog: CORE_CATALOG,
        controlCenter: BUILTIN_CONTROL_CENTER as never,
        actor: USER,
      },
    )
  expect(asked("project-update")).toMatchObject({ ok: false, reason: "denied" })
  expect(asked("project-reopen").ok).toBe(true)
})

test("ticket-add は、レーン・タグ・担当を名前でも指せ、担当も一度に付けられ、チケットプレフィクスを付けた番号（label） と解決した値を返す。無い名前は選べる一覧つきで断る", () => {
  const { user, projects, tickets, store } = ready()
  const addRoom = (name: string) =>
    (
      (store.actions.perform as unknown as (id: string, a: unknown) => Done)("@matomezu/base:workroom-add", {
        name,
        bird: "@matomezu/base:bird-kind-inko",
      }) as Done & {
        result: { workroom: string }
      }
    ).result.workroom
  const made = user("project-add", { name: "P", prefix: "T-" }) as Done & {
    result: {
      project: string
      prefix: string
      lanes: { id: string; name: string }[]
      tags: { id: string; name: string }[]
    }
  }
  expect(made.result.prefix).toBe("T-")
  expect(made.result.lanes.map(l => l.name)).toEqual(["未着手", "作業中", "完了"])
  expect(made.result.tags.map(t => t.name)).toEqual(["タスク", "バグ"])
  const room = addRoom("ひよこ")
  const added = user("ticket-add", {
    project: made.result.project,
    name: "a",
    lane: "作業中",
    tags: ["バグ"],
    assignees: ["ひよこ"],
  }) as Done & {
    result: { label: string; lane: string; tags: string[]; assignees: string[] }
  }
  expect(added.result).toMatchObject({
    label: "T-0001",
    lane: made.result.lanes[1]?.id,
    tags: [made.result.tags[1]?.id],
    assignees: [room],
  })
  expect(tickets()[0]).toMatchObject({ lane: made.result.lanes[1]?.id, assignees: [room] })
  const refused = user("ticket-add", { project: made.result.project, name: "b", lane: "nothing" }) as {
    ok: false
    detail: string
  }
  expect(refused.ok).toBe(false)
  // 選べるレーンは 1 レーン 1 行に名前・id・prompt。完了のレーンは並べず、unsorted も並べる
  const [todo, doing, done] = made.result.lanes
  expect(refused.detail).toContain(`- 未着手 (${todo?.id}): `)
  expect(refused.detail).toContain(`- 作業中 (${doing?.id}): `)
  expect(refused.detail).not.toContain(`${done?.id}`)
  expect(refused.detail).toContain("\n- unsorted")
  // prompt の改行は空白にして 1 レーン 1 行に保つ
  const p = projects()[0] as Project
  const lanes = p.lanes.map(l => (l.kind === "lane" && l.id === todo?.id ? { ...l, prompt: "一行目\n  二行目" } : l))
  expect(user("project-update", { lanes }, { record: p.id }).ok).toBe(true)
  const again = user("ticket-add", { project: p.id, name: "b", lane: "nothing" }) as unknown as { detail: string }
  expect(again.detail).toContain(`- 未着手 (${todo?.id}): 一行目 二行目\n`)
  // lane を省くと断る
  expect(user("ticket-add", { project: made.result.project, name: "c" }).ok).toBe(false)
  expect(projects()).toHaveLength(1)
})

test("ticket-update は、レーン・タグ・担当を名前でも指せ、同じワークルームを名前と id で 2 回書くと断る", () => {
  const { user, projects, tickets, store } = ready()
  const addRoom = (name: string) =>
    (
      (store.actions.perform as unknown as (id: string, a: unknown) => Done)("@matomezu/base:workroom-add", {
        name,
        bird: "@matomezu/base:bird-kind-inko",
      }) as Done & { result: { workroom: string } }
    ).result.workroom
  user("project-add", { name: "P" })
  const p = projects()[0] as Project
  const room = addRoom("ひよこ")
  const t = (
    user("ticket-add", { project: p.id, name: "a", lane: "unsorted" }) as Done & { result: { ticket: string } }
  ).result.ticket
  expect(user("ticket-update", { lane: "作業中", tags: ["タスク"], assignees: ["ひよこ"] }, { record: t }).ok).toBe(
    true,
  )
  expect(tickets()[0]).toMatchObject({ lane: p.lanes[1]?.id, assignees: [room] })
  expect(user("ticket-update", { assignees: ["ひよこ", room] }, { record: t }).ok).toBe(false)
  expect(user("ticket-update", { lane: "unsorted" }, { record: t }).ok).toBe(true)
  expect(tickets()[0]).toMatchObject({ lane: "unsorted" })
})

test("ticket-update の assigneesAdd と assigneesRemove は担当を足し・外す（1 つでも足せない・外せない物があれば全体を断り、ほかの担当の引数と一緒には断る）", () => {
  const { user, projects, tickets, store } = ready()
  const addRoom = (name: string) =>
    (
      (store.actions.perform as unknown as (id: string, a: unknown) => Done)("@matomezu/base:workroom-add", {
        name,
        bird: "@matomezu/base:bird-kind-inko",
      }) as Done & { result: { workroom: string } }
    ).result.workroom
  user("project-add", { name: "P" })
  const p = projects()[0] as Project
  const a = addRoom("ひよこ")
  const b = addRoom("すずめ")
  const c = addRoom("つばめ")
  const t = (
    user("ticket-add", { project: p.id, name: "a", lane: "unsorted", assignees: [a] }) as Done & {
      result: { ticket: string }
    }
  ).result.ticket
  expect(user("ticket-update", { assigneesAdd: ["すずめ", c] }, { record: t }).ok).toBe(true)
  expect(tickets()[0]?.assignees).toEqual([a, b, c])
  expect(user("ticket-update", { assigneesAdd: ["からす"] }, { record: t }).ok).toBe(false)
  expect(user("ticket-update", { assigneesRemove: ["ひよこ", a] }, { record: t }).ok).toBe(false)
  expect(user("ticket-update", { assigneesAdd: [b], assignees: [a] }, { record: t }).ok).toBe(false)
  expect(user("ticket-update", { assigneesRemove: ["ひよこ", c] }, { record: t }).ok).toBe(true)
  expect(tickets()[0]?.assignees).toEqual([b])
  expect(user("ticket-update", { assigneesAdd: [a, b] }, { record: t }).ok).toBe(false)
  expect(user("ticket-update", { assigneesRemove: [a, b] }, { record: t }).ok).toBe(false)
  expect(tickets()[0]?.assignees).toEqual([b])
  expect(user("ticket-update", { assigneesRemove: [b], lane: "unsorted" }, { record: t }).ok).toBe(true)
  expect(tickets()[0]?.assignees).toEqual([])
})

test("ticket-update は、今の値をそのまま送れば通る（消したレーン・有効でなくなったタグのままでも。消したワークルームは担当から外れている。タグは名前でも）。ticket-add は有効でないタグを名前で指すと断る", () => {
  const { user, projects, tickets, store } = ready()
  const perform = store.actions.perform as unknown as (id: string, a: unknown, o?: { record: string }) => Done
  user("project-add", { name: "P" })
  const p = projects()[0] as Project
  const room = (
    perform("@matomezu/base:workroom-add", { name: "ひよこ", bird: "@matomezu/base:bird-kind-inko" }) as Done & {
      result: { workroom: string }
    }
  ).result.workroom
  const lane = p.lanes[0]?.id as string
  const tag = p.tags[0]?.id as string
  const t = (
    user("ticket-add", { project: p.id, name: "a", lane, tags: [tag], assignees: [room] }) as Done & {
      result: { ticket: string }
    }
  ).result.ticket
  // レーンを消し、タグを使わなくし、ワークルームを消す
  const lanes = p.lanes
    .filter(l => l.kind !== "lane" || l.id !== lane)
    .map(l => (l.kind === "lane" ? { ...l, prompt: "" } : l))
  const tags = p.tags.map((x, i) => ({ ...x, prompt: "", enabled: i !== 0 }))
  expect(user("project-update", { lanes, tags }, { record: p.id }).ok).toBe(true)
  perform("@matomezu/base:workroom-remove", {}, { record: room })
  // 消したワークルームは、消えた先の片付けで担当から外れている
  expect(tickets()[0]?.assignees).toEqual([])
  expect(user("ticket-update", { lane, tags: [tag], name: "b" }, { record: t }).ok).toBe(true)
  expect(user("ticket-update", { tags: ["タスク"] }, { record: t }).ok).toBe(true)
  expect(tickets()[0]).toMatchObject({ name: "b", lane, tags: [tag], assignees: [] })
  expect(user("ticket-add", { project: p.id, name: "c", lane: "unsorted", tags: ["タスク"] }).ok).toBe(false)
  // 外すと、使わないタグは付け直せない
  expect(user("ticket-update", { tags: [] }, { record: t }).ok).toBe(true)
  expect(user("ticket-update", { tags: [tag] }, { record: t }).ok).toBe(false)
})

test("ticket-update の bodyEdits は本文に 1 回だけある所を順に置き換え、bodyAppend は末尾の新しい行に足す。無い・2 回ある・body と一緒は断り、何も変えない", () => {
  const { user, projects, tickets } = ready()
  user("project-add", { name: "P" })
  const p = projects()[0] as Project
  expect(user("ticket-add", { project: p.id, name: "a", lane: "unsorted", body: "## やる事\n- 一つ\n- 二つ" }).ok).toBe(
    true,
  )
  const t = tickets()[0]?.id as string
  const body = () => (tickets()[0] as unknown as { body: string }).body
  expect(
    user("ticket-update", { bodyEdits: [{ find: "一つ", replace: "ひとつ" }], bodyAppend: "- 三つ" }, { record: t }).ok,
  ).toBe(true)
  expect(body()).toBe("## やる事\n- ひとつ\n- 二つ\n- 三つ")
  expect(user("ticket-update", { bodyEdits: [{ find: "四つ", replace: "x" }] }, { record: t }).ok).toBe(false)
  expect(user("ticket-update", { bodyEdits: [{ find: "- ", replace: "* " }] }, { record: t }).ok).toBe(false)
  expect(user("ticket-update", { body: "x", bodyAppend: "y" }, { record: t }).ok).toBe(false)
  expect(
    user(
      "ticket-update",
      {
        bodyEdits: [
          { find: "二つ", replace: "2" },
          { find: "無い", replace: "" },
        ],
      },
      { record: t },
    ).ok,
  ).toBe(false)
  expect(body()).toBe("## やる事\n- ひとつ\n- 二つ\n- 三つ")
})
