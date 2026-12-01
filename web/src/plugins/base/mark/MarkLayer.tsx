// マークのレイヤー（ウィジェット mark-layer）: 開いているブックのマークを、付けた物の最後の 1 つのそばにスタンドで出す。
// 鳥は送り先のワークルームの鳥と配色で、物の上の辺を歩く（送り先のワークルームの記録がまだ無ければ出さない）。乗せると送り先の名前を出す。付けたときは、飛んでくるか物の裏から顔を出す（birds/）。
// 押すと「外す？」の小さな吹き出しを出し、「はい」で外す。ポインタが離れるか、ほかを押すと隠す。
// 動きを減らす設定（prefers-reduced-motion）では、鳥は降りた所で正面を向いたまま動かない。
// 物の上の辺が見える所（画面と Revealable〈リストの行の並びなど〉の重なり）の外に出たら、縁にマークポインタを出す。
// 押すと、囲む物の中のスクロールと紙をずらして付けた物を見せる
import { useEffect, useState } from "react"
import { useMessages } from "../../../ui/i18n"
import { useReadPluginState, useResetPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import type { Bird } from "../birds"
import { BirdWalk, birdClass } from "../birds/BirdWalk"
import type { Arrival } from "../birds/flight"
import { kit } from "../kit"
import { useAnchorName } from "../label/anchor-name"
import type { Workroom } from "../participant"
import { useWorkrooms } from "../participant/hooks"
import { Ask, useRemoveAsk } from "../stand/Ask"
import { StandAt } from "../stand/anchors"
import { lastAnchor } from "../utils/anchors"
import { useAnnotationsOf, usePerformOrToast } from "../utils/annotation-hooks"
import { MARK, MARK_REMOVE, type MarkProps } from "."
import { MARK_ARRIVING } from "./states"

export function MarkLayer() {
  const marks = useAnnotationsOf(MARK.id)
  const rooms = useWorkrooms()
  return (
    <>
      {marks.map(m => {
        const room = rooms.find(r => r.id === (m.props as MarkProps).workroom)
        return room ? <MarkStand key={m.id} id={m.id} anchor={lastAnchor(m.anchors)} room={room} /> : null
      })}
    </>
  )
}

// 送り先のワークルーム room の鳥と配色のマーク。乗せると、送り先のワークルームの名前を出す
function MarkStand({ id, anchor, room }: { id: string; anchor: string; room: Workroom }) {
  const t = useMessages(kit)
  const run = usePerformOrToast(kit.message("The mark was refused"))
  const remove = () => run(MARK_REMOVE.id, { mark: id })
  const awayLabel = t("Show {name}", { name: useAnchorName(anchor) })
  return (
    <StandAt anchor={anchor} side="edge" span edgePinned label={t("Mark")} through>
      <MarkBird
        id={id}
        bird={room.bird}
        palette={room.palette}
        title={t("Mark for {name}", { name: room.name })}
        awayLabel={awayLabel}
        onRemove={remove}
      />
    </StandAt>
  )
}

// 鳥のマーク: 物の上の辺を歩き、押すと「外す？」を出す（出している間は止まる）。この画面で付けたばかりなら、飛んでくるか顔を出す
function MarkBird({
  id,
  bird,
  palette,
  title,
  awayLabel,
  onRemove,
}: {
  id: string
  bird: Bird
  palette: string | undefined
  title: string
  awayLabel: string
  onRemove: () => void
}) {
  const readArriving = useReadPluginState(kit, MARK_ARRIVING)
  const setArriving = useSetPluginState(kit, MARK_ARRIVING)
  const resetArriving = useResetPluginState(kit, MARK_ARRIVING)
  // この窓で付けたばかりなら、最初に描くときだけ飛んでくるか顔を出し、付けたばかりの印を外す
  const [arrival] = useState<Arrival>(() =>
    readArriving().includes(id) ? (Math.random() < 0.5 ? "fly" : "peek") : "none",
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: 最初に描いたときに一度だけ
  useEffect(() => {
    if (arrival === "none") return
    const rest = readArriving().filter(m => m !== id)
    if (rest.length > 0) setArriving(rest)
    else resetArriving()
  }, [])
  const [asking, setAsking] = useState(false)
  const ask = useRemoveAsk(onRemove)
  return (
    <BirdWalk bird={bird} palette={palette} arrival={arrival} paused={asking} awayLabel={awayLabel}>
      {style => (
        <Ask items={ask} onAsking={setAsking} place="bird">
          {toggle => <button type="button" className={birdClass} aria-label={title} onClick={toggle} style={style} />}
        </Ask>
      )}
    </BirdWalk>
  )
}
