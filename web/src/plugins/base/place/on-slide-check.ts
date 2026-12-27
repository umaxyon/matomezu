// 形だけの並び（slide）の、台帳アセンブルのときの確かめ: ページのタイプの slide.allowed は、ケイパビリティ on-slide を持つ形だけ。
// slide.scaled（中身ごと拡大して描く形）は、大きさを項目に写さない形（resizedTo を持たない形）だけ
import type { CatalogCheckDef } from "../../../core/core-catalog"
import { problem } from "../../../core/errors"
import { kit } from "../kit"
import { writesSize } from "./size"

const ON_SLIDE = kit.name("on-slide")

export const ON_SLIDE_CHECK: CatalogCheckDef = catalog =>
  [...catalog.pageTypes.values()].flatMap(t =>
    (t.slide?.allowed ?? [])
      .filter(id => {
        const def = catalog.items.get(id)
        return def?.kind === "shape" && !def.capabilities.includes(ON_SLIDE)
      })
      .map(id => problem("E134", { id: t.id, ref: id, capability: ON_SLIDE }))
      .concat(
        (t.slide?.scaled?.items ?? [])
          .filter(id => writesSize(catalog, id))
          .map(id => problem("E435", { id: t.id, ref: id })),
      ),
  )
