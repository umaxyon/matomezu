// インスタンス（store・プラグインの見た目・UI マッピング）を画面の木に配る入れ物と、読む口・操作・表を取り出すフック

import { createContext, type ReactNode, useCallback, useContext, useLayoutEffect, useMemo } from "react"
import { useStore } from "zustand"
import type { Actor } from "../core/actor"
import type { NO_CONTROL_CENTER } from "../core/def/action"
import { fail } from "../core/errors"
import { uiMappingChangesOf } from "../core/settings"
import type { MappingChanges } from "../core/ui-mapping-changes"
import type { Warning } from "../core/warnings"
import type { Actions } from "../store/actions"
import type { MatomezuInstance } from "../store/instance"
import type { Catalog } from "../store/plugin"
import type { MatomezuState } from "../store/state"
import { stateWithoutHiddenOf } from "../store/without-hidden"
import { type AddedPlace, addedPlaces, alwaysShownIds, withMappingChanges, withOpeners } from "./arrangement"
import {
  type LayoutDef,
  onlyOpened,
  type PickerMenuCommandId,
  STOPPED_SLOT,
  shownLayout,
  skipAbsent,
  withPageMenus,
} from "./layout"
import { type AnyPluginUi, assembleUiOf, type UiCatalog } from "./plugin"
import { type StoppedViews, StoppedViewsContext } from "./plugin-view-boundary"

// ホストが知らせる有効のプラグイン 1 つと、ほかのホストについてホストに頼む事（プラグインのフックが受け渡す形）
export type { EnabledPlugin, HostRequest } from "../store/host-state"

interface MatomezuContext {
  store: MatomezuInstance
  ui: UiCatalog
  layout: LayoutDef // 組み込まれていないプラグインの物を除き、利用者の UI マッピングの差分を重ねた UI マッピング
  arrangement: Arrangement // パーツポジションの画面が読む物
  warnings: readonly Warning[] // 画面の warning（UI マッピングを作るときに見つかった物と、UI マッピングで除いた物）
}
const Context = createContext<MatomezuContext | null>(null)

// 見た目を結んだプラグインだけで作ったインスタンスを、UI マッピングと一緒に置く（結んでいないプラグインがあれば型の誤り）。
// UI マッピングは渡すたびに確かめ（知らないウィジェット・置けないスロット・インスタンスに無いコマンド）、変えればその場で組み直す。
// 持ち主のプラグインが組み込まれていない物は、確かめる前に除いて warning にする。
// warnings は、UI マッピングを作るときに見つかった warning（置かなかったウィジェットなど）で、除いた物の warning と一緒に画面の warning にする
export function MatomezuProvider({
  instance,
  layout: given,
  warnings = NO_WARNINGS,
  children,
}: {
  instance: MatomezuInstance<readonly AnyPluginUi[]>
  layout: LayoutDef
  warnings?: readonly Warning[]
  children: ReactNode
}) {
  const ui = useMemo(() => assembleUiOf(instance), [instance])
  // ページのメニューに共通の行を並べてから、利用者の差分を重ねる（共通の行もメニューごとに隠せる）
  const layout = useMemo(() => withPageMenus(given, ui.pageMenus), [given, ui])
  // 利用者の UI マッピングの差分（パーツポジション）を重ねる。設定が変わればその場で重ね直す
  const settings = useStore(instance.state, s => s.settings)
  const guarded = useMemo(
    () => withOpeners(layout, ui.widgets, alwaysShownIds(instance.plugins, ui)),
    [layout, instance, ui],
  )
  const places = useMemo(() => addedPlaces(instance.added, ui), [instance, ui])
  const changes = useMemo(() => uiMappingChangesOf(instance.catalog.core, settings), [instance, settings])
  const value = useMemo(() => {
    // 食い違いは、利用者の差分を重ねる前の UI マッピングで確かめる（差分のせいでは投げない）。差分で隠した物だけが開いていたスロットとメニューは、
    // 届かなくなった物として落とす（隠した画面の右クリックのメニュー・隠した参加者の一覧が開く行など）
    shownLayout(layout, instance.plugins, ui)
    const arranged = onlyOpened(
      withMappingChanges(layout, changes, ui.arrangeable, guarded, places),
      instance.plugins,
      ui,
    )
    const shown = shownLayout(arranged, instance.plugins, ui)
    const placed = skipAbsent(layout, new Set(instance.plugins.map(p => p.id))).layout
    return {
      store: instance,
      ui,
      layout: shown.layout,
      arrangement: { placed, changes, guarded, places },
      warnings: [...warnings, ...shown.warnings],
    }
  }, [instance, ui, layout, changes, guarded, places, warnings])
  // 右プレスボタンの並び（パーツポジションを重ねたあと）を store に渡す（右プレスメニューを開けるかは store が決める: store/picker.ts）
  const pickerMenu = value.layout.pickerMenu ?? NO_PICKER_MENU
  useLayoutEffect(() => instance.setPickerMenu(pickerMenu), [instance, pickerMenu])
  return (
    <Context.Provider value={value}>
      <StoppedViewsProvider instance={instance} ui={ui} layout={value.layout}>
        {children}
      </StoppedViewsProvider>
    </Context.Provider>
  )
}

