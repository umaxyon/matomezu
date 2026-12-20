// 記録（runs.jsonl）から、節目の表と、止まった所・画面の問いの一覧（report.md）を書く
import { type Mark, MARKS, type Run } from "./marks"

const cell = (s: string) => s.replace(/\s+/g, " ").replaceAll("|", "\\|")

export function report(jsonl: string): string {
  const runs = jsonl
    .split("\n")
    .filter(l => l.trim() !== "")
    .map(l => JSON.parse(l) as Run)
  const out = ["# 追従の比べ", "", "節目の数は、起動からの秒。- は通らなかった。", ""]
  for (const scenario of [...new Set(runs.map(r => r.scenario))]) {
    const of = runs.filter(r => r.scenario === scenario)
    out.push(`## ${scenario}`, "")
    out.push(`| 節目 | ${of.map(r => `${r.program} ${r.key.slice(0, 15)}`).join(" | ")} |`, `|---|${of.map(() => "---").join("|")}|`)
    for (const m of Object.keys(MARKS) as Mark[]) out.push(`| ${MARKS[m]} | ${of.map(r => r.marks[m] ?? "-").join(" | ")} |`)
    for (const c of [...new Set(of.flatMap(r => Object.keys(r.checks)))])
      out.push(`| ${c} | ${of.map(r => (c in r.checks ? (r.checks[c] ? "○" : "×") : "-")).join(" | ")} |`)
    out.push(`| 止まった回数 | ${of.map(r => r.stops.length).join(" | ")} |`)
    out.push(`| 画面の問いの回数 | ${of.map(r => r.dialogs.length).join(" | ")} |`)
    out.push(`| 終わり | ${of.map(r => `${r.end} ${r.seconds}秒`).join(" | ")} |`, "")
    for (const r of of) {
      if (r.stops.length + r.dialogs.length + r.outside.length === 0 && !r.error) continue
      out.push(`### ${r.key}（${r.model} ${r.effort}、${r.version}、${r.commit}）`, "")
      for (const s of r.stops) out.push(`- 止まった: ${s.at} 秒、「${s.after}」のあと。最後の文: ${cell(s.said) || "（無し）"}`)
      for (const d of r.dialogs) out.push(`- 画面の問い: ${d.at} 秒。${cell(d.asks)}`)
      for (const o of r.outside) out.push(`- ${o}`)
      if (r.error) out.push(`- 誤り: ${cell(r.error)}`)
      out.push("")
    }
  }
  return `${out.join("\n").trimEnd()}\n`
}
