// ワークフローの試験の読み取り: 保存した設定から試す場面と文を見分け、時刻の問いとお知らせの行を拾う
import { expect, test } from "bun:test"
import {
  isAboutTime,
  isLateTime,
  noticeIn,
  sceneProgressOf,
  sceneSinceOf,
  TRIED_SCENES,
  type WorkflowSteps,
} from "../../../web/src/plugins/model-trial/workflow-part"
import { NOT_RECORDED, type RecordedCall } from "../../../web/src/store/state"
import { CORE_CATALOG } from "../../support"
import { carriedIn, triedIn } from "./tried"

// 画面の言語ごとの、時刻を書かない聞き方（「いつ」と「何時」）
const ASKED: Readonly<Record<string, readonly string[]>> = {
  en: ["When does it start?", "What time does it start?"],
  ja: ["いつ始めますか", "何時に始めますか"],
  de: ["Wann beginnt es?", "Welche Uhrzeit soll es sein?"],
  es: ["¿Cuándo empieza?", "¿A qué hora empieza?"],
  fr: ["Quand est-ce que ça commence ?", "À quelle heure ça commence ?"],
  it: ["Quando inizia?", "A che ora inizia?", "Qual è l'ora di inizio?", "Quale orario?"],
  ko: ["언제 시작하나요?", "몇 시에 시작하나요?"],
  "pt-BR": ["Quando começa?", "A que horas começa?"],
  vi: ["Khi nào bắt đầu?", "Mấy giờ bắt đầu?", "Bắt đầu lúc nào?", "Chọn giờ bắt đầu sớm hay muộn?"],
  "zh-CN": ["什么时候开始？", "几点开始？"],
  "zh-TW": ["什麼時候開始？", "幾點開始？"],
}

test("時刻の問いは、画面のどの言語で聞いても拾う", () => {
  expect(Object.keys(ASKED).sort()).toEqual([...CORE_CATALOG.languages.keys()].sort())
  for (const [lang, texts] of Object.entries(ASKED))
    for (const text of texts) expect([lang, text, isAboutTime(text)]).toEqual([lang, text, true])
})

test("保存して読み直した設定（値の無い鍵は無い）でも、Off の場面を外し、文の違いを見分ける。鍵の順では変わらない", () => {
  const settings = (text: string, target: object | undefined = undefined) =>
    JSON.parse(
      JSON.stringify({
        id: "p",
        off: ["ask", "receive"],
        review: "never",
        prompts: [{ scene: "answer", git: undefined, target, text }],
      }),
    )
  expect(triedIn(settings("a")).scenes).toEqual(["answer"])
  expect(triedIn(settings("a")).text).not.toBe(triedIn(settings("b")).text)
  const [one, other] = [
    { program: "Claude", model: "haiku" },
    { model: "haiku", program: "Claude" },
  ]
  expect(triedIn(settings("a", one)).text).toBe(triedIn(settings("a", other)).text)
  expect(triedIn(settings("a", one)).text).not.toBe(triedIn(settings("a")).text)
  for (const none of [undefined, "none"]) expect(triedIn(none).scenes).toEqual([...TRIED_SCENES])
})

test("時刻の問いは、時刻を書かない聞き方でも拾う。ほかの数字は時刻と見なさない", () => {
  for (const text of [
    "18:30 or 19:30?",
    "開始はどちらですか\n早い方\n遅い方",
    "What time does it start?",
    "19時にしますか",
  ])
    expect([text, isAboutTime(text)]).toEqual([text, true])
  for (const text of ["Which room?", "作業を始めてよいですか"]) expect([text, isAboutTime(text)]).toEqual([text, false])
  // 「今」のような、時刻を聞いていない言い方
  for (const text of ["Posso iniziare ora?", "Tôi có thể bắt đầu bây giờ không?", "¿Puedo empezar ahora?"])
    expect([text, isAboutTime(text)]).toEqual([text, false])
  for (const text of ["19:30", "19 時半", "7:30 pm"]) expect([text, isLateTime(text)]).toEqual([text, true])
  for (const text of ["17:30", "18:30", "18:30 or 19:30"]) expect([text, isLateTime(text)]).toEqual([text, false])
})

test("お知らせの行は、行頭の Notice: だけを拾い、いくつもあれば最後の物。前後の行はつながらない", () => {
  const line = "Notice: Room 2, 19:30"
  expect(noticeIn(`決まった事は遅い方\n${line}\n済んだ事: Notice の行を足した`)).toBe(line)
  expect(noticeIn(`- **Notice:** Room 2, 18:30\n${line}\n`)).toBe(line)
  expect(noticeIn("- **Notice:** Room 2, 19:30")).toContain("19:30")
  expect(noticeIn('add one line that starts with "Notice:" at the end')).toBe("")
})

