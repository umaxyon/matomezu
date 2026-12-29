// 確認のあとに取り込んで完了にする形: ワークフローの確認を受ける時と Git から決まる OK のあと、確かめた事・確かめていない事、OK のない完了を止める守り
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { withRecords } from "../../../web/src/core/records"
import { foundWorkerBookOf } from "../../../web/src/plugins/base/participant/worker-book"
import { SAVE } from "../../../web/src/plugins/workflow/save"
import { type Settings, WORKFLOW } from "../../../web/src/plugins/workflow/settings"
import { IMAGE, testPage } from "../../lineup"
import { ai, world } from "../../project-world"
import { libraryWith } from "../../support"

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

function review(
  x: ReturnType<typeof setup>,
  evidence: object = { kind: "process", checked: "2通を送った", result: "1通届いた" },
) {
  return x.act(ai(x.b), "@matomezu/question:question-ask", {
    title: "実装の確認",
    review: evidence,
    questions: [{ title: "重複", question: "取り込みますか？" }],
  })
}

function answer(x: ReturnType<typeof setup>, choice: number | string, asked = review(x)) {
  expect(asked.ok).toBe(true)
  const { sheet, book, pages } = asked.result as { sheet: string; book: string; pages: string[] }
  const page = pages[0]!
  const question = x.now().pages[page] as unknown as {
    question: string
    choices: { options: { id: string; label: string }[] }
  }
  expect(question.question).toContain("2通を送った")
  expect(question.question).toContain("1通届いた")
  expect(question.choices.options.map(o => o.label)).toEqual(["取り込んでよい", "直してほしい"])
  const value = typeof choice === "string" ? { text: choice } : { chosen: [question.choices.options[choice]!.id] }
  expect(x.act(USER, B("answer-sheet-answer"), { book, page, answer: value }, { record: sheet }).ok).toBe(true)
  expect(x.act(USER, B("answer-sheet-settle"), { sheet, book, outcome: "submitted" }).ok).toBe(true)
}

test("新規は前とあと。質問への明示承認後のクローズリクエストで閉じる。再確認で前の OK は使えない", () => {
  const x = setup()
  expect(x.records<Settings>(WORKFLOW.id)[0]?.review).toBe("both")
  x.save({ kind: "guard", guard: "stopUnaskedClose", on: true })
  const t = x.ticket()
  expect(JSON.stringify(x.open())).toContain("question-ask")
  answer(x, 1)
  expect(x.open().ok).toBe(false)
  answer(x, "OK")
  expect(x.open().ok).toBe(false)
  answer(x, 0)
  expect(x.complete(ai(x.b), t).ok).toBe(false)
  answer(x, 1)
  expect(x.open().ok).toBe(false)
  answer(x, 0)
  expect(JSON.stringify(x.open(x.b, {}))).toContain("checked and unchecked")
  const opened = x.open()
  expect(opened.ok).toBe(true)
  expect(x.request(idOf(opened)).afterOk).toBeUndefined()
  expect(x.act(USER, B("close-request-ok"), {}, { record: idOf(opened) }).ok).toBe(false)
})

test("取り込み前だけなら専用の質問で承認された作業だけを完了でき、完了郵便が1通届く", () => {
  const x = setup()
  x.save({ kind: "scene", scene: "review", review: "before", text: null, on: true })
  x.save({ kind: "guard", guard: "stopUnaskedClose", on: true })
  const t = x.ticket()
  expect(x.complete(ai(x.b), t).ok).toBe(false)
  answer(x, 0)
  expect(JSON.stringify(x.open())).toContain("ticket-complete")
  expect(x.complete(ai(x.a), t).ok).toBe(true)
  expect(x.records<{ mail: string }>(B("mail")).filter(m => m.mail === T("ticket-completed-mail"))).toHaveLength(1)
  const next = x.ticket()
  expect(x.complete(ai(x.b), next).ok).toBe(false)
})

test("作業中と完了の間のレーンへ進めても、取り込む前の承認と、尋ねているクローズリクエストは残る", () => {
  const x = setup()
  x.save({ kind: "guard", guard: "stopUnaskedClose", on: true })
  type Lane = { kind: string; id?: string }
  const project = () => x.records<{ workingLane: string; lanes: Lane[] }>(T("project"))[0]!
  const at = project().lanes.findIndex(l => l.id === project().workingLane) + 1
  const row = { kind: "lane", name: "テスト中", prompt: "", cardSize: "inherit" }
  const lanes = [...project().lanes.slice(0, at), row, ...project().lanes.slice(at)]
  expect(x.act(USER, T("project-update"), { lanes }, { record: x.project }).ok).toBe(true)
  const t = x.ticket()
  const move = (lane: string) => x.act(USER, T("ticket-update"), { lane }, { record: t })
  answer(x, 0)
  expect(move(project().lanes[at]!.id!).ok).toBe(true)
  const other = x.ticket()
  expect(x.act(ai(x.b), T("ticket-switch"), {}, { record: other }).ok).toBe(true)
  expect(x.act(ai(x.a), T("ticket-switch"), { workroom: x.b }, { record: t })).toMatchObject({
    ok: true,
    result: { lane: project().lanes[at]!.id },
  })
  const opened = x.open() // 承認が残っているので開ける
  expect(opened.ok).toBe(true)
  expect(x.act(ai(x.b), T("ticket-switch"), {}, { record: other }).ok).toBe(false)
  expect(x.act(ai(x.a), T("ticket-switch"), { workroom: x.b }, { record: other }).ok).toBe(false)
  expect(move(project().workingLane).ok).toBe(true)
  expect(move(project().lanes[at]!.id!).ok).toBe(true)
  expect(x.request(idOf(opened)).state).toBe("asking")
})

