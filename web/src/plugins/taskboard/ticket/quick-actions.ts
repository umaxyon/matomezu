// チケットのワンタッチ操作（base の quickActions に答える）: 管理者経由は、振る・担当を外す・レーンを移す・閉じる（完了のレーンに無い物だけ）を頼む伝言。
// 個別指示は、選んだワークルームを担当にする・担当から外す（ticket-update の assigneesAdd・assigneesRemove）と、レーンを移す（lane）。
// 作業中のレーンで最後の担当を外すときは、移すレーン（作業中でも完了でもないレーンと未分類）か、このままかを選ぶ

import { NO_RECORD } from "../../../plugin-api"
import type { QuickActions, QuickPerform } from "../../base"
import { recordIn } from "../../base"
import { kit } from "../kit"
import { inDoneLane, inWorkingLane, PROJECT, type Project, takesAssignees, UNSORTED } from "../project"
import type { TicketRecord } from "./ticket"

const UPDATE = kit.name("ticket-update")

// プロジェクトのレーンのうち、keep に通る物を、選ぶ物の並びにした物（未分類は最後）
const laneOptions = (project: Project, keep: (lane: string) => boolean) => [
  ...project.lanes.flatMap(l => (l.kind === "lane" && keep(l.id) ? [{ label: l.name, args: { lane: l.id } }] : [])),
  ...(keep(UNSORTED) ? [{ label: { message: kit.message("Unsorted") }, args: { lane: UNSORTED } }] : []),
]

// 読めないチケットの、ボタンの無い物
const NO_BUTTONS: QuickActions = { admin: [], record: [], workroom: () => [], role: () => undefined }

export function ticketQuickActions(
  ticket: TicketRecord | typeof NO_RECORD,
  read: { record(subject: string, id: string): unknown },
): QuickActions {
  if (ticket === NO_RECORD) return NO_BUTTONS
  const t = ticket
  const got = recordIn(read, PROJECT, t.project)
  const project = got === NO_RECORD ? undefined : got
  const done = project !== undefined && !takesAssignees(project, t.lane)
  const closed = project !== undefined && inDoneLane(project, t.lane)
  const admin = [
    ...(t.assignees.length === 0 ? [{ label: kit.message("Please assign this ticket"), hands: true as const }] : []),
    ...(t.assignees.length > 0 ? [{ label: kit.message("Please take the assignees off this ticket") }] : []),
    { label: kit.message("Please move this ticket to another lane") },
    ...(closed ? [] : [{ label: kit.message("Please close this ticket") }]),
  ]
  const move: QuickPerform = {
    label: kit.message("Move to lane"),
    action: UPDATE,
    choose: {
      title: kit.message("Move to lane"),
      options: project ? laneOptions(project, lane => lane !== t.lane && !inDoneLane(project, lane)) : [],
    },
  }
  const workroom = (w: string): readonly QuickPerform[] => {
    if (!t.assignees.includes(w))
      return [
        {
          label: kit.message("Assign"),
          action: UPDATE,
          args: { assigneesAdd: [w] },
          hands: true,
          ...(done && { refused: kit.message("A completed ticket takes no assignees") }),
        },
      ]
    const last = t.assignees.length === 1 && project !== undefined && inWorkingLane(project, t.lane)
    if (!last) return [{ label: kit.message("Unassign"), action: UPDATE, args: { assigneesRemove: [w] } }]
    return [
      {
        label: kit.message("Unassign"),
        action: UPDATE,
        choose: {
          title: kit.message("Lane to move the ticket to"),
          options: [
            ...laneOptions(project, lane => !inWorkingLane(project, lane) && !inDoneLane(project, lane)).map(o => ({
              ...o,
              args: { ...o.args, assigneesRemove: [w] },
            })),
            { label: { message: kit.message("Keep the lane") }, args: { assigneesRemove: [w] } },
          ],
        },
      },
    ]
  }
  const role = (w: string) => (t.assignees.includes(w) ? kit.message("Assignee") : undefined)
  return { admin, record: [move], workroom, role }
}
