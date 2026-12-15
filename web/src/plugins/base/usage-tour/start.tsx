// 使い方のツアーを、値の id で始めるフック: 値の文の鍵を利用者の言語の文にし、スポットの並びかツアーの場面の並びとして見せる。
// 使い方のツアーのダイアログと、ようこそのダイアログが使う
import { useCallback } from "react"
import { isVisitor } from "../../../core/actor"
import type { MessageKey } from "../../../core/catalog"
import { enumValuesOf } from "../../../core/enum"
import { useMessages } from "../../../ui/i18n"
import { useActor, useCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { useStartSceneTour, useStartUsageTour } from "../tour-run/hooks"
import type { ShownScene } from "../tour-run/scenes"
import type { ShownSpot } from "../tour-run/spot"
import type { TourMade } from "../tour-run/tour-data"
import {
  isSceneTour,
  MadeBookSchema,
  MadeScreenSchema,
  USAGE_TOUR,
  type UsageScene,
  type UsageSpot,
  type UsageTourData,
} from "./usage-tour"

// スポット s を見せる前に開く、ツアー用データのアクションが返した物 made の中のブックかスクリーン（無ければ undefined）
function openedOf(s: UsageSpot, made: TourMade): ShownSpot["opens"] {
  if (s.madeScreen !== undefined) return MadeScreenSchema.safeParse(made[s.madeScreen]).data
  const book = s.madeBook === undefined ? undefined : MadeBookSchema.safeParse(made[s.madeBook]).data
  return book && { book: book.book, ...(book.page === undefined ? {} : { page: book.page }) }
}

// 使い方のツアーの値 id を始める関数（値が無ければ何もしない）
export function useStartTourValue(): (id: string) => void {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const startSpots = useStartUsageTour()
  const startScenes = useStartSceneTour()
  const visitor = isVisitor(useActor())
  return useCallback(
    id => {
      const value = enumValuesOf(catalog, USAGE_TOUR.id).find(v => v.id === id)
      if (!value) return
      const data = value.data as UsageTourData
      // 文は、値を足したプラグインの文言の鍵
      const say = (key: string) => t(key as MessageKey)
      if (isSceneTour(data)) {
        if (visitor) return // ビジターの窓は、窓の中だけの書き込みを始めない
        const { title, text, ...rest } = data.ending
        startScenes(
          {
            key: id,
            tour: id,
            title: say(value.title),
            scenes: data.scenes.map(s => shownScene(s, say)),
            ending: { ...rest, title: say(title), text: say(text) },
          },
          data.tourData,
        )
        return
      }
      const shown = (s: UsageSpot, made: TourMade): ShownSpot => {
        const opens = openedOf(s, made)
        return {
          text: say(s.text),
          ...(s.landmark !== undefined ? { landmark: s.landmark } : {}),
          ...(s.view !== undefined ? { view: s.view } : {}),
          ...(opens ? { opens } : {}),
          ...(s.picture !== undefined && !opens ? { picture: s.picture } : {}),
        }
      }
      startSpots(
        id,
        made => data.spots.map(s => shown(s, made)),
        undefined,
        data.tourData === undefined || visitor ? undefined : { tour: id, actions: data.tourData },
      )
    },
    [t, catalog, startSpots, startScenes, visitor],
  )
}

// ツアーの場面 s の文の鍵を、say で利用者の言語の文にした物
const shownScene = (s: UsageScene, say: (key: string) => string): ShownScene => ({
  ...s,
  step: say(s.step),
  title: say(s.title),
  text: say(s.text),
  presses: s.presses.map(p => ({ ...p, text: say(p.text) })),
  after: s.after ?? [],
  result: { ...s.result, title: say(s.result.title), text: say(s.result.text) },
})
