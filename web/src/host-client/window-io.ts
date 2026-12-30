// 画面がブラウザの窓に頼む物のうち、インスタンスに渡す口: クリップボードに文字を書く・文字をファイルにしてダウンロードする・画面と同じ所の画像と字のファイルを読む・窓のタイトルを読む・替える・
// 新しいタブで開く・字の @font-face のファイルの URL・字体のよく使う字を先に読む・ブラウザの言語・
// 利用者が端末で打つ matomezu の名前（常駐が index.html の meta に書く。Windows で npm の .cmd なら matomezu.cmd。画面 cookie が無くても読める）。
// クリップボードの無い窓（安全でない所から開いたなど）には、書く口を渡さない（インスタンスは E404 で断る）
import type { ClipboardUse } from "../core/clipboard"
import { matomezuError, problem } from "../core/errors"
import { FONTS_CSS, type FontLoader } from "./fonts"
import { isAddedPluginId } from "./plugin-files"

// COMMAND_META は、名前の meta の name（internal/server/command.go と同じ）
const COMMAND_META = "matomezu-command"

export interface WindowIo {
  copyText?: (text: string) => Promise<void>
  downloadText?: (name: string, text: string) => void
  downloadFile?: (name: string, file: Blob) => void
  readFile?: (url: string) => Promise<Blob>
  requestCopyEvent?: () => boolean
  clipboardEventOf?: (key: string) => ClipboardUse | undefined
  clipboardEventWaitMs?: number
  afterPaint?: (run: () => void) => void
  setWindowTitle: (title: string) => void
  windowTitle: () => string
  openInNewTab: (url: string) => void
  fontsCss: string
  preloadFont?: (family: string) => void
  lang: readonly string[]
  command?: string
}

// fonts は、窓が置いた字の読み手（loadFonts。渡さなければ先に読まない）
export function browserWindowIo(fonts?: FontLoader): WindowIo {
  const clipboard = navigator.clipboard as Clipboard | undefined
  const command = document.querySelector<HTMLMetaElement>(`meta[name="${COMMAND_META}"]`)?.content
  return {
    ...(command ? { command } : {}),
    ...(clipboard ? { copyText: (text: string) => clipboard.writeText(text) } : {}),
    downloadText: (name, text) => downloadFile(name, new Blob([text], { type: "text/plain;charset=utf-8" })),
    downloadFile,
    readFile,
    // メニューから呼んだコピーにも copy のイベントを起こす（押した処理の中で呼べば、Chromium はイベントを起こす。古い口だが、代わりの口は独自の形式を書けない）
    requestCopyEvent: () => document.execCommand("copy"),
    clipboardEventOf: key => CLIPBOARD_KEYS[key],
    clipboardEventWaitMs: CLIPBOARD_EVENT_WAIT_MS,
    afterPaint,
    setWindowTitle: title => {
      document.title = title
    },
    windowTitle: () => document.title,
    // 開いたタブから、この窓を辿らせない
    openInNewTab: url => void window.open(url, "_blank", "noopener,noreferrer"),
    fontsCss: new URL(FONTS_CSS, document.baseURI).href,
    ...(fonts ? { preloadFont: fonts.preloadFont } : {}),
    lang: navigator.languages,
  }
}

// 画面が次の 1 コマを描いてから run を 1 度だけ呼ぶ。見えていない窓はコマを描かないので、PAINT_WAIT_MS で待つのをやめる
const PAINT_WAIT_MS = 100
function afterPaint(run: () => void): void {
  let done = false
  const once = () => {
    if (done) return
    done = true
    run()
  }
  requestAnimationFrame(() => setTimeout(once, 0))
  setTimeout(once, PAINT_WAIT_MS)
}

// 画面の文書と同じ所の、画像か字のファイル url の中身を読む。ほかの所の url と、常駐の API の答えは読まない
// （頼む側の url はページの中身から来ることがあり、読んだ物は人に渡すファイルに入る）。ほかへ移す答えも追わない
async function readFile(url: string): Promise<Blob> {
  const at = new URL(url, document.baseURI)
  if (at.origin !== location.origin || !(at.protocol === "blob:" || isFilePath(at.pathname)))
    throw matomezuError(problem("E451", { url }))
  const res = await fetch(at, { credentials: "same-origin", redirect: "error" })
  if (!res.ok) throw matomezuError(problem("E450", { url, status: `${res.status}` }))
  const file = await res.blob()
  if (!FILE_TYPE.test(file.type)) throw matomezuError(problem("E451", { url }))
  return file
}

// 読んでよい種類: 画像と字（字は、OS の決めによって application/ の種類で配られることがある）
const FILE_TYPE = /^(?:image\/|font\/|application\/(?:x-)?font-|application\/vnd\.ms-fontobject)/i

// 道 pathname が、ファイルを配る所か: アセット・追加プラグインのファイル（plugin-files.ts）・字のファイル（fonts/）・ビルトインプラグインのファイル（files/）・
// ビルドが画面の直下に置くファイル（拡張子のある名前）。常駐は % を解いてから道を見るので、同じように解いて見る
function isFilePath(pathname: string): boolean {
  let parts: string[]
  try {
    parts = pathname.slice(1).split("/").map(decodeURIComponent)
  } catch {
    return false
  }
  const [top, kind, id = "", files] = parts
  const plugin = top === "api" && kind === "plugins" && files === "files" && isAddedPluginId(id)
  // 解くと段が増える・上がる道は、どこを指すか分からないので断る（追加プラグインの id は、/ も包んで 1 段に入る）
  if (parts.some((p, i) => p === "" || p === "." || p === ".." || (/[\\/]/.test(p) && !(plugin && i === 2))))
    return false
  if (top === "api") return plugin ? parts.length > 4 : kind === "assets" && parts.length === 3
  return parts.length === 1 ? pathname.includes(".") : top === "fonts" || top === "files"
}

// 中身 file をファイル name にして、ブラウザのダウンロードで落とす
function downloadFile(name: string, file: Blob): void {
  const url = URL.createObjectURL(file)
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url))
}

// ブラウザがクリップボードのイベントを起こすキーと、起こすイベント（Mac の Command は Mod。Windows の Insert・Delete の組も起こす）。
// イベントの来る早さはブラウザで違う（Linux の Chromium ではキーを押した処理の続きで来るが、Mac の Chrome では Command+V が編集のメニューを通るので 20 ms ほどあとに来る）
// キーで待たせたコマンドが、そのイベントを待つ長さ（ミリ秒）。来なければ、インスタンスはイベントの外で行う（イベントを起こさないブラウザでも、 matomezuクリップ置き場で効くように）。
// 遅いブラウザでも来るよう、人が待ったと感じない長さで大きめに取る
const CLIPBOARD_EVENT_WAIT_MS = 300

export const CLIPBOARD_KEYS: Readonly<Record<string, ClipboardUse>> = {
  "Mod+C": "copy",
  "Mod+Insert": "copy",
  "Mod+X": "cut",
  "Shift+Delete": "cut",
  "Mod+V": "paste",
  "Shift+Insert": "paste",
}
