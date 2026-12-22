// 貼り付けのコマンドが写しを読む所（ほかのプラグインの貼り付けのコマンドも使う）
import { NO_CLIP_DATA, NO_CLIP_EVENT, OTHER_HOST, OTHER_VERSION } from "../../../core/clipboard"
import type { CommandActions, CommandContext, ScreenCommandContext } from "../../../store/commands/def"
import { kit } from "../kit"

// matomezuクリップ置き場を読める文脈（コマンドとスクリーンのコマンドの文脈）
type WindowClipReader = Pick<CommandContext | ScreenCommandContext, "windowClip">
// 貼り付けに使う、コマンドの操作
type PasteActions = Pick<CommandActions, "clipboard" | "showToast">

// matomezuクリップ置き場の、コマンドを持つプラグインの kind の物（無いか、置いた時と今で定義の版が違えば NO_CLIP_DATA）。
// 置き場の物は自分のコマンドが書いた物か、確かめてから置いた物なので、形は確かめない
export function windowClipIn<T>(ctx: WindowClipReader, kind: string): T | typeof NO_CLIP_DATA {
  const clip = ctx.windowClip(kind)
  return clip === OTHER_VERSION ? NO_CLIP_DATA : (clip as T | typeof NO_CLIP_DATA)
}

// 貼り付けのキーのコマンドが、OS のクリップボードの kind の写しを check で確かめ（形が違えば NO_CLIP_DATA）、matomezuクリップ置き場にも置いて paste で貼る。
// ほかの常駐の写しと、プラグインの版が違う写しは、トーストで断る。クリップボードのイベントの外なら、matomezuクリップ置き場の物を貼る（版が違えば同じく断る）。
// 写しが無く opts.files なら、貼ったファイルをステージのビューに渡す
export function pasteFromClipboard<T>(
  ctx: WindowClipReader,
  a: PasteActions,
  kind: string,
  check: (data: unknown) => T | typeof NO_CLIP_DATA,
  paste: (clip: T) => void,
  opts: { files: boolean },
): void {
  const data = a.clipboard.read(kind)
  if (data === OTHER_HOST) {
    a.showToast({ kind: "warn", message: kit.message("It was copied in another matomezu") })
    return
  }
  // イベントの外なら置き場の物（NO_CLIP_DATA・OTHER_VERSION も）、中なら確かめた写し
  const clip =
    data === NO_CLIP_EVENT ? ctx.windowClip(kind) : data === NO_CLIP_DATA || data === OTHER_VERSION ? data : check(data)
  if (clip === OTHER_VERSION) {
    a.showToast({ kind: "warn", message: kit.message("The plugins were updated, so this copy cannot be pasted") })
    return
  }
  if (clip === NO_CLIP_DATA) {
    if (opts.files) a.clipboard.passFiles()
    return
  }
  if (data !== NO_CLIP_EVENT) a.clipboard.keep(kind, clip)
  paste(clip as T)
}
