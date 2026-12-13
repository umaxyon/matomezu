// 描き方の指針を比べる道具の記録: 1 回 1 行の記録（results/runs.jsonl）の形と読み方、比べる表（results/report.md）の中身。
// 常駐や AI を動かす物を読まない（テストと比べる画面が読む）
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { Usage } from "./programs"
import type { Score } from "./score"

const RUNS = join(import.meta.dir, "..", "results", "runs.jsonl")

export interface Plan {
  title: string
  programs: { program: string; model: string; effort?: string }[]
  strategies: string[]
  subjects: string[]
  modes: string[]
  repeats: number
}

export interface Row {
  at: string
  plan: string
  key: string
  program: string
  model: string
  effort?: string
  mode: string
  strategy: string
  subject: string
  set: string
  repeat: number
  injections: string // 差し込みの中身のハッシュ（指針の文が変われば変わる。済んだ組の鍵とまとめの鍵に入る）
  productOnly: boolean // 差し込みが製品から届く所だけか
  cli: string
  status: "done" | "timeout" | "failed" | "not-joined"
  seconds: number
  readType: boolean // actions で図面のタイプの全文を取ったか（指針は全文にある）
  usage?: Usage
  score?: Score
  book?: string
  page?: string
  pageType?: string // 数えたページのタイプ
  pageFile?: string // 描いたページの read_page の答え（results/pages の下。rescore が読む。絵は results/images の同じ名前の .png）
  prompt?: string // AI に渡した頼みの文のハッシュ（results/prompts の下。前の回には無い）
  stale?: true // 条件が違ったので回し直す回（数えず、済んだ組にもしない）
  error?: string
}

export function readRows(): Row[] {
  if (!existsSync(RUNS)) return []
  return readFileSync(RUNS, "utf8")
    .split("\n")
    .filter(l => l.trim())
    .map(l => JSON.parse(l) as Row & { readGuide?: boolean })
    .map(({ readGuide, ...x }) => ({ ...x, readType: x.readType ?? readGuide ?? false }))
}

// 比べる表の中身。同じ組の記録が何行あっても最後の行で数え、途中で終わった回（使用量の上限など）は表に入れない
// 数える回: 同じ組は最後の記録で。回し直しの印の付いた回は除く
export const latestRows = (all: readonly Row[]): Row[] => [
  ...new Map(all.filter(x => !x.stale).map(x => [x.key, x])).values(),
]

export function reportText(all: readonly Row[]): string {
  const latest = latestRows(all)
  const rows = latest.filter(x => x.score && x.status === "done")
  const groups = new Map<string, Row[]>()
  for (const x of rows) {
    const k = [x.program, x.model, x.effort ?? "", x.mode, x.strategy, x.injections, x.productOnly ?? "", x.set].join(
      "|",
    )
    groups.set(k, [...(groups.get(k) ?? []), x])
  }
  const lowerBetter = ["overlaps", "truncated", "crossings", "crossesBox", "edgeRuns", "endText", "reenters"] as const
  const higherBetter = ["words", "linesOk", "nestOk", "paperUse"] as const
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2))
  const head = [
    "プログラム",
    "モデル",
    "effort",
    "モード",
    "ストラテジ",
    "差し込み",
    "製品から届く",
    "お題",
    "回数",
    "全文を取った",
    ...lowerBetter,
    "typeOk",
    ...higherBetter,
    "呼んだ回数",
    "秒",
    "USD",
  ]
  const lines = [
    "# 描き方の指針の比べ",
    "",
    `書いた時刻: ${new Date().toISOString()}。数は「平均 / 最悪」。overlaps〜reenters は少ないほど、typeOk〜paperUse は多いほど良い。`,
    "お題 tune は指針を直すのに使った物、check は確かめるだけの物。差し込みは中身のハッシュ（指針の文を直すと別の行）。製品から届くが × の行は、頼みの文の前後など製品が差し込めない所を使う（効き目の上限を測る物）。全文を取ったは、actions で図面のタイプの全文（指針はここ）を取った回。",
    "",
    `| ${head.join(" | ")} |`,
    `|${head.map(() => "---").join("|")}|`,
  ]
  for (const [k, list] of [...groups.entries()].sort()) {
    const [program, model, effort, mode, strategy, injections, product, set] = k.split("|")
    const scores = list.map(x => x.score as Score)
    const avg = (f: (s: Score) => number) => scores.reduce((n, s) => n + f(s), 0) / scores.length
    const calls = list.map(x => Object.values(x.usage?.toolCalls ?? {}).reduce((a, b) => a + b, 0))
    lines.push(
      `| ${[
        program,
        model,
        effort,
        mode,
        strategy,
        injections,
        product === "true" ? "○" : product === "false" ? "×" : "",
        set,
        list.length,
        `${list.filter(x => x.readType).length}/${list.length}`,
        ...lowerBetter.map(f => `${fmt(avg(s => s[f]))} / ${Math.max(...scores.map(s => s[f]))}`),
        typeCell(scores),
        ...higherBetter.map(f => `${fmt(avg(s => s[f]))} / ${fmt(Math.min(...scores.map(s => s[f])))}`),
        fmt(calls.reduce((a, b) => a + b, 0) / calls.length),
        fmt(list.reduce((n, x) => n + x.seconds, 0) / list.length),
        list.some(x => x.usage?.costUSD !== undefined)
          ? fmt(list.reduce((n, x) => n + (x.usage?.costUSD ?? 0), 0) / list.length)
          : "-",
      ].join(" | ")} |`,
    )
  }
  lines.push(...chosenTable(rows))
  const failed = latest.filter(x => !x.score || x.status !== "done")
  if (failed.length > 0) {
    lines.push("", "## 数えられなかった回", "")
    for (const x of failed) lines.push(`- ${x.at} ${x.key}: ${x.status} ${x.error ?? ""}`)
  }
  return `${lines.join("\n")}\n`
}

// typeOk の列: タイプを選ばせるお題の回だけの「平均 / 最悪」（無ければ -）
function typeCell(scores: readonly Score[]): string {
  const got = scores.flatMap(s => (s.typeOk === undefined ? [] : [s.typeOk]))
  if (got.length === 0) return "-"
  const avg = got.reduce((a, b) => a + b, 0) / got.length
  return `${Number.isInteger(avg) ? avg : avg.toFixed(2)} / ${Math.min(...got)}`
}

// 選んだタイプの内訳: ストラテジとお題ごとに、選んだタイプと回数（× は合わなかった物）
function chosenTable(rows: readonly Row[]): string[] {
  const counts = new Map<string, Map<string, number>>()
  for (const x of rows) {
    const s = x.score as Score
    if (s.chosen === undefined) continue
    const k = `${x.strategy} | ${x.subject}`
    const c = counts.get(k) ?? new Map<string, number>()
    const name = `${s.typeOk === 1 ? "" : "× "}${s.chosen}`
    c.set(name, (c.get(name) ?? 0) + 1)
    counts.set(k, c)
  }
  if (counts.size === 0) return []
  const out = ["", "## 選んだタイプ", "", "| ストラテジ | お題 | 選んだタイプ（回数） |", "|---|---|---|"]
  for (const [k, c] of [...counts.entries()].sort())
    out.push(`| ${k} | ${[...c.entries()].map(([name, n]) => `${name}（${n}）`).join("、")} |`)
  return out
}
