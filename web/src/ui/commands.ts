// 描いている場所（ui/scope.tsx）から呼ぶコマンド。出すか・押せるかが変わったときだけ描き直す。インスタンスに無いコマンドなら error。
// 呼ぶ場所は向け先で決まる: ステージから呼ぶコマンドは向け先のステージ、スクリーンから呼ぶコマンドはそのスクリーン（向け先がステージなら、それを並べているスクリーン）。
// 向け先が無い所（ステージの外で見るだけに描くページの中）では、どのコマンドも出ず、呼んでも行わない

import type { MessageKey } from "../core/i18n/i18n"
import {
  type CommandArgs,
  type CommandId,
  commandDef,
  commandLook,
  LOOK_ACTIVE,
  LOOK_ENABLED,
  LOOK_SHOWN,
} from "../store/commands"
import { useAt } from "./scope"
import { useInstance, useStateWithHidden, useStoreActions } from "./store-context"

export interface CommandHandle<Id extends CommandId> {
  title: MessageKey
  shown: boolean
  enabled: boolean
  active: boolean // 押されている状態か
  run(...args: CommandArgs<Id>): void
}

// given は、押す前から分かっている引数（右クリックしたページのように、押せるかが引数で決まるコマンドのとき。書かなければ、分からない）
export function useCommand<Id extends CommandId>(id: Id, ...given: [arg?: CommandArgs<Id>[0]]): CommandHandle<Id> {
  const defs = useInstance()
  const at = useAt()
  const def = commandDef(defs, id)
  // 出すか・押せるか・押されているかを 1 度に問い、その印が変わったときだけ描き直す
  const look = useStateWithHidden(s => (at === null ? 0 : commandLook(defs, s, at, id, ...given)))
  const shown = (look & LOOK_SHOWN) !== 0
  const enabled = (look & LOOK_ENABLED) !== 0
  const active = (look & LOOK_ACTIVE) !== 0
  const { command } = useStoreActions()
  return {
    title: def.title,
    shown,
    enabled,
    active,
    run: (...args) => {
      if (at !== null) command(at, id, ...args)
    },
  }
}

// コマンド ids のそれぞれを、描いている場所で出すか（undefined は出す）。並びの数も中身も変わったときだけ描き直す
export function useCommandsShown(ids: readonly (CommandId | undefined)[]): boolean[] {
  const defs = useInstance()
  const at = useAt()
  const marks = useStateWithHidden(s =>
    ids
      .map(id => (id === undefined || (at !== null && (commandLook(defs, s, at, id) & LOOK_SHOWN) !== 0) ? "1" : "0"))
      .join(""),
  )
  return [...marks].map(m => m === "1")
}

// どのコマンドを呼ぶかが描くときに決まる所（接点ハンドルなど）の口: コマンド ids のうち描いている場所で押せる物 enabled と、そこで呼ぶ run。押せる物が変わったときだけ描き直す
export function useCommandsHere<Id extends CommandId>(
  ids: readonly Id[],
): { enabled: ReadonlySet<Id>; run(id: Id, ...args: CommandArgs<Id>): void } {
  const defs = useInstance()
  const at = useAt()
  const marks = useStateWithHidden(s =>
    ids.map(id => (at !== null && (commandLook(defs, s, at, id) & LOOK_ENABLED) !== 0 ? "1" : "0")).join(""),
  )
  const { command } = useStoreActions()
  return {
    enabled: new Set(ids.filter((_, i) => marks[i] === "1")),
    run: (id, ...args) => {
      if (at !== null) command(at, id, ...args)
    },
  }
}
