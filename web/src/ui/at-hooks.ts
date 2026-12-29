// 場所を名指すフック: ステージ・スクリーンの id を引数に取る。土台と、base の骨組み（ステージを並べる所・サイドパネルの入れ物・ダイアログやメニューの置き場など、
// 自分の置かれた所でないステージを扱う物）だけが使う。プラグイン API には出さない（プラグインのビューは、描いている場所から引く ui/view-hooks.ts・ui/plugin-state-hooks.ts などのフックを使う）
import { useCallback, useMemo } from "react"
import { useShallow } from "zustand/react/shallow"
import type { Actor } from "../core/actor"
import type { CoreCatalog } from "../core/core-catalog"
import {
  type PluginStateDef,
  type StateChange,
  type StateOf,
  type StateRead,
  stateRead,
  storedOf,
} from "../core/def/plugin-state"
import { holdsContents } from "../core/folders-books"
import { editingOf, NO_STAGE, openedEntry } from "../core/stage"
import { stageIn, stageToolOf } from "../core/window"
import { type StageView, stageView } from "../core/workspace"
import type { PluginKit } from "../store/kit"
import { ownedPluginState, type PluginPlace, placeAt, pluginValueOf } from "../store/plugin-state"
import type { MatomezuState } from "../store/state"
import { useActor, useCatalog, useInstance, useMatomezuState, useReadState, useStateWithHidden } from "./store-context"

// プラグイン状態の持ち主（プラグインの kit。kit の id が頭の宣言だけを読み書きする。id だけの物は受けない）
export type Owner = Pick<PluginKit<string, Record<never, never>>, "id" | "definePluginState">

// 状態 s のステージ stage の StageView（無ければ NO_STAGE）。同じ状態の同じステージは 1 回だけ作る（たくさんのビューが同じ状態から選んで読むため）
const viewsOf = new WeakMap<MatomezuState, Map<string, StageView | typeof NO_STAGE>>()
export function stageViewIn(
  catalog: CoreCatalog,
  s: MatomezuState,
  stage: string,
  actor: Actor,
): StageView | typeof NO_STAGE {
  if (stage === NO_STAGE) return NO_STAGE
  const views = viewsOf.get(s) ?? new Map<string, StageView | typeof NO_STAGE>()
  viewsOf.set(s, views)
  const known = views.get(stage)
  if (known !== undefined) return known
  const st = stageIn(s.window, stage)
  const view = st
    ? stageView(catalog, { ...st, editing: editingOf(st) }, stageToolOf(catalog, s.window, st.id, s, actor))
    : NO_STAGE
  views.set(stage, view)
  return view
}

// ステージ stage（読むだけ。NO_STAGE か、無いステージなら NO_STAGE）。紙をずらしただけでは描き直さない
export function useStageAt(stage: string): StageView | typeof NO_STAGE {
  const catalog = useCatalog().core
  const actor = useActor()
  const found = useMatomezuState(
    useShallow(s => {
      const st = stage === NO_STAGE ? undefined : stageIn(s.window, stage)
      return st
        ? {
            id: st.id,
            opened: st.opened,
            zoom: st.zoom,
            selection: st.selection,
            editing: editingOf(st),
            placing: st.placing,
            edits: st.edits,
            mode: st.mode,
          }
        : null
    }),
  )
  const tool = useStateWithHidden(s => (found ? stageToolOf(catalog, s.window, found.id, s, actor) : null))
  return useMemo(() => (found ? stageView(catalog, found, tool) : NO_STAGE), [catalog, found, tool])
}

// プラグイン状態 def の、場所 at（null なら場所が無い。値が無いのと同じに読む）の今の値（StateRead）。置き直すたびに描き直す
export function usePluginStateAt<D extends PluginStateDef<unknown>>(
  kit: Owner,
  def: D,
  at: PluginPlace | null,
): StateRead<D> {
  const own = ownedPluginState(kit.id, def)
  return useMatomezuState(s => stateRead(def, at === null ? undefined : pluginValueOf(s.pluginValues, at, own)))
}

// プラグイン状態 def を、描き直さずに読む関数（引数は場所）
export function useReadPluginStateAt<D extends PluginStateDef<unknown>>(
  kit: Owner,
  def: D,
): (at: PluginPlace) => StateRead<D> {
  const read = useReadState()
  const own = ownedPluginState(kit.id, def)
  return useCallback((at: PluginPlace) => stateRead(def, pluginValueOf(read().pluginValues, at, own)), [read, own, def])
}

// プラグイン状態 def の、場所 at の値を変える関数（窓の範囲の宣言は at を見ない）
export function useSetPluginStateAt<D extends PluginStateDef<unknown>>(
  kit: Owner,
  def: D,
): (at: PluginPlace, value: StateOf<D>) => void {
  const { setPluginState } = useInstance()
  const own = ownedPluginState(kit.id, def)
  return useCallback(
    (at: PluginPlace, value: StateOf<D>) => setPluginState(own.id, placeAt(own.scope, at) ?? at, value),
    [setPluginState, own],
  )
}

// プラグイン状態 def の、場所 at の値を消す関数（既定を持つ宣言は既定を、持たない宣言は NO_STATE を読むようになる。窓の範囲の宣言は at を見ない）
export function useResetPluginStateAt(kit: Owner, def: PluginStateDef<unknown>): (at: PluginPlace) => void {
  const { setPluginState } = useInstance()
  const own = ownedPluginState(kit.id, def)
  return useCallback(
    (at: PluginPlace) => setPluginState(own.id, placeAt(own.scope, at) ?? at, undefined),
    [setPluginState, own],
  )
}

// プラグイン状態 def の、場所 at の値を、今の値から change が返す値にする関数
export function useUpdatePluginStateAt<D extends PluginStateDef<unknown>>(
  kit: Owner,
  def: D,
): (at: PluginPlace, change: (now: StateRead<D>) => StateChange<D>) => void {
  const { setPluginState } = useInstance()
  const read = useReadState()
  const own = ownedPluginState(kit.id, def)
  return useCallback(
    (at: PluginPlace, change: (now: StateRead<D>) => StateChange<D>) => {
      const place = placeAt(own.scope, at) ?? at // 範囲に合わない場所は、そのまま渡して E124 で断る
      setPluginState(own.id, place, storedOf(change(stateRead(def, pluginValueOf(read().pluginValues, place, own)))))
    },
    [setPluginState, read, own, def],
  )
}

// ステージ stage が開いている物の中身を、窓が全部持っているか（何も開いていない・無いステージなら持っているとする）。持つまで、ステージは中身を描かない
export function useHoldsContents(stage: string): boolean {
  return useMatomezuState(s => {
    const entry = openedEntry(stageIn(s.window, stage)?.opened)
    return !entry || holdsContents(s, entry.id)
  })
}
