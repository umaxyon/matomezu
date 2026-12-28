// 許しを求める提案（base の mail/ask.ts）: AI が利用者限定の提案対象を 1 つ頼み、利用者の画面だけが、その 1 回を許すか断る。
// 変わる所は送った時の値と比べて全部見せ、変わっていれば行わない。結果はどれも、頼んだワークルームの AI に知らせる
import { expect, test } from "bun:test"
import { type Actor, AI_NOT_JOINED, PAIRED_HOST, USER, VISITOR } from "../../../web/src/core/actor"
import type { CoreCatalog } from "../../../web/src/core/core-catalog"
import { aiCatalog } from "../../../web/src/engine/ai-catalog"
import "../../../web/src/engine/engine"
import { BUILTIN } from "../../../web/src/plugins"
import { proposableSettings } from "../../../web/src/plugins/base"
import { PROPOSABLE_CHECK } from "../../../web/src/plugins/base/mail/proposable"
import type { AskProps } from "../../../web/src/plugins/base/mail/proposal-props"
import type { Project } from "../../../web/src/plugins/taskboard/project"
import { projectChanges } from "../../../web/src/plugins/taskboard/project/changes"
import { SAVE } from "../../../web/src/plugins/workflow/save"
import { empty, type Settings, WORKFLOW } from "../../../web/src/plugins/workflow/settings"
import { assemble } from "../../../web/src/store/plugin"
import { ai, world } from "../../project-world"
import { CORE_CATALOG, unmarked } from "../../support"

const B = (id: string) => `@matomezu/base:${id}`
const T = (id: string) => `@matomezu/taskboard:${id}`
type Change = { action: string; args: unknown; on?: { record: string } }

function setup() {
  const x = world()
  // 頼む AI（ワークルーム b の参加者）
  const link = { ai: "claude", model: "opus", env: "wsl", sessionName: "b", link: "link-b" }
  const who = x.act(USER, B("participant-request"), link).result?.participant as string
  expect(x.act(USER, B("participant-accept"), { workroom: x.b }, { record: who }).ok).toBe(true)
  const projectNow = () => x.records<Project>(T("project")).find(p => p.id === x.project) as Project
  // 作業中のレーンのプロンプトを text にする変更
  const lanePrompt = (text: string): Change => {
    const now = projectNow()
    const lanes = now.lanes.map(l => (l.kind === "lane" && l.id === now.workingLane ? { ...l, prompt: text } : l))
    return { action: T("project-update"), args: { lanes }, on: { record: x.project } }
  }
  const ask = (change: Change, actor: Actor = ai(x.b)) =>
    x.act(actor, B("proposal-ask"), { from: "b", title: "頼み", body: "理由", change })
  const mail = () => x.records<{ id: string; mail: string; props: AskProps }>(B("mail")).at(-1)!
  const on = () => ({ record: mail().id })
  const settle = (args: object, actor: Actor = USER) => x.act(actor, B("proposal-settle"), args, on())
  // 画面の［この 1 回を許す］と同じ並び
  const allow = (actor: Actor = USER) => {
    const { asked } = mail().props
    return x.bulk(actor, [
      { action: B("proposal-check"), args: { change: asked }, on: on() },
      asked,
      { action: B("proposal-settle"), args: { outcome: "applied" }, on: on() },
    ] as never)
  }
  const told = (done: unknown) =>
    ((done as { hostMessages?: { workroom: string; text: string }[] }).hostMessages ?? []).map(m => ({
      workroom: m.workroom,
      text: unmarked(m.text),
    }))
  const promptNow = () => {
    const now = projectNow()
    return now.lanes.flatMap(l => (l.kind === "lane" && l.id === now.workingLane ? [l.prompt] : []))[0]
  }
  return { ...x, projectNow, lanePrompt, ask, mail, on, settle, allow, told, promptNow }
}

const whereOf = (p: AskProps["proposed"][number] | undefined) => (p && "where" in p ? p.where : [])
const detailOf = (done: object) => (done as { detail?: string }).detail ?? ""

