// TS のファイルが読む物を辿る部品。相対の import（import・export … from・副作用の import・import()）と、
// リポジトリからのパスの文字列（"test/…"・"scripts/…"）を拾う。e2e の import を辿る所（e2e-imports.ts）と、単体テストを選ぶ所（unit-select.ts）が使う
import { existsSync, readdirSync, statSync } from "node:fs"
import { join, sep } from "node:path"

export type Import = { to: string; typeOnly: boolean }

// 1 つの文の中だけ: 名前の並び（{ … } は行をまたいでよい）か、行の中の名前のあとの from。副作用だけの import と import() も拾う
const IMPORT =
  /^(import|export)\s+(type\s+)?(?:[\w*\s,]*\{[^}"']*\}|[^\n"'{]*?)\s*from\s*["']([^"']+)["']|^import\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']/gm

export const importsIn = (text: string): Import[] =>
  [...text.matchAll(IMPORT)].map(m => ({
    typeOnly: m[3] !== undefined && m[2] !== undefined,
    to: m[3] ?? m[4] ?? m[5] ?? "",
  }))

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
