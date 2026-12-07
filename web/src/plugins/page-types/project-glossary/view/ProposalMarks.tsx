// 用語提案の見た目の、一覧・カード・確認ダイアログが同じに描く物: 提案の種類の札と、提案を出したワークルームの鳥の顔
import { useMessages, useRecords } from "../../../../plugin-api/ui"
import { BirdFaceView } from "../../../base/ui"
import { kit } from "../kit"
import { type ProposalItem, type TermProposal, WORKROOM_SUBJECT } from "../proposal"
import styles from "./ProposalsScreen.module.css"

const CHANGE_TITLES = {
  add: "change add",
  edit: "change edit",
  remove: "change remove",
  ban: "change ban",
} as const satisfies Record<ProposalItem["change"], string>

// 提案の種類の札
export function ChangeBadge({ change }: { change: ProposalItem["change"] }) {
  const t = useMessages(kit)
  return (
    <span className={styles.badge} data-change={change}>
      {t(CHANGE_TITLES[change])}
    </span>
  )
}

// 提案を出したワークルームの鳥の顔（ワークルームが消えていれば描かない）
export function SourceFace({ proposal, size }: { proposal: TermProposal; size: number }) {
  const room = useRecords(WORKROOM_SUBJECT, { where: [] }).find(r => r.id === proposal.workroom)
  return room ? (
    <BirdFaceView bird={room.bird} {...(room.palette ? { palette: room.palette } : {})} size={size} />
  ) : null
}