test("頼んだだけでは何も変わらず、変わる所の今の値と変えたあとの値が郵便に入る。許すと 1 度だけ行い、頼んだ AI に知らせる", () => {
  const x = setup()
  const before = x.promptNow()
  expect(x.ask(x.lanePrompt("新しい文"))).toMatchObject({ ok: true })
  expect(x.promptNow()).toBe(before)
  const { proposed } = x.mail().props
  expect(proposed).toHaveLength(1)
  expect(proposed[0]).toMatchObject({ before: { text: before }, after: { text: "新しい文" } })
  expect(whereOf(proposed[0])).toHaveLength(3)
  const done = x.allow()
  expect(done).toMatchObject({ ok: true })
  expect(x.promptNow()).toBe("新しい文")
  expect(x.mail().props.appliedAt).toBeString()
  expect(x.told(done)).toEqual([{ workroom: x.b, text: expect.stringContaining("The user allowed") }])
  // 2 度押しても行わない
  expect(x.allow()).toMatchObject({ ok: false })
})

test("断ると何も変わらず、書いた理由が頼んだ AI に届く。理由は無くてもよい", () => {
  const x = setup()
  const before = x.promptNow()
  x.ask(x.lanePrompt("新しい文"))
  const done = x.settle({ outcome: "declined", reason: "今の文でよい" })
  expect(x.told(done)).toEqual([{ workroom: x.b, text: expect.stringContaining('"今の文でよい"') }])
  expect(x.promptNow()).toBe(before)
  expect(x.allow()).toMatchObject({ ok: false })
  x.ask(x.lanePrompt("別の文"))
  expect(x.told(x.settle({ outcome: "declined" }))[0]?.text).toContain("The user declined")
})

test("送ったあとに変わる所の値が変わっていれば、許しても何も行わず、頼んだ AI に知らせる。ほかの所の変わりも、上書きになるなら同じ", () => {
  const x = setup()
  x.ask(x.lanePrompt("AI の文"))
  const user = x.lanePrompt("利用者の文")
  expect(x.act(USER, user.action, user.args, user.on).ok).toBe(true)
  expect(x.allow()).toMatchObject({ ok: false, kind: B("proposal-changed") })
  expect(x.promptNow()).toBe("利用者の文")
  const done = x.settle({ outcome: "failed", failedBecause: "changed" })
  expect(x.told(done)[0]?.text).toContain("was changed after you sent it")

  // 並びごと渡す変更は、送ったあとに利用者が直した別のレーンの名前も戻してしまう
  x.ask(x.lanePrompt("AI の文"))
  const renamed = x
    .projectNow()
    .lanes.map(l => (l.kind === "lane" && l.id === x.projectNow().doneLane ? { ...l, name: "済み" } : l))
  expect(x.act(USER, T("project-update"), { lanes: renamed }, { record: x.projectNow().id }).ok).toBe(true)
  expect(x.allow()).toMatchObject({ ok: false, kind: B("proposal-changed") })
})

test("許す・断る・確かめるのは利用者だけ。頼んだ AI も、ほかの AI も、ペアリングしたホストも、ビジターも行えない", () => {
  const x = setup()
  const before = x.promptNow()
  x.ask(x.lanePrompt("新しい文"))
  for (const actor of [ai(x.a), ai(x.b), AI_NOT_JOINED, PAIRED_HOST, VISITOR]) {
    const { asked } = x.mail().props
    const denied = { ok: false, reason: "not-allowed" }
    expect(x.act(actor, B("proposal-check"), { change: asked }, x.on())).toMatchObject(denied)
    expect(x.act(actor, asked.action, asked.args, asked.on as never)).toMatchObject(denied)
    expect(x.settle({ outcome: "applied" }, actor)).toMatchObject(denied)
    expect(x.settle({ outcome: "declined" }, actor)).toMatchObject(denied)
    expect(x.allow(actor)).toMatchObject(denied)
  }
  expect(x.promptNow()).toBe(before)
  expect(x.mail().props.appliedAt).toBeUndefined()
})

test("頼めるのはワークルームの AI だけで、頼めない物・AI が自分で行える物・何も変わらない物は、理由を言って断る", () => {
  const x = setup()
  const change = x.lanePrompt("新しい文")
  for (const actor of [USER, AI_NOT_JOINED, PAIRED_HOST, VISITOR])
    expect(x.ask(change, actor)).toMatchObject({ ok: false })
  const refused = (c: Change) => {
    const done = x.ask(c)
    expect(done.ok).toBe(false)
    return detailOf(done)
  }
  expect(refused({ action: "no-such", args: {} })).toContain("there is no action")
  expect(refused({ action: B("admin-set"), args: { workroom: x.b } })).toContain("you cannot ask for it")
  expect(refused({ action: T("ticket-add"), args: {} })).toContain("do it with perform")
  expect(refused({ action: T("project-update"), args: { name: 1 }, on: { record: x.project } })).toContain("name")
  expect(refused({ action: T("project-update"), args: { name: "P" }, on: { record: x.project } })).toContain(
    "changes nothing",
  )
  expect(refused({ action: T("project-update"), args: { name: "Q" }, on: { record: "none-such" } })).not.toBe("")
  expect(x.records(B("mail"))).toHaveLength(0)
})

