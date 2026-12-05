// 横断検索のチケットの絞りを読むフック: 窓のプラグイン状態の絞りを、選んだあとで閉じられたプロジェクトの選びを外して読む
import { NO_STATE } from "../../../plugin-api"
import { usePluginState, useRecords } from "../../../plugin-api/ui"
import { withoutClosedChoices } from "../board/shown"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { TICKET_FILTER } from "."
import type { TicketFilter } from "./filter"

export function useTicketFilter(): TicketFilter | typeof NO_STATE {
  const filter = usePluginState(kit, TICKET_FILTER)
  const projects = useRecords(PROJECT.id, { where: [] })
  return filter === NO_STATE ? filter : withoutClosedChoices(filter, projects)
}
