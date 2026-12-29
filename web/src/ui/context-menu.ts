// 右クリックのメニュー: コンポーネントが右クリックを受けてメニューを開く口と、UI マッピングに書いたメニューの中身を読む口

import { type MouseEvent, type PointerEvent as PressEvent, useEffect, useRef } from "react"
import { useShallow } from "zustand/react/shallow"
import type { ContextMenuId, ContextMenuTable } from "../core/catalog"
import type { Point } from "../core/geom"
import { isShown } from "../store/commands"
import type { MenuOpens } from "../store/context-menus"
import { openedAt } from "../store/dialogs"
import { editableOf } from "./editable"
import {
  type AnchorMenuCommandId,
  type ContextMenuEntry,
  type LeadMenuCommandId,
  SEPARATOR,
  tidySeparators,
} from "./layout"
import { openOnRightRelease, rightPressSuppressed, suppressRightPress } from "./right-press"
import { useAt } from "./scope"
import { useInstance, useLayout, useReadState, useStateWithHidden, useStoreActions } from "./store-context"

// 右クリック e のブラウザのメニューを止める（テキストFormの中は止めない）。画面の根と、知らせを外へ渡さない所（スタンドなど）が呼ぶ
export const stopBrowserMenu = (e: Pick<MouseEvent, "target" | "preventDefault">): void => {
  if (!(e.target instanceof Element && editableOf(e.target))) e.preventDefault()
}

// 今の右ボタンの押し続けでは、右クリックのメニューを出さない（待たせていたものも、離したあとに届くものも）
export function suppressContextMenu(): void {
  suppressRightPress()
}

// 向け先（ステージか、ステージを持たないスクリーン）で、右クリックされた物 target のメニュー id を、押した位置に開く。ブラウザのメニューは出さない。
// 右ボタンを押している間なら、離したときに開く。開くコンポーネント（ウィジェットかプレゼンテーションのビュー）は、そのメニューを contextMenus に書く。
// opens が up なら、押した位置を左下にして上へ開く（画面の下の行で開くとき。書かなければ下へ）。
// 向け先が無い所（ステージの外で見るだけに描くページの中）では、開かない（右クリックは外へ渡す）
export function useContextMenu<M extends ContextMenuId>(
  id: M,
): (e: MouseEvent, target: ContextMenuTable[M], how?: { opens?: MenuOpens }) => void {
  const at = useAt()
  const open = useOpenContextMenu()
  return (e, target, how) => {
    if (at !== null) open(e, at, id, target, how)
  }
}

// 向け先（ステージか、ステージを持たないスクリーン）で、ボタンを押して開くメニュー id を、画面の位置 at に開く口（右ボタンの押し続けの決まりは通らない）。
// opens が up なら、at を左下にして上へ開く（画面の下にあるボタンや行から開くとき。書かなければ下へ）。向け先が無い所では、開かない
export function useButtonMenu<M extends ContextMenuId>(
  id: M,
): (at: Point, target: ContextMenuTable[M], how?: { opens?: MenuOpens }) => void {
  const stage = useAt()
  const { openContextMenu } = useStoreActions()
  return (at, target, how) => {
    if (stage !== null) openContextMenu(stage, id, target, at, how?.opens)
  }
}