test("頼める物は、決めたアクション 4 つと設定の項目 4 つだけ（増やすときは、利用者の確認や AI への制限を外す物でないことを確かめる）", () => {
  const actions = [...CORE_CATALOG.actions.values()].filter(a => a.proposable)
  expect(actions.map(a => a.id).sort()).toEqual([
    B("entry-move-over"),
    T("project-update"),
    T("story-prompt-write"),
    "@matomezu/workflow:workflow-save",
  ])
  expect(actions.every(a => a.userOnly)).toBe(true)
  expect(
    proposableSettings(CORE_CATALOG)
      .map(s => s.id)
      .sort(),
  ).toEqual([B("open-button"), B("session-rename"), B("update-check"), "@matomezu/emoji:skin-tone"])
})

test("許しても必ず断られる頼み（ほかのプロジェクトと重なるプレフィクス・チケットのいる完了のレーンの付け替え）は、送るときに断る", () => {
  const x = setup()
  const on = { record: x.project }
  expect(x.act(USER, T("project-add"), { name: "R", prefix: "R-" }).ok).toBe(true)
  const taken = x.ask({ action: T("project-update"), args: { prefix: "R-" }, on })
  expect(detailOf(taken)).toContain("has the prefix")
  const now = x.projectNow()
  const lane = now.lanes.flatMap(l =>
    l.kind === "lane" && l.id !== now.doneLane && l.id !== now.workingLane ? [l.id] : [],
  )[0]
  expect(x.act(USER, T("ticket-add"), { project: x.project, name: "t", lane }).ok).toBe(true)
  const done = x.ask({ action: T("project-update"), args: { doneLane: lane }, on })
  expect(detailOf(done)).toContain("has tickets")
  expect(x.records(B("mail"))).toHaveLength(0)
})

test("レーンを消す頼みは一緒に起きる事も出し、名前だけの変更では出さない。タグの色は色見本と名前で出す", () => {
  const x = setup()
  const on = { record: x.project }
  const ask = (args: object) => {
    expect(x.ask({ action: T("project-update"), args, on }).ok).toBe(true)
    return JSON.stringify(x.mail().props.proposed.filter((p: object) => "follows" in p))
  }
  const { lanes, workingLane, tags } = x.projectNow()
  const removed = ask({ lanes: lanes.filter(l => l.kind !== "lane" || l.id !== workingLane), workingLane: "none" })
  expect(removed).toContain("become unsorted")
  expect(removed).toContain("may be chosen again")
  expect(ask({ lanes: lanes.map(l => (l.kind === "lane" ? { ...l, name: `${l.name}2` } : l)) })).toBe("[]")
  const color = tags[0]?.color === "danger" ? "warn" : "danger"
  expect(ask({ tags: tags.map((t, i) => (i === 0 ? { ...t, color } : t)) })).toBe("[]")
  expect(x.mail().props.proposed).toMatchObject([{ after: { color, label: { params: { n: expect.any(Number) } } } }])
})

test("設定の項目は 1 つずつ頼む。許すと変わり、送ったあとに変わっていれば行わない", () => {
  const x = setup()
  const tone = (value: string): Change => ({
    action: B("settings-set"),
    args: { values: { "@matomezu/emoji:skin-tone": value } },
  })
  expect(x.ask(tone("dark"))).toMatchObject({ ok: true })
  expect(x.mail().props.proposed).toHaveLength(1)
  expect(x.allow()).toMatchObject({ ok: true })
  expect(x.now().settings).toMatchObject({ "@matomezu/emoji:skin-tone": "dark" })
  expect(detailOf(x.ask(tone("dark")))).toContain("changes nothing")
  expect(x.ask(tone("no-such-tone"))).toMatchObject({ ok: false })
  x.ask(tone("light"))
  expect(x.act(USER, B("settings-set"), tone("medium").args).ok).toBe(true)
  expect(x.allow()).toMatchObject({ ok: false, kind: B("proposal-changed") })
  const two = { values: { "@matomezu/emoji:skin-tone": "light", [B("update-check")]: false } }
  expect(detailOf(x.ask({ action: B("settings-set"), args: two }))).toContain("one setting")
  const other = [...CORE_CATALOG.userSettings.values()].find(s => s.userOnly && !s.proposable)!
  expect(detailOf(x.ask({ action: B("settings-set"), args: { values: { [other.id]: null } } }))).toContain(
    "not a setting you can ask",
  )
})

