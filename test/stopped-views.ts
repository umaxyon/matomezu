// 描くときに投げて止めた所（ui/plugin-view-boundary.tsx のログ）を集める。止めた所はテストを落とさないので、
// setup.ts が各テストのあとに集めた物を見て、残っていればそのテストを落とす。わざと止めるテストは takeStoppedViews で取り出す
import { STOPPED_VIEW_LOG } from "../web/src/ui/plugin-view-boundary"

let stopped: string[] = []

export function watchStoppedViews() {
  const original = console.error
  console.error = (...args: unknown[]) => {
    if (typeof args[0] === "string" && args[0].startsWith(STOPPED_VIEW_LOG)) {
      stopped.push(`${args[0]}: ${args[1] instanceof Error ? args[1].message : String(args[1])}`)
      return
    }
    original(...args)
  }
}

// 集めた行を取り出して空にする
export function takeStoppedViews(): string[] {
  const taken = stopped
  stopped = []
  return taken
}
