// 翻訳で絵の幅が変わっても、囲みの縁と絵の中心がずれず、サービス名が途中で折れない。
import { expect, test } from "bun:test"
import "../../../../web/src/engine/engine"
import { type ItemPage, walkShapes } from "../../../../web/src/core/placed"
import { itemAiBrokenWords } from "../../../../web/src/plugins/base/ai-look/broken-words"
import { examplePage, examplesOf } from "../../../../web/src/plugins/base/examples"
import { settleEdges } from "../../../../web/src/plugins/base/place/edge"
import { AWS_API_EXAMPLE, AWS_WEB_EXAMPLE } from "../../../../web/src/plugins/page-types/drawing/examples-aws"
import { CORE_CATALOG } from "../../../support"

for (const lang of CORE_CATALOG.languages.keys()) {
  test(`AWS の作例の折り返しと VPC の縁の配置（${lang}）`, () => {
    for (const def of [AWS_API_EXAMPLE, AWS_WEB_EXAMPLE]) {
      const example = examplesOf(CORE_CATALOG).find(e => e.def === def)
      expect(example).toBeDefined()
      const page = examplePage(CORE_CATALOG, example!, lang) as unknown as ItemPage
      expect(itemAiBrokenWords(CORE_CATALOG, page)).toEqual([])
      if (def === AWS_WEB_EXAMPLE) {
        const attached = walkShapes(page).filter(s => s.shape.edgeAttachment)
        expect(attached.map(s => s.shape.id)).toEqual(["gateway", "vpn"])
        expect(settleEdges(CORE_CATALOG, page)).toEqual(page)
      }
    }
  })
}
