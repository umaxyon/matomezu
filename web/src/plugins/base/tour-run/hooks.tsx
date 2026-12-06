// ツアーを始めるフック。始めると窓に 1 つだけ出す（見せている間に始めれば、前のツアーは見たところまでで終わる）
import { useCallback } from "react"
import { NO_STAGE, NOTHING_OPENED, openedEntry } from "../../../core/stage"
import { currentScreen, currentStageOf, stageIn } from "../../../core/window"
import type { OpenTo } from "../../../store/actions"
import { useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useReadState } from "../../../ui/store-context"
import { kit } from "../kit"
import type { TourSpot } from "./spot"
import { NOTHING_TO_REOPEN, type StartPlace, TOUR_RUN } from "./state"

// ツアーを始める関数: 名 key（終わりを知るときに見分ける）と、スポットの並び spots。今の場所を、戻る先として覚える
export function useStartTour(): (key: string, spots: readonly TourSpot[]) => void {
  const read = useReadState()
  const set = useSetPluginState(kit, TOUR_RUN)
  return useCallback(
    (key, spots) => {
      if (spots.length === 0) return
      set({ key, spots, at: 0, seen: 1, from: startPlaceOf(read().window) })
    },
    [read, set],
  )
}

function startPlaceOf(win: Parameters<typeof currentScreen>[0] & Parameters<typeof stageIn>[0]): StartPlace {
  const screen = currentScreen(win)
  const stage = currentStageOf(screen)
  const opened = stage === NO_STAGE ? undefined : stageIn(win, stage)?.opened
  const entry = openedEntry(opened)
  const page = opened !== undefined && opened !== NOTHING_OPENED && opened.kind === "page" ? opened.page : undefined
  return { screen: screen.id, stage, to: entry ? openToOf(entry, page) : NOTHING_TO_REOPEN }
}

function openToOf(entry: { kind: "book" | "page" | "binder"; id: string }, page: string | undefined): OpenTo {
  if (entry.kind === "book") return { to: "book", book: entry.id, ...(page ? { page } : {}) }
  if (entry.kind === "binder") return { to: "binder", binder: entry.id, ...(page ? { page } : {}) }
  return { to: "page", page: entry.id }
}
