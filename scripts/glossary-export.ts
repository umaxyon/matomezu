// 用語集の書き出し: 開発の常駐（main の .dev-home）のプロジェクト用語集のページから conventions/glossary.md を作り、integration の先頭の物と違えば、
// それだけを変えるコミット（EXPORTS の trailer）を integration に積む。tester.ts が integration を見るたびに行う。
// 常駐の data.db は読み取りだけで開く。用語集が Off（隠しページ）の間は書き出さない
import { Database } from "bun:sqlite"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { advance, commitTree, GLOSSARY, glossaryMessage, INTEGRATION_REF, pushIntegration, refOf } from "./integration"

// プロジェクト「matomezu作成」の用語集のページ
export const GLOSSARY_PAGE = "070bf4d2-1f3f-4474-93d4-4322f6c5bd2a"

export type Glossary = {
  terms: { term: string; meaning: string; category: string }[]
  banned: { word: string; instead: string }[]
}

const HEAD = `# 言葉

コード・コメント・規約・会話で使う言葉。ここに無い言い方で、ここにある物を呼ばない。画面の文言はこの表で縛らない。
ここには言葉の意味と呼び方の決まりだけを書き、作り方の決まりは本文の 1 か所に書く。
この md は、プロジェクト用語集からテスターが書き出す。直接直さない（「作業の進め方」の「言葉を足す・直す」）。
`

const line = (text: string) => text.trim().replace(/\s*\n\s*/g, " ")
const cell = (text: string) => line(text).replaceAll("|", "\\|")

// 用語集 g の md。分類は初めの語の順に節にし、分類の無い語は「分類なし」の節に置く
export function glossaryMd(g: Glossary): string {
  const sections = new Map<string, string[]>()
  for (const t of g.terms) {
    const name = line(t.category) || "分類なし"
    sections.set(name, [...(sections.get(name) ?? []), `| ${cell(t.term)} | ${cell(t.meaning)} |`])
  }
  const tables = [...sections].map(([name, rows]) =>
    [`## ${name}`, "", "| 言葉 | 意味 |", "|---|---|", ...rows, ""].join("\n"),
  )
  const banned = g.banned.map(b => line(b.word) + (b.instead.trim() ? `（${line(b.instead)}）` : "")).join("・")
  return [HEAD, ...tables, `## 使わない言葉\n\n${banned}\n`].join("\n")
}

// 保管庫フォルダ home の用語集。常駐のブックが無いか Off なら undefined、読めなければ throw
export function readGlossary(home: string, page = GLOSSARY_PAGE): Glossary | undefined {
  const file = join(home, "data.db")
  if (!existsSync(file)) return undefined
  const db = new Database(file, { readonly: true })
  try {
    const row = db.query<{ body: string }, [string]>("SELECT body FROM pages WHERE id = ?").get(page)
    if (!row) throw new Error(`用語集のページ ${page} が無い`)
    const body = JSON.parse(row.body) as Partial<Glossary> & { hidden?: boolean }
    if (body.hidden) return undefined
    if (!body.terms?.length) throw new Error(`用語集のページ ${page} に用語が無い`)
    return { terms: body.terms, banned: body.banned ?? [] }
  } finally {
    db.close()
  }
}

// リポジトリ repo のコミット tip の木の、GLOSSARY だけを text にした木
function treeWith(repo: string, tip: string, text: string): string {
  const dir = mkdtempSync(join(tmpdir(), "glossary-export-"))
  const run = (args: string[], input?: string) => {
    const r = spawnSync("git", args, {
      cwd: repo,
      encoding: "utf8",
      env: { ...process.env, GIT_INDEX_FILE: join(dir, "index") },
      ...(input === undefined ? {} : { input }),
    })
    if (r.status !== 0) throw new Error(`git ${args[0]} が失敗した: ${r.stderr.trim()}`)
    return r.stdout.trim()
  }
  try {
    run(["read-tree", tip])
    const blob = run(["hash-object", "-w", "--stdin"], text)
    run(["update-index", "--add", "--cacheinfo", `100644,${blob},${GLOSSARY}`])
    return run(["write-tree"])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// main の worktree main の用語集を integration に書き出し、積んだコミットを返す（違いが無いか、その間に integration が動いたら undefined。次に見たときに積む）
export function exportGlossary(main: string, push: boolean, page = GLOSSARY_PAGE): string | undefined {
  const glossary = readGlossary(join(main, ".dev-home"), page)
  const tip = refOf(main, INTEGRATION_REF)
  if (!glossary || !tip) return undefined
  const text = glossaryMd(glossary)
  const now = spawnSync("git", ["show", `${tip}:${GLOSSARY}`], { cwd: main, encoding: "utf8" })
  if (now.status === 0 && now.stdout === text) return undefined
  const made = commitTree(main, treeWith(main, tip, text), [tip], glossaryMessage)
  if (!advance(main, made, tip)) return undefined
  if (push) pushIntegration(main)
  return made
}