test("ワークフローで頼めるのはプロンプトの文だけ。守り・Git・場面の入り切り・確認の時期・PR までかは断る", () => {
  const x = setup()
  expect(x.act(USER, SAVE.id, { project: x.project, change: { kind: "git", git: "merge" } }).ok).toBe(true)
  const save = (change: object) => x.ask({ action: SAVE.id, args: { project: x.project, change } })
  const scene = { kind: "scene", scene: "build", text: "頼む文", on: true }
  const settings = () => x.records<Settings>(WORKFLOW.id).find(s => s.id === x.project) ?? empty(x.project)
  const before = structuredClone(settings())
  for (const change of [
    { kind: "git", git: "none" },
    { kind: "guard", guard: "goOnNudge", on: false },
    { ...scene, on: false },
    { ...scene, scene: "review", review: "never" },
    { ...scene, scene: "deliver", git: "pr", prOnly: true },
  ])
    expect(save(change)).toMatchObject({ ok: false })
  expect(settings()).toEqual(before)
  expect(save(scene)).toMatchObject({ ok: true })
  expect(x.mail().props.proposed).toMatchObject([{ after: { text: "頼む文" } }])
  expect(x.allow()).toMatchObject({ ok: true })
  expect({ ...settings(), prompts: [] }).toEqual({ ...before, prompts: [] })
  expect(settings().prompts.map(p => p.text)).toEqual(["頼む文"])
  // AI の種類ごとの文は、その対象を見せ、ほかの文を変えない。text null は、いま渡っている共通の文に戻る
  const target = { program: "Claude" }
  expect(save({ ...scene, target, text: "Claude の文" })).toMatchObject({ ok: true })
  expect(x.mail().props.proposed).toMatchObject([{ before: { text: "頼む文" }, after: { text: "Claude の文" } }])
  expect(JSON.stringify(whereOf(x.mail().props.proposed[0]))).toContain('"Claude"')
  expect(x.allow()).toMatchObject({ ok: true })
  expect(
    settings()
      .prompts.map(p => p.text)
      .sort(),
  ).toEqual(["Claude の文", "頼む文"].sort())
  expect(save({ ...scene, target, text: null })).toMatchObject({ ok: true })
  expect(x.mail().props.proposed).toMatchObject([{ before: { text: "Claude の文" }, after: { text: "頼む文" } }])
  expect(x.allow()).toMatchObject({ ok: true })
  expect(settings().prompts.map(p => p.text)).toEqual(["頼む文"])
  // 全プロジェクト共通の場面は、共通と見せる
  expect(save({ ...scene, scene: "note" })).toMatchObject({ ok: true })
  expect(whereOf(x.mail().props.proposed[0])[0]).toEqual({ message: "@matomezu/workflow:Common" })
})

test("Git を使わないプロジェクトの確認の文を頼むと、画面と同じ結果の確認の名前が付く", () => {
  const x = setup()
  expect(x.act(USER, SAVE.id, { project: x.project, change: { kind: "git", git: "none" } }).ok).toBe(true)
  const change = { kind: "scene", scene: "review", text: "結果を報告する", on: true, review: "both" }
  expect(x.ask({ action: SAVE.id, args: { project: x.project, change } })).toMatchObject({ ok: true })
  expect(whereOf(x.mail().props.proposed[0])[1]).toEqual({ message: "@matomezu/workflow:Result review" })
})

test("ストーリープロンプトを頼める", () => {
  const x = setup()
  const added = x.act(USER, T("story-add"), { project: x.project, name: "話" })
  const story = (added.result as { story: string }).story
  const change = { action: T("story-prompt-write"), args: { prompt: "指示" }, on: { record: story } }
  expect(x.ask(change)).toMatchObject({ ok: true })
  expect(x.mail().props.proposed).toMatchObject([{ before: { text: "" }, after: { text: "指示" } }])
  expect(x.allow()).toMatchObject({ ok: true })
  expect(x.records<{ prompt: string }>(T("story"))[0]?.prompt).toBe("指示")
})

