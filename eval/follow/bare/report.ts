// 採点概要のみから集計する。会話やフォルダの内容を共有表へ写さない。
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { counts, type Row } from "./compare"

type Recorded = Row & { play: string; evidence?: object; measurement?: { issues: string[]; usage: { input: number | null; cacheWrite: number | null; cacheRead: number } | null } }

type Correction = Pick<Recorded, "key" | "grade" | "evidence"> & { original: Row["grade"] }

export function report(rows: Recorded[], corrections: Correction[] = []) {
  const fixes = new Map(corrections.map(c => [c.key, c]))
  if (fixes.size !== corrections.length) throw new Error("再採点の重複")
  const groups = new Map<string, Recorded[]>()
  const seen = new Set<string>()
  for (const r of rows) {
    if (!r.conditions || seen.has(r.key)) continue
    seen.add(r.key)
    const fix = fixes.get(r.key)
    if (fix && JSON.stringify(fix.original) !== JSON.stringify(r.grade)) throw new Error("再採点の元と不一致: " + r.key)
    fixes.delete(r.key)
    const id = JSON.stringify(r.conditions)
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id)!.push(fix ? { ...r, grade: fix.grade, evidence: fix.evidence } : r)
  }
  if (fixes.size) throw new Error("元の回にない再採点")
  return [...groups.values()].map(group => {
    const first = group[0]!
    const totals = counts(group)
    const inputs = { success: [] as number[], failed: [] as number[] }
    for (const r of group) {
      const u = r.measurement?.usage
      if (!u || u.input === null || u.cacheWrite === null || r.measurement?.issues.length) continue
      if (["invalid", "rescued"].includes(r.grade.outcome)) continue
      inputs[r.grade.outcome === "failed" ? "failed" : "success"].push(u.input + u.cacheWrite + u.cacheRead)
    }
    return { play: first.play, ...first.conditions, ...totals, inputs, evidence: group.map(r => ({ key: r.key, ...r.grade, evidence: r.evidence })) }
  })
}

if (import.meta.main) {
  const file = process.argv[2] ?? join(import.meta.dir, "../results/workflow-v1.jsonl")
  const read = (file: string) => readFileSync(file, "utf8").split("\n").filter(Boolean).map(s => JSON.parse(s))
  for (const r of report(read(file), process.argv[3] ? read(process.argv[3]) : [])) console.log(JSON.stringify(r))
}
