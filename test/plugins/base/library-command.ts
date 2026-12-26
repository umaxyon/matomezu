// 書庫のコマンドを、今のスクリーンにしたコントロールセンターで呼ぶ
import type { newStore } from "../../support"

export function libraryCommands({ state, actions }: ReturnType<typeof newStore>) {
  const center = state.getState().window.screens.find(s => s.stages === undefined)?.id as string
  actions.makeScreenCurrent(center)
  const run = (id: string, args?: unknown) =>
    (actions.command as (at: string, id: string, ...args: unknown[]) => boolean)(
      center,
      `@matomezu/base:${id}`,
      ...(args === undefined ? [] : [args]),
    )
  return { center, run }
}
