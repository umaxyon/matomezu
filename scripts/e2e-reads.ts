// e2e が読む物（リポジトリからの相対のパス）を、e2e/ と playwright の設定から辿って集める。
// 辿るのは、相対の import（import・export … from・副作用の import・import()）と、リポジトリからのパスの文字列（"test/…"・"scripts/…"）。
// 文字列がフォルダを指せば、その下を全部読むとする。辿った先が TS なら、その先も同じに辿る
// 取り込みのキュー（merge-queue.ts）が e2e を外してよいかを決めるのと、規約を見張るテスト（test/rules/workflow.test.ts）が使う
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"

export type Import = { to: string; typeOnly: boolean }

// 1 つの文の中だけ: 名前の並び（{ … } は行をまたいでよい）か、行の中の名前のあとの from。副作用だけの import と import() も拾う
const IMPORT =
  /^(import|export)\s+(type\s+)?(?:[\w*\s,]*\{[^}"']*\}|[^\n"'{]*?)\s*from\s*["']([^"']+)["']|^import\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']/gm

export const importsIn = (text: string): Import[] =>
  [...text.matchAll(IMPORT)].map(m => ({
    typeOnly: m[3] !== undefined && m[2] !== undefined,
    to: m[3] ?? m[4] ?? m[5] ?? "",
  }))

// リポジトリからのパス（test/ か scripts/ で始まる物）。文字列の中のコマンド（"bun scripts/e2e-build.ts"）やコメントの物も拾う（多く拾うと e2e を流す側に倒れる）
const REPO_PATH = /(?<![\w./-])((?:test|scripts)\/[\w.-]+(?:\/[\w.-]+)*)/g

export const repoPathsIn = (text: string): string[] =>
  [...text.matchAll(REPO_PATH)].map(m => (m[1] ?? "").replace(/\/$/, ""))

const slashed = (p: string) => p.split(sep).join("/")

function filesBelow(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? filesBelow(join(dir, e.name)) : [join(dir, e.name)],
  )
}

const withTs = (p: string) => (existsSync(p) ? p : ([".ts", ".tsx"].map(e => p + e).find(existsSync) ?? p))

// 辿り始める所: e2e/ の下の TS と、根の playwright の設定
export function e2eEntries(root: string): string[] {
  return [
    ...filesBelow(join(root, "e2e")).filter(p => /\.tsx?$/.test(p) && !slashed(relative(root, p)).includes("/.")),
    ...readdirSync(root)
      .filter(f => /^playwright.*\.ts$/.test(f))
      .map(f => join(root, f)),
  ]
}

// 辿った相対の import。from と target はリポジトリからの相対（区切りは /）
export type TracedImport = Import & { from: string; target: string }

// e2e が読むファイル（リポジトリからの相対、区切りは /）
export const e2eReads = (root: string): Set<string> => e2eTrace(root).files

// e2e が読むファイルと、辿った相対の import。web/src の中へは辿らない（e2e は web/src の値を読まない。型は読む）
export function e2eTrace(root: string): { files: Set<string>; imports: TracedImport[] } {
  const src = join(root, "web", "src")
  const seen = new Set<string>()
  const imports: TracedImport[] = []
  const queue = e2eEntries(root)
  const add = (path: string) => {
    if (!existsSync(path)) return
    if (statSync(path).isDirectory()) queue.push(...filesBelow(path))
    else queue.push(path)
  }
  for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
    const rel = slashed(relative(root, path))
    if (seen.has(rel)) continue
    seen.add(rel)
    if (!/\.tsx?$/.test(path)) continue
    const text = readFileSync(path, "utf8")
    for (const i of importsIn(text)) {
      if (!i.to.startsWith(".")) continue
      const target = withTs(resolve(dirname(path), i.to))
      imports.push({ ...i, from: rel, target: slashed(relative(root, target)) })
      if (!slashed(target).startsWith(`${slashed(src)}/`)) add(target)
    }
    for (const p of repoPathsIn(text)) add(join(root, p))
  }
  return { files: seen, imports }
}
