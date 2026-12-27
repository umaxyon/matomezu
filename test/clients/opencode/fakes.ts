// 立てた watch の代わり（stdin があれば、送った行を受ける）
export const fakeWatch = (stdin?: NodeJS.WritableStream): WatchChild => ({ stdin, kill() {} })

// 出力のない子プロセス。引数と標準入力を呼ばれた順に記録する
import type { Processes, SessionApi, WatchChild } from "../../../clients/opencode/matomezu"

export function recordingProcesses(
  run: (args: string[], input?: string) => void,
  spawn?: (args: string[]) => void,
): Processes {
  return {
    run: async (_m, args, input) => {
      run(args, input)
      return { out: "" }
    },
    spawn: (_m, args) => {
      spawn?.(args)
      return fakeWatch()
    },
  }
}

// モデルを呼んだ量だけを答える会話
export const fakeSession = (input: number): SessionApi => ({
  hook: async () => {},
  get: async () => ({ tokens: { input } }),
  update: async () => {},
  instructions: { entry: { put: async () => {}, remove: async () => {} } },
})
