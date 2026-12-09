// slide プラグインの台帳アセンブルのときの確かめ: ページのタイプの slide.allowed は、ケイパビリティ ON_SLIDE を持つ形だけ。
// slide.scaled（中身ごと拡大して描く形）は、大きさを項目に写さない形（base の resizedTo を持たない形）だけ
import { type CatalogCheckDef, problem } from "../../../plugin-api/builtin"
import { writesSize } from "../../base"
import { ON_SLIDE } from "./slide"

export const ON_SLIDE_CHECK: CatalogCheckDef = catalog =>
  [...catalog.pageTypes.values()].flatMap(t =>
    (t.slide?.allowed ?? [])
      .filter(id => {
        const def = catalog.items.get(id)
        return def?.kind === "shape" && !def.capabilities.includes(ON_SLIDE)
      })
      .map(id => problem("E134", { id: t.id, ref: id, capability: ON_SLIDE }))
      .concat(
        Object.keys(t.slide?.scaled ?? {})
          .filter(id => writesSize(catalog, id))
          .map(id => problem("E435", { id: t.id, ref: id })),
      ),
  )
