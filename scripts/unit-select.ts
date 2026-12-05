// 変わったファイルに届く bun test のテストを選ぶ。merge-request.ts が integration に入れる前の確かめで流す物
//   テストのファイル（test/ の下の *.test.ts・*.test.tsx）から、相対の import と、リポジトリからのパスの文字列（"test/…"・"scripts/…"）と、
//   matomezu の名前の import（test/added-plugins/tsconfig.json の paths）を辿り、変わったファイルに届くテストを選ぶ。
//   test/rules の下は fs でリポジトリを読むので、辿れなくてもいつも流す。
//   bun test のどのテストも読む物（preload とそこから辿れる物・設定と依存）が変われば、全部を流す
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { filesBelow, importsIn, repoPathsIn, withTs } from "./e2e-reads"

const slashed = (p: string) => p.split(sep).join("/")

// 変われば全部を流す物（リポジトリからの相対）
export const ALL_TESTS_ON = [
  "package.json",
  "bun.lock",
  "bunfig.toml",
  "tsconfig.json",
  "test/added-plugins/tsconfig.json",
]
// いつも流す所
export const ALWAYS = "test/rules/"
export const PRELOAD = "web/src/testing/preload.ts"

const isTest = (rel: string) => /^test\/.*\.test\.tsx?$/.test(rel)

// matomezu の名前の import が指す所（test/added-plugins/tsconfig.json の paths）
function aliasesOf(root: string): Map<string, string> {
  const file = join(root, "test", "added-plugins", "tsconfig.json")
  const out = new Map<string, string>()
  if (!existsSync(file)) return out
  const paths = (JSON.parse(readFileSync(file, "utf8")) as { compilerOptions?: { paths?: Record<string, string[]> } })
    .compilerOptions?.paths
  for (const [name, [to] = []] of Object.entries(paths ?? {}))
    if (to) out.set(name, slashed(relative(root, resolve(dirname(file), to))))
  return out
}

// import の行き先のファイル。フォルダなら、その index（無ければフォルダの下の全部）
function moduleOf(p: string): string {
  if (existsSync(p) && statSync(p).isFile()) return p
  const named = [".ts", ".tsx"].map(e => p + e).find(existsSync)
  if (named) return named
  return ["index.ts", "index.tsx"].map(i => join(p, i)).find(existsSync) ?? withTs(p)
}

// entries から辿れるファイルと、それぞれが読むファイル（どれもリポジトリからの相対、区切りは /）
export function readGraph(root: string, entries: string[]): Map<string, Set<string>> {
  const aliases = aliasesOf(root)
  const graph = new Map<string, Set<string>>()
  const queue = entries.map(e => join(root, e))
  for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
    const rel = slashed(relative(root, path))
    if (graph.has(rel)) continue
    const deps = new Set<string>()
    graph.set(rel, deps)
    if (!/\.tsx?$/.test(path) || !existsSync(path) || statSync(path).isDirectory()) continue
    const add = (target: string) => {
      if (!existsSync(target)) return
      const found = statSync(target).isDirectory() ? filesBelow(target) : [target]
      for (const f of found) {
        deps.add(slashed(relative(root, f)))
        queue.push(f)
      }
    }
    const text = readFileSync(path, "utf8")
    for (const i of importsIn(text)) {
      if (i.to.startsWith(".")) add(moduleOf(resolve(dirname(path), i.to)))
      else {
        const alias = aliases.get(i.to)
        if (alias) add(join(root, alias))
      }
    }
    // web/src はリポジトリのファイルを読まない（パスの文字列はコメントの中の物）
    if (!rel.startsWith("web/src/")) for (const p of repoPathsIn(text)) add(join(root, p))
  }
  return graph
}

// changed（リポジトリからの相対）に届くファイル（changed も含む）
function reaching(graph: Map<string, Set<string>>, changed: string[]): Set<string> {
  const back = new Map<string, string[]>()
  for (const [from, deps] of graph) for (const d of deps) back.set(d, [...(back.get(d) ?? []), from])
  const seen = new Set<string>()
  const queue = [...changed]
  for (let f = queue.pop(); f !== undefined; f = queue.pop()) {
    if (seen.has(f)) continue
    seen.add(f)
    queue.push(...(back.get(f) ?? []))
  }
  return seen
}

export type Selection = { kind: "all" } | { kind: "some"; tests: string[] }

// changed（リポジトリからの相対）で流す bun test のテスト
export function selectUnitTests(root: string, changed: string[]): Selection {
  if (changed.some(f => ALL_TESTS_ON.includes(f))) return { kind: "all" }
  const tests = filesBelow(join(root, "test"))
    .map(p => slashed(relative(root, p)))
    .filter(isTest)
  const graph = readGraph(root, [...tests, PRELOAD])
  const preloadReads = reaching(graph, changed)
  // preload から辿れる物が変われば、どのテストも読むので全部
  const fromPreload = new Set<string>()
  const queue = [PRELOAD]
  for (let f = queue.pop(); f !== undefined; f = queue.pop()) {
    if (fromPreload.has(f)) continue
    fromPreload.add(f)
    queue.push(...(graph.get(f) ?? []))
  }
  if (changed.some(f => fromPreload.has(f))) return { kind: "all" }
  return { kind: "some", tests: tests.filter(t => t.startsWith(ALWAYS) || preloadReads.has(t)) }
}
