// その場の編集の入力Form（RichInput。multiline なら複数行、既定は 1 行）に渡す物: 書いている字はプラグインのステージごとのプラグイン状態 state に置く（確定・取り消しのコマンドが読む）。
// 確定（Enter）と取り消し（Escape）は、入力Formが名乗るキーの範囲 keyScope のキーバインドで受ける（プラグインがその範囲に置く）。焦点が外れたら確定のコマンド commit を行う。
// active はその場の編集をしている間、target は書いている物の id。変換中の字（確定する前）は、入力Formの幅を決めるのと、変換の終わりより先に確定する（settle）のに使うので、ここで持つ。
// accepts は書き換えた本文を受け付けるか（省けばどれも受け付ける。RichInput にも渡る。settle は、受け付けない変換中の字を入れずに確定する）。
// 書いている途中で確定のコマンドを押せなくなった（認可ステップが止めた）ら、字を捨ててその場の編集を終え、トーストで 1 回知らせる（useEndWhenBlocked）。
// その場の編集が確定・取り消しのほかで終わった（選びや道具が替わったなど）ら、残った字を捨てる（土台はプラグイン状態を読まないので、ここで捨てる）

import { type PointerEvent, useEffect, useRef, useState } from "react"
import type { CommandId } from "../../../core/catalog"
import { NO_STATE } from "../../../core/def/plugin-state"
import { NO_STAGE } from "../../../core/stage"
import { useCommand } from "../../../ui/commands"
import { usePluginState, useResetPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useActions, useStagePick } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { type InPlaceDraftState, NO_DRAFT } from "../utils/in-place"
import { NOT_COMPOSING } from "./RichInput"

export { NOT_COMPOSING } from "./RichInput"

// その場の編集の入力Formで、書いている字と変換中の字
interface InPlaceWritten {
  text: string | typeof NO_DRAFT
  composing: string | typeof NOT_COMPOSING
}

// 書いている物が無いときの値（useInPlaceInput の target。物の id はどんな文字列にもなり得るので、文字列でない値）
export const NO_WRITING: unique symbol = Symbol("no writing")

export function useInPlaceInput(
  owner: Parameters<typeof usePluginState>[0],
  state: InPlaceDraftState,
  {
    target,
    active,
    keyScope,
    commit,
    multiline = false,
    accepts = () => true,
  }: {
    target: string | typeof NO_WRITING
    active: boolean
    keyScope: string
    commit: CommandId
    multiline?: boolean
    accepts?: (text: string) => boolean
  },
) {
  const draft = usePluginState(owner, state)
  const setDraft = useSetPluginState(owner, state)
  const resetDraft = useResetPluginState(owner, state)
  const [composing, setComposing] = useState<string | typeof NOT_COMPOSING>(NOT_COMPOSING)
  const finish = useEndWhenBlocked(active, commit, resetDraft)
  // 下書きはステージに 1 つで、同じ紙のほかの物の入力Formと分け合う。書いていない物が捨てるのは、自分が書くのをやめたときと、
  // ステージで何もその場で編集していないときだけ（ほかの物を書いている間の下書きは、その物の字）
  const idle = useStagePick(at => at === NO_STAGE || at.editing === "none")
  const wrote = useRef(active)
  useEffect(() => {
    const ended = wrote.current && !active
    wrote.current = active
    if (!active && draft !== NO_STATE && (ended || idle)) resetDraft()
  }, [active, draft, idle, resetDraft])
  // 変換中に入力Formが外れると変換の終わりは届かないので、書く物が替わったら変換中の字を捨てる（次に書く物へ入れない）
  // biome-ignore lint/correctness/useExhaustiveDependencies: 書く物が替わったときに捨てる
  useEffect(() => setComposing(NOT_COMPOSING), [active, target])
  const text = active && target !== NO_WRITING && draft !== NO_STATE && draft.target === target ? draft.text : NO_DRAFT
  const written: InPlaceWritten = {
    text, // 書いている字（書いていない・まだ変えていなければ NO_DRAFT）
    composing: active ? composing : NOT_COMPOSING, // 変換中の字（変換していなければ NOT_COMPOSING）
  }
  return {
    ...written,
    // RichInput に渡す物（value・label・見た目は呼び手が渡す）
    input: {
      autoFocus: true,
      multiline,
      accepts,
      data: { "data-key-scope": keyScope },
      onChange: (next: string) => {
        if (target !== NO_WRITING) setDraft({ target, text: next })
      },
      onCompose: setComposing,
      onPointerDown: (e: PointerEvent) => e.stopPropagation(),
      onBlur: () => {
        setComposing(NOT_COMPOSING)
        if (active) finish.run()
      },
    },
    // 書いている途中なら確定する（ほかの物を押したとき、入力Formが外れるより先に選びが替わるので、押したときに確定する）。
    // 押したときは変換がまだ終わっていないことがあるので、変換中の字も入れて確定する
    settle: () => {
      if (!active) return
      if (composing !== NOT_COMPOSING && target !== NO_WRITING && accepts(composing))
        setDraft({ target, text: composing })
      setComposing(NOT_COMPOSING)
      finish.run()
    },
  }
}

// その場の編集の間（active）に、確定のコマンド commit を押せなくなった（認可ステップが止めた）ら、discard で書いている字を捨て、その場の編集を終えて、トーストで 1 回知らせる。
// 押せるようになったら、また知らせる。commit のコマンドを返す
export function useEndWhenBlocked(active: boolean, commit: CommandId, discard: () => void) {
  const finish = useCommand(commit)
  const { setEditing, showToast } = useActions()
  const blocked = active && finish.shown && !finish.enabled
  const told = useRef(false) // 押せなくなったことを知らせたか（押せるようになったら戻す）
  const discardNow = useRef(discard)
  discardNow.current = discard
  useEffect(() => {
    if (!blocked) {
      told.current = false
      return
    }
    if (told.current) return
    told.current = true
    discardNow.current()
    setEditing("none")
    showToast({ kind: "warn", message: kit.message("Can no longer write, so the text was discarded") })
  }, [blocked, setEditing, showToast])
  return finish
}
