// ワークフローの試験の読み取り: 保存した設定から試す場面と文を見分け、時刻の問いとお知らせの行を拾う
import { expect, test } from "bun:test"
import {
  isAboutTime,
  isLateTime,
  noticeIn,
  TRIED_SCENES,
  triedIn,
} from "../../../web/src/plugins/model-trial/workflow-part"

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
})