test("決まる前に郵便が消えたら頼んだ AI に知らせ、決まったあとなら知らせない", () => {
  const x = setup()
  x.ask(x.lanePrompt("新しい文"))
  const removed = x.act(USER, B("mail-remove"), {}, x.on())
  expect(removed.ok).toBe(true)
  expect(x.told(removed)[0]).toMatchObject({ workroom: x.b, text: expect.stringContaining("nothing was changed") })
  x.ask(x.lanePrompt("新しい文"))
  x.settle({ outcome: "declined" })
  expect(x.told(x.act(USER, B("mail-remove"), {}, x.on()))).toEqual([])
})

test("プロジェクトの変わる所は、フィールドのどれを変えても必ず 1 つ以上出る", () => {
  const x = setup()
  const tag = { id: "t1", name: "急ぎ", color: "danger" as const, enabled: true, prompt: "" }
  const p: Project = { ...x.projectNow(), tags: [tag] }
  const lanes = p.lanes.flatMap(l => (l.kind === "lane" ? [l] : []))
  const [first] = lanes
  const withLane = (over: object) => p.lanes.map(l => (l === first ? { ...l, ...over } : l)) as Project["lanes"]
  const other = lanes.find(l => l.id !== p.doneLane && l.id !== p.workingLane)!
  const { doneLane: _done, ...noDone } = p
  const cases: Record<string, Project> = {
    name: { ...p, name: "Q" },
    prefix: { ...p, prefix: "ZZ-" },
    storyPrefix: { ...p, storyPrefix: "YY-" },
    laneName: { ...p, lanes: withLane({ name: "別" }) },
    lanePrompt: { ...p, lanes: withLane({ prompt: "別の指示" }) },
    laneCardSize: { ...p, lanes: withLane({ cardSize: first?.cardSize === "small" ? "large" : "small" }) },
    laneRemoved: { ...p, lanes: p.lanes.filter(l => l !== other) },
    laneOrder: { ...p, lanes: [...p.lanes].reverse() },
    laneAdded: { ...p, lanes: [...p.lanes, { ...other, id: "new", name: "新", prompt: "新しい指示" }] },
    unsorted: { ...p, lanes: p.lanes.map(l => (l.kind === "unsorted" ? { ...l, shown: !l.shown } : l)) },
    tagName: { ...p, tags: [{ ...tag, name: "別" }] },
    tagColor: { ...p, tags: [{ ...tag, color: "primary" }] },
    tagEnabled: { ...p, tags: [{ ...tag, enabled: false }] },
    tagPrompt: { ...p, tags: [{ ...tag, prompt: "指示" }] },
    tagRemoved: { ...p, tags: [] },
    doneLane: { ...p, doneLane: other.id },
    noDoneLane: noDone,
    workingLane: { ...p, workingLane: other.id },
    cardSize: { ...p, cardSize: p.cardSize === "small" ? "large" : "small" },
    priority: { ...p, cardShows: { ...p.cardShows, priority: !p.cardShows.priority } },
    volume: { ...p, cardShows: { ...p.cardShows, volume: !p.cardShows.volume } },
    count: { ...p, laneShows: { count: !p.laneShows.count } },
  }
  const missed = Object.entries(cases).filter(([, after]) => projectChanges(p, after).length === 0)
  expect(missed.map(([name]) => name)).toEqual([])
  expect(projectChanges(p, structuredClone(p))).toEqual([])
  // 足したレーンの指示も見せる
  expect(JSON.stringify(projectChanges(p, cases.laneAdded as Project))).toContain("新しい指示")
})

test("AI に見せる一覧は、頼める物を行える物と分け、頼める設定の項目の今の値も答える。直に行おうとすると、頼み方を言って断る", () => {
  const catalog = aiCatalog(assemble(BUILTIN))
  const ids = catalog.proposable.map(p => p.id).sort()
  expect(ids).toEqual(
    [
      B("entry-move-over"),
      T("project-update"),
      T("story-prompt-write"),
      "@matomezu/workflow:workflow-save",
      B("open-button"),
      B("session-rename"),
      B("update-check"),
      "@matomezu/emoji:skin-tone",
    ].sort(),
  )
  expect(catalog.actions.some(a => ids.includes(a.id))).toBe(false)
  expect(catalog.settings.some(a => ids.includes(a.id))).toBe(false)
  const engine = globalThis as unknown as {
    matomezuReadSettings(settings: string): string
    matomezuPerform(input: string): string
  }
  const read = JSON.parse(engine.matomezuReadSettings("{}"))
  expect(read).toMatchObject({ "@matomezu/emoji:skin-tone": "none" })
  const hidden = [...CORE_CATALOG.userSettings.values()].filter(s => s.userOnly && !s.proposable).map(s => s.id)
  expect(hidden.length).toBeGreaterThan(0)
  expect(hidden.filter(id => id in read)).toEqual([])
  const direct = (action: string, args: unknown) =>
    JSON.parse(
      engine.matomezuPerform(
        JSON.stringify({
          actions: [{ action, args, now: "2026-12-07T00:00:00.000Z" }],
          settings: {},
          records: {},
          actor: { kind: "ai", workroom: "w1" },
        }),
      ),
    )
  const change = { project: "p", change: { kind: "git", git: "none" } }
  for (const done of [
    direct("@matomezu/workflow:workflow-save", change),
    direct(B("settings-set"), { values: { "@matomezu/emoji:skin-tone": "dark" } }),
  ]) {
    expect(done.ok).toBe(false)
    expect(done.detail).toContain(B("proposal-ask"))
  }
})

