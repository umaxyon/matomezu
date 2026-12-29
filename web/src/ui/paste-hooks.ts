// プレゼンテーションのビューやレイヤーが、向け先のステージで貼った物を受けるフック
import { useEffect, useRef } from "react"
import type { CommandId } from "../core/catalog"
import { NO_STAGE } from "../core/stage"
import { useStageId } from "./scope"
import { useStoreActions } from "./store-context"

// プレゼンテーションのビューやレイヤーが、貼り付けのコマンド command（Ctrl+V など）で貼ったファイルを受ける（コマンドが、クリップボードの passFiles で、呼ばれたステージのビューに渡す）。
// 受けるのは、描いている向け先のステージで貼ったときだけ。receive は描くたびに替わってよい（最後に描いた物で受ける）
export function useFilePaste(command: CommandId, receive: (files: readonly File[]) => void): void {
  const stage = useStageId()
  const { receivePastedFiles } = useStoreActions()
  const latest = useRef(receive)
  latest.current = receive
  useEffect(() => {
    if (stage === NO_STAGE) return
    return receivePastedFiles(stage, command, files => latest.current(files))
  }, [receivePastedFiles, stage, command])
}

// 同じく、貼り付けのコマンド command が確かめて渡した写し（クリップボードの passClip）を受ける（ポインタの所に貼るなど。中身は、渡したコマンドが確かめた形）
export function useClipPaste(command: CommandId, receive: (data: unknown) => void): void {
  const stage = useStageId()
  const { receivePastedClip } = useStoreActions()
  const latest = useRef(receive)
  latest.current = receive
  useEffect(() => {
    if (stage === NO_STAGE) return
    return receivePastedClip(stage, command, data => latest.current(data))
  }, [receivePastedClip, stage, command])
}
