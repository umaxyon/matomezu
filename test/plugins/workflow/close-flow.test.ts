// 確認のあとに取り込んで完了にする形: ワークフローの確認を受ける時と Git から決まる OK のあと、確かめた事・確かめていない事、OK のない完了を止める守り
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { SAVE, type Settings, WORKFLOW } from "../../../web/src/plugins/workflow/settings"
import { ai, world } from "../../project-world"

const B = (id: string) => `@matomezu/base:${id}`
const T = (id: string) => `@matomezu/taskboard:${id}`
type Request = { id: string; state: string; afterOk?: string; reason?: string; revise?: string; workroom: string }

function setup() {
  const x = world()
  const save = (change: object) => x.act(USER, SAVE.id, { project: x.project, change })
  const [project] = x.records<{ workingLane: string }>(T("project"))
  const ticket = (assignee = x.b) =>
    x.act(USER, T("ticket-add"), { project: x.project, name: "鳥", lane: project!.workingLane, assignees: [assignee] })
      .result?.ticket as string
  const open = (room = x.b, args: object = { checked: ["テスト"], unchecked: [] }) =>
    x.act(ai(room), B("close-request-open"), { title: "済んだ", ...args })
  const request = (id: string) => x.records<Request>(B("close-request")).find(r => r.id === id)!
  const complete = (actor: Parameters<typeof x.act>[0], t: string) =>
    x.act(actor, T("ticket-complete"), {}, { record: t })
  return { ...x, save, ticket, open, request, complete }
}
const idOf = (done: { result?: Record<string, unknown> }) => done.result?.request as string

test("初めは、確認を受けるのが取り込む前で、OK のあとは AI が閉じる。確かめた事・確かめていない事を省くと断る。Git を使わないなら OK で閉じる", () => {
  const x = setup()
  x.ticket()
  expect(JSON.stringify(x.open(x.b, {}))).toContain("checked and unchecked")
  const opened = x.open()
  expect(opened.ok).toBe(true)
  expect(x.request(idOf(opened)).afterOk).toBe("ai-closes")
  expect(x.act(USER, B("close-request-ok"), {}, { record: idOf(opened) }).ok).toBe(true)

  const y = setup()
  expect(y.save({ kind: "guard", guard: "reportChecks", on: false }).ok).toBe(true)
  expect(y.save({ kind: "git", git: "none" }).ok).toBe(true)
  y.ticket()
  const plain = y.open(y.b, {})
  expect(plain.ok).toBe(true)
  expect(y.request(idOf(plain)).afterOk).toBeUndefined()
  expect(y.act(USER, B("close-request-ok"), {}, { record: idOf(plain) }).ok).toBe(false)
})

test("利用者の OK で OK 済みになり、AI に取り込むよう伝わる。AI が完了にすると閉じた。守りが On なら、OK の前の AI の完了は止まる", () => {
  const x = setup()
  expect(x.save({ kind: "guard", guard: "stopUnaskedClose", on: true }).ok).toBe(true)
  expect(x.records<Settings>(WORKFLOW.id)[0]?.guards).toEqual({ stopUnaskedClose: true })
  const t = x.ticket()
  const id = idOf(x.open())
  expect(x.complete(ai(x.b), t).ok).toBe(false)
  expect(x.act(ai(x.b), B("close-request-ok"), {}, { record: id }).ok).toBe(false)
  const okayed = x.act(USER, B("close-request-ok"), {}, { record: id })
  expect(okayed.ok).toBe(true)
  expect(JSON.stringify(okayed)).toContain("deliver your current work")
  expect(x.request(id).state).toBe("okayed")
  expect(JSON.stringify(x.open())).toContain("already pressed OK")
  expect(x.complete(ai(x.a), t).ok).toBe(true)
  expect(x.request(id).state).toBe("closed")
})

test("利用者は、守りが On でも OK なしで完了にできる。OK 済みを取り下げるには理由が要り、作業が替わると取り下げになる", () => {
  const x = setup()
  expect(x.save({ kind: "guard", guard: "stopUnaskedClose", on: true }).ok).toBe(true)
  const first = x.ticket()
  expect(x.complete(USER, first).ok).toBe(true)
  const t = x.ticket()
  const id = idOf(x.open())
  expect(x.act(USER, B("close-request-ok"), {}, { record: id }).ok).toBe(true)
  expect(x.act(ai(x.b), B("close-request-withdraw"), {}, { record: id }).ok).toBe(false)
  const withdrawn = x.act(ai(x.b), B("close-request-withdraw"), { reason: "本線とぶつかった" }, { record: id })
  expect(withdrawn.ok).toBe(true)
  expect(x.request(id)).toMatchObject({ state: "withdrawn", reason: "本線とぶつかった" })
  const again = idOf(x.open())
  expect(x.act(USER, B("close-request-ok"), {}, { record: again }).ok).toBe(true)
  expect(x.act(USER, T("ticket-update"), { lane: "unsorted" }, { record: t }).ok).toBe(true)
  expect(x.request(again).state).toBe("withdrawn")
})