// 止めた所の記録を残す所と、止めた所の印（スロット stopped に置いたウィジェット）を、プラグインの描く物を包む所（ui/plugin-view-boundary.tsx）に置く
function StoppedViewsProvider({
  instance,
  ui,
  layout,
  children,
}: {
  instance: MatomezuInstance
  ui: UiCatalog
  layout: LayoutDef
  children: ReactNode
}) {
  const value = useMemo(
    (): StoppedViews => ({
      log: instance.log,
      stop: plugins => instance.addStoppedPlugins(plugins),
      marks: (layout.slots[STOPPED_SLOT] ?? []).map(
        id => (ui.widgets.get(id)?.view ?? fail("E109", { kind: "widget", id })) as StoppedViews["marks"][number],
      ),
    }),
    [instance, ui, layout],
  )
  return <StoppedViewsContext.Provider value={value}>{children}</StoppedViewsContext.Provider>
}

function useMatomezuContext(): MatomezuContext {
  return useContext(Context) ?? fail("E201")
}

// 選んだ値が変わったときだけ描き直す。selector は新しいオブジェクトを作らず、状態の中の値をそのまま返す。
// selector が受ける状態の、フォルダの表とブックの並びは、隠しページを除いた物（store/without-hidden.ts。プラグインに渡す並び）
export function useMatomezuState<T>(selector: (s: MatomezuState) => T): T {
  return useStore(useMatomezuContext().store.state, s => selector(stateWithoutHiddenOf(s)))
}

// useMatomezuState の、素の状態（隠しページ入りの並び）を選ぶ物。土台の、行えるかを問う所とコマンドの文脈を組む所だけが使う（プラグインは使わない）
export function useStateWithHidden<T>(selector: (s: MatomezuState) => T): T {
  return useStore(useMatomezuContext().store.state, selector)
}

// インスタンスのコントロールセンターの定義の id（一覧と設定のアクションを使えるかを決める。無ければ NO_CONTROL_CENTER）
export function useControlCenter(): string | typeof NO_CONTROL_CENTER {
  return useMatomezuContext().store.controlCenter
}

// この窓でアクションを行うアクター（利用者か、ビジターの窓ならビジター。行えるかの問いに渡す）
export function useActor(): Actor {
  return useMatomezuContext().store.actor
}

// 今の状態を読む関数（描き直さない。イベントや effect の中で、その時点の値を読むのに使う）。
// 読む状態の、フォルダの表とブックの並びは、useMatomezuState と同じく隠しページを除いた物
export function useReadState(): () => MatomezuState {
  const { getState } = useMatomezuContext().store.state
  return useCallback(() => stateWithoutHiddenOf(getState()), [getState])
}

// 画面の操作（store が持つ素の形。場所に向ける操作は、場所を第 1 引数に取る）。土台と base の骨組みだけが使う。
// プラグインのビューは、描いている場所に向けた形（ui/view-hooks.ts の useActions）を使う
export function useStoreActions(): Actions {
  return useMatomezuContext().store.actions
}

// インスタンス（機能台帳と台帳アセンブルで決まる値は、作った後は変わらない）
export function useInstance(): MatomezuInstance {
  return useMatomezuContext().store
}

const NO_WARNINGS: readonly Warning[] = []
const NO_PICKER_MENU: readonly PickerMenuCommandId[] = []

// 画面の warning（UI マッピングを作るときに見つかった物と、持ち主のプラグインが組み込まれていないので UI マッピングで除いた物）
export function useLayoutWarnings(): readonly Warning[] {
  return useMatomezuContext().warnings
}

// インスタンスが持つ機能台帳（core 台帳と store 台帳）
export function useCatalog(): Catalog {
  return useMatomezuContext().store.catalog
}

// インスタンスの見た目の表（ページのタイプ・アイテム・ダイアログのビュー・ウィジェット・コマンドのアイコン）
export function useUiCatalog(): UiCatalog {
  return useMatomezuContext().ui
}

export function useLayout(): LayoutDef {
  return useMatomezuContext().layout
}

// パーツポジションの画面が読む物: 差分を重ねる前の UI マッピング placed（組み込まれていないプラグインの物は除く）、利用者の UI マッピングの差分 changes、
// 隠させない物 guarded（withOpeners）、追加プラグインが置いてほしいと書いた所 places
export interface Arrangement {
  placed: LayoutDef
  changes: MappingChanges
  guarded: ReadonlySet<string>
  places: ReadonlyMap<string, AddedPlace>
}
export function useArrangement(): Arrangement {
  return useMatomezuContext().arrangement
}
