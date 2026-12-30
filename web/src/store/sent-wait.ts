// 画面で先に行わずに常駐へ送ったアクションの答えを待つ所: 答えの来ない数を数え、その間に呼ばれた whileSent: "waits" のコマンドを並べ、答えが全部来たら行う。
// インスタンスごとに 1 つ作る（createMatomezuInstance）

import type { CommandId } from "../core/catalog"

export interface SentWait {
  count(answer: Promise<unknown>): void // 送ったアクションの答え answer を待つ物に数える
  waiting(): boolean // まだ答えの来ないアクションがあるか
  hold(command: HeldCommand): void // 答えが全部来たら行うコマンドを並べる（もう並べていれば捨てる）
  dropHeld(): void
}

interface HeldCommand {
  stage: string
  id: CommandId
  args: unknown[]
}

export function createSentWait(deps: {
  runCommand: (stage: string, id: CommandId, ...args: unknown[]) => boolean
  changed: () => void // 答えを待つアクションの有り無しが変わった
}): SentWait {
  // 常駐へ送って、まだ答えの来ないアクションの数と、その間に呼ばれた whileSent: "waits" のコマンド（1 つだけ。答えが来るまでに続けて呼ばれた物は捨てる。
  // 連打した元に戻すが、答えが来たとたんにまとめて戻さないように）
  let sentAwaiting = 0
  let held: HeldCommand | null = null
  // 並べたコマンドを捨てる（答えを待つ間にほかのコマンドを行ったか、利用者の操作が履歴に入ったとき。並べた元に戻すが、押した時に戻すはずだった物と違う物を戻さないように）
  const dropHeld = () => {
    held = null
  }
  // 答えを待つ物が無くなったら、並べたコマンドを行う
  const runHeld = () => {
    if (sentAwaiting > 0 || held === null) return
    const next = held
    held = null
    deps.runCommand(next.stage, next.id, ...next.args)
  }
  return {
    count: answer => {
      sentAwaiting++
      if (sentAwaiting === 1) deps.changed()
      const answered = () => {
        sentAwaiting--
        // 答えを待っていた所（プラグインの whenRestored・whenPerformed など。この後ろに付いている）が済んでから、並べたコマンドを行う
        if (sentAwaiting > 0) return
        deps.changed()
        queueMicrotask(runHeld)
      }
      void answer.then(answered, answered)
    },
    waiting: () => sentAwaiting > 0,
    hold: command => {
      held ??= command
    },
    dropHeld,
  }
}
