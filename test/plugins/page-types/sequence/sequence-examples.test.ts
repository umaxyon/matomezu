// シーケンス図の作例: 名前は選べるどの言語でも … で切れず、箱の代わりの絵はどれも機能台帳に在る
// （無い絵の id もページは残して枠だけで描くので、書き間違いをここで見つける）
import { expect, test } from "bun:test"
import "../../../../web/src/engine/engine"
import { examplePage, examplesOf } from "../../../../web/src/plugins/base/examples"
import { sequenceAiTruncated } from "../../../../web/src/plugins/page-types/sequence/ai"
import { pictureProblem } from "../../../../web/src/plugins/page-types/sequence/picture"
import { SEQUENCE } from "../../../../web/src/plugins/page-types/sequence/sequence"
import { sequenceOf } from "../../../../web/src/plugins/page-types/sequence/steps"
import { CORE_CATALOG } from "../../../support"

const EXAMPLES = examplesOf(CORE_CATALOG).filter(e => e.type === SEQUENCE.id)

for (const lang of CORE_CATALOG.languages.keys())
  test(`作例の名前は ${lang} で切れない`, () => {
    const cut = EXAMPLES.flatMap(e =>
      sequenceAiTruncated(CORE_CATALOG, examplePage(CORE_CATALOG, e, lang)).map(t => [e.def.id, t.id]),
    )
    expect(cut).toEqual([])
  })

test("作例のライフラインの絵は、どれも機能台帳に在る", () => {
  const pictures = EXAMPLES.flatMap(e =>
    (sequenceOf(examplePage(CORE_CATALOG, e, "en"))?.lifelines ?? []).flatMap(l => l.picture ?? []),
  )
  expect(pictures.length).toBeGreaterThan(0)
  expect(pictures.map(p => pictureProblem(CORE_CATALOG, p)).filter(p => p !== null)).toEqual([])
})
