// 右クリックのメニューの置き場（ウィジェット menu-host）: store の開いているメニュー（contextMenu）を、押した位置に、
// UI マッピングに書いたそのメニューのコマンドの並びで描く（区切り線も）。出ていないコマンドは並べず、押せないものは押せない見た目にする。出るコマンドが無ければ閉じる。
// 外を押す（HTML のページの iframe の中も）・閉じるキー（キーバインドの menu-close。既定は Escape と Space）・窓の大きさが変わると閉じ（窓から離れただけでは閉じない）、
// 項目を押すと閉じてから、右クリックされた物を渡してコマンドを呼ぶ。項目の横には、そのコマンドのキーを添える。
// 中の項目は、メニューを開いた場所の中で描く（ui/opened-place.tsx）。
// ボタンから開くメニューのほかは、先頭に、区切り線を挟んで UI マッピングの leadMenu のコマンドを置く。
// 押した物にアンカーが付いていれば、どのメニューにも、区切り線のあとに UI マッピングの anchorMenu のコマンドを足し、押した物のアンカーの id を渡す。
// 開いたときにモーダルのダイアログが開いていれば、メニューはいちばん上のその中に描き（外に描くとダイアログの下に隠れて押せない）、閉じたら焦点を開く前の所へ戻す

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { ContextMenuId } from "../../../core/catalog"
import { NO_STATE } from "../../../core/def/plugin-state"
import type { Point } from "../../../core/geom"
import type { OpenedContextMenu } from "../../../store/context-menus"
import { openedAt } from "../../../store/dialogs"
import { useCommand } from "../../../ui/commands"
import { useAnchorMenuItems, useContextMenuItems, useLeadMenuItems } from "../../../ui/context-menu"
import { useMessages } from "../../../ui/i18n"
import { useKeyLabel } from "../../../ui/keys"
import {
  type AnchorMenuCommandId,
  type ContextMenuCommandId,
  type LeadMenuCommandId,
  SEPARATOR,
} from "../../../ui/layout"
import { InOpenedPlace } from "../../../ui/opened-place"
import type { ContextMenuRow } from "../../../ui/plugin"
import { useReadPluginState } from "../../../ui/plugin-state-hooks"
import { OnStopped, PluginViewBoundary } from "../../../ui/plugin-view-boundary"
import { useMatomezuState, useStoreActions, useUiCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { fitInside } from "../utils/fit"
import { onPressAnywhere } from "../utils/iframes"
import { topModal, useLayerOrigin } from "../utils/layer"
import { useAnchorContextMenu } from "./anchor-context"
import styles from "./ContextMenuHost.module.css"
import { MenuRow } from "./MenuRow"
import { pressedAnchorAt, useRememberPressedAnchor } from "./pressed-anchor"
import { PRESSED_ANCHOR } from "./states"

export function ContextMenuHost() {
  useRememberPressedAnchor()
  useAnchorContextMenu()
  const menu = useMatomezuState(s => s.contextMenu)
  if (!menu) return null
  const key = `${menu.id}:${openedAt(menu)}:${menu.at.x}:${menu.at.y}`
  return (
    <InOpenedPlace place={menu}>
      <Opened key={key} menu={menu} />
    </InOpenedPlace>
  )
}

// 開いたメニュー: 開いたときにモーダルのダイアログが開いていれば、その中に描く
function Opened({ menu }: { menu: OpenedContextMenu }) {
  const [dialog] = useState(topModal)
  return dialog ? <InDialog dialog={dialog} menu={menu} /> : <ContextMenu menu={menu} />
}

// ダイアログ dialog の中に描くメニュー: ダイアログの中の、窓に固定して置く物の原点の分だけずらし、閉じたら、開く前に焦点のあった所へ焦点を戻す（焦点がメニューの中か、どこにも無ければ）
function InDialog({ dialog, menu }: { dialog: HTMLDialogElement; menu: OpenedContextMenu }) {
  const origin = useLayerOrigin(dialog)
  const [before] = useState(() => document.activeElement)
  useEffect(
    () => () => {
      // メニューの行が消えて焦点が落ちたら戻す（押した行のコマンドが焦点を動かしたなら、そのまま）。消えるのを待ってから確かめる
      queueMicrotask(() => {
        const now = document.activeElement
        if (before instanceof HTMLElement && before.isConnected && (!now || now === document.body)) before.focus()
      })
    },
    [before],
  )
  return createPortal(<ContextMenu menu={menu} origin={origin} />, dialog)
}

function ContextMenu({
  menu,
  origin = { x: 0, y: 0 },
}: {
  menu: OpenedContextMenu
  origin?: { x: number; y: number }
}) {
  const { closeContextMenu } = useStoreActions()
  const items = useContextMenuItems(openedAt(menu), menu.id as ContextMenuId, menu.target)
  const t = useMessages(kit)
  const readPressed = useReadPluginState(kit, PRESSED_ANCHOR)
  // 開いたときの、押した物のアンカー
  const [anchor] = useState(() => {
    const pressed = readPressed()
    return pressedAnchorAt(pressed === NO_STATE ? undefined : pressed, menu.at)
  })
  const shown = useAnchorMenuItems(openedAt(menu), anchor)
  const anchored = anchor === undefined ? [] : shown
  const catalog = useUiCatalog()
  const leadShown = useLeadMenuItems(openedAt(menu))
  const lead = catalog.buttonMenus.has(menu.id) ? [] : leadShown
  const own = catalog.contextMenuRows.get(menu.id) // メニューが自分で出す行（あれば、UI マッピングのコマンドの並びの前に出す）
  // 自分の行を出すフックが投げたら、その行も区切り線も出さない（ほかの行が無ければ閉じる）
  const [ownStopped, setOwnStopped] = useState(false)
  const stopOwn = useCallback(() => setOwnStopped(true), [])
  const ownShown = own !== undefined && !ownStopped
  // leadMenu の行はどのメニューにも出るので、それだけではメニューを出さない
  const empty = !ownShown && items.every(i => i === SEPARATOR) && anchored.length === 0
  useEffect(() => {
    if (empty) closeContextMenu()
  }, [empty, closeContextMenu])
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<Point>(menu.at)
  // 測った大きさで、窓からはみ出さない位置にする
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const from = menu.opens === "up" ? { x: menu.at.x, y: menu.at.y - r.height } : menu.at
    setAt(fitInside(from, { w: r.width, h: r.height }, { w: window.innerWidth, h: window.innerHeight }))
  }, [menu.at, menu.opens])
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) closeContextMenu()
    }
    const stopPress = onPressAnywhere(onPointerDown) // HTML のページ（iframe）の中の押しでも閉じる
    window.addEventListener("resize", closeContextMenu)
    return () => {
      stopPress()
      window.removeEventListener("resize", closeContextMenu)
    }
  }, [closeContextMenu])
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus()
  }, [])
  if (empty) return null
  return (
    <div
      ref={ref}
      className={styles.menu}
      role="menu"
      aria-label={t("Menu")}
      style={{ left: at.x - origin.x, top: at.y - origin.y }}
    >
      {lead.map(id => (
        <LeadMenuItem key={id} id={id} />
      ))}
      {lead.length > 0 && <hr className={styles.separator} />}
      {ownShown && (
        <PluginViewBoundary origin={{ kind: "contextMenuRows", id: menu.id }} fallback={<OnStopped run={stopOwn} />}>
          <OwnRows rows={own} menu={menu} />
        </PluginViewBoundary>
      )}
      {ownShown && items.length > 0 && <hr className={styles.separator} />}
      {items.map((id, i) =>
        id === SEPARATOR ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: 区切り線は id を持たず、並びの位置で見分ける
          <hr key={`sep-${i}`} className={styles.separator} />
        ) : (
          <ContextMenuItem key={id} menu={menu} id={id} />
        ),
      )}
      {anchor !== undefined && anchored.length > 0 && (
        <>
          {items.length > 0 && <hr className={styles.separator} />}
          {anchored.map(id => (
            <AnchorMenuItem key={id} id={id} anchor={anchor} />
          ))}
        </>
      )}
    </div>
  )
}

