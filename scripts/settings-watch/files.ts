// ホームのフォルダの中のファイルの写しを取り、前後を比べる部品（scripts/settings-watch.ts が使う）
import { createHash } from "node:crypto"
import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs"
import { join } from "node:path"

/** 利用者のファイルが変わったときの終了コード。捕まえない例外（1）や、時間切れで止めた物と重ならない番号にする */
export const CHANGED_EXIT = 10

/** ホームからのパス（/ 区切り）→ 中身。リンクは指す先。大きい物は要約だけ */
export type Files = Map<string, string>

const SHOWN_MAX = 64 * 1024

/** home の中のファイルの写し。skip に合うフォルダは中を読まない */
export function readFiles(home: string, skip: (path: string) => boolean): Files {
  const files: Files = new Map()
  const walk = (dir: string) => {
    for (const name of readdirSync(join(home, dir)).sort()) {
      const path = dir === "" ? name : `${dir}/${name}`
      if (skip(path)) continue
      const at = join(home, path)
      const s = lstatSync(at)
      if (s.isDirectory()) walk(path)
      else if (s.isSymbolicLink()) files.set(path, `-> ${readlinkSync(at)}`)
      else if (s.isFile()) {
        const body = readFileSync(at)
        const text = s.size <= SHOWN_MAX && !body.includes(0)
        files.set(path, text ? body.toString() : `sha256 ${createHash("sha256").update(body).digest("hex")}`)
      }
    }
  }
  walk("")
  return files
}

export type Change = { path: string; before?: string; after?: string }

/** before から after までに、足された・消えた・変わったファイル */
export function changesOf(before: Files, after: Files): Change[] {
  const paths = [...new Set([...before.keys(), ...after.keys()])].sort()
  return paths.flatMap(path => {
    const [b, a] = [before.get(path), after.get(path)]
    return b === a
      ? []
      : [{ path, ...(b === undefined ? {} : { before: b }), ...(a === undefined ? {} : { after: a }) }]
  })
}

/** 変わった行だけを - と + で見せる */
export function shownChange({ path, before, after }: Change): string {
  const linesOf = (text?: string) => text?.replace(/\n$/, "").split("\n") ?? []
  const [b, a] = [linesOf(before), linesOf(after)]
  const what = before === undefined ? "added" : after === undefined ? "removed" : "changed"
  const lines = [
    ...b.filter(l => !a.includes(l)).map(l => `- ${l}`),
    ...a.filter(l => !b.includes(l)).map(l => `+ ${l}`),
  ]
  return [`${what}: ~/${path}`, ...lines.slice(0, 20).map(l => `    ${l.slice(0, 200)}`)].join("\n")
}

/** package.json の文 text から、入れた物の matomezu を除いた物 */
export function withoutMatomezu(text: string): string {
  const { dependencies, ...rest } = JSON.parse(text) as { dependencies?: Record<string, string> }
  const { matomezu: _, ...others } = dependencies ?? {}
  return JSON.stringify({ ...rest, dependencies: others }, null, 2)
}
