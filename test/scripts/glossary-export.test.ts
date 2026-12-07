// 用語集の書き出し: 用語集のページから md を作り、違えば md だけを変えるコミットを integration に積む。Off の間は積まず、読めなければ throw
import { Database } from "bun:sqlite"
import { afterAll, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { git } from "../../scripts/git-main"
import { exportGlossary, GLOSSARY_PAGE, glossaryMd } from "../../scripts/glossary-export"
import { ensureIntegration, entriesBetween, GLOSSARY, tipToTest } from "../../scripts/integration"
import { unreadByTests } from "../../scripts/merge-queue"

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

const TERMS = [
  { id: "1", term: "書庫", meaning: "`a|b`\n の所", category: "画面" },
  { id: "2", term: "紙", meaning: "用紙", category: "" },
  { id: "3", term: "窓", meaning: "画面 1 枚", category: "画面" },
]
const BANNED = [
  { id: "4", word: "甲", instead: "" },
  { id: "5", word: "乙", instead: "フィールド" },
]

test("md は分類ごとの表と使わない言葉で、表を崩す字は逃がし、改行は詰める", () => {
  const md = glossaryMd({ terms: TERMS, banned: BANNED })
  expect(md.slice(md.indexOf("## "))).toBe(
    [
      "## 画面\n\n| 言葉 | 意味 |\n|---|---|\n| 書庫 | `a\\|b` の所 |\n| 窓 | 画面 1 枚 |\n",
      "## 分類なし\n\n| 言葉 | 意味 |\n|---|---|\n| 紙 | 用紙 |\n",
      "## 使わない言葉\n\n甲・乙（フィールド）\n",
    ].join("\n"),
  )
})

test("違えば md だけを変える書き出しを積み、同じなら積まない。Off なら積まず、ページが無ければ throw。書き出しだけではテストする先頭が動かない", () => {
  const main = mkdtempSync(join(tmpdir(), "glossary-export-test-"))
  dirs.push(main)
  execFileSync("git", ["init", "-q", "-b", "main", main])
  git(main, "config", "user.name", "t")
  git(main, "config", "user.email", "t@example.com")
  mkdirSync(join(main, "conventions"))
  writeFileSync(join(main, GLOSSARY), "old\n")
  writeFileSync(join(main, "a.txt"), "a\n")
  git(main, "add", ".")
  git(main, "commit", "-q", "-m", "a")
  ensureIntegration(main)
  // 常駐の無い所では何もしない
  expect(exportGlossary(main, false)).toBeUndefined()

  mkdirSync(join(main, ".dev-home"))
  const db = new Database(join(main, ".dev-home", "data.db"))
  db.run("CREATE TABLE pages (id TEXT, body TEXT)")
  expect(() => exportGlossary(main, false)).toThrow("が無い")
  const put = (page: object) => {
    db.run("DELETE FROM pages")
    db.run("INSERT INTO pages VALUES (?, ?)", [GLOSSARY_PAGE, JSON.stringify(page)])
  }
  put({ hidden: true, terms: TERMS, banned: BANNED })
  expect(exportGlossary(main, false)).toBeUndefined()
  put({ terms: TERMS, banned: BANNED })
  const made = exportGlossary(main, false) ?? ""
  expect(git(main, "rev-parse", "integration")).toBe(made)
  expect(unreadByTests(git(main, "diff", "--name-status", "main", made))).toBe(true)
  expect(`${git(main, "show", `${made}:${GLOSSARY}`)}\n`).toBe(glossaryMd({ terms: TERMS, banned: BANNED }))
  expect(exportGlossary(main, false)).toBeUndefined()
  expect(entriesBetween(main, "main", made)).toMatchObject([{ sha: made, exported: true }])
  expect(tipToTest(main, git(main, "rev-parse", "main"), made)).toBe(git(main, "rev-parse", "main"))
  expect(git(main, "status", "--porcelain", "--untracked-files=no")).toBe("")
  db.close()
})
