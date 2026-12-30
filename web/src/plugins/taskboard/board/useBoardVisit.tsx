// ボードで見る入り口（ワークルームの枠の［ボードで見る］と履歴の行のチケットの番号・参加者の行の照準）の、押せるかと押したときの動き: コントロールセンターのコンテンツエリアを
// プロジェクトの画面にしてから（書庫・郵便箱の画面ではタスクボードが隠れているため）、ワークルームの鳥をチケットカードへ見に行かせる。
// 画面の替えはコントロールセンターのコードを読まず、画面の場所に入れる宣言 content-area の id と値で土台に頼む（同じ値なら何も起きない）。
// チケットカードがボードに出ない（未分類が出ていない・プロジェクトかチケットが無い・プロジェクトを閉じた）なら押せない。タスクボードがストーリーの地図か、そのチケットの無いストーリーのボードを見せていれば、プロジェクトボードにする（チケットカードが見えるように）
import { NO_RECORD } from "../../../plugin-api"
import { useRecord, useRecords, useSetPluginState, useUpdatePluginState } from "../../../plugin-api/ui"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { withTicketsShown } from "../story/shown"
import { TICKET } from "../ticket"
import { useShowProjectsArea } from "../useShowProjectsArea"
import { CARD_VISIT, SHOWN_BOARD } from "."
import { hasCard, orderedProjects, shownProjects } from "./shown"
import { useBoardSettings } from "./useBoardSettings"
import { canVisit } from "./visit"

export interface BoardVisit {
  can: boolean
  visit: () => void
}

// ワークルーム workroom の鳥を、プロジェクト project のチケット ticket のチケットカードへ
export function useBoardVisit(workroom: string, ticket: string, project: string): BoardVisit {
  const projects = useRecords(PROJECT.id, { where: [] })
  const settings = useBoardSettings()
  const setVisit = useSetPluginState(kit, CARD_VISIT)
  const showProjectsArea = useShowProjectsArea()
  const updateShownBoards = useUpdatePluginState(kit, SHOWN_BOARD)
  const record = useRecord(TICKET.id, ticket)
  const story = record === NO_RECORD ? undefined : record.story
  const ordered = orderedProjects(projects, settings.order) // ボードに出ない、閉じたプロジェクトと試験用プロジェクトは入らない
  const owner = ordered.find(p => p.id === project)
  const shown = shownProjects(ordered, settings.shown).map(p => p.id)
  return {
    can:
      record !== NO_RECORD &&
      owner !== undefined &&
      hasCard(owner, record) &&
      canVisit(shown, project, settings.canChange),
    visit: () => {
      showProjectsArea()
      updateShownBoards(now => withTicketsShown(now, [{ project, story }]))
      setVisit({ seq: Date.now(), ticket, workroom, phase: "seeking" })
    },
  }
}
