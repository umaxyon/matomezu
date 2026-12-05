// 開発の常駐（scripts/dev.ts）が HEAD の動き（pull・コミット・切り替え）に付いていくための見分け。
// 差分は見ず、作り直しに効くファイルの中身の印を前と今で比べて、することを決める（Go は作り直した実行ファイルの中身で比べるので、ここでは見ない）
import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

// DEV_HEAD は、開発の常駐が、常駐を作れた HEAD を書くファイル（.dev-home の中）
export const DEV_HEAD = "dev-head"

// INSTALL_FILES は、変われば bun install をし直すファイル
export const INSTALL_FILES = ["package.json", "bun.lock"]

// WEB_SCRIPT_FILES は、変われば画面の watch を立て直し、フォントと絵文字を写し直すファイル（web/src の変わりは watch が自分で拾う）
export const WEB_SCRIPT_FILES = ["scripts/web-build.ts", "scripts/fonts.ts", "scripts/emoji.ts"]

// Prints は、作り直しに効くファイルの組ごとの中身の印
export type Prints = { install: string; web: string }

// printOf は、リポジトリの根 root の files の中身の印（無いファイルは名前だけを数える）
function printOf(root: string, files: string[]): string {
  const h = createHash("sha256")
  for (const f of files) {
    h.update(`${f}\0`)
    const path = join(root, f)
    if (existsSync(path)) h.update(readFileSync(path))
    h.update("\0")
  }
  return h.digest("hex")
}

// printsOf は、リポジトリの根 root の今の印
export const printsOf = (root: string): Prints => ({
  install: printOf(root, INSTALL_FILES),
  web: printOf(root, WEB_SCRIPT_FILES),
})

// Follow は、HEAD が動いたときにすること: install は bun install、rewatch は画面の watch の立て直しとフォントの写し直し
export type Follow = { install: boolean; rewatch: boolean }

// followFor は、前の印 before と今の印 now から、すること（入れる物が変われば、画面も作り直す）
export function followFor(before: Prints, now: Prints): Follow {
  const install = before.install !== now.install
  return { install, rewatch: install || before.web !== now.web }
}

// sameBytes は、ファイル a と b の中身が同じか（作り直した実行ファイルが今の物と同じなら、常駐を立て直さない）
export function sameBytes(a: string, b: string): boolean {
  if (!existsSync(a) || !existsSync(b)) return false
  return readFileSync(a).equals(readFileSync(b))
}
