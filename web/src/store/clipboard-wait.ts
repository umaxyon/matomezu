// クリップボードを使うコマンドが、続くブラウザのクリップボードのイベントを待つ所: 待たせたコマンドを、イベントの中で行うか、来なければクリップボード無しで行う。
// イベントの中で行っているコマンドに渡すクリップボードと、貼ったファイルを受けるビューも持つ。
// インスタンスごとに 1 つ作る（createMatomezuInstance）。組み直しで差し替わる機能台帳は、呼ぶたびに getter から読む

import type { CommandId } from "../core/catalog"
import { type Clipboard, type ClipboardUse, type ClipTransfer, clipboardOn, NO_CLIPBOARD } from "../core/clipboard"
import type { StoreCatalog } from "./plugin"
import type { StoreOptions } from "./state"

// 待たせているコマンド。ran は、イベントの中で行ったときの、行えたか
interface Waiting {
  stage: string
  id: CommandId
  args: unknown[]
  use: ClipboardUse
  ran?: boolean
}

export function createClipboardWait(deps: {
  storeCatalog: () => StoreCatalog
  runCommand: (stage: string, id: CommandId, ...args: unknown[]) => boolean // コマンドを行う（イベントの中でも呼ぶ）
  options: Pick<StoreOptions, "requestCopyEvent" | "clipboardEventWaitMs">
}) {
  const { storeCatalog, runCommand, options } = deps
  // クリップボードを使うコマンドの、続くブラウザのクリップボードのイベントを待っている物（キーを押した時か、メニューから copy を起こしてもらう時に置く）。
  // イベントを待つのは、ホストクライアントが言う長さ（clipboardEventWaitMs。無ければ次のタイマーまで）。来なければ、そこでクリップボード無しで行う（窓の写しを使う）。
  // 行う時に待ちを空にするので、イベントが遅れて来ても 2 度は行わない。
  // 待つ間にほかのコマンドやアクションを行うときは、先に待っている物をクリップボード無しで行う（押した順に行うため。Ctrl+C のすぐ後の Ctrl+V が、写す前に貼らないように）
  let waiting: Waiting | null = null
  const runWaiting = () => {
    const w = waiting
    if (w === null) return
    waiting = null
    runCommand(w.stage, w.id, ...w.args)
  }
  const wait = (w: Waiting) => {
    runWaiting()
    waiting = w
    setTimeout(() => {
      if (waiting === w) runWaiting()
    }, options.clipboardEventWaitMs ?? 0)
  }
  // 今行っている、クリップボードのイベントの中のコマンドに渡す物（イベントの外なら null）
  let inEvent: { transfer: ClipTransfer; host: string } | null = null
  const fileReceivers = new Map<string, (files: readonly File[]) => void>() // ステージと貼り付けのコマンドごとの、貼ったファイルを受けるビュー
  const receiverKey = (stage: string, command: string) => `${stage}\n${command}`
  const clipboardUseOf = (id: string): ClipboardUse | undefined => {
    const def = storeCatalog().commands.get(id)
    return def && def.from !== "screen" ? def.clipboard : undefined
  }
  // ステージ stage で行うプラグイン owner のコマンド id に渡すクリップボード（イベントの外なら NO_CLIPBOARD）
  const clipboardFor = (stage: string, id: string, owner: string): Clipboard =>
    inEvent === null
      ? NO_CLIPBOARD
      : clipboardOn(inEvent.transfer, inEvent.host, owner, files => {
          const receive = fileReceivers.get(receiverKey(stage, id))
          if (!receive) return false
          receive(files)
          return true
        })
  // ブラウザのクリップボードのイベントで、待たせているコマンドを行う（インスタンスの clipboardEvent）
  const clipboardEvent = (use: ClipboardUse, transfer: ClipTransfer, host: string): boolean => {
    const w = waiting
    if (w === null || (use === "paste") !== (w.use === "paste")) return false
    waiting = null
    inEvent = { transfer, host }
    try {
      w.ran = runCommand(w.stage, w.id, ...w.args)
      return w.ran
    } finally {
      inEvent = null
    }
  }
  // メニューなどから呼んだ copy・cut のコマンドを、ブラウザに起こしてもらった copy のイベントの中で行う（ステージ stage の id。args は引数、enabled はそのコマンドを押せるか）。
  // イベントの外で、ブラウザに起こしてもらえるときだけ。押せなければ false、起きて行ったなら行えたかを、ほかは undefined を返す（呼ぶ側が、クリップボード無しで行う）
  const copyInEvent = (stage: string, id: CommandId, args: unknown[], enabled: () => boolean): boolean | undefined => {
    const use = clipboardUseOf(id)
    if ((use !== "copy" && use !== "cut") || inEvent !== null || !options.requestCopyEvent) return undefined
    if (!enabled()) return false
    const w: Waiting = { stage, id, args, use }
    wait(w)
    if (options.requestCopyEvent() && w.ran !== undefined) return w.ran
    waiting = null
    return undefined
  }
  // ステージ stage の貼り付けのコマンド command で貼ったファイルを、receive に渡す（返す関数で外す）
  const receivePastedFiles = (stage: string, command: string, receive: (files: readonly File[]) => void) => {
    const key = receiverKey(stage, command)
    fileReceivers.set(key, receive)
    return () => {
      if (fileReceivers.get(key) === receive) fileReceivers.delete(key)
    }
  }
  return { wait, runWaiting, clipboardUseOf, clipboardFor, clipboardEvent, copyInEvent, receivePastedFiles }
}
