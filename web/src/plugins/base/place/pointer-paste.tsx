// ポインタの所に貼る口の部品: 窓の中で最後にポインタが在った所の見張りと、コマンドが渡した写しをポインタの所と一緒に受ける口

import { useEffect, useRef } from "react"
import type { CommandId } from "../../../core/catalog"
import type { Point } from "../../../core/geom"
import { NO_PAPER } from "../../../core/stage"
import { useClipPaste } from "../../../ui/view-hooks"

// 窓の中で最後にポインタが在った所（client の座標。窓の中を動いていなければ null）を読む関数。ポインタの所に貼る口（useFilePasteAt・useClipPasteAt）が使う
export function useLastPointer(): () => { clientX: number; clientY: number } | null {
  const last = useRef<{ clientX: number; clientY: number } | null>(null)
  useEffect(() => {
    const move = (e: PointerEvent) => {
      last.current = { clientX: e.clientX, clientY: e.clientY }
    }
    document.addEventListener("pointermove", move, { capture: true })
    return () => document.removeEventListener("pointermove", move, { capture: true })
  }, [])
  return () => last.current
}

// 貼り付けのコマンド command（Ctrl+V）が確かめて渡した写し（クリップボードの passClip）の口。place に、写しと、最後にポインタが在った所から atOf で読んだ所を渡す
// （紙の上でなければ NO_PAPER。ポインタが窓の中を動いていなくても NO_PAPER）
export function useClipPasteAt(
  command: CommandId,
  atOf: (pointer: { clientX: number; clientY: number }) => Point | typeof NO_PAPER,
  place: (data: unknown, at: Point | typeof NO_PAPER) => void,
): void {
  const pointer = useLastPointer()
  useClipPaste(command, data => {
    const p = pointer()
    place(data, p ? atOf(p) : NO_PAPER)
  })
}
