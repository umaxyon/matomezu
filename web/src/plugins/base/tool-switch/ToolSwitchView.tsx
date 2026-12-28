// 道具の切り替えのボタン: 描いた所（ステージか、道具を使うスクリーン。ui/scope.tsx の useAt）の道具の組の道具（その所には無い道具を除く）を並べ、押すとコマンド tool-next を呼ぶ。
// 道具が 3 つ以上なら輪に並べ、今の道具を手前に大きく、残りを奥に小さく薄く、少し下げて控えさせる（3 つなら左右の奥に）。
// 右が次（押すと来る）、左が前。道具が変わると、輪を近い向きへ 1 つ分回して入れ替える。
// 道具が 2 つなら横に並べ、今の道具の下に丸を敷く。道具が変わると、丸が横へ動き、絵は大きさと濃さを入れ替える。道具を使わない所では描かない。
// fill なら、置いたフレックスボックスいっぱいに広がる（枠や地は置く側が描き、角は置く側の角に合わせて中を切る）
// 乗せると、今の道具の名前に「(右プレス)」を添えた吹き出しを出す（右の長押しで右プレスメニューが出るのを知らせる）。tipSide・tipAlign は吹き出しを出す側とそろえる端（Tip）

import { useCallback, useEffect, useRef } from "react"
import type { ToolId } from "../../../core/catalog"
import { toolDef } from "../../../core/tools"
import { stageIn } from "../../../core/window"
import { toolAt, toolSetAt, toolUsableAt } from "../../../store/tools-at"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { useAt } from "../../../ui/scope"
import {
  useActor,
  useCatalog,
  useControlCenter,
  useMatomezuState,
  useReadState,
  useStoreActions,
  useUiCatalog,
} from "../../../ui/store-context"
import { useShownToolsAt } from "../../../ui/tool-place"
import { kit } from "../kit"
import { useLandmarkPrepare, useLandmarkRef } from "../landmark/landmarks"
import { putForLandmark } from "../landmark/prepared-value"
import { BIRD_TOOL } from "../note"
import { BIRD_TOOL_LANDMARK, TOOL_SWITCH_LANDMARK } from "../usage-tour/page-tour-landmarks"
import { TOOL_SWITCH_TO_BIRD_LANDMARK } from "../usage-tour/press-landmarks"
import { Tip } from "../utils/Tip"
import { TOOL_NEXT } from "."
import styles from "./ToolSwitchView.module.css"

// 左右の控え（手前から 120 度）が、真ん中から 20px 横・4px 下になる輪の半径と、真後ろで下げる量（px）
const R = 20 / Math.sin(Math.PI / 3)
const DROP = 4 / 0.75
const TURN_MS = 260

// 角度（手前が 0、右回りに正）での見え方。奥ほど小さく薄く、少し下がって後ろに回る
function look(deg: number) {
  const a = (deg * Math.PI) / 180
  const front = (1 + Math.cos(a)) / 2 // 手前 1、真後ろ 0
  return {
    transform: `translate(${(R * Math.sin(a)).toFixed(2)}px, ${(DROP * (1 - front)).toFixed(2)}px) scale(${(0.6 + 0.4 * front).toFixed(3)})`,
    opacity: Number((0.22 + 0.78 * front ** 2).toFixed(3)),
    zIndex: Math.round(1 + 9 * front),
  }
}

// 手前から見た角度を -180〜180 に収める（道具が count 個なら、隣どうしは 360 / count 度）
const angle = (icon: number, front: number, count: number) =>
  (((((icon - front) * (360 / count) + 180) % 360) + 360) % 360) - 180

