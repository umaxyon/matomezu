// 見回りの結果を、AI と OS の表にした HTML にする。並びは「全体の表」と同じ
//   bun eval/environments/updates/page.ts <見張りが残した ai-updates.json>   HTML を標準出力に出す
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { type Step, STEPS } from "../tool/steps"
import type { Found, Report } from "./check"

// 人が最後に動きを確かめた版（id ごと。checked.json）
export type Checked = Record<string, string>
export const readChecked = (): Checked => JSON.parse(readFileSync(join(import.meta.dir, "checked.json"), "utf8")) as Checked

// 道具だけの通し（run.ts --auto --record）の、最後の結果（id ごと）。見張りの ai-updates.json と同じフォルダに置く
export type Runs = Record<string, { version: string; failed: Step[]; at: string; commit: string }>
export const RUNS = "ai-runs.json"
export const readRuns = (dir: string): Runs => {
  const file = join(dir, RUNS)
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Runs) : {}
}

// 製品の --version の 1 行から、見回りの版と同じ形の版。Grok Build は配布の版を public に、Muse Code は（）に書く
export const versionIn = (line: string): string =>
  (line.match(/public (\d[\w.-]*)/) ?? line.match(/\((\d[\w.-]*)\)/) ?? line.match(/(\d[\w.-]*)/))?.[1] ?? line
const bare = (version: string | undefined) => version?.replace(/^v/, "")

const OSES = [
  ["windows", "Windows"],
  ["linux", "WSL"],
  ["mac", "Mac"],
] as const
const UIS = [
  ["terminal", "端末版"],
  ["desktop", "デスクトップ"],
] as const

const STYLE = `body{margin:0;padding:14px;background:#fff;color:#222;font:13px/1.45 system-ui,sans-serif;width:652px}
h1{font-size:17px;margin:0 0 4px}p{margin:4px 0 8px}
table{border-collapse:collapse;width:100%;table-layout:fixed}
th,td{border:1px solid #ccc;padding:5px 7px;text-align:left;vertical-align:top;font-size:12.5px;overflow-wrap:anywhere}
th{background:#f3f4f6}.n{width:84px}.g{background:#dff3e3}.b{background:#dbeafe}.y{background:#fff0b8}.r{background:#ffd9d6}.s{background:#e5e5e5}
.l span{display:inline-block;padding:1px 8px;margin-right:6px;border:1px solid #ccc;font-size:12.5px}`

const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)

function cell(f: Found | undefined, checked: string | undefined, run: Runs[string] | undefined): string {
  if (!f) return '<td class="s">対象外</td>'
  const lines = [f.version ?? "版が読めない"]
  const failed = run?.failed.map(s => `「${STEPS[s].replace(/^\d /, "")}」`).join("") ?? ""
  const ranNow = run !== undefined && run.version === bare(f.version)
  let color = "b"
  if (f.state === "missing") {
    color = "r"
    lines.push(`無くなった名前: ${(f.missing ?? []).join(", ")}`)
  } else if (f.known) {
    color = "r"
    lines.push(`${f.known} だけで働く所がある`)
  } else if (f.state === "unreadable") {
    color = "y"
    lines.push("中を見られなかった")
  } else if (ranNow) color = failed ? "r" : "g"
  else if (checked !== undefined && checked === f.version) color = "g"
  else if (f.state === "version") {
    color = "y"
    lines.push("版だけ分かる")
  }
  if (run) lines.push(`通し: ${ranNow ? "" : `${run.version} で`}${failed ? `${failed}が不合格` : "全部合格"}`)
  if (f.ui === "desktop") lines.push(checked === undefined ? "人: 記録なし" : `人: ${checked}`)
  return `<td class="${color}">${lines.map(esc).join("<br>")}</td>`
}

// 表だけ。日付を含まないので、中身が変わったかを比べるのにも使う
export function tableOf(report: Report, checked: Checked, runs: Runs): string {
  const now = report.found.filter(f => !f.ahead)
  const rows = [...new Set(now.map(f => f.ai))].flatMap(ai =>
    UIS.map(([ui, name], i) => {
      const cells = OSES.map(([os]) => {
        const f = now.find(f => f.ai === ai && f.ui === ui && f.os === os)
        return cell(f, f && checked[f.id], f && runs[f.id])
      })
      return `<tr>${i === 0 ? `<th rowspan="${UIS.length}">${esc(ai)}</th>` : ""}<th>${name}</th>${cells.join("")}</tr>`
    }),
  )
  return `<table><tr><th class="n">AI</th><th class="n"></th>${OSES.map(([, n]) => `<th>${n}</th>`).join("")}</tr>
${rows.join("\n")}</table>`
}

export function pageOf(report: Report, checked: Checked, runs: Runs): string {
  const day = new Date(report.at).toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" })
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><style>${STYLE}</style></head><body>
<h1>AI の新しい版の見回り</h1><p>${day} の結果。中身が変わった日にだけ書き直す。版は、配布されている一番新しい物。</p>
<p class="l"><span class="g">動きを確かめた</span><span class="b">頼る名前は在る</span><span class="y">中を見ていない</span><span class="r">壊れたかもしれない</span><span class="s">対象外</span></p>
${tableOf(report, checked, runs)}
<p>「通し」は、道具が窓に打って確かめた結果（偽のモデル）。「人」は、人が最後に動きを確かめた版。</p></body></html>`
}

if (import.meta.main) {
  const file = process.argv[2] ?? ""
  const { report } = JSON.parse(readFileSync(file, "utf8")) as { report?: Report }
  if (!report) throw new Error("見回りの結果がまだ無い")
  console.log(pageOf(report, readChecked(), readRuns(dirname(file))))
}
