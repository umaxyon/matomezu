// 一度だけ流す: 今あるプロジェクトに、プロジェクト用語集のページを足す（M-0382）。
// プロジェクト情報のバックヤードの各ブックに、用語集のページ（隠しページも数える）が無ければ、隠しページ（Off）で 1 枚足す。
// 新しいプロジェクトに taskboard のフォローステップが作るページと同じ形と所（プロジェクトの管理者ノートのすぐ後ろ。無ければ先頭）。名前は利用者の設定の言語（日本語でなければ英語）。変えたブックは版を 1 上げる。
// 常駐を止めてから流す（保管庫フォルダに server.json が在る間は流さない）。何度流しても、1 冊に 1 枚
//   bun scripts/m0382-add-glossaries.ts [保管庫フォルダ]    既定は MATOMEZU_HOME、無ければ ~/.matomezu
import { Database } from "bun:sqlite"
import { randomUUID } from "node:crypto"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const PROJECT_INFO = "library-backyard-@matomezu/taskboard:project-info"
const GLOSSARY = "@matomezu/project-glossary:project-glossary"
const ADMIN_NOTE = "@matomezu/workroom-note:workroom-note"

type Entry = { kind: string; id: string }
type FolderBody = { lineup?: Entry[] }

// 保管庫のデータベース db の、プロジェクト情報のブックのうち用語集のページの無い物に、隠しページを 1 枚足す。足したブックの id
export function addGlossaries(db: Database, now: string = new Date().toISOString()): string[] {
  const folder = (id: string): FolderBody | undefined => {
    const row = db.query<{ body: string }, [string]>("SELECT body FROM folders WHERE id = ?").get(id)
    return row ? (JSON.parse(row.body) as FolderBody) : undefined
  }
  const pageOf = (id: string): { type?: string; which?: string } => {
    const row = db.query<{ body: string }, [string]>("SELECT body FROM pages WHERE id = ?").get(id)
    return row ? (JSON.parse(row.body) as { type?: string; which?: string }) : {}
  }
  const pageType = (id: string): string | undefined => pageOf(id).type
  // ブック（とその中のバインダ）に用語集のページが在るか
  const holds = (lineup: readonly Entry[]): boolean =>
    lineup.some(e =>
      e.kind === "page" ? pageType(e.id) === GLOSSARY : holds(e.kind === "binder" ? (folder(e.id)?.lineup ?? []) : []),
    )
  const lang = db
    .query<{ lang: string | null }, []>(
      `SELECT json_extract(body, '$."@matomezu/base:lang"') AS lang FROM settings ORDER BY user LIMIT 1`,
    )
    .get()?.lang
  const title = lang === "matomezu:ja" ? "プロジェクト用語集" : "Project glossary"
  const books = (folder(PROJECT_INFO)?.lineup ?? []).filter(e => e.kind === "book").map(e => e.id)
  const added: string[] = []
  db.transaction(() => {
    for (const book of books) {
      const body = folder(book)
      if (!body || holds(body.lineup ?? [])) continue
      const id = randomUUID()
      const page = {
        kind: "page",
        id,
        type: GLOSSARY,
        title,
        paper: "@matomezu/base:a4",
        orientation: "portrait",
        hidden: true,
      }
      db.run("INSERT INTO pages (id, body, version, updated_at) VALUES (?, ?, 1, ?)", [id, JSON.stringify(page), now])
      db.run("INSERT INTO entries (id, folder) VALUES (?, ?)", [id, book])
      const lineup = body.lineup ?? []
      const note = lineup.findIndex(e => {
        const p = e.kind === "page" ? pageOf(e.id) : {}
        return p.type === ADMIN_NOTE && p.which === "project-admin"
      })
      const next = { ...body, lineup: [...lineup.slice(0, note + 1), { kind: "page", id }, ...lineup.slice(note + 1)] }
      db.run("UPDATE folders SET body = ?, version = version + 1, updated_at = ? WHERE id = ?", [
        JSON.stringify(next),
        now,
        book,
      ])
      added.push(book)
    }
  })()
  return added
}

if (import.meta.main) {
  const home = process.argv[2] ?? process.env.MATOMEZU_HOME ?? join(homedir(), ".matomezu")
  if (existsSync(join(home, "server.json"))) {
    console.error(`常駐が動いている（${join(home, "server.json")} が在る）。止めてから流す`)
    process.exit(1)
  }
  const db = new Database(join(home, "data.db"), { strict: true })
  const added = addGlossaries(db)
  db.close()
  console.log(`用語集のページを足したブック: ${added.length} 冊`)
}
