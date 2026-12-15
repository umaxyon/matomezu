// 形を並べるビュー（紙など）が、形の並びを ConnectLayer で包み、形 1 つごとに ConnectHandles を重ねる。
// 接点ハンドルは、つなぐものが何種類あっても形に 1 組だけ出す。引いている間は、どれかのつなぐもので引ける相手と引き始めた形のほかを薄くする。
// 接点ハンドルは形ごとに、自分の形の出し方が変わったときだけ描き直す（ConnectLayer が描き直しても、ほかの形の接点ハンドルは描き直さない）
import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import { NO_STAGE } from "../../../core/stage"
import { useCommandsHere } from "../../../ui/commands"
import { KEEP_ALL, NO_TARGET, ShapeMarksProvider, type ShapeScene } from "../../../ui/connector"
import { PickStore, usePick } from "../../../ui/pick-store"
import { usePluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useInstance } from "../../../ui/store-context"
import { useCoreCatalog, useStage, useStagePan } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { portAreasOf } from "../place"
import { ConnectMenu } from "./ConnectMenu"
import { type ConnectArgs, type Drawable, drawablesOn, targetsFrom } from "./connectors"
import { Handles, LinkPreview } from "./HandlesView"
import { HANDLE_OUT, handleAreaOf, handleAt, SIDES, type Side, sideVertex } from "./handles"
import { LAST_CONNECTOR } from "./state"
import { useConnectDrag } from "./useConnectDrag"

// ConnectLayer と接点ハンドルが共に見る物
interface Connecting {
  scene: ShapeScene
  drag: ReturnType<typeof useConnectDrag>
  areaOf(id: string): ReturnType<typeof handleAreaOf> // 形の、接点ハンドルを出す範囲
  sidesOf(id: string): readonly Side[] // 接点ハンドルを出す辺
}
// まだ描いていない ConnectLayer の Connecting・接点ハンドルを出さない形の出し方
const NOT_DRAWN: unique symbol = Symbol("not drawn")
const NO_HANDLES: unique symbol = Symbol("no handles")
// 接点ハンドルが読む、最後に描いた ConnectLayer の Connecting。押した・動かしたときは最後の物で受ける。ConnectLayer の外の接点ハンドルは何も出さない
const ConnectingContext = createContext(new PickStore<Connecting | typeof NOT_DRAWN>(NOT_DRAWN))
const NO_SELECTION: readonly string[] = []
const NO_INSET = { l: 0, t: 0, r: 0, b: 0 }

// 形 id の接点ハンドルの出し方（出す辺・内側へ寄せる量・引いているか）。出さないなら NO_HANDLES（引いているかが変わっても描き直さない）
function handlesLook(connecting: Connecting | typeof NOT_DRAWN, id: string) {
  if (connecting === NOT_DRAWN) return NO_HANDLES
  const sides = connecting.sidesOf(id)
  if (sides.length === 0) return NO_HANDLES
  const area = connecting.areaOf(id)
  const shape = connecting.scene.rects.get(id)
  // つながる範囲（ピクトを持つ形はピクト）の辺の真ん中に出す。形の四角の四辺からの空き
  const inset =
    area && shape
      ? {
          l: area.x - shape.x,
          t: area.y - shape.y,
          r: shape.x + shape.w - (area.x + area.w),
          b: shape.y + shape.h - (area.y + area.h),
        }
      : NO_INSET
  // 決まった点を持つ形（クラスの箱など）は、左右の接点ハンドルをその点の高さに出す（形の上の縁から）
  const side = area?.points && shape ? sideVertex(area, "l").y - shape.y : undefined
  return { sides, inset, active: connecting.drag.link !== null, ...(side === undefined ? {} : { sideY: side }) }
}

// 選んでいる間に、開いているページが替わるか、紙がずれるか拡大率が変わったら、引かずに閉じる（離した点は画面の座標で渡すので、紙が動くと違う所を指す）
function useStopWhenMoved(picking: boolean, scene: ShapeScene, stop: () => void) {
  const pan = useStagePan(picking)
  const place = typeof pan === "string" ? "" : [scene.page.id, scene.zoom, pan.x, pan.y].join(" ")
  const opened = useRef<string | null>(null)
  useEffect(() => {
    if (!picking) opened.current = null
    else if (opened.current === null) opened.current = place
    else if (opened.current !== place) stop()
  }, [picking, place, stop])
}

