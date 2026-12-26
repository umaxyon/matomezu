// ストーリー（レコード）: 作る・直す・閉じる・消す、ストーリープレフィクス、チケットのストーリー、AI の権限、閉じたプロジェクト、ストーリーの地図の位置と矢印

import { expect, test } from "bun:test"
import { AI, type USER } from "../../../web/src/core/actor"
import { isAIListed } from "../../../web/src/core/ai-list"
import { performIn } from "../../../web/src/core/perform-world"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { PROJECT } from "../../../web/src/plugins/taskboard/project"
import { STORY } from "../../../web/src/plugins/taskboard/story"
import { TICKET } from "../../../web/src/plugins/taskboard/ticket"
import { CORE_CATALOG, newStore } from "../../support"

const A = (id: string) => `@matomezu/taskboard:${id}`

type Done = { ok: boolean; reason?: string; result?: Record<string, unknown> }
type Project = { id: string; prefix: string; storyPrefix: string }
type Story = {
  id: string
  number: number
  name: string
  body: string
  prompt: string
  closed: boolean
  due?: string
  pos: { x: number; y: number }
  links: string[]
  updatedAt: string
}
type Ticket = { id: string; story?: string }

function ready() {
  const store = newStore()
  const ctx = (actor: typeof AI | typeof USER) => ({
    catalog: CORE_CATALOG,
    controlCenter: BUILTIN_CONTROL_CENTER as never,
    lang: "ja" as const,
    newId: () => `n${Math.random()}`,
    now: "2026-12-02T00:00:00.000Z",
    today: "2026-12-02",
    actor,
  })
  // AI として行う（store には写さない）
  const ai = (action: string, args: unknown, on?: { record: string }) => {
    const s = store.state.getState()
    const world = {
      pages: {},
      folders: {},
      settings: s.settings,
      annotations: {},
      records: s.records,
      counters: s.counters,
    }
    return performIn(world, A(action), args, on, ctx(AI)) as unknown as Done
  }
  const user = (action: string, args: unknown, on?: { record: string }) =>
    (store.actions.perform as unknown as (id: string, a: unknown, o?: { record: string }) => Done)(A(action), args, on)
  const all = <R>(subject: string) => Object.values(store.state.getState().records[subject] ?? {}) as R[]
  const projects = () => all<Project>(PROJECT.id)
  const stories = () => all<Story>(STORY.id)
  const tickets = () => all<Ticket>(TICKET.id)
  user("project-add", { name: "P" })
  const project = projects()[0] as Project
  return { ai, user, project, projects, stories, tickets }
}

test("新しいプロジェクトのストーリープレフィクスは S。ストーリーの番号はプロジェクトごとに続き、S01 の形で返す", () => {
  const { user, project, stories } = ready()
  expect(project.storyPrefix).toBe("S")
  expect(user("story-add", { project: project.id, name: "a" }).result).toMatchObject({ number: 1, label: "S01" })
  user("story-remove", {}, { record: stories()[0]?.id as string })
  expect(user("story-add", { project: project.id, name: "b" }).result).toMatchObject({ number: 2, label: "S02" })
})

test("ストーリーを消すと、同じ書き込みでそれを指すチケット（ロック中も）からストーリーを外す（消えた先の片付け）", () => {
  const { user, project, stories, tickets } = ready()
  user("story-add", { project: project.id, name: "a" })
  const story = stories()[0]?.id as string
  user("ticket-add", { project: project.id, name: "t", lane: "unsorted", story })
  const ticket = tickets()[0] as Ticket
  expect(ticket.story).toBe(story)
  expect(user("ticket-lock", {}, { record: ticket.id }).ok).toBe(true)
  expect(user("story-remove", {}, { record: story }).ok).toBe(true)
  expect(tickets()[0]?.story).toBeUndefined()
  expect((tickets()[0] as { locked?: true } | undefined)?.locked).toBe(true)
})