export function ToolSwitch({
  fill = false,
  tipSide,
  tipAlign,
}: {
  fill?: boolean
  tipSide?: "below" | "above"
  tipAlign?: "end" | "start"
}) {
  const t = useMessages(kit)
  const next = useCommand(TOOL_NEXT.id)
  const catalog = useCatalog().core
  const actor = useActor()
  const controlCenter = useControlCenter()
  const toolIcons = useUiCatalog().toolIcons
  const at = useAt()
  const set = useMatomezuState(s => (at === null ? null : toolSetAt(catalog, s, at)))
  // 出す道具（その所には無い道具を除く）
  const order = useShownToolsAt(at).tools
  // 使える道具が無ければ、組の最初の道具を見せる
  const now = useMatomezuState(s => (at === null ? null : toolAt(catalog, controlCenter, s, at, actor)))
  const tool = now ?? order[0] ?? null
  // 使えない道具（斜めの線を引く）。並びを文字で比べて、変わったときだけ描き直す
  const unusable = useMatomezuState(s => {
    if (at === null || !set) return ""
    const usable = toolUsableAt(catalog, controlCenter, s, at, actor)
    return order.filter(id => !usable(id)).join("\n")
  }).split("\n")
  const ring = order.length > 2
  const icons = useRef<(HTMLSpanElement | null)[]>([])
  const shown = useRef<ToolId | null>(tool)
  const landmark = useLandmarkRef<HTMLButtonElement>(TOOL_SWITCH_LANDMARK.id)
  const birdIcon = useLandmarkRef<HTMLSpanElement>(BIRD_TOOL_LANDMARK.id)
  const birdButton = useLandmarkRef<HTMLButtonElement>(BIRD_TOOL_LANDMARK.id)
  // 鳥ツールを使えるか（伝言の送り先の AI が参加していなければ使えない）。使えなければ、前に出せない絵でなく、ボタンの全体を鳥ツールのランドマークにする
  const birdUsable = order.includes(BIRD_TOOL.id) && !unusable.includes(BIRD_TOOL.id)
  const read = useReadState()
  const { setTool } = useStoreActions()
  // スクリーンの道具の切り替え（ステージの物でない）は、今の道具が鳥ツールでない間だけ、鳥ツールに替えさせる所になる
  const toBird = useLandmarkRef<HTMLButtonElement>(TOOL_SWITCH_TO_BIRD_LANDMARK.id)
  const onStage = useMatomezuState(s => at !== null && stageIn(s.window, at) !== undefined)
  const leadsToBird = birdUsable && !onStage && tool !== BIRD_TOOL.id
  // 鳥ツールを指す間は、鳥ツールに替えて、その絵を前に出す（使えなければ替えない）
  const birdPrepare = useLandmarkPrepare<HTMLButtonElement>(BIRD_TOOL_LANDMARK.id, () => {
    if (at === null || !birdUsable) return () => {}
    return putForLandmark<ToolId | null>(
      () => toolAt(catalog, controlCenter, read(), at, actor),
      to => {
        if (to !== null) setTool(at, to)
      },
      BIRD_TOOL.id,
    )
  })
  const attach = useCallback(
    (el: HTMLButtonElement | null) => {
      landmark(el)
      birdPrepare(el)
      birdButton(birdUsable ? null : el)
      toBird(leadsToBird ? el : null)
    },
    [landmark, birdPrepare, birdButton, birdUsable, toBird, leadsToBird],
  )

  useEffect(() => {
    const from = shown.current === null ? -1 : order.indexOf(shown.current)
    const to = tool === null ? -1 : order.indexOf(tool)
    shown.current = tool
    if (!ring || from === to) return
    const step = to === (from + 1) % order.length ? 1 : -1 // 次なら右から、前なら左から
    icons.current.forEach((el, i) => {
      if (!el || typeof el.animate !== "function") return
      const a0 = angle(i, from, order.length)
      const frames = Array.from({ length: 7 }, (_, k) => {
        const { zIndex, ...rest } = look(a0 - (step * (360 / order.length) * k) / 6)
        return { ...rest, zIndex: String(zIndex) }
      })
      el.animate(frames, { duration: TURN_MS, easing: "cubic-bezier(0.3, 0.7, 0.3, 1)" })
    })
  }, [tool, order, ring])

  if (!next.shown || !tool) return null
  const name = t(toolDef(catalog, tool).title)
  return (
    <Tip text={t("{tool} (right-press)", { tool: name })} side={tipSide} align={tipAlign} fill={fill}>
      <button
        ref={attach}
        type="button"
        className={styles.switch}
        data-ring={ring}
        data-front-at={ring ? undefined : order.indexOf(tool)}
        data-fill={fill}
        aria-label={name}
        data-tool={tool}
        disabled={!next.enabled}
        onClick={() => next.run()}
      >
        {order.map((id, i) => (
          <span
            key={id}
            ref={el => {
              icons.current[i] = el
              if (id === BIRD_TOOL.id) birdIcon(birdUsable ? el : null)
            }}
            className={styles.icon}
            data-unusable={unusable.includes(id)}
            data-front={id === tool}
            style={ring ? look(angle(i, order.indexOf(tool), order.length)) : undefined}
          >
            {toolIcons.get(id)}
          </span>
        ))}
      </button>
    </Tip>
  )
}

// ウィジェット tool-switch のビュー（ステージの左下。吹き出しは上に、左端をそろえて出す）
export function ToolSwitchView() {
  return <ToolSwitch tipSide="above" tipAlign="start" />
}