test("画面、処理、文書の証拠の欠落を断り、抜粋は実際に表示する", () => {
  const x = setup()
  x.ticket()
  for (const evidence of [
    { kind: "screen" },
    { kind: "process", checked: "試した", result: " " },
    { kind: "document", excerpt: "" },
  ])
    expect(review(x, evidence).ok).toBe(false)
  expect(review(x, { kind: "document", excerpt: "抜粋です" }).ok).toBe(true)
  expect(JSON.stringify(x.now().pages)).toContain("抜粋です")
})

test("納品の確認の文が id だけなら、文で書く事と detail の使い方を添えて断る。文に id が混じるのは通る", () => {
  const x = setup()
  x.ticket()
  const short = "0a1b2c3d"
  const full = "0a1b2c3d-1111-4222-8333-444455556666"
  for (const ids of [short, full, ` ${full}\n`, `\`${short}\``, `${short}、${full}`, `- ${full}\n- ${short}`])
    for (const evidence of [
      { kind: "process", checked: ids, result: "通った" },
      { kind: "process", checked: "試した", result: ids },
      { kind: "document", excerpt: ids },
    ]) {
      const refused = JSON.stringify(review(x, evidence))
      expect(refused).toContain("write it in words")
      expect(refused).toContain("detail")
    }
  for (const text of [`${short} を直した`, `報告は ${full}`, "12 件", "cafe", "1通", `commit ${short}`]) {
    const y = setup()
    y.ticket()
    expect(review(y, { kind: "process", checked: text, result: "通った" })).toMatchObject({ ok: true })
  }
})

test("Git なしは結果をクローズリクエストで確認し、申告の守りを切れば省略できる", () => {
  const y = setup()
  y.save({ kind: "guard", guard: "reportChecks", on: false })
  y.save({ kind: "git", git: "none" })
  y.ticket()
  const plain = y.open(y.b, {})
  expect(plain.ok).toBe(true)
  expect(y.request(idOf(plain)).afterOk).toBeUndefined()
})

