// ファイルを落とす枠の受け方: ファイルだけを受け、落とした物をその場で渡す
import { expect, test } from "bun:test"
import { act, renderHook } from "@testing-library/react"
import type { DragEvent } from "react"
import { useDropZone } from "../../../web/src/plugins/base/settings/drop-zone"

const drag = (types: readonly string[]) => {
  const done = { prevented: false }
  const e = {
    dataTransfer: { types, dropEffect: "none" },
    preventDefault: () => {
      done.prevented = true
    },
    stopPropagation: () => {},
  } as unknown as DragEvent
  return { e, done }
}

test("ファイルのドラッグだけを受け、落とすと over が消えて、落とした物が渡る", () => {
  const taken: DataTransfer[] = []
  const hook = renderHook(() => useDropZone(d => taken.push(d)))
  const text = drag(["text/plain"])
  act(() => hook.result.current.on.onDragOver(text.e))
  expect([text.done.prevented, hook.result.current.over]).toEqual([false, false])

  const file = drag(["Files"])
  act(() => hook.result.current.on.onDragOver(file.e))
  expect([file.done.prevented, hook.result.current.over]).toEqual([true, true])
  act(() => hook.result.current.on.onDragLeave())
  expect(hook.result.current.over).toBe(false)

  act(() => hook.result.current.on.onDragOver(file.e))
  act(() => hook.result.current.on.onDrop(file.e))
  expect(hook.result.current.over).toBe(false)
  expect(taken).toEqual([file.e.dataTransfer])
})
