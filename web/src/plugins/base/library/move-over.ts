// 上書きの移動の計算（entry-move-over が行う事と、AI が頼むときに変わる所を答える事の、両方が使う）
import { placeOf } from "../../../core/entries"
import type { Naming } from "../../../core/entry-titles"
import type { Library } from "../../../core/folders"
import { idInText } from "../../../core/id-in-text"
import { isMoveRefusal } from "../utils/placed-entry"
import {
  isNotOverwritten,
  MOVES,
  moveDeclined,
  moveIntoCheck,
  notMovedIntoDeclined,
  overwriteDeclined,
  overwritten,
  REPLACES_NOTHING,
} from "./entries"
import { carriedEntry, type EntryMoved, movedWithBinders, NEW_BINDER } from "./moves"

export interface MoveOver {
  entry: string
  into: string
  index?: number
  replaces?: string
}

// 先のフォルダの同じ名前の物（replaces）を消した書庫 cleared と、そこへ動かした結果。できなければ、AI への断り
export function movedOver(
  library: Library,
  { entry, into, index, replaces = REPLACES_NOTHING }: MoveOver,
  naming: Naming,
  newId: () => string,
): (EntryMoved & { cleared: Library }) | { declined: string } {
  const { catalog } = naming
  const why = moveIntoCheck(catalog, library, entry, into)
  if (why !== MOVES) return notMovedIntoDeclined(why, entry, into)
  const carried = carriedEntry(catalog, library, entry, into)
  if (!carried) return { declined: `entry: ${idInText(entry)} is not in any folder` }
  const move = (cleared: Library) => {
    const done = movedWithBinders(catalog, cleared, entry, into, index, naming, newId)
    return isMoveRefusal(done) ? moveDeclined(done, entry, into) : { ...done, cleared }
  }
  // 作るバインダの名前は重なりに番号を付けるので、消す物は無い（entry-move と同じ結果）
  if (carried === NEW_BINDER)
    return replaces === REPLACES_NOTHING
      ? move(library)
      : {
          declined: `replaces: moving ${idInText(entry)} into ${idInText(into)} makes a new binder with a free title, which replaces nothing, so replaces is not taken`,
        }
  if (placeOf(library.folders, carried.id)?.holder.id === into)
    return {
      declined: `into: ${idInText(carried.id)} is in ${idInText(into)} already, so nothing is replaced (to change its position, use entry-move)`,
    }
  const cleared = overwritten(library, carried.kind, carried.id, into, replaces, naming)
  return isNotOverwritten(cleared) ? overwriteDeclined(cleared, carried.id, into, replaces) : move(cleared)
}
