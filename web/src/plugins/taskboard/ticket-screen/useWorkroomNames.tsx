// チケット履歴を見せる所（チケットスクリーン・ワークルームの枠）が引く、ワークルームの名前（行が名指すワークルームを名前で見せる）と鳥（問うたワークルーム）
import { useMemo } from "react"
import { useRecords } from "../../../plugin-api/ui"
import { type By, byRoom, WORKROOM_SUBJECT } from "../by"

export function useWorkroomNames() {
  const workrooms = useRecords(WORKROOM_SUBJECT, { where: [] })
  return useMemo(
    () => ({
      workrooms,
      workroomNames: Object.fromEntries(workrooms.map(w => [w.id, w.name])) as Readonly<Record<string, string>>,
      birdOf: (room: string): By | undefined => {
        const w = workrooms.find(r => r.id === room)
        return w ? byRoom(w) : undefined
      },
    }),
    [workrooms],
  )
}
