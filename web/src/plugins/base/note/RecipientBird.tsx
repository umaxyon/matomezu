// 新しく書く伝言のスタンドで選んでいる送り先の鳥。選び直すと前の鳥は消えて新しい鳥が飛んでくる。「示す」で付けたマークは、その鳥が降りた所から歩く。「伝言」で付けたときと閉じたときは消える
import { useEffect, useState } from "react"
import type { Anchor } from "../../../core/annotation"
import { NO_STATE } from "../../../core/def/plugin-state"
import { useMessages } from "../../../ui/i18n"
import { useUpdatePluginState } from "../../../ui/plugin-state-hooks"
import { BirdWalk, birdClass } from "../birds/BirdWalk"
import { kit } from "../kit"
import { useAnchorName } from "../label/anchor-name"
import type { Workroom } from "../participant"
import { StandAt } from "../stand/anchors"
import { isNewNote, NOTE_STAND } from "./note-stand"

// 選んでいる送り先 room の鳥: 付ける先 anchor の上の辺へ飛んできて歩く（landed なら飛ばずに降りた所から）。降りたら、新しく書く伝言の landed に覚える（ほかのページから戻っても飛ばない）。
// leaving になったら飛び去り、飛び去ったら onGone を呼ぶ
export function RecipientBird({
  anchor,
  room,
  landed,
  leaving,
  onGone,
}: {
  anchor: Anchor
  room: Workroom
  landed: boolean
  leaving: boolean
  onGone: () => void
}) {
  const t = useMessages(kit)
  const update = useUpdatePluginState(kit, NOTE_STAND)
  const [arrival] = useState(landed ? ("none" as const) : ("fly" as const))
  useEffect(() => {
    update(now => (now !== NO_STATE && isNewNote(now) && now.landed !== room.id ? { ...now, landed: room.id } : now))
  }, [update, room.id])
  return (
    <StandAt anchor={anchor} side="edge" span edgePinned label={t("Note for {name}", { name: room.name })} through>
      <BirdWalk
        bird={room.bird}
        palette={room.palette}
        arrival={arrival}
        leaving={leaving}
        onGone={onGone}
        awayLabel={t("Show {name}", { name: useAnchorName(anchor) })}
      >
        {style => <span className={birdClass} style={style} data-recipient-bird />}
      </BirdWalk>
    </StandAt>
  )
}