// ボタンを押すたびに開け閉めするメニュー id の口: open はボタンの onClick で呼んで開く。開いている間に押したときは、閉じるだけにする
// （メニューは外を押した扱いで、ボタンの onPointerDown より先に閉じる。閉じる側は document の捕まえる段で受けるので、その前の window の捕まえる段で開いていたかを見ておき、
// ボタンの onPointerDown に渡す pressed が、このボタンの押し始めの分として覚える）。隣のステージの同じボタンが開いたメニューなら、閉じてから開く。opened は開いているか
// hold は、ボタンを押さずに開いて見せ、閉じる関数を返す（使い方のツアーが指す間など。閉じるのは、このメニューが開いたままのときだけ）
export function useToggledMenu<M extends ContextMenuId>(
  id: M,
): {
  opened: boolean
  pressed: (e: PressEvent) => void
  open: ReturnType<typeof useButtonMenu<M>>
  hold: (...args: Parameters<ReturnType<typeof useButtonMenu<M>>>) => () => void
} {
  const at = useAt()
  const openMenu = useButtonMenu(id)
  const read = useReadState()
  const { closeContextMenu } = useStoreActions()
  const opened = useStateWithHidden(s => s.contextMenu?.id === id)
  const openedAtPress = useRef(false) // 窓のどこかを押し始めたときに、このボタンのメニューが開いていたか
  const closing = useRef(false) // このボタンの今の押しは、閉じるだけか
  useEffect(() => {
    const onPress = () => {
      const menu = read().contextMenu
      openedAtPress.current = menu?.id === id && openedAt(menu) === at
    }
    window.addEventListener("pointerdown", onPress, true)
    return () => window.removeEventListener("pointerdown", onPress, true)
  }, [id, at, read])
  return {
    opened,
    pressed: e => {
      closing.current = openedAtPress.current
      if (!closing.current) return
      // ボタンの外で離したときと、左でないボタンで押したときは、onClick が来ないので、離したときに印を消す
      const button = e.currentTarget
      const onEnd = (end: PointerEvent) => {
        window.removeEventListener("pointerup", onEnd, true)
        window.removeEventListener("pointercancel", onEnd, true)
        const clicks = end.type === "pointerup" && end.button === 0 && button.contains(end.target as Node)
        if (!clicks) closing.current = false
      }
      window.addEventListener("pointerup", onEnd, true)
      window.addEventListener("pointercancel", onEnd, true)
    },
    open: (...args) => {
      const closes = closing.current
      closing.current = false
      if (!closes) openMenu(...args)
    },
    hold: (...args) => {
      openMenu(...args)
      return () => {
        if (read().contextMenu?.id === id) closeContextMenu()
      }
    },
  }
}

// 右クリック e で、ステージ stage にメニュー id を開く口（useContextMenu と同じ。開くステージが、右クリックを受けたときに決まる所で使う）
export function useOpenContextMenu(): <M extends ContextMenuId>(
  e: Pick<MouseEvent, "preventDefault" | "stopPropagation" | "clientX" | "clientY">,
  stage: string,
  id: M,
  target: ContextMenuTable[M],
  how?: { opens?: MenuOpens },
) => void {
  const { openContextMenu } = useStoreActions()
  return (e, stage, id, target, how) => {
    e.preventDefault()
    e.stopPropagation()
    taken.add("nativeEvent" in e ? (e as { nativeEvent: Event }).nativeEvent : (e as unknown as Event))
    if (rightPressSuppressed()) return
    openOnRightRelease(() => openContextMenu(stage, id, target, { x: e.clientX, y: e.clientY }, how?.opens))
  }
}

// 右クリック e で、どれかがメニューを開いた（開くのを待たせたのも）か。ステージの中のどこでも開くメニューを、window で受けて開くかを決めるのに使う
const taken = new WeakSet<Event>()
export const contextMenuTaken = (e: Event): boolean => taken.has(e)

// UI マッピングに書いたメニューの中身のうち、そのステージから見て、右クリックされた物 target で出ているコマンドと区切り線（並びは UI マッピングの順。先頭・末尾・続けての区切り線は消す）
export function useContextMenuItems<M extends ContextMenuId>(
  stage: string,
  id: M,
  target: unknown,
): readonly ContextMenuEntry<M>[] {
  const menus = useLayout().contextMenus as { [K in ContextMenuId]?: readonly ContextMenuEntry<K>[] } | undefined
  const items = menus?.[id] ?? []
  const defs = useInstance()
  return useStateWithHidden(
    useShallow(s => tidySeparators(items.filter(c => c === SEPARATOR || isShown(defs, s, stage, c, target)))),
  )
}

// UI マッピングの anchorMenu（押した物にアンカーがあるとき、どの右クリックのメニューにも足すコマンド）のうち、そのステージから見て出ているもの
// （並びは UI マッピングの順。押した物のアンカー anchor が分かっていれば、その引数で問う）
export function useAnchorMenuItems(stage: string, anchor: string | undefined): readonly AnchorMenuCommandId[] {
  return useShownOf(useLayout().anchorMenu ?? [], stage, anchor === undefined ? [] : [anchor])
}

// UI マッピングの leadMenu（kind が button のメニューを除く、どの右クリックのメニューにも先頭に置くコマンド）のうち、そのステージから見て出ているもの
export function useLeadMenuItems(stage: string): readonly LeadMenuCommandId[] {
  return useShownOf(useLayout().leadMenu ?? [], stage, [])
}

// コマンドの並び items のうち、ステージ stage から見て、引数 given で出ているもの
function useShownOf<C extends string>(items: readonly C[], stage: string, given: [] | [string]): readonly C[] {
  const defs = useInstance()
  return useStateWithHidden(useShallow(s => items.filter(c => isShown(defs, s, stage, c as never, ...given))))
}