test("ストーリープレフィクスは、どのプロジェクトのチケットプレフィクスとも重ならない（大文字小文字を分けない）", () => {
  const { user, project, projects } = ready()
  expect(user("project-add", { name: "P", prefix: "s" }).ok).toBe(false) // ほかのプロジェクトのストーリープレフィクス S と重なる
  expect(user("project-add", { name: "P", prefix: "Q", storyPrefix: "q" }).ok).toBe(false) // 自分のチケットプレフィクスと重なる
  expect(user("project-add", { name: "P", prefix: "Q", storyPrefix: "S" }).ok).toBe(true) // ストーリープレフィクスどうしは重なってよい
  expect(user("project-add", { name: "P", prefix: "R-", storyPrefix: "q" }).ok).toBe(false) // ほかのプロジェクトのチケットプレフィクスと重なる
  expect(user("project-update", { prefix: "S" }, { record: project.id }).ok).toBe(false)
  expect(user("project-update", { prefix: "S", storyPrefix: "X" }, { record: project.id }).ok).toBe(false) // Q のプロジェクトのストーリープレフィクス S と重なる
  expect(user("project-update", { storyPrefix: "X" }, { record: project.id }).ok).toBe(true)
  expect(projects().find(p => p.id === project.id)?.storyPrefix).toBe("X")
})

test("ストーリーは 99 本まで（消した物も数える）", () => {
  const { user, project } = ready()
  for (let i = 0; i < 99; i++) user("story-add", { project: project.id, name: `s${i}` })
  expect(user("story-add", { project: project.id, name: "over" }).ok).toBe(false)
})

test("AI はストーリーを直す・閉じる・消すができる", () => {
  const { ai, user, project, stories } = ready()
  user("story-add", { project: project.id, name: "a", due: "2026-12-31" })
  const s = stories()[0] as Story
  expect(s).toMatchObject({ due: "2026-12-31", closed: false })
  expect(ai("story-update", { name: "b", body: "x", due: "none" }, { record: s.id }).ok).toBe(true)
  for (const a of ["story-close", "story-remove"]) expect(ai(a, {}, { record: s.id }).ok).toBe(true)
  user("story-update", { due: "none" }, { record: s.id })
  expect(stories()[0]?.due).toBeUndefined()
})

test("期限のあるストーリーに同じ中身を渡しても最終更新は進まない", () => {
  const { user, project, stories } = ready()
  user("story-add", { project: project.id, name: "a", body: "x", due: "2026-12-31" })
  const s = stories()[0] as Story
  expect(user("story-update", { name: "a", body: "x", due: "2026-12-31", pos: s.pos }, { record: s.id }).ok).toBe(true)
  expect(stories()[0]?.updatedAt).toBe(s.updatedAt)
})

test("プロンプトを書くのは利用者だけ。書いたプロンプトは一覧の行に添え、空なら添えない", () => {
  const { ai, user, project, stories } = ready()
  user("story-add", { project: project.id, name: "a" })
  const s = stories()[0] as Story
  expect(s.prompt).toBe("")
  expect(STORY.aiRow?.(s as never)).toEqual({})
  expect(ai("story-prompt-write", { prompt: "p" }, { record: s.id }).ok).toBe(false)
  expect(user("story-add", { project: project.id, name: "b", prompt: "p" }).ok).toBe(false) // 足す・直すはプロンプトを持たない
  expect(user("story-update", { prompt: "p" }, { record: s.id }).ok).toBe(false)
  expect(user("story-prompt-write", { prompt: "バグはここへ" }, { record: s.id }).ok).toBe(true)
  const written = stories()[0] as Story
  expect(written.prompt).toBe("バグはここへ")
  expect(STORY.aiRow?.(written as never)).toEqual({ prompt: "バグはここへ" })
})

