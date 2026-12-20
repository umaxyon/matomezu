// リリースの本文のページ: main_manager が下書きし、ユーザーが確かめたマークダウンのページの文を、開発の常駐の data.db から読み取りだけで読む
// （release.ts がページの文をそのままタグの文にするので、ユーザーが OK した文と出す文が食い違わない）
import { Database } from "bun:sqlite"
import { existsSync } from "node:fs"
import { join } from "node:path"

const MARKDOWN = "@matomezu/markdown:markdown"

/** 保管庫フォルダ home の、id（先頭の 8 字でもよい）のマークダウンのページの文。無い・ほかのタイプ・空なら throw */
export function readNotesPage(home: string, id: string): string {
  const file = join(home, "data.db")
  if (!existsSync(file)) throw new Error(`${file} が無い`)
  const db = new Database(file, { readonly: true })
  try {
    const rows = db
      .query<{ id: string; body: string }, [string]>("SELECT id, body FROM pages WHERE id LIKE ? || '%'")
      .all(id)
    if (rows.length === 0) throw new Error(`ページ ${id} が無い`)
    if (rows.length > 1) throw new Error(`${id} で始まるページが ${rows.length} 枚ある。長い id で渡す`)
    const body = JSON.parse(rows[0]?.body ?? "{}") as { type?: string; text?: string }
    if (body.type !== MARKDOWN) throw new Error(`ページ ${id} はマークダウンのページでない`)
    const text = body.text?.trim() ?? ""
    if (text === "") throw new Error(`ページ ${id} が空`)
    return `${text}\n`
  } finally {
    db.close()
  }
}
