import { NO_PAGE, NOTHING_OPENED, shownPageId } from "../core/stage"
import { stageIn } from "../core/window"
import type { MatomezuInstance } from "../store/instance"

// インスタンスのステージ stage で開いているブックとページの id（何も開いていない・無いステージなら null）。テストが、開いた物を確かめるのに使う
export const openedIn = (
  instance: Pick<MatomezuInstance, "state">,
  stage = "s1",
): { book: string; page: string | null } | null => {
  const opened = stageIn(instance.state.getState().window, stage)?.opened
  if (opened === undefined || opened === NOTHING_OPENED) return null
  const page = shownPageId(opened)
  return { book: opened.outermost.id, page: page === NO_PAGE ? null : page }
}