test("チケットはストーリーを id・番号・名前で指せる。閉じたストーリーには新しく入れられず、入っている物はそのまま。none で外す", () => {
  const { user, project, stories, tickets } = ready()
  user("story-add", { project: project.id, name: "ログイン" })
  user("story-add", { project: project.id, name: "検索" })
  const [login, search] = stories() as [Story, Story]
  expect(user("ticket-add", { project: project.id, name: "a", lane: "unsorted", story: "s01" }).result).toMatchObject({
    story: login.id,
  })
  expect(user("ticket-add", { project: project.id, name: "b", lane: "unsorted", story: "検索" }).result).toMatchObject({
    story: search.id,
  })
  expect(user("ticket-add", { project: project.id, name: "c", lane: "unsorted", story: "無い" }).ok).toBe(false)
  const t = tickets()[0] as Ticket
  user("story-close", {}, { record: login.id })
  expect(user("ticket-add", { project: project.id, name: "d", lane: "unsorted", story: login.id }).ok).toBe(false)
  expect(user("ticket-update", { name: "a2", story: login.id }, { record: t.id }).ok).toBe(true) // 今のストーリーのままはよい
  expect(user("ticket-update", { story: "S02" }, { record: t.id }).ok).toBe(true)
  expect(tickets()[0]?.story).toBe(search.id)
  expect(user("ticket-update", { story: "none" }, { record: t.id }).ok).toBe(true)
  expect(tickets()[0]?.story).toBeUndefined()
})

test("ほかのプロジェクトのストーリーには入れられない", () => {
  const { user, project, projects, stories } = ready()
  user("project-add", { name: "P", prefix: "B-", storyPrefix: "R" })
  const other = projects().find(p => p.prefix === "B-") as Project
  user("story-add", { project: other.id, name: "x" })
  const s = stories()[0] as Story
  expect(user("ticket-add", { project: project.id, name: "a", lane: "unsorted", story: s.id }).ok).toBe(false)
})

test("閉じたプロジェクトにはストーリーを足せないが、今あるストーリーは直せる", () => {
  const { user, project, stories } = ready()
  user("story-add", { project: project.id, name: "a" })
  user("project-close", {}, { record: project.id })
  expect(user("story-add", { project: project.id, name: "b" }).ok).toBe(false)
  expect(user("story-update", { name: "c" }, { record: stories()[0]?.id as string }).ok).toBe(true)
})

test("位置を渡さずに足すと、プロジェクトの空いた目に左上から行の順に置く。使っている目と面の外は断る", () => {
  const { user, project, projects, stories } = ready()
  user("story-add", { project: project.id, name: "a", pos: { x: 1, y: 0 } })
  user("story-add", { project: project.id, name: "b" })
  user("story-add", { project: project.id, name: "c" })
  expect(stories().map(s => [s.name, s.pos])).toEqual([
    ["a", { x: 1, y: 0 }],
    ["b", { x: 0, y: 0 }],
    ["c", { x: 2, y: 0 }],
  ])
  expect(user("story-add", { project: project.id, name: "d", pos: { x: 1, y: 0 } }).ok).toBe(false)
  expect(user("story-add", { project: project.id, name: "d", pos: { x: 12, y: 0 } }).ok).toBe(false)
  const a = stories()[0] as Story
  expect(user("story-update", { pos: { x: 0, y: 0 } }, { record: a.id }).ok).toBe(false)
  expect(user("story-update", { pos: { x: 1, y: 0 } }, { record: a.id }).ok).toBe(true) // 自分の目のまま
  expect(user("story-update", { pos: { x: 11, y: 8 } }, { record: a.id }).ok).toBe(true)
  // ほかのプロジェクトの目とは重なってよい
  user("project-add", { name: "P", prefix: "B-", storyPrefix: "R" })
  const other = projects().find(p => p.prefix === "B-") as Project
  expect(user("story-add", { project: other.id, name: "x", pos: { x: 0, y: 0 } }).ok).toBe(true)
})

