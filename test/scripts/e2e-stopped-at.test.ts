import { expect, test } from "bun:test"
import { type Step, stoppedAt, stoppedStep } from "../../scripts/e2e-stopped-at"

const root = "/repo"
const step = (category: string, title: string, at: string | undefined, steps: Step[] = [], error?: unknown): Step => ({
  category,
  title,
  duration: 10,
  error,
  location: at === undefined ? undefined : { file: `${root}/${at.split(":")[0]}`, line: Number(at.split(":")[1]) },
  steps,
})

// toPass の中で時間が切れた形（toPass は中のエラーを飲み、報告には toPass の行しか出ない）
const timedOutInToPass: Step[] = [
  step("hook", "Before Hooks", undefined, [step("fixture", 'Fixture "page"', undefined)]),
  step("pw:api", "Navigate", "e2e/helpers/url.ts:50"),
  step(
    "expect",
    'Expect "toPass"',
    "e2e/helpers/stage-menu.ts:54",
    [
      step("pw:api", "Evaluate", "e2e/helpers/stage-menu.ts:45"),
      step("expect", 'Expect "poll toBe"', "e2e/helpers/motion.ts:118", [
        step("pw:api", "Bounding box", "e2e/helpers/motion.ts:113"),
      ]),
      step("pw:api", "Click", "e2e/helpers/stage-menu.ts:50", [], { message: "Timeout 2000ms exceeded" }),
    ],
    { message: "Test timeout of 30000ms exceeded" },
  ),
  step("hook", "After Hooks", undefined, [step("fixture", 'Fixture "page"', undefined)]),
  step("hook", "Worker Cleanup", undefined),
]

test("止まった所の行は、始まった順に深さで字下げし、場所を根からの相対で付け、エラーの無い後片付けを入れない", () => {
  expect(stoppedAt(timedOutInToPass, root, 5)).toEqual([
    'expect Expect "toPass" 10ms ERR @ e2e/helpers/stage-menu.ts:54',
    "  pw:api Evaluate 10ms @ e2e/helpers/stage-menu.ts:45",
    '  expect Expect "poll toBe" 10ms @ e2e/helpers/motion.ts:118',
    "    pw:api Bounding box 10ms @ e2e/helpers/motion.ts:113",
    "  pw:api Click 10ms ERR @ e2e/helpers/stage-menu.ts:50",
  ])
})

test("止まった所の 1 行は、toPass の中のいちばん後ろでいちばん内側のエラーの呼び出し", () => {
  expect(stoppedStep(timedOutInToPass, root)).toBe("Click @ e2e/helpers/stage-menu.ts:50")
})

test("どのステップにもエラーが無い（場所の無い時間切れ）ときは、最後に動いていた呼び出し", () => {
  const steps = [
    step("pw:api", "Navigate", "e2e/helpers/url.ts:50"),
    step("pw:api", "Hover", "e2e/helpers/stage-menu.ts:18"),
    step("hook", "After Hooks", undefined, [step("fixture", 'Fixture "page"', undefined)]),
  ]
  expect(stoppedStep(steps, root)).toBe("Hover @ e2e/helpers/stage-menu.ts:18")
  expect(stoppedAt(steps, root).at(-1)).toBe("pw:api Hover 10ms @ e2e/helpers/stage-menu.ts:18")
})

test("後片付けで止まったときは、後片付けの行も入る", () => {
  const steps = [
    step("pw:api", "Navigate", "e2e/helpers/url.ts:50"),
    step(
      "hook",
      "After Hooks",
      undefined,
      [step("fixture", 'Fixture "host"', "e2e/fixtures.ts:70", [], { message: "x" })],
      {
        message: "x",
      },
    ),
  ]
  expect(stoppedStep(steps, root)).toBe('Fixture "host" @ e2e/fixtures.ts:70')
})
