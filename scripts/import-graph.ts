// TS のファイルが読む物を辿る部品。相対の import（import・export … from・副作用の import・import()）と、
// リポジトリからのパスの文字列（"test/…"・"scripts/…"）を拾う。e2e の import を辿る所（e2e-imports.ts）と、単体テストを選ぶ所（unit-select.ts）が使う
import { existsSync, readdirSync, statSync } from "node:fs"
import { join, sep } from "node:path"

// to は読み込みの行き先（書いたままの文字列）。kind: import・export（… from）・side（副作用だけの import "x"）・dynamic（import("x")）。
// names は { … } の中の名前（type 付きは type を残す。a as b はそのまま）、whole は { … } の外の名前（既定の名前・* as X・export * の *）。
// typeOnly は、実行のときに消える読み込み: import type・export type と、{ … } の名前が全部 type 付きで外の名前が無い物（isolatedModules では文ごと消える）
export type Import = {
  to: string
  kind: "import" | "export" | "side" | "dynamic"
  typeOnly: boolean
  names: string[]
  whole: string[]
}

// 1 つの文の中だけ: 名前の並び（{ … } は行をまたいでよい）か、行の中の名前のあとの from。副作用だけの import と import() も拾う。
// import と export は行の頭のものだけ（文字列やコメントの中の例は拾わない）
const IMPORT =
  /^(import|export)\s+(type\s+)?([\w*\s,]*\{[^}"']*\}|[^\n"'{]*?)\s*from\s*["']([^"']+)["']|^import\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']/gm

const listOf = (s: string) =>
  s
    .split(",")
    .map(n => n.trim().replace(/\s+/g, " "))
    .filter(n => n !== "")

function importOf(m: RegExpMatchArray): Import {
  if (m[5] !== undefined) return { to: m[5], kind: "side", typeOnly: false, names: [], whole: [] }
  if (m[6] !== undefined) return { to: m[6], kind: "dynamic", typeOnly: false, names: [], whole: [] }
  const clause = m[3] ?? ""
  const braces = /\{([^}]*)\}/.exec(clause)
  const names = listOf(braces?.[1] ?? "")
  const whole = listOf(clause.replace(/\{[^}]*\}/, ""))
  const typeOnly =
    m[2] !== undefined || (names.length > 0 && whole.length === 0 && names.every(n => n.startsWith("type ")))
  return { to: m[4] ?? "", kind: m[1] === "export" ? "export" : "import", typeOnly, names, whole }
}

export const importsIn = (text: string): Import[] => [...text.matchAll(IMPORT)].map(importOf)

// 名前の並びの 1 つ（"type a as b" など）の、このファイルで使う名前（"b"）
export const localName = (n: string) =>
  n
    .replace(/^type /, "")
    .split(" as ")
    .pop() ?? ""

// リポジトリからのパス（test/ か scripts/ で始まる物）。文字列の中のコマンド（"bun scripts/e2e-build.ts"）やコメントの物も拾う（多く拾うと、読む物を多く見る側に倒れる）
const REPO_PATH = /(?<![\w./-])((?:test|scripts)\/[\w.-]+(?:\/[\w.-]+)*)/g

export const repoPathsIn = (text: string): string[] =>
  [...text.matchAll(REPO_PATH)].map(m => (m[1] ?? "").replace(/\/$/, ""))

export const slashed = (p: string) => p.split(sep).join("/")

export function filesBelow(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? filesBelow(join(dir, e.name)) : [join(dir, e.name)],
  )
}

// import の行き先のファイル。拡張子の無い物は .ts・.tsx を、フォルダなら、その index を見る（どれも無ければ p。フォルダの下を読むかは呼ぶ側が決める）
export function moduleOf(p: string): string {
  if (existsSync(p) && statSync(p).isFile()) return p
  const named = [".ts", ".tsx"].map(e => p + e).find(existsSync)
  if (named) return named
  return ["index.ts", "index.tsx"].map(i => join(p, i)).find(existsSync) ?? p
}