test("矢印は同じプロジェクトのほかのストーリーへ 1 本だけ（AI も引ける）。消したストーリーへの矢印は、同じ書き込みで外れる", () => {
  const { ai, user, project, projects, stories } = ready()
  for (const name of ["a", "b", "c"]) user("story-add", { project: project.id, name })
  const [a, b, c] = stories() as [Story, Story, Story]
  user("project-add", { name: "P", prefix: "B-", storyPrefix: "R" })
  const other = projects().find(p => p.prefix === "B-") as Project
  user("story-add", { project: other.id, name: "x" })
  const x = stories().find(s => s.name === "x") as Story
  expect(ai("story-link", { target: b.id }, { record: a.id }).ok).toBe(true)
  expect(user("story-link", { target: b.id }, { record: a.id }).ok).toBe(true)
  expect(user("story-link", { target: a.id }, { record: b.id }).ok).toBe(true) // 逆向きは別の矢印
  expect(user("story-link", { target: b.id }, { record: a.id }).ok).toBe(false) // 重ねない
  expect(user("story-link", { target: a.id }, { record: a.id }).ok).toBe(false)
  expect(user("story-link", { target: x.id }, { record: a.id }).ok).toBe(false)
  expect(user("story-link", { target: "nothing" }, { record: a.id }).ok).toBe(false)
  user("story-link", { target: c.id }, { record: a.id })
  user("story-link", { target: c.id }, { record: b.id })
  expect(user("story-remove", {}, { record: c.id }).ok).toBe(true)
  const now = (id: string) => stories().find(s => s.id === id) as Story
  expect(now(a.id).links).toEqual([b.id])
  expect(now(b.id).links).toEqual([a.id])
  expect(ai("story-unlink", { target: b.id }, { record: a.id }).ok).toBe(true)
  expect(user("story-unlink", { target: b.id }, { record: a.id }).ok).toBe(true)
  expect(now(a.id).links).toEqual([])
  expect(user("story-unlink", { target: b.id }, { record: a.id }).ok).toBe(false)
})

test("矢印はカードの上を通らない: 間にカードがあれば引けず（AI も）、カードを動かす・足すと塞がれた矢印は同じ書き込みで外れる", () => {
  const { ai, user, project, stories } = ready()
  const at = (name: string, x: number, y: number) => user("story-add", { project: project.id, name, pos: { x, y } })
  at("g", 0, 0)
  at("h", 0, 1)
  at("j", 0, 2)
  at("k", 1, 0)
  const s = (name: string) => stories().find(x => x.name === name) as Story
  expect(user("story-link", { target: s("j").id }, { record: s("g").id }).ok).toBe(false) // h が間にある
  expect(ai("story-link", { target: s("j").id }, { record: s("g").id }).ok).toBe(false)
  expect(user("story-update", { pos: { x: 2, y: 1 } }, { record: s("h").id }).ok).toBe(true)
  expect(user("story-link", { target: s("j").id }, { record: s("g").id }).ok).toBe(true)
  expect(user("story-link", { target: s("g").id }, { record: s("j").id }).ok).toBe(true)
  expect(user("story-link", { target: s("k").id }, { record: s("g").id }).ok).toBe(true)
  // h を g と j の間へ戻すと、g→j と j→g が外れ、g→k は残る
  expect(user("story-update", { pos: { x: 0, y: 1 } }, { record: s("h").id }).ok).toBe(true)
  expect(s("g").links).toEqual([s("k").id])
  expect(s("j").links).toEqual([])
  // 動かした物の矢印も見る: k を同じ行の 3 つ右へ（間は空いている）は残り、h の下へ動かした j への矢印は外れる
  expect(user("story-update", { pos: { x: 3, y: 0 } }, { record: s("k").id }).ok).toBe(true)
  expect(s("g").links).toEqual([s("k").id])
  expect(user("story-link", { target: s("j").id }, { record: s("h").id }).ok).toBe(true)
  expect(user("story-update", { pos: { x: 0, y: 3 } }, { record: s("j").id }).ok).toBe(true) // h の真下の 2 つ下（間は空き）
  expect(s("h").links).toEqual([s("j").id])
  at("m", 1, 0) // 足したカードが g→k を塞ぐ
  expect(s("g").links).toEqual([])
  at("n", 0, 2) // 足したカードが h→j を塞ぐ
  expect(s("h").links).toEqual([])
})

test("ストーリーとプロジェクトは、開いていれば載り、閉じていれば載らない（載せる物では closed の索引キーが値を返さない）", () => {
  const story = { closed: false } as never
  const project = { closed: false } as never
  expect(isAIListed(STORY, story)).toBe(true)
  expect(isAIListed(STORY, { closed: true } as never)).toBe(false)
  expect(isAIListed(PROJECT, project)).toBe(true)
  expect(isAIListed(PROJECT, { closed: true } as never)).toBe(false)
})