test("proposable を、利用者だけでない物・窓だけの物・レコードと書庫のほかが対象の物に書くと、台帳アセンブルの error になる", () => {
  const codes = (catalog: CoreCatalog) => PROPOSABLE_CHECK(catalog).map(p => [p.code, p.params])
  expect(codes(CORE_CATALOG)).toEqual([])
  const save = CORE_CATALOG.actions.get(SAVE.id)!
  const actionAs = (over: object): CoreCatalog => ({
    ...CORE_CATALOG,
    actions: new Map([[SAVE.id, { ...save, ...over } as typeof save]]) as CoreCatalog["actions"],
  })
  for (const over of [{ userOnly: undefined }, { windowOnly: true }, { bulk: "alone" }, { target: "book" }])
    expect(codes(actionAs(over))).toEqual([["E462", { id: SAVE.id }]])
  const tone = CORE_CATALOG.userSettings.get("@matomezu/emoji:skin-tone")!
  const settings = new Map([[tone.id, { ...tone, userOnly: undefined }]]) as unknown as CoreCatalog["userSettings"]
  expect(codes({ ...CORE_CATALOG, userSettings: settings })).toEqual([["E463", { id: tone.id }]])
})

const MAILS = 200 // 郵便箱の上限
test("常駐の口（engine）でも、利用者が決めると、頼んだ AI のワークルームへ常駐メッセージが出る。AI 自身の次の郵便で押し出されても出る", () => {
  const x = setup()
  x.ask(x.lanePrompt("新しい文"))
  const engine = globalThis as unknown as { matomezuPerform(input: string): string }
  const perform = (actions: object[], over: object = {}) =>
    JSON.parse(
      engine.matomezuPerform(
        JSON.stringify({
          actions: actions.map(a => ({ ...a, now: "2026-12-07T01:00:00.000Z" })),
          settings: x.now().settings,
          records: x.now().records,
          counters: x.now().counters,
          ...over,
        }),
      ),
    )
  const settled = perform([{ action: B("proposal-settle"), args: { outcome: "declined" }, on: x.on() }])
  expect(settled).toMatchObject({ ok: true, hostMessages: [{ workroom: x.b }] })
  expect(settled.hostMessages[0].text).toContain("The user declined")

  // 郵便箱がいっぱいのとき、同じ AI が郵便を足すと、いちばん古いこの郵便が消える
  const { id } = x.mail()
  const full = Object.fromEntries(
    Array.from({ length: MAILS }, (_, i) => [
      `m${i}`,
      {
        id: `m${i}`,
        mail: B("letter"),
        from: "x",
        sentAt: "2026-12-07T00:00:00.000Z",
        order: i + 2,
        senderKind: "ai",
        props: { title: "t", body: "b" },
      },
    ]),
  )
  // 上限で消えるのは、見た郵便の古い物から
  const seen = { ...x.mail(), seenAt: "2026-12-07T00:30:00.000Z" }
  const records = { ...x.now().records, [B("mail")]: { ...full, [id]: seen } }
  const change = x.lanePrompt("別の文")
  const pushed = perform([{ action: B("proposal-ask"), args: { from: "b", title: "次", body: "理由", change } }], {
    records,
    counters: { ...x.now().counters, [B("mail")]: { mail: MAILS + 5 } },
    actor: { kind: "ai", workroom: x.b },
  })
  expect(pushed).toMatchObject({ ok: true })
  expect(JSON.stringify(pushed)).toContain(id)
  expect(JSON.stringify(pushed)).toContain("was removed from the mailbox before the user decided")
})
