// タスクボードが描く物に、使い方のツアー「タスクボード」のランドマーク（index.ts）を付ける ref と、「ストーリーマップ」の物（map-landmarks.ts。ストーリーの地図の中の ref は map-refs.tsx）も含めた準備。
// 準備は、一覧を開く・最初に出ているタスクボードのボードを替える・ツアー用のストーリーを選ぶだけで、設定（出すプロジェクトのチェックなど）は変えない。
// いくつも並ぶ物（プロジェクトの行・題の帯のボタン・レーン・チケットカード）には、ツアー用のプロジェクトの物にだけ付ける（利用者のプロジェクトの物には付けず、準備も働かない）。
// スポットを離れると、入れた値のままなら前に戻す。ボードを替える・戻すのはブラウザの履歴に積まずに書き換える。
// コンテンツエリアにプロジェクトの画面を出すのは、スポットの view（tour/index.ts）
import { useMemo } from "react"
import { NO_STATE } from "../../../plugin-api"
import { useReadPluginState, useReplaceHistory, useResetPluginState, useSetPluginState } from "../../../plugin-api/ui"
import { NO_TOUR_DATA, putForLandmark, useLandmarkPrepare, useLandmarkRef } from "../../base/ui"
import { SHOWN_BOARD } from "../board"
import { kit } from "../kit"
import { LIST_OPEN } from "../project-list"
import type { Story } from "../story"
import { PROJECT_BOARD_SHOWN, type ShownBoard, STORY_MAP_SHOWN, shownBoardOf, withShownBoard } from "../story/shown"
import {
  BOARD_LANES_LANDMARK,
  BOARD_SWITCH_LANDMARK,
  LANE_MAXIMIZE_LANDMARK,
  LANE_SORT_LANDMARK,
  LANE_TITLE_LANDMARK,
  PROJECT_CHECK_LANDMARK,
  PROJECT_GRIP_LANDMARK,
  PROJECT_LIST_LANDMARK,
  PROJECT_SETTINGS_LANDMARK,
  STORY_MAP_LANDMARK,
  TASKBOARD_WHOLE_LANDMARK,
  TICKET_ADD_LANDMARK,
  TICKET_CARD_LANDMARK,
} from "."
import { TOUR_STORY } from "./data"
import {
  STORY_BOARD_LANDMARK,
  STORY_CARD_LANDMARK,
  STORY_FINISH_LANDMARK,
  STORY_MAP_SWITCH_LANDMARK,
  STORY_MAP_ZOOM_LANDMARK,
  STORY_NEW_LANDMARK,
  STORY_NUMBER_LANDMARK,
  STORY_PROGRESS_LANDMARK,
  STORY_PROMPT_LANDMARK,
  STORY_SIDE_LANDMARK,
} from "./map-landmarks"
import { useTourProject, useTourProjectMade } from "./useTourProject"

// biome-ignore lint/suspicious/noConfusingVoidType: 何も返さない ref と、片付けの関数を返す ref の両方を受ける
type Ref<E> = (el: E | null) => (() => void) | undefined | void

// 同じ要素に付ける ref をまとめた物。片付けの関数を返す ref はそれで、返さない ref は null を渡して外す
export function all<E>(...refs: readonly Ref<E>[]): (el: E) => () => void {
  return el => {
    const ends = refs.map(ref => ref(el) ?? (() => ref(null)))
    return () => {
      for (const end of ends) end()
    }
  }
}

// プロジェクトの一覧の ref: whole は一覧の根（一覧のランドマークと、一覧を開く準備）、check・grip はツアー用のプロジェクトの行のチェックとつまみ（無ければ undefined）
export function useProjectListTourRefs() {
  const readOpen = useReadPluginState(kit, LIST_OPEN)
  const setOpen = useSetPluginState(kit, LIST_OPEN)
  const touring = useTourProject() !== NO_TOUR_DATA
  const landmark = useLandmarkRef<HTMLElement>(PROJECT_LIST_LANDMARK.id)
  const show = () => putForLandmark(() => readOpen(), setOpen, true)
  const showRow = () => (touring ? show() : () => {})
  const open = useLandmarkPrepare<HTMLElement>(PROJECT_LIST_LANDMARK.id, show)
  const openCheck = useLandmarkPrepare<HTMLElement>(PROJECT_CHECK_LANDMARK.id, showRow)
  const openGrip = useLandmarkPrepare<HTMLElement>(PROJECT_GRIP_LANDMARK.id, showRow)
  const check = useLandmarkRef<HTMLInputElement>(PROJECT_CHECK_LANDMARK.id)
  const grip = useLandmarkRef<HTMLSpanElement>(PROJECT_GRIP_LANDMARK.id)
  return {
    whole: useMemo(() => all(landmark, open, openCheck, openGrip), [landmark, open, openCheck, openGrip]),
    check: touring ? check : undefined,
    grip: touring ? grip : undefined,
  }
}