export function ConnectLayer({ scene, children }: { scene: ShapeScene; children: ReactNode }) {
  const { page } = scene
  const catalog = useCoreCatalog()
  const { store: storeCatalog } = useInstance().catalog
  const stage = useStage()
  const selection = stage === NO_STAGE ? NO_SELECTION : stage.selection
  const found = drawablesOn(catalog, storeCatalog, page)
  const commands = useCommandsHere(found.map(d => d.command))
  const drawables = found.map(d => ({ ...d, enabled: commands.enabled.has(d.command) }))
  const enabled = drawables.filter(d => d.enabled)
  const last = usePluginState(kit, LAST_CONNECTOR)
  const setLast = useSetPluginState(kit, LAST_CONNECTOR)
  const draw = (d: Drawable, args: ConnectArgs) => {
    setLast(d.def.id)
    // どのコマンドかは機能台帳が決めるので、引数の型は drawsConnector の約束（ConnectArgs）で言い切る
    ;(commands.run as (id: string, args: ConnectArgs) => void)(d.command, args)
  }
  const drag = useConnectDrag(catalog, drawables, draw, scene.localOf)
  useStopWhenMoved(drag.picking !== null, scene, drag.stop)
  const areaOf = (id: string) => handleAreaOf(portAreasOf(catalog, page, scene.rects), id)

  // 接点ハンドルを出す形: 選択の道具で、ポインタを乗せている選んでいない形（ドラッグ・大きさを変えている間は出さない）。引いている間は、引き始めた形の押した辺だけ
  const sidesOf = (id: string): readonly Side[] => {
    const l = drag.link
    if (l) return l.from === id ? [l.side] : []
    if (
      !scene.selectable ||
      scene.busy ||
      scene.hover !== id ||
      selection.includes(id) ||
      enabled.length === 0 ||
      !targetsFrom(
        catalog,
        page,
        enabled.map(d => d.def),
        id,
      ).size
    )
      return []
    return SIDES
  }
  const l = drag.link
  const from = l && areaOf(l.from)

  // 描き終えたら、接点ハンドルに最後の様子を知らせる（自分の形の分が変わった物だけが描き直す）
  const [store] = useState(() => new PickStore<Connecting | typeof NOT_DRAWN>(NOT_DRAWN))
  useLayoutEffect(() => {
    store.publish({ scene, drag, areaOf, sidesOf })
  })

  return (
    <ShapeMarksProvider
      value={{ keep: l ? new Set([l.from, ...l.targets]) : KEEP_ALL, target: drag.tip?.target ?? NO_TARGET }}
    >
      <ConnectingContext.Provider value={store}>
        {children}
        {drag.tip && from && l && (
          <LinkPreview from={handleAt(from, l.side, HANDLE_OUT / scene.zoom)} to={drag.tip.at} />
        )}
        {drag.picking && (
          <ConnectMenu
            picking={drag.picking}
            last={last === NO_STATE ? "" : last}
            onClose={drag.stop}
            onPick={choice => {
              if (!drag.picking) return
              drag.stop()
              draw(choice, drag.picking.args)
            }}
          />
        )}
      </ConnectingContext.Provider>
    </ShapeMarksProvider>
  )
}

// 形 1 つの上の接点ハンドル
export function ConnectHandles({ id }: { id: string }) {
  const store = useContext(ConnectingContext)
  const look = usePick(store, connecting => handlesLook(connecting, id))
  if (look === NO_HANDLES) return null
  // 押す・動かす・離すは、そのときの最後の Connecting で受ける（接点ハンドルを出しているなら、もう描いている）
  const now = () => store.latest as Connecting
  return (
    <Handles
      sides={look.sides}
      inset={look.inset}
      sideY={look.sideY}
      active={look.active}
      onStart={(e, side) => {
        const { scene, areaOf, drag } = now()
        const area = areaOf(id)
        if (area) drag.start(e, scene.page, area, id, side)
      }}
      onPointerMove={e => now().drag.move(e)}
      onPointerUp={e => now().drag.end(e, now().scene.page, true)}
      onPointerCancel={e => now().drag.end(e, now().scene.page, false)}
    />
  )
}