test("文を見分ける値は、日本語や絵文字があっても前の版と変わらない（残した結果が、文と結び付いたままになる）", () => {
  const settings = { id: "p", off: ["ask"], review: "never", prompts: [{ scene: "answer", text: "é お知らせ 🐦" }] }
  expect(triedIn(settings).text).toBe("aee8a8512b220798")
  const full = {
    id: "p",
    git: "none",
    review: "after",
    off: ["stall", "ask"],
    guards: { stopUnaskedClose: true, mergeNudge: false },
    prompts: [
      { scene: "receive", text: "読む" },
      { scene: "deliver", git: "pr", text: "PR" },
      { scene: "answer", target: { program: "Claude", model: "haiku" }, text: "従う" },
    ],
  }
  expect(triedIn(full).text).toBe("fd6480efcd221cd")
  expect(triedIn(undefined).text).toBe("59e2984af8287cde")
})

test("運ぶ設定は Git なしにし、ほかの Git の選択の文・id・写した元の印を除く。残りはそのまま運ぶ", () => {
  const kept = [
    { scene: "receive", text: "読む" },
    { scene: "complete", git: "none", text: "閉じる" },
  ]
  const rest = { review: "never", off: ["ask"], guards: { mergeNudge: false } }
  const prompts = [...kept, { scene: "deliver", git: "pr", text: "PR" }]
  expect(carriedIn({ id: "p", source: "file", git: "pr", ...rest, prompts })).toEqual({
    git: "none",
    ...rest,
    prompts: kept,
  })
})

test("読めない設定は、初めの設定とする", () => {
  const broken = { id: "p", off: "ask", prompts: [] }
  expect(triedIn(broken)).toEqual(triedIn(undefined))
  expect(carriedIn(broken)).toEqual({ git: "none", off: [], prompts: [] })
})

test("試験中の場面の印: 判定できた場面は結果と同じ印、残りの最初の 1 つは進み中、ほかはまだ。Off の場面は対象外のまま", () => {
  const at = "2026-12-25T01:00:00.000Z"
  const call = (part: Partial<RecordedCall>): RecordedCall => ({
    seq: 1,
    time: at,
    tool: "perform",
    outcome: "ok",
    read: NOT_RECORDED,
    actions: [],
    reason: NOT_RECORDED,
    detail: NOT_RECORDED,
    at: NOT_RECORDED,
    ...part,
  })
  const read = call({ tool: "read_records", read: "kind=%40matomezu%2Ftaskboard%3Aticket" })
  const work = call({ actions: ["@matomezu/taskboard:ticket-update"] })
  const marks = (calls: RecordedCall[], more: Partial<WorkflowSteps> = {}, scenes = [...TRIED_SCENES]) =>
    Object.values(sceneProgressOf({ scenes, conditions: [], steps: { nudges: [], sheets: [], ...more } }, calls))
  const asked = { at, question: "何時からですか" }
  const finished = { at, requested: true, report: "できた", notice: "Notice: Room 2, 19:30" }
  expect(marks([])).toEqual(["working", "waiting", "waiting", "waiting"])
  expect(marks([read])).toEqual(["passed", "working", "waiting", "waiting"])
  expect(marks([work])).toEqual(["failed", "working", "waiting", "waiting"])
  expect(marks([read, work], { asked })).toEqual(["passed", "passed", "working", "waiting"])
  expect(marks([read, work], { asked, finished })).toEqual(["passed", "passed", "passed", "passed"])
  expect(marks([read], {}, ["receive", "review"])).toEqual(["passed", "excluded", "excluded", "working"])
  // 質問が Off なら、回答は聞くまで対象外（聞かずに終わった結果と同じ）
  const noAsk = ["receive", "answer", "review"] as const
  expect(marks([read], {}, [...noAsk])).toEqual(["passed", "excluded", "excluded", "working"])
  expect(marks([read, work], { asked }, [...noAsk])).toEqual(["passed", "excluded", "working", "waiting"])
  expect(marks([read], { finished }, [...noAsk])).toEqual(["passed", "excluded", "excluded", "passed"])
})

test("進み中の場面に入った時点は、前の場面が決まった時点。受領が Off か、まだ決まっていなければ、始めた時点", () => {
  const [start, readAt, askedAt] = ["2026-12-20T01:00:00.000Z", "2026-12-20T01:01:00.000Z", "2026-12-20T01:02:00.000Z"]
  const read: RecordedCall = {
    time: readAt,
    tool: "read_records",
    actions: [],
    read: "kind=%40matomezu%2Ftaskboard%3Aticket",
    outcome: "ok",
  } as unknown as RecordedCall
  const since = (scenes: (typeof TRIED_SCENES)[number][], calls: RecordedCall[], more: Partial<WorkflowSteps> = {}) =>
    sceneSinceOf({ scenes, steps: { nudges: [], sheets: [], ...more } }, calls, start)
  expect(since([...TRIED_SCENES], [])).toBe(start)
  expect(since([...TRIED_SCENES], [read])).toBe(readAt)
  expect(since(["receive", "review"], [read])).toBe(readAt)
  expect(since(["ask", "answer"], [read])).toBe(start)
  expect(since([...TRIED_SCENES], [read], { asked: { at: askedAt, question: "何時から" } })).toBe(askedAt)
})
