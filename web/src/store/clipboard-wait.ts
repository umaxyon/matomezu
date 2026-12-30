// クリップボードを使うコマンドが、続くブラウザのクリップボードのイベントを待つ所: 待たせたコマンドを、イベントの中で行うか、来なければイベントの外で行う（OS のクリップボードは読み書きせず、 matomezuクリップ置き場だけを使う）。
// イベントの中で行っているコマンドに渡すクリップボードと、貼ったファイル・写しを受けるビューも持つ。
// インスタンスごとに 1 つ作る（createMatomezuInstance）。組み直しで差し替わる機能台帳は、呼ぶたびに getter から読む

import type { CommandId } from "../core/catalog"
import {
  type Clipboard,
  type ClipboardUse,
  type ClipTransfer,
  clipboardOn,
  clipVersionsOf,
  NO_CLIPBOARD,
  OUTSIDE_EVENT,
  type WindowClip,
} from "../core/clipboard"
import type { CoreCatalog } from "../core/core-catalog"
import type { StoreOptions } from "./options"
import type { StoreCatalog } from "./plugin"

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
  coreCatalog: () => CoreCatalog // 写しに包む定義の版を読む
  runCommand: (stage: string, id: CommandId, ...args: unknown[]) => boolean // コマンドを行う（イベントの中でも呼ぶ）
  runHeld: () => void // 時間のかかる計算として待たせている物（heavy-wait.ts）を、先に行う
  setWindowClip: (clip: WindowClip) => void // matomezuクリップ置き場に置く
  options: Pick<StoreOptions, "requestCopyEvent" | "clipboardEventWaitMs">
}) {
  const { storeCatalog, coreCatalog, runCommand, runHeld, setWindowClip, options } = deps
  // クリップボードを使うコマンドの、続くブラウザのクリップボードのイベントを待っている物（キーを押した時か、メニューから copy を起こしてもらう時に置く）。
  // イベントを待つのは、ホストクライアントが言う長さ（clipboardEventWaitMs。無ければ次のタイマーまで）。来なければ、そこでイベントの外で行う（matomezuクリップ置き場を使う）。
  // 行う時に待ちを空にするので、イベントが遅れて来ても 2 度は行わない。
  // 待つ間にほかのコマンドやアクションを行うときは、先に待っている物をイベントの外で行う（押した順に行うため。Ctrl+C のすぐ後の Ctrl+V が、写す前に貼らないように）
  let waiting: Waiting | null = null
  const runWaiting = () => {
    runHeld()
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
  const clipReceivers = new Map<string, (data: unknown) => void>() // ステージと貼り付けのコマンドごとの、確かめた写しを受けるビュー
  const receiverKey = (stage: string, command: string) => `${stage}\n${command}`
  const clipboardUseOf = (id: string): ClipboardUse | undefined => {
    const def = storeCatalog().commands.get(id)
    return def?.clipboard
  }
  // 受け口の表 receivers の、ステージ stage のコマンド id の受け口に value を渡す（無ければ false）
  const passTo = <T>(receivers: Map<string, (value: T) => void>, stage: string, id: string, value: T): boolean => {
    const receive = receivers.get(receiverKey(stage, id))
    if (!receive) return false
    receive(value)
    return true
  }
  // ステージ stage で行うプラグイン owner のコマンド id に渡すクリップボード（clipboard を名乗らないコマンドは NO_CLIPBOARD。名乗るコマンドは、イベントの外でも matomezuクリップ置き場を読み書きする）
  const clipboardFor = (stage: string, id: string, owner: string): Clipboard => {
    const use = clipboardUseOf(id)
    if (use === undefined) return NO_CLIPBOARD
    return clipboardOn(inEvent ?? OUTSIDE_EVENT, owner, use, {
      toWindow: setWindowClip,
      defVersions: clipVersionsOf(coreCatalog()),
      passFiles: files => passTo(fileReceivers, stage, id, files),
      passClip: data => passTo(clipReceivers, stage, id, data),
    })
  }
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
  // イベントの外で、ブラウザに起こしてもらえるときだけ。押せなければ false、起きて行ったなら行えたかを、ほかは undefined を返す（呼ぶ側が、イベントの外で行う）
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
  // 受け口の表 receivers に、ステージ stage の貼り付けのコマンド command の受け口 receive を置く（返す関数で外す）
  const receiveIn =
    <T>(receivers: Map<string, (value: T) => void>) =>
    (stage: string, command: string, receive: (value: T) => void) => {
      const key = receiverKey(stage, command)
      receivers.set(key, receive)
      return () => {
        if (receivers.get(key) === receive) receivers.delete(key)
      }
    }
  // ステージ stage の貼り付けのコマンド command で貼ったファイル・確かめた写しを、receive に渡す（返す関数で外す）
  const receivePastedFiles = receiveIn(fileReceivers)
  const receivePastedClip = receiveIn(clipReceivers)
  return {
    wait,
    runWaiting,
    clipboardUseOf,
    clipboardFor,
    clipboardEvent,
    copyInEvent,
    receivePastedFiles,
    receivePastedClip,
  }
}
