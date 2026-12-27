// ツアーのスポットを受けるアクションの、AI に見せる引数の説明: スクリーンが中に描くと名乗った、定義の無い画面の id を機能台帳から並べる
import { expect, test } from "bun:test"
import { z } from "zod"
import { aiSchema } from "../../../web/src/engine/ai-schema"
import { pageTypeShapes } from "../../../web/src/plugins/base/pages/page-shapes"
import { tourViewsAIDescription } from "../../../web/src/plugins/base/tour-run"
import { CORE_CATALOG } from "../../support"

const PROJECTS = "@matomezu/control-center:projects-area"

test("スクリーンの定義の無い画面だけを、描くスクリーンと並べる。名乗るスクリーンが無くても文になる", () => {
  const text = tourViewsAIDescription(CORE_CATALOG)
  expect(text).toContain(`${PROJECTS} (inside `)
  expect(text).not.toContain("@matomezu/base:library-screen")
  expect(tourViewsAIDescription({ screens: new Map() })).toBe(
    "No screen says it draws a view inside, for the view of a tour spot.",
  )
})

test("ツアーを受けるアクションとクエスチョンのページの形は、スポットを受けるフィールドにその説明を持ち、受ける形は変わらない", () => {
  const shapes = pageTypeShapes(CORE_CATALOG, "@matomezu/question:question")
  const offer = CORE_CATALOG.actions.get("@matomezu/tour:tour-offer")
  const ask = CORE_CATALOG.actions.get("@matomezu/question:question-ask")
  const shown = {
    offer: offer?.describeArgs?.(CORE_CATALOG),
    ask: ask?.describeArgs?.(CORE_CATALOG),
    pageAdd: shapes.fields.add,
    pageUpdate: shapes.fields.update,
  }
  for (const [where, schema] of Object.entries(shown)) {
    const says = schema ? JSON.stringify(aiSchema(schema, CORE_CATALOG)).split(`${PROJECTS} (inside `).length - 1 : 0
    expect({ where, says }).toEqual({ where, says: 1 })
  }
  // 説明を除けば、受ける形と同じ
  const bare = (schema: unknown) =>
    JSON.stringify(z.toJSONSchema(schema as z.ZodType, { io: "input" }), (k, v) =>
      k === "description" ? undefined : v,
    )
  expect(bare(shown.offer)).toBe(bare(offer?.args))
  expect(bare(shown.ask)).toBe(bare(ask?.args))
})
