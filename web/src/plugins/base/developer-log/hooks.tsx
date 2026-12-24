// 実行ログのフック: 画面を出している間だけ常駐から読み、変わったと知らされるたびに続きを読む（プラグイン API には出さない）
import { useCallback, useEffect, useState } from "react"
import type { DeveloperLog } from "../../../store/host-state"
import { useInstance } from "../../../ui/store-context"

const EMPTY: DeveloperLog = { on: false, epoch: 0, calls: [], warnings: [] }
// 続けて読む間隔。AI が続けて呼ぶ間、知らせの数だけ読みに行かない
const READ_EVERY_MS = 300

export function useDeveloperLog(): { log: DeveloperLog; failed: boolean; clear: () => void } {
  const instance = useInstance()
  const [log, setLog] = useState(EMPTY)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let held = EMPTY
    let state: "idle" | "busy" | "again" = "idle"
    let closed = false
    const read = async () => {
      if (state !== "idle") {
        state = "again"
        return
      }
      state = "busy"
      try {
        const next = await instance.developerLog(held.epoch, held.calls.at(-1)?.seq ?? 0)
        // 続きだけが来るので、消されていなければ前の物の後ろに足す（数は常駐と同じ DEVELOPER_LOG_MAX まで）
        held = {
          ...next,
          calls: next.epoch === held.epoch ? [...held.calls, ...next.calls].slice(-DEVELOPER_LOG_MAX) : next.calls,
        }
        if (closed) return
        setLog(held)
        setFailed(false)
      } catch {
        if (!closed) setFailed(true)
      }
      await new Promise(done => setTimeout(done, READ_EVERY_MS))
      const again = (state as string) === "again"
      state = "idle"
      if (again && !closed) read()
    }
    read()
    const stop = instance.watchDeveloperLog(read)
    return () => {
      closed = true
      stop()
    }
  }, [instance])
  const clear = useCallback(() => {
    instance.clearDeveloperLog().catch(() => setFailed(true))
  }, [instance])
  return { log, failed, clear }
}

// 持つ呼び出しの数（常駐の developerLogMax と同じ）
const DEVELOPER_LOG_MAX = 1000
