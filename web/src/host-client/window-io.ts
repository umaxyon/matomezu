// 画面がブラウザの窓に頼む物のうち、インスタンスに渡す口: クリップボードに文字を書く・文字をファイルにしてダウンロードする・画面と同じ所のファイルを読む・窓のタイトルを読む・替える・
// 新しいタブで開く・字の @font-face のファイルの URL・字体のよく使う字を先に読む・ブラウザの言語・
// 利用者が端末で打つ matomezu の名前（常駐が index.html の meta に書く。Windows で npm の .cmd なら matomezu.cmd。画面 cookie が無くても読める）。
// クリップボードの無い窓（安全でない所から開いたなど）には、書く口を渡さない（インスタンスは E404 で断る）
import type { ClipboardUse } from "../core/clipboard"
import { matomezuError, problem } from "../core/errors"
import { FONTS_CSS, type FontLoader } from "./fonts"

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

// 画面の文書と同じ所の url の中身を読む（ほかの所の url は読まない）
async function readFile(url: string): Promise<Blob> {
  const at = new URL(url, document.baseURI)
  if (at.origin !== location.origin) throw matomezuError(problem("E451", { url }))
  const res = await fetch(at, { credentials: "same-origin" })
  if (!res.ok) throw matomezuError(problem("E450", { url, status: `${res.status}` }))
  return await res.blob()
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
