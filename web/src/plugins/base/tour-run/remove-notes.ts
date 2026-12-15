// ツアーの場面で練習用の AI に送った伝言を消す（本物では、AI が読んだ伝言を常駐が消す。窓の中だけの伝言は、常駐が消せない）
import type { Annotation } from "../../../core/annotation"
import type { ActionOn } from "../../../core/def/action"
import type { MatomezuInstance } from "../../../store/instance"
import type { MatomezuState } from "../../../store/state"
import { NOTE, NOTE_REMOVE } from "../note"
import { TourAISchema } from "../participant/tour-ai"
import { lastMade, NOT_MADE } from "../usage-tour/usage-tour"
import type { TourMade } from "./tour-data"

type Places = Pick<MatomezuState, "annotations" | "recordAnnotations" | "bookAnnotations">

// 練習用の AI（ツアー用データ made の中の物）宛ての伝言を、全部消す
export function removeTourNotes(instance: Pick<MatomezuInstance, "actions">, state: Places, made: TourMade) {
  const ai = lastMade(made, TourAISchema)
  if (ai === NOT_MADE) return
  const places: [ActionOn, readonly Annotation[]][] = [
    ...Object.entries(state.annotations).map(([page, its]): [ActionOn, readonly Annotation[]] => [{ page }, its]),
    ...Object.entries(state.bookAnnotations).map(([book, its]): [ActionOn, readonly Annotation[]] => [{ book }, its]),
    ...Object.entries(state.recordAnnotations).flatMap(([subject, records]) =>
      Object.entries(records).map(([record, its]): [ActionOn, readonly Annotation[]] => [{ record, subject }, its]),
    ),
  ]
  for (const [on, annotations] of places)
    for (const a of annotations)
      if (a.annotation === NOTE.id && (a.props as { workroom?: string }).workroom === ai.workroom)
        instance.actions.performById(NOTE_REMOVE.id, { note: a.id }, on)
}
