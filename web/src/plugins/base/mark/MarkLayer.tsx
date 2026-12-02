// マークのレイヤー（ウィジェット mark-layer）: 開いているブックのマークを、付けた物の最後の 1 つのそばにスタンドで出す。
// 鳥は送り先のワークルームの鳥と配色で、物の上の辺を歩く（送り先のワークルームの記録がまだ無ければ出さない）。乗せると送り先の名前を出す（飛んでくるのは、AI に伝えるスタンドで送り先を選んだとき。付けたマークの鳥は降りた所から歩く）。
// 押すと「外す？」の小さな吹き出しを出し、「はい」で外す。出している間は、マークが指す物すべてに枠を重ねる（四角で囲んで付けた物も、どれを指すか分かる）。ポインタが離れるか、ほかを押すと隠す。ビジターの窓では外せないので、押しても何も出さない。
// 動きを減らす設定（prefers-reduced-motion）では、鳥は降りた所で正面を向いたまま動かない。
// 物の上の辺が見える所（画面と Revealable〈リストの行の並びなど〉の重なり）の外に出たら、縁にマークポインタを出す。
// 押すと、囲む物の中のスクロールと紙をずらして付けた物を見せる

import { useState } from "react"
import type { Anchors } from "../../../core/annotation"
import { useMessages } from "../../../ui/i18n"
import { useAllowed } from "../../../ui/view-hooks"
import type { Bird } from "../birds"
import { BirdWalk, birdClass } from "../birds/BirdWalk"
import { kit } from "../kit"
import { useAnchorName } from "../label/anchor-name"
import type { Workroom } from "../participant"
import { useWorkrooms } from "../participant/hooks"
import { Ask, useRemoveAsk } from "../stand/Ask"
import { AnchorFocus, StandAt } from "../stand/anchors"
import { lastAnchor } from "../utils/anchors"
import { useAnnotationsOf, usePerformOrToast } from "../utils/annotation-hooks"
import { MARK, MARK_REMOVE, type MarkProps } from "."

export function MarkLayer() {
  const marks = useAnnotationsOf(MARK.id)
  const rooms = useWorkrooms()
  return (
    <>
      {marks.map(m => {
        const room = rooms.find(r => r.id === (m.props as MarkProps).workroom)
        return room ? <MarkStand key={m.id} id={m.id} anchors={m.anchors} room={room} /> : null
      })}
    </>
  )
}

// 送り先のワークルーム room の鳥と配色のマーク。乗せると、送り先のワークルームの名前を出す
function MarkStand({ id, anchors, room }: { id: string; anchors: Readonly<Anchors>; room: Workroom }) {
  const anchor = lastAnchor(anchors)
  const [asking, setAsking] = useState(false)
  const t = useMessages(kit)
  const run = usePerformOrToast(kit.message("The mark was refused"))
  const remove = () => run(MARK_REMOVE.id, { mark: id })
  const removing = useAllowed(MARK_REMOVE.id)
  const awayLabel = t("Show {name}", { name: useAnchorName(anchor) })
  return (
    <StandAt anchor={anchor} side="edge" span edgePinned label={t("Mark")} through>
      {asking && <AnchorFocus anchors={anchors} />}
      <MarkBird
        bird={room.bird}
        palette={room.palette}
        title={t("Mark for {name}", { name: room.name })}
        awayLabel={awayLabel}
        asking={asking}
        onAsking={setAsking}
        onRemove={!removing.ok && removing.hidden ? undefined : remove}
      />
    </StandAt>
  )
}

// 鳥のマーク: 物の上の辺を歩き、押すと「外す？」を出す（出している間 asking は止まる）。onRemove が無ければ、押せない鳥
function MarkBird({
  bird,
  palette,
  title,
  awayLabel,
  asking,
  onAsking,
  onRemove,
}: {
  bird: Bird
  palette: string | undefined
  title: string
  awayLabel: string
  asking: boolean
  onAsking: (asking: boolean) => void
  onRemove: (() => void) | undefined
}) {
  const ask = useRemoveAsk(onRemove ?? noRemove)
  return (
    <BirdWalk bird={bird} palette={palette} arrival="none" paused={asking} awayLabel={awayLabel}>
      {style =>
        onRemove === undefined ? (
          <span className={birdClass} role="img" aria-label={title} title={title} style={style} />
        ) : (
          <Ask items={ask} onAsking={onAsking} place="bird">
            {toggle => <button type="button" className={birdClass} aria-label={title} onClick={toggle} style={style} />}
          </Ask>
        )
      }
    </BirdWalk>
  )
}

const noRemove = () => {}