// メニューが自分で出す行: メニューの持ち主のフック rows が、開いたときに受け取った物から出す
function OwnRows({ rows, menu }: { rows: (target: never) => readonly ContextMenuRow[]; menu: OpenedContextMenu }) {
  return rows(menu.target as never).map((row, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: 行は id を持たず、並びの位置で見分ける
    <OwnRow key={i} row={row} />
  ))
}

// 行 row: その引数でコマンドを出さないなら出さず、押せないなら出したまま押せなくする。押すと閉じてからコマンドを呼ぶ
function OwnRow({ row }: { row: ContextMenuRow }) {
  const command = useCommand(row.command, row.args as never)
  const { closeContextMenu } = useStoreActions()
  if (!command.shown) return null
  return (
    <MenuRow
      icon={row.icon}
      {...(row.iconLook ? { iconLook: row.iconLook } : {})}
      label={row.label}
      disabled={!command.enabled}
      onPick={() => {
        closeContextMenu()
        ;(command.run as (args?: unknown) => void)(row.args)
      }}
    />
  )
}

function ContextMenuItem({ menu, id }: { menu: OpenedContextMenu; id: ContextMenuCommandId<ContextMenuId> }) {
  const command = useCommand(id, menu.target as never)
  const catalog = useUiCatalog()
  const icon = catalog.commandIcons.get(id)
  const look = catalog.commandIconLooks.get(id)
  const key = useKeyLabel(id)
  const { closeContextMenu } = useStoreActions()
  const t = useMessages(kit)
  return (
    <MenuRow
      icon={icon}
      {...(look ? { iconLook: look } : {})}
      label={t(command.title)}
      keyLabel={key}
      disabled={!command.enabled}
      onPick={() => {
        closeContextMenu()
        // 引数を取らないコマンドは、渡した物を使わない
        ;(command.run as (target?: unknown) => void)(menu.target)
      }}
    />
  )
}

// leadMenu の項目: 押すと閉じてから、引数を渡さずにコマンドを呼ぶ
function LeadMenuItem({ id }: { id: LeadMenuCommandId }) {
  const command = useCommand(id)
  const catalog = useUiCatalog()
  const icon = catalog.commandIcons.get(id)
  const look = catalog.commandIconLooks.get(id)
  const key = useKeyLabel(id)
  const { closeContextMenu } = useStoreActions()
  const t = useMessages(kit)
  return (
    <MenuRow
      icon={icon}
      {...(look ? { iconLook: look } : {})}
      label={t(command.title)}
      keyLabel={key}
      disabled={!command.enabled}
      onPick={() => {
        closeContextMenu()
        ;(command.run as () => void)()
      }}
    />
  )
}

// anchorMenu の項目: 押すと閉じてから、押した物のアンカーの id を渡してコマンドを呼ぶ
function AnchorMenuItem({ id, anchor }: { id: AnchorMenuCommandId; anchor: string }) {
  const command = useCommand(id, anchor as never)
  const icon = useUiCatalog().commandIcons.get(id)
  const { closeContextMenu } = useStoreActions()
  const t = useMessages(kit)
  return (
    <MenuRow
      icon={icon}
      label={t(command.title)}
      disabled={!command.enabled}
      onPick={() => {
        closeContextMenu()
        // 引数を取らないコマンドは、渡した物を使わない
        ;(command.run as (anchor?: string) => void)(anchor)
      }}
    />
  )
}