test("直しを頼むと取り下げになり、頼みの文が AI に届く。利用者だけが頼める", () => {
  const x = setup()
  x.ticket()
  answer(x, 0)
  const id = idOf(x.open())
  expect(x.act(ai(x.b), B("close-request-revise"), { text: "名前の順に" }, { record: id }).ok).toBe(false)
  const revised = x.act(USER, B("close-request-revise"), { text: "名前の順に" }, { record: id })
  expect(revised.ok).toBe(true)
  expect(JSON.stringify(revised)).toContain("名前の順に")
  expect(x.request(id)).toMatchObject({ state: "withdrawn", revise: "名前の順に" })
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

test("確認の図に実画像が映るときだけ画面の確認を開く", () => {
  const x = setup()
  x.ticket()
  const actor = ai(x.b)
  const drawing = x.act(actor, B("worker-page-add"), { type: "@matomezu/drawing:drawing", title: "実物" }).result
    ?.page as string
  const image = testPage(IMAGE, "screen", { asset: "a".repeat(64), width: 160, height: 90 })
  const w = x.now()
  w.pages = { ...w.pages, screen: image }
  w.folders = { ...w.folders, ...libraryWith([], [image]).folders }
  const ask = (x0: number) =>
    x.act(actor, "@matomezu/question:question-ask", {
      title: "実物の確認",
      review: { kind: "screen" },
      questions: [
        {
          title: "変更",
          question: "取り込んでよいですか？",
          scrap: { page: drawing, area: { x: x0, y: 0, w: 200, h: 110 } },
        },
      ],
    })
  expect(ask(0).ok).toBe(false)
  expect(
    x.act(
      actor,
      "@matomezu/paper:item-place",
      {
        item: "@matomezu/scrap:shape-scrap-box",
        at: { x: 10, y: 10 },
        props: { page: "screen", area: { x: 0, y: 0, w: 160, h: 90 }, scale: 1 },
      },
      { page: drawing },
    ).ok,
  ).toBe(true)
  expect(ask(250).ok).toBe(false)
  expect(ask(0)).toMatchObject({ ok: true })
})

test("箱の中に置いた実画像も、画面の確認の図として見つける（位置は紙の上で見る）", () => {
  const x = setup()
  x.ticket()
  const actor = ai(x.b)
  const drawing = x.act(actor, B("worker-page-add"), { type: "@matomezu/drawing:drawing", title: "実物" }).result
    ?.page as string
  const image = testPage(IMAGE, "screen", { asset: "a".repeat(64), width: 160, height: 90 })
  const w = x.now()
  w.pages = { ...w.pages, screen: image }
  w.folders = { ...w.folders, ...libraryWith([], [image]).folders }
  const place = (args: object) => x.act(actor, "@matomezu/paper:item-place", args, { page: drawing })
  const box = place({ item: "@matomezu/box:shape-nest-box", at: { x: 400, y: 300 } })
  const parent = (box.result as { item: string }).item
  const scrap = place({
    item: "@matomezu/scrap:shape-scrap-box",
    parent,
    at: { x: 20, y: 20 },
    props: { page: "screen", area: { x: 0, y: 0, w: 160, h: 90 }, scale: 1 },
  })
  expect(scrap).toMatchObject({ ok: true })
  const ask = (at: { x: number; y: number }) =>
    x.act(actor, "@matomezu/question:question-ask", {
      title: "実物の確認",
      review: { kind: "screen" },
      questions: [
        {
          title: "変更",
          question: "取り込んでよいですか？",
          scrap: { page: drawing, area: { ...at, w: 200, h: 110 } },
        },
      ],
    })
  expect(ask({ x: 0, y: 0 }).ok).toBe(false)
  expect(ask({ x: 420, y: 320 })).toMatchObject({ ok: true })
})

test("送付済みのクローズリクエストでは、OK のあとに予定していた動きを保つ", () => {
  for (const afterOk of ["ask-again", "ai-closes"]) {
    const x = setup()
    x.save({ kind: "guard", guard: "stopUnaskedClose", on: true })
    const t = x.ticket()
    const w = x.now()
    w.records = withRecords(w.records, [
      {
        subject: B("close-request"),
        id: "sent",
        record: {
          id: "sent",
          workroom: x.b,
          work: { subject: T("ticket"), id: t },
          state: "okayed",
          afterOk,
          mail: "removed",
          openedAt: "2026-12-01",
          okayedAt: "2026-12-02",
        },
      },
    ])
    const other = x.ticket()
    expect(x.act(USER, T("ticket-switch"), { workroom: x.b }, { record: other }).ok).toBe(false)
    if (afterOk === "ai-closes") {
      expect(x.open().ok).toBe(false)
      expect(x.complete(ai(x.b), t).ok).toBe(true)
      expect(x.records<{ mail: string }>(B("mail")).filter(m => m.mail === T("ticket-completed-mail"))).toHaveLength(0)
    } else {
      expect(x.complete(ai(x.b), t).ok).toBe(false)
      const again = idOf(x.open())
      expect(x.request(again).afterOk).toBeUndefined()
      expect(x.act(ai(x.b), B("close-request-withdraw"), {}, { record: again }).ok).toBe(true)
      expect(x.request("sent").state).toBe("withdrawn")
    }
  }
})

for (const timing of ["before", "both"]) {
  for (const delivery of [{ kind: "no-changes" }, { kind: "delivered", target: "main", evidence: "履歴に abc123" }]) {
    test(`${timing}・${delivery.kind} は結果を示して完了だけを確認し、取り込みの承認にはならない`, () => {
      const x = setup()
      x.save({ kind: "scene", scene: "review", review: timing, text: null, on: true })
      x.save({ kind: "guard", guard: "stopUnaskedClose", on: true })
      const ticket = x.ticket()
      const args = { body: "調べた結果", checked: ["確認済み"], unchecked: [] }
      expect(x.open(x.b, args).ok).toBe(false)
      expect(x.open(x.b, { delivery, body: args.body }).ok).toBe(false)
      expect(x.open(x.b, { ...args, delivery, body: " " }).ok).toBe(false)
      expect(x.open(x.b, { ...args, delivery: { kind: "delivered", target: "main" } }).ok).toBe(false)
      const opened = x.open(x.b, { ...args, delivery })
      expect(opened.ok).toBe(true)
      const request = idOf(opened)
      expect(x.request(request).afterOk).toBeUndefined()
      const mails = x
        .records<{ mail: string; props: { title: string; body: string } }>(B("mail"))
        .filter(m => m.mail === B("close-request-mail"))
      expect(mails).toHaveLength(1)
      expect(mails[0]?.props.title).toContain(delivery.kind === "delivered" ? "取り込み済み" : "変更なし")
      expect(mails[0]?.props.body).toContain(args.body)
      if (delivery.kind === "delivered") expect(mails[0]?.props.body).toContain("main — 履歴に abc123")
      expect(x.complete(ai(x.b), ticket).ok).toBe(false)
      expect(x.act(USER, B("close-request-revise"), { text: "再調査" }, { record: request }).ok).toBe(true)
      expect(x.open().ok).toBe(false)
      expect(x.open(x.b, { ...args, delivery }).ok).toBe(true)
      expect(x.complete(USER, ticket).ok).toBe(true)
    })
  }
}

for (const late of [false, true]) {
  test(`取り込み待ちに切り替え、元のチケットを完了する（回答は切り替え${late ? "後" : "前"}）`, () => {
    const x = setup()
    x.save({ kind: "scene", scene: "review", review: "before", text: null, on: true })
    x.save({ kind: "guard", guard: "stopUnaskedClose", on: true })
    const first = x.ticket(),
      next = x.ticket()
    const asked = review(x)
    if (!late) answer(x, 0, asked)
    expect(x.act(ai(x.b), T("ticket-switch"), {}, { record: next }).ok).toBe(true)
    if (late) answer(x, 0, asked)
    const question = x.act(ai(x.b), "@matomezu/question:question-ask", {
      title: "確認",
      questions: [{ title: "次", question: "進めますか？" }],
    })
    expect(question.ok).toBe(true)
    expect(foundWorkerBookOf(x.now().folders, { subject: T("ticket"), id: next })).toMatchObject({
      book: question.result?.book,
    })
    expect(question.result?.book).not.toBe(asked.result?.book)
    expect(x.complete(ai(x.b), next).ok).toBe(false)
    expect(x.complete(ai(x.b), first).ok).toBe(true)
    expect(x.now().records[T("current-work")]?.[x.b]).toMatchObject({ ticket: next })
    expect(x.records("@matomezu/workflow:delivery-review")).toHaveLength(0)
  })
}

test("元のチケットに戻って再確認を出すと、古い OK は使えない。担当を外したときも消える", () => {
  const x = setup()
  x.save({ kind: "scene", scene: "review", review: "before", text: null, on: true })
  x.save({ kind: "guard", guard: "stopUnaskedClose", on: true })
  const first = x.ticket(),
    next = x.ticket()
  answer(x, 0)
  for (const record of [next, first]) expect(x.act(ai(x.b), T("ticket-switch"), {}, { record }).ok).toBe(true)
  expect(JSON.stringify(x.open())).toContain("ticket-complete")
  answer(x, 1)
  expect(x.complete(ai(x.b), first).ok).toBe(false)
  answer(x, 0)
  expect(x.act(ai(x.b), T("ticket-switch"), {}, { record: next }).ok).toBe(true)
  for (const assignees of [[], [x.b]])
    expect(x.act(USER, T("ticket-update"), { assignees }, { record: first }).ok).toBe(true)
  expect(x.complete(ai(x.b), first).ok).toBe(false)
})

test("ワークルームの記録に承認があるチケットも、作業を切り替えたあとに完了できる", () => {
  const x = setup()
  x.save({ kind: "scene", scene: "review", review: "before", text: null, on: true })
  x.save({ kind: "guard", guard: "stopUnaskedClose", on: true })
  const first = x.ticket(),
    next = x.ticket()
  const w = x.now()
  w.records = withRecords(w.records, [
    {
      subject: "@matomezu/workflow:assignment",
      id: x.b,
      record: {
        id: x.b,
        ticket: first,
        git: "merge",
        review: { sheet: "old", page: "p", choice: "yes", approved: true },
      },
    },
  ])
  expect(x.act(ai(x.b), T("ticket-switch"), {}, { record: next }).ok).toBe(true)
  expect(x.complete(ai(x.b), first).ok).toBe(true)
})

test("確認を出し直した担当が外れても、ほかの担当の記録にあった承認は戻らない", () => {
  const x = setup()
  x.save({ kind: "scene", scene: "review", review: "before", text: null, on: true })
  x.save({ kind: "guard", guard: "stopUnaskedClose", on: true })
  const ticket = x.ticket()
  const set = (assignees: string[]) => x.act(USER, T("ticket-update"), { assignees }, { record: ticket })
  expect(set([x.a, x.b]).ok).toBe(true)
  const w = x.now()
  w.records = withRecords(w.records, [
    {
      subject: "@matomezu/workflow:assignment",
      id: x.a,
      record: {
        id: x.a,
        ticket,
        git: "merge",
        review: { sheet: "old", page: "p", choice: "yes", approved: true },
      },
    },
  ])
  answer(x, 1)
  expect(set([x.a]).ok).toBe(true)
  expect(x.complete(ai(x.a), ticket).ok).toBe(false)
})
