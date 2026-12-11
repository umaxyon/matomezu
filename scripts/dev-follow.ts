// 開発の常駐（scripts/dev.ts）が HEAD の動き（pull・コミット・切り替え）に付いていくための見分け。
// 差分は見ず、作り直しに効くファイル（scripts/rebuild-files.ts の表）の中身の印を前と今で比べて、することを決める（Go は作り直した実行ファイルの中身で比べるので、ここでは見ない）
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { INSTALL_FILES, WEB_ASSET_DIRS, WEB_SCRIPT_FILES } from "./rebuild-files"

// DEV_HEAD は、開発の常駐が、常駐を作れた HEAD を書くファイル（.dev-home の中）
export const DEV_HEAD = "dev-head"

// Prints は、作り直しに効くファイルの組ごとの中身の印
export type Prints = { install: string; web: string }

// printOf は、リポジトリの根 root の files の中身と、dirs の HEAD の木の id の印（無いファイルは名前だけを数える。
// dirs は手で直さないフォルダなので、作業ツリーでなくコミットされた物で見る）
function printOf(root: string, files: string[], dirs: string[] = []): string {
  const h = createHash("sha256")
  for (const f of files) {
    h.update(`${f}\0`)
    const path = join(root, f)
    if (existsSync(path)) h.update(readFileSync(path))
    h.update("\0")
  }
  for (const d of dirs) {
    const tree = spawnSync("git", ["rev-parse", `HEAD:${d.replace(/\/$/, "")}`], { cwd: root, encoding: "utf8" })
    h.update(`${d}\0${tree.status === 0 ? tree.stdout.trim() : ""}\0`)
  }
  return h.digest("hex")
}

// printsOf は、リポジトリの根 root の今の印（web/src の変わりは画面の watch が自分で拾うので数えない）
export const printsOf = (root: string): Prints => ({
  install: printOf(root, INSTALL_FILES),
  web: printOf(root, WEB_SCRIPT_FILES, WEB_ASSET_DIRS),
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