test("確認を両方で受けると、1 回目の OK のあとに尋ね直し、2 回目の OK で閉じる。2 回目を取り下げると 1 回目の OK も取り下げる", () => {
  const x = setup()
  expect(x.save({ kind: "scene", scene: "review", review: "both", text: null, on: true }).ok).toBe(true)
  x.ticket()
  const first = idOf(x.open())
  expect(x.request(first).afterOk).toBe("ask-again")
  expect(x.act(USER, B("close-request-ok"), {}, { record: first }).ok).toBe(true)
  const second = idOf(x.open())
  expect(x.request(second).afterOk).toBeUndefined()
  expect(x.act(ai(x.b), B("close-request-withdraw"), {}, { record: second }).ok).toBe(true)
  expect(x.request(first).state).toBe("withdrawn")
})

test("直しを頼むと取り下げになり、頼みの文が AI に届く。利用者だけが頼める", () => {
  const x = setup()
  x.ticket()
  const id = idOf(x.open())
  expect(x.act(ai(x.b), B("close-request-revise"), { text: "名前の順に" }, { record: id }).ok).toBe(false)
  const revised = x.act(USER, B("close-request-revise"), { text: "名前の順に" }, { record: id })
  expect(revised.ok).toBe(true)
  expect(JSON.stringify(revised)).toContain("名前の順に")
  expect(x.request(id)).toMatchObject({ state: "withdrawn", revise: "名前の順に" })
})

test("AI が OK のないまま完了にすると、完了の郵便が 1 通届く。OK のあとと、利用者が完了にしたときは届かない", () => {
  const x = setup()
  const completedMails = () =>
    x
      .records<{ mail: string; from: string; props: { report?: string } }>(B("mail"))
      .filter(m => m.mail === T("ticket-completed-mail"))
  const first = x.ticket()
  expect(x.act(ai(x.b), T("ticket-complete"), { report: "鳥を足した" }, { record: first }).ok).toBe(true)
  expect(completedMails().map(m => m.props.report)).toEqual(["鳥を足した"])

  const second = x.ticket()
  const id = idOf(x.open())
  expect(x.act(USER, B("close-request-ok"), {}, { record: id }).ok).toBe(true)
  expect(x.complete(ai(x.b), second).ok).toBe(true)
  expect(completedMails()).toHaveLength(1)

  const third = x.ticket()
  expect(x.complete(USER, third).ok).toBe(true)
  expect(completedMails()).toHaveLength(1)
})

test("確認を受けないプロジェクトでは、守りが On でも AI は完了にできる", () => {
  const x = setup()
  expect(x.save({ kind: "guard", guard: "stopUnaskedClose", on: true }).ok).toBe(true)
  expect(x.save({ kind: "scene", scene: "review", review: "never", text: null, on: true }).ok).toBe(true)
  const t = x.ticket()
  expect(x.complete(ai(x.b), t).ok).toBe(true)
})

test("完了のレーンの無いプロジェクトでは、閉じてよいかを尋ねる時に断る", () => {
  const x = setup()
  x.ticket()
  expect(x.act(USER, T("project-update"), { doneLane: "none" }, { record: x.project }).ok).toBe(true)
  expect(JSON.stringify(x.open())).toContain("no done lane")
})

test("尋ねたあとに確認を受ける時や Git を変えても、控えた OK のあとは変わらない", () => {
  const x = setup()
  x.ticket()
  const id = idOf(x.open())
  expect(x.save({ kind: "git", git: "none" }).ok).toBe(true)
  expect(x.save({ kind: "scene", scene: "review", review: "both", text: null, on: true }).ok).toBe(true)
  expect(x.request(id).afterOk).toBe("ai-closes")
  expect(x.act(USER, B("close-request-ok"), {}, { record: id }).ok).toBe(true)
  expect(x.request(id).state).toBe("okayed")
})

test("郵便を消しても OK 済みは残り、同じチケットを受けたほかのワークルームの AI も、その OK で完了にできる", () => {
  const x = setup()
  expect(x.save({ kind: "guard", guard: "stopUnaskedClose", on: true }).ok).toBe(true)
  const t = x.ticket()
  expect(x.act(USER, T("ticket-update"), { assignees: [x.b, x.a] }, { record: t }).ok).toBe(true)
  const id = idOf(x.open())
  expect(x.act(USER, B("close-request-ok"), {}, { record: id }).ok).toBe(true)
  const mail = x.records<{ id: string; mail: string }>(B("mail")).find(m => m.mail === B("close-request-mail"))!
  expect(x.act(USER, B("mail-remove"), {}, { record: mail.id }).ok).toBe(true)
  expect(x.request(id).state).toBe("okayed")
  expect(x.complete(ai(x.a), t).ok).toBe(true)
  expect(x.request(id).state).toBe("closed")
})
