// e2e の止まった所を書き出す Playwright のレポーター（playwright.config.ts が使う）。
// 通らなかったテストごとに、ステップの木（Playwright の呼び出し・expect・fixture）の終わりの行を、場所とかかった時間つきで
// そのテストの出力のフォルダ（error-context.md の隣）の stopped-at.md に書き、list の出力にも出す。
// json の報告と error-context は、toPass が飲んだ中の呼び出しや、場所の無い時間切れ（"Test timeout of 30000ms exceeded." だけ）では、どこで止まったかを持たない。
// MATOMEZU_E2E_STOPPED_AT にファイルを置くと、落ちたテストの「e2e のファイル:行」から、止まった所の 1 行を引く json をそこに書く（テスターが落ちに添える）
import { writeFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import type { FullConfig, Reporter, TestCase, TestResult, TestStep } from "@playwright/test/reporter"
import { slashed } from "./import-graph"

// stopped-at.md に書く行の数
const TAIL = 15

// テストの後片付け（止まったあとに動く物）。エラーが無ければ、止まった所の行に入れない
const CLEANUP = new Set(["After Hooks", "Worker Cleanup"])

// レポーターが読むステップの形（Playwright の TestStep の、ここで使う所）
export type Step = Pick<TestStep, "title" | "category" | "duration"> & {
  error?: unknown
  location?: { file: string; line: number }
  steps: Step[]
}

const lineOf = (s: Step, depth: number, root: string) =>
  `${"  ".repeat(depth)}${s.category} ${s.title} ${s.duration}ms${s.error ? " ERR" : ""}` +
  (s.location ? ` @ ${slashed(relative(root, s.location.file))}:${s.location.line}` : "")

// ステップの木 steps の行（深さで字下げ）を、始まった順に並べ、終わりの max 行を返す。
// 止まった所（最後に動いていた呼び出し）は終わりの行になる。エラーの無い後片付けは入れない
export function stoppedAt(steps: readonly Step[], root: string, max = TAIL): string[] {
  const lines: string[] = []
  const walk = (ss: readonly Step[], depth: number) => {
    for (const s of ss) {
      if (depth === 0 && CLEANUP.has(s.title) && !hasError(s)) continue
      lines.push(lineOf(s, depth, root))
      walk(s.steps, depth + 1)
    }
  }
  walk(steps, 0)
  return lines.slice(-max)
}

const hasError = (s: Step): boolean => s.error !== undefined || s.steps.some(hasError)

// 止まった所の 1 行: エラーの付いた、いちばん後ろでいちばん内側のステップ（無ければ最後のステップ）の「題 @ ファイル:行」
export function stoppedStep(steps: readonly Step[], root: string): string | undefined {
  let found: Step | undefined
  let last: Step | undefined
  const walk = (ss: readonly Step[]) => {
    for (const s of ss) {
      if (CLEANUP.has(s.title) && !hasError(s)) continue
      last = s
      if (s.error !== undefined) found = s
      walk(s.steps)
    }
  }
  walk(steps)
  const s = found ?? last
  if (!s) return undefined
  return `${s.title}${s.location ? ` @ ${slashed(relative(root, s.location.file))}:${s.location.line}` : ""}`
}

export default class StoppedAt implements Reporter {
  private root = process.cwd()
  // キューの落ちの where（json の報告の spec.file は testDir からの相対）と同じ形で引くための、テストの根
  private testRoot = process.cwd()
  private stopped: Record<string, string> = {}

  onBegin(config: FullConfig) {
    this.root = dirname(config.configFile ?? join(process.cwd(), "playwright.config.ts"))
    this.testRoot = config.rootDir
  }

  onTestEnd(test: TestCase, result: TestResult) {
    if (result.status === "passed" || result.status === "skipped") return
    const lines = stoppedAt(result.steps, this.root)
    const step = stoppedStep(result.steps, this.root)
    if (step) this.stopped[`${slashed(relative(this.testRoot, test.location.file))}:${test.location.line}`] = step
    const context = result.attachments.find(a => a.name === "error-context" && a.path)?.path
    if (context)
      writeFileSync(join(dirname(context), "stopped-at.md"), `# 止まった所\n\n\`\`\`\n${lines.join("\n")}\n\`\`\`\n`)
    console.log(`\n止まった所（${test.title}）:\n${lines.slice(-5).join("\n")}\n`)
  }

  onEnd() {
    const out = process.env.MATOMEZU_E2E_STOPPED_AT
    if (out) writeFileSync(out, JSON.stringify(this.stopped, null, 2))
  }

  printsToStdio() {
    return false
  }
}
