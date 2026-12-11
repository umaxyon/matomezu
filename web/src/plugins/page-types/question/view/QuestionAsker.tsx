// クエスチョンを問うた AI と、その作業: 問うたワークルーム（シートの workroom）の鳥の顔と、クエスチョンの在るワーカーブックの作業のレコードの短く呼ぶ名前（チケットなら M-0324）を並べる。
// named なら、短く呼ぶ名前のあとに、同じ色で作業のレコードの名前（チケットの題）を続ける。
// 乗せると、ワークルームの名前を出す。ワークルームが無い（まだ問われていない・消えた）なら鳥を、作業のレコードの名前が引けないなら名前を描かず、どちらも無ければ何も描かない
import type { SubjectId } from "../../../../plugin-api"
import { useRecords } from "../../../../plugin-api/ui"
import { BirdFaceView, OneLineText, useBookWork } from "../../../base/ui"
import styles from "./QuestionView.module.css"

const WORKROOM = "@matomezu/base:workroom" satisfies SubjectId
const FACE = 20

// 問うたワークルームの id から、そのワークルームの記録（無ければ undefined）
function useWorkroom(id: string | undefined) {
  const rooms = useRecords(WORKROOM, { where: [] })
  return id === undefined ? undefined : rooms.find(r => r.id === id)
}

export function QuestionAsker({
  book,
  workroom,
  named = false,
  className,
}: {
  book: string
  workroom: string | undefined // 問うたワークルームの id（まだ問われていなければ undefined）
  named?: boolean // 作業のレコードの名前（チケットの題）も出すか
  className?: string
}) {
  const room = useWorkroom(workroom)
  const work = useBookWork(book)
  const label = work.subject === "" ? "" : named && work.name !== "" ? `${work.label} ${work.name}` : work.label
  if (!room && label === "") return null
  return (
    <div className={`${styles.asker} ${className ?? ""}`} title={room?.name} data-question-asker>
      {room && (
        <span className={styles.askerBird}>
          <BirdFaceView bird={room.bird} {...(room.palette ? { palette: room.palette } : {})} size={FACE} />
        </span>
      )}
      {label !== "" && <OneLineText className={styles.askerWork} text={label} />}
    </div>
  )
}

// 問うたワークルーム workroom の鳥の顔だけ（相談の答えの左に出す。ワークルームが無ければ何も描かない）
export function AskerFace({ workroom }: { workroom: string }) {
  const room = useWorkroom(workroom)
  if (!room) return null
  return <BirdFaceView bird={room.bird} {...(room.palette ? { palette: room.palette } : {})} size={24} />
}