// プロジェクトの画面の ref: whole はタスクボードの並びの根（プロジェクトが無ければ、その文の箱）、
// 最初に出ているタスクボード（first。無ければ undefined）の slot はその 1 枚の入れ物（ボードを替える準備を結ぶ）、settings・addTicket はツアー用のプロジェクトの題の帯の歯車と［＋ チケット］、switch は切り替え、mapSwitch はツアー用のプロジェクトの切り替えのストーリーの地図の区画、lanes はレーンの並び、map はストーリーの地図。
// stories は first のストーリー
export function useTaskboardTourRefs(first: string | undefined, stories: readonly Story[]) {
  const readShown = useReadPluginState(kit, SHOWN_BOARD)
  const setShown = useSetPluginState(kit, SHOWN_BOARD)
  const replaceHistory = useReplaceHistory()
  const made = useTourProjectMade()
  const touring = useTourProject() !== NO_TOUR_DATA
  const readStory = useReadPluginState(kit, TOUR_STORY)
  const setStory = useSetPluginState(kit, TOUR_STORY)
  const resetStory = useResetPluginState(kit, TOUR_STORY)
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
  const showLanes = () => (touring ? show(PROJECT_BOARD_SHOWN)() : () => {})
  const lanesPrepare = useLandmarkPrepare<HTMLDivElement>(BOARD_LANES_LANDMARK.id, show(PROJECT_BOARD_SHOWN))
  const titlePrepare = useLandmarkPrepare<HTMLDivElement>(LANE_TITLE_LANDMARK.id, showLanes)
  const sortPrepare = useLandmarkPrepare<HTMLDivElement>(LANE_SORT_LANDMARK.id, showLanes, LANE_MAXIMIZE_LANDMARK.id)
  const maximizePrepare = useLandmarkPrepare<HTMLDivElement>(LANE_MAXIMIZE_LANDMARK.id, showLanes)
  const cardPrepare = useLandmarkPrepare<HTMLDivElement>(TICKET_CARD_LANDMARK.id, showLanes)
  const mapPrepare = useLandmarkPrepare<HTMLDivElement>(STORY_MAP_LANDMARK.id, show(STORY_MAP_SHOWN))
  const showMap = () => (touring ? show(STORY_MAP_SHOWN)() : () => {})
  // ストーリーの地図を出し、story を選ぶ（右の枠が出る）
  const showStory = (story: "story" | "finished") => () => {
    if (made === NO_TOUR_DATA) return () => {}
    const restoreMap = showMap()
    const restoreStory = putForLandmark(readStory, v => (v === NO_STATE ? resetStory() : setStory(v)), made[story])
    return () => {
      restoreStory()
      restoreMap()
    }
  }
  const mapSwitchPrepare = useLandmarkPrepare<HTMLDivElement>(STORY_MAP_SWITCH_LANDMARK.id, showMap)
  const storyCardPrepare = useLandmarkPrepare<HTMLDivElement>(STORY_CARD_LANDMARK.id, showMap)
  const sidePrepare = useLandmarkPrepare<HTMLDivElement>(STORY_SIDE_LANDMARK.id, showStory("story"))
  const numberPrepare = useLandmarkPrepare<HTMLDivElement>(STORY_NUMBER_LANDMARK.id, showStory("story"))
  const promptPrepare = useLandmarkPrepare<HTMLDivElement>(STORY_PROMPT_LANDMARK.id, showStory("story"))
  const storyBoardPrepare = useLandmarkPrepare<HTMLDivElement>(STORY_BOARD_LANDMARK.id, showStory("story"))
  const progressPrepare = useLandmarkPrepare<HTMLDivElement>(STORY_PROGRESS_LANDMARK.id, showStory("story"))
  const finishPrepare = useLandmarkPrepare<HTMLDivElement>(STORY_FINISH_LANDMARK.id, showStory("finished"))
  const newPrepare = useLandmarkPrepare<HTMLDivElement>(STORY_NEW_LANDMARK.id, showMap)
  const zoomPrepare = useLandmarkPrepare<HTMLDivElement>(STORY_MAP_ZOOM_LANDMARK.id, showMap)
  const mapSwitch = useLandmarkRef<HTMLElement>(STORY_MAP_SWITCH_LANDMARK.id)
  const settings = useLandmarkRef<HTMLButtonElement>(PROJECT_SETTINGS_LANDMARK.id)
  const addTicket = useLandmarkRef<HTMLButtonElement>(TICKET_ADD_LANDMARK.id)
  return {
    mapSwitch: touring ? mapSwitch : undefined,
    whole: useLandmarkRef<HTMLDivElement>(TASKBOARD_WHOLE_LANDMARK.id),
    slot: useMemo(
      () =>
        all(
          lanesPrepare,
          titlePrepare,
          sortPrepare,
          maximizePrepare,
          cardPrepare,
          mapPrepare,
          mapSwitchPrepare,
          storyCardPrepare,
          sidePrepare,
          numberPrepare,
          promptPrepare,
          storyBoardPrepare,
          progressPrepare,
          finishPrepare,
          newPrepare,
          zoomPrepare,
        ),
      [
        lanesPrepare,
        titlePrepare,
        sortPrepare,
        maximizePrepare,
        cardPrepare,
        mapPrepare,
        mapSwitchPrepare,
        storyCardPrepare,
        sidePrepare,
        numberPrepare,
        promptPrepare,
        storyBoardPrepare,
        progressPrepare,
        finishPrepare,
        newPrepare,
        zoomPrepare,
      ],
    ),
    settings: touring ? settings : undefined,
    addTicket: touring ? addTicket : undefined,
    switch: useLandmarkRef<HTMLSpanElement>(BOARD_SWITCH_LANDMARK.id),
    lanes: useLandmarkRef<HTMLDivElement>(BOARD_LANES_LANDMARK.id),
    map: useLandmarkRef<HTMLDivElement>(STORY_MAP_LANDMARK.id),
  }
}

// ツアー用のプロジェクトの最初のレーンの ref（title はタイトル帯、sort・maximize はそのボタン、card は最初のチケットカード）
export function useLaneTourRefs() {
  return {
    title: useLandmarkRef<HTMLDivElement>(LANE_TITLE_LANDMARK.id),
    sort: useLandmarkRef<HTMLButtonElement>(LANE_SORT_LANDMARK.id),
    maximize: useLandmarkRef<HTMLButtonElement>(LANE_MAXIMIZE_LANDMARK.id),
    card: useLandmarkRef<HTMLDivElement>(TICKET_CARD_LANDMARK.id),
  }
}
