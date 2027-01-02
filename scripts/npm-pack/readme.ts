// npm の本体のパッケージ（matomezu）のページに出る README を、GitHub の README.md から作る。文は同じで、npm では開けない相対パスだけを GitHub の URL に替える。
// 作れない README なら、scripts/release.ts が git のタグを付ける前に止める
import { readFileSync } from "node:fs"
import { posix } from "node:path"
import { gitOk } from "../git-main"
import { REPOSITORY } from "./manifest"

const GITHUB = REPOSITORY.url.replace(/^git\+|\.git$/g, "")
const RAW = GITHUB.replace("https://github.com/", "https://raw.githubusercontent.com/")
const IMAGE = /\.(png|jpe?g|gif|svg|webp)$/i
/** リンクと画像の行き先の前（マークダウンの ](…) と [名前]: …、HTML の src・href）と、行き先 */
const TARGET = /(\]\(|^\[[^\]]+\]:\s+|\b(?:src|href)=["'])([^)\s"']+)/gm
/** npm が README を切る大きさ（バイト） */
const LIMIT = 64 * 1024

/** 出す版の README が指す、GitHub の git の名前。版を決めて出す回は、npm より先に GitHub に在るその版のタグ（あとでファイルを動かしても、出した版のページが壊れない）。試しの回は main */
export const readmeRef = (release: string | undefined) => (release === undefined ? "main" : `v${release}`)

/** markdown の相対パスを、ref の時点の GitHub の URL に替える（画像は中身、ほかはページ）。exists は、git がそのパスを追っているか */
export function npmReadme(markdown: string, ref: string, exists: (path: string) => boolean): string {
  const readme = markdown.replace(TARGET, (_, before: string, target: string) => {
    if (/^(#|[a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) return before + target
    const [, file = "", rest = ""] = target.match(/^([^#?]*)(.*)$/) ?? []
    const path = posix.normalize(file)
    if (path.startsWith("/") || path.startsWith("..") || !exists(path))
      throw new Error(`the README points at ${target}, which is not in the repository`)
    return `${before}${IMAGE.test(path) ? `${RAW}/${ref}` : `${GITHUB}/blob/${ref}`}/${path}${rest}`
  })
  const size = Buffer.byteLength(readme)
  if (size > LIMIT) throw new Error(`the README for npm is ${size} bytes: npm cuts it at ${LIMIT}`)
  return readme
}

/** このリポジトリの README から作る */
export const buildNpmReadme = (ref: string) =>
  npmReadme(readFileSync("README.md", "utf8"), ref, path => gitOk(".", "ls-files", "--error-unmatch", "--", path))
