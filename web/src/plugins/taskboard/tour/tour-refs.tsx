// タスクボードが描く物に、使い方のツアー「タスクボード」のランドマーク（index.ts）を付ける ref と、その準備。
// 準備は、コンテンツエリアにプロジェクトの画面を出す・一覧を開く・最初に出ているタスクボードのボードを替えるだけで、設定（出すプロジェクトのチェックなど）は変えない。
// 一覧を開くのとボードを替えるのは、スポットを離れると、入れた値のままなら前に戻す。どれもブラウザの履歴に積まずに書き換える
import { useMemo } from "react"
import { useReadPluginState, useReplaceHistory, useSetPluginState } from "../../../plugin-api/ui"
import { putForLandmark, useLandmarkPrepare, useLandmarkRef } from "../../base/ui"
import { SHOWN_BOARD } from "../board"
import { kit } from "../kit"
import { LIST_OPEN } from "../project-list"
import type { Story } from "../story"
import { PROJECT_BOARD_SHOWN, type ShownBoard, STORY_MAP_SHOWN, shownBoardOf, withShownBoard } from "../story/shown"
import { useShowProjectsArea } from "../useShowProjectsArea"
import {
  BOARD_LANES_LANDMARK,
  BOARD_SWITCH_LANDMARK,
  PROJECT_LIST_LANDMARK,
  STORY_MAP_LANDMARK,
  TASKBOARD_WHOLE_LANDMARK,
} from "."

type Ref<E> = (el: E | null) => void

function all<E>(...refs: readonly Ref<E>[]): Ref<E> {
  return el => {
    for (const ref of refs) ref(el)
  }
}

// プロジェクトの一覧の根に付ける ref: 一覧のランドマークと、一覧を開く準備と、プロジェクトの画面を出す準備（一覧は、コンテンツエリアが何を出していても見えている）。
// プロジェクトの画面を出す準備は戻さない（あとのスポットがプロジェクトの画面を指すため。コンテンツエリアの前の画面は読めない）
export function useProjectListTourRef(): Ref<HTMLElement> {
  const readOpen = useReadPluginState(kit, LIST_OPEN)
  const setOpen = useSetPluginState(kit, LIST_OPEN)
  const replaceHistory = useReplaceHistory()
  const showProjects = useShowProjectsArea()
  const landmark = useLandmarkRef<HTMLElement>(PROJECT_LIST_LANDMARK.id)
  const open = useLandmarkPrepare<HTMLElement>(PROJECT_LIST_LANDMARK.id, () =>
    putForLandmark(
      () => readOpen(),
      v => {
        replaceHistory()
        setOpen(v)
      },
      true,
    ),
  )
  const projects = useLandmarkPrepare<HTMLElement>(TASKBOARD_WHOLE_LANDMARK.id, () => {
    replaceHistory()
    showProjects()
    return () => {}
  })
  return useMemo(() => all(landmark, open, projects), [landmark, open, projects])
}

// プロジェクトの画面の ref: whole はタスクボードの並びの根（プロジェクトが無ければ、その文の箱）、
// 最初に出ているタスクボード（first。無ければ undefined）の slot はその 1 枚の入れ物（ボードを替える準備を結ぶ）、switch は切り替え、lanes はレーンの並び、map はストーリーの地図。
// stories は first のストーリー
export function useTaskboardTourRefs(first: string | undefined, stories: readonly Story[]) {
  const readShown = useReadPluginState(kit, SHOWN_BOARD)
  const setShown = useSetPluginState(kit, SHOWN_BOARD)
  const replaceHistory = useReplaceHistory()
  // first のタスクボードに board を出す（もう出していれば何もしない）。出していない物を替えるのは、first の分だけ
  const show = (board: ShownBoard) => () => {
    if (first === undefined) return () => {}
    const now = readShown()
    if (shownBoardOf(now[first], stories).kind === board.kind) return () => {}
    return putForLandmark(
      () => readShown(),
      v => {
        replaceHistory()
        setShown(v)
      },
      withShownBoard(now, first, board),
    )
  }
  const lanesPrepare = useLandmarkPrepare<HTMLDivElement>(BOARD_LANES_LANDMARK.id, show(PROJECT_BOARD_SHOWN))
  const mapPrepare = useLandmarkPrepare<HTMLDivElement>(STORY_MAP_LANDMARK.id, show(STORY_MAP_SHOWN))
  return {
    whole: useLandmarkRef<HTMLDivElement>(TASKBOARD_WHOLE_LANDMARK.id),
    slot: useMemo(() => all(lanesPrepare, mapPrepare), [lanesPrepare, mapPrepare]),
    switch: useLandmarkRef<HTMLSpanElement>(BOARD_SWITCH_LANDMARK.id),
    lanes: useLandmarkRef<HTMLDivElement>(BOARD_LANES_LANDMARK.id),
    map: useLandmarkRef<HTMLDivElement>(STORY_MAP_LANDMARK.id),
  }
}
