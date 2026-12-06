// e2e/ と playwright の設定から相対の import を辿り、辿った import を並べる。web/src の中へは辿らない（e2e は web/src の値を読まない。型は読む）。
// 規約を見張るテスト（test/rules/workflow.test.ts）が使う。辿る部品は import-graph.ts
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { filesBelow, type Import, importsIn, moduleOf, slashed } from "./import-graph"

// 辿り始める所: e2e/ の下の TS と、根の playwright の設定
function e2eEntries(root: string): string[] {
  return [
    ...filesBelow(join(root, "e2e")).filter(p => /\.tsx?$/.test(p) && !slashed(relative(root, p)).includes("/.")),
    ...readdirSync(root)
      .filter(f => /^playwright.*\.ts$/.test(f))
      .map(f => join(root, f)),
  ]
}

// 辿った相対の import。from と target はリポジトリからの相対（区切りは /）
export type TracedImport = Import & { from: string; target: string }

export function e2eImports(root: string): TracedImport[] {
  const src = join(root, "web", "src")
  const seen = new Set<string>()
  const imports: TracedImport[] = []
  const queue = e2eEntries(root)
  for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
    const rel = slashed(relative(root, path))
    if (seen.has(rel)) continue
    seen.add(rel)
    if (!/\.tsx?$/.test(path)) continue
    const text = readFileSync(path, "utf8")
    for (const i of importsIn(text)) {
      if (!i.to.startsWith(".")) continue
      const target = moduleOf(resolve(dirname(path), i.to))
      imports.push({ ...i, from: rel, target: slashed(relative(root, target)) })
      const file = existsSync(target) && statSync(target).isFile()
      if (file && !slashed(target).startsWith(`${slashed(src)}/`)) queue.push(target)
    }
  }
  return imports
}
