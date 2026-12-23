// 製品のモデル試験とワークフローの試験（web/src/plugins/model-trial）を、実 AI で最初から最後まで流す。利用者がするのは、試験のダイアログを開いて（ワークフローの試験では合格の条件を足して）［開始する］を押す事だけ
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Page } from "playwright"
import type { BareLab } from "./lab"
import type { WorkflowTrialPlay } from "./plays"
import { openScreen } from "./screen"
import type { BareUser } from "./user"

const TRIAL = "@matomezu/model-trial:trial"
const RESULT = "@matomezu/model-trial:result"
const WORKFLOW_RESULT = "@matomezu/model-trial:workflow-result"
const LIMIT = 45 * 60_000
const AFTER = 60_000 // 終わったあと、会話のクリアが届くのを見る間
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

type Step = { askedAt: string; nudgedAt?: string; doneAt?: string }
interface Trial {
  id: string
  startedAt: string
  progress: Record<string, Step>
  workflow?: { steps: WorkflowSteps }
}
interface WorkflowSteps {
  nudges: { at: string }[]
  asked?: { at: string; question: string }
  finished?: { at: string; requested: boolean; report: string; notice: string }
}
interface Result {
  program: string
  model: string
  effort?: string
  // progress と refusals はモデル試験、steps と received はワークフローの試験の回だけが持つ
  runs: { startedAt: string; endedAt: string; interrupted?: string; progress?: Trial["progress"]; refusals?: Record<string, object[]>; steps?: WorkflowSteps; received?: string }[]
}

export interface TrialReport {
  screen: string // ダイアログに出た、結果の行を開いた文
  result: Result
  seconds: number
  items: Record<string, { seconds?: number; nudged: boolean }>
}

async function openVenue(page: Page) {
  await page.getByRole("button", { name: "matomezu ヘルプセンター" }).click()
  await page.getByRole("dialog", { name: "matomezu ヘルプセンター" }).getByRole("button", { name: "試験会場" }).click()
  return page.getByRole("dialog", { name: "試験会場" })
}

export async function openWorkflowTrial(page: Page, { within, includes }: WorkflowTrialPlay) {
  const board = page.locator("[data-board]").first()
  await board.locator("[data-board-switch]").getByRole("button", { name: "ストーリーマップ" }).click()
  await board.getByRole("button", { name: "ワークフロー", exact: true }).click()
  await page.getByRole("button", { name: "この文を試す" }).click()
  const dialog = page.getByRole("dialog", { name: "ワークフローの試験" })
  const add = dialog.getByRole("combobox", { name: "合格の条件を足す" })
  await add.selectOption("within")
  await dialog.getByRole("spinbutton", { name: "報告が … 字以内" }).fill(String(within))
  await add.selectOption("includes")
  await dialog.getByRole("textbox", { name: "報告に … を含む" }).fill(includes)
  return dialog
}

// press は、AI の端末の画面の問い（許可など）を進める
export async function runModelTrial(
  lab: BareLab,
  user: BareUser,
  press: () => Promise<void>,
  log: (text: string) => void,
  workflow?: WorkflowTrialPlay,
): Promise<TrialReport> {
  const { browser, page } = await openScreen(lab.resident)
  const shot = (name: string) => page.screenshot({ path: join(lab.dir, `venue-${name}.png`) })
  const recordsOf = async () => {
    const data = await user.raw()
    const all = <T>(kind: string) => Object.values(data.records[kind] ?? {}) as T[]
    const calls = Object.values(data.recordedCalls ?? {})[0]
    return { trial: all<Trial>(TRIAL)[0], result: all<Result>(workflow ? WORKFLOW_RESULT : RESULT)[0], calls }
  }
  try {
    const venue = await (workflow ? openWorkflowTrial(page, workflow) : openVenue(page))
    await shot("before")
    await venue.getByRole("button", { name: "開始する" }).click({ timeout: 60_000 })
    log("試験を始めた")
    const until = Date.now() + LIMIT
    let seen = ""
    for (;;) {
      if (Date.now() > until) throw new Error("試験が終わらない")
      await sleep(1500)
      await press()
      const { trial, result, calls } = await recordsOf()
      if (calls) writeFileSync(join(lab.dir, "recorded-calls.json"), JSON.stringify(calls, null, 1))
      const steps = trial?.workflow?.steps
      const now = steps
        ? `催促 ${steps.nudges.length}${steps.asked ? " 質問した" : ""}${steps.finished ? " 終えた" : ""}`
        : Object.entries(trial?.progress ?? {})
            .map(([item, s]) => `${item}${s.doneAt ? "=できた" : s.nudgedAt ? "=催促" : "=頼んだ"}`)
            .join(" ")
      if (now !== seen && trial) {
        seen = now
        log(now)
      }
      if (trial || !result) continue
      const run = result.runs[0]
      if (!run) throw new Error("結果に回が無い")
      await shot("after")
      const screen = await venue.innerText()
      log(run.interrupted ? `中断: ${run.interrupted}` : "試験が終わった")
      const ended = Date.now()
      while (Date.now() - ended < AFTER) {
        await sleep(1500)
        await press()
      }
      const ms = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 1000)
      return {
        screen,
        result,
        seconds: ms(run.startedAt, run.endedAt),
        items: Object.fromEntries(
          Object.entries(run.progress ?? {}).map(([item, s]) => [
            item,
            { ...(s.doneAt ? { seconds: ms(s.askedAt, s.doneAt) } : {}), nudged: s.nudgedAt !== undefined },
          ]),
        ),
      }
    }
  } finally {
    await shot("last").catch(() => undefined)
    await browser.close()
  }
}
