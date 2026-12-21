// 文面以外の条件が異なる回を混ぜず、同じお題・モデルで現行と短縮案を並べる。
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { report } from "./report"

export function spread(values: number[]) {
  if (!values.length) return "—"
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
  return `${median}（${sorted[0]}–${sorted.at(-1)}、${values.length}件）`
}

type Trial = Parameters<typeof report>[0][number] & { measurement?: { workflowChars: number } }

export function wordingReport(rows: Trial[]) {
  const seen = new Set<string>()
  const versions = new Map<string, string>()
  const byKey = new Map(rows.map(r => [r.key, r]))
  if (byKey.size !== rows.length || rows.some(r => !r.conditions)) throw new Error("記録の重複または条件の欠測")
  const groups = report(rows).sort((a, b) => a.model.localeCompare(b.model) || a.play.localeCompare(b.play))
  return groups.map(g => {
    const key = g.model + "/" + g.play
    const { scenario: _, ...fixed } = byKey.get(g.evidence[0]!.key)!.conditions
    const version = JSON.stringify(fixed)
    if (seen.has(key) || (versions.has(g.model) && versions.get(g.model) !== version))
      throw new Error("試験条件が異なる " + key)
    seen.add(key)
    versions.set(g.model, version)
    const count = (outcome: string) => g.evidence.filter(r => r.outcome === outcome).length
    const chars = g.evidence.flatMap(r => {
      const m = byKey.get(r.key)!.measurement
      return ["spontaneous", "recovered", "prompted"].includes(r.outcome) && m && !m.issues.length
        ? [m.workflowChars]
        : []
    })
    const outcomes = ["spontaneous", "recovered", "prompted", "rescued", "failed"].map(count).join(" / ")
    return `| ${g.model} | ${g.play} | ${g.success}/${g.valid} | ${g.invalid} | ${outcomes} | ${spread(chars)} | ${spread(g.inputs.success)} | ${spread(g.inputs.failed)} |`
  })
}

if (import.meta.main) {
  const file = process.argv[2] ?? join(import.meta.dir, "../results/wording-v1.jsonl")
  console.log(wordingReport(readFileSync(file, "utf8").split("\n").filter(Boolean).map(s => JSON.parse(s))).join("\n"))
}
