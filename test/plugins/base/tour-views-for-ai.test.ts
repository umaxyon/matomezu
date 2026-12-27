// ツアーのスポットを受けるアクションの、AI に見せる引数の説明: スクリーンが中に描くと名乗った、定義の無い画面の id を機能台帳から並べる
import { expect, test } from "bun:test"
import type { z } from "zod"
import { tourViewsForAI } from "../../../web/src/plugins/base/tour-run"
import { CORE_CATALOG } from "../../support"

const PROJECTS = "@matomezu/control-center:projects-area"

test("スクリーンの定義の無い画面だけを、描くスクリーンと並べる。名乗るスクリーンが無くても文になる", () => {
  const text = tourViewsForAI(CORE_CATALOG)
  expect(text).toContain(`${PROJECTS} (inside `)
  expect(text).not.toContain("@matomezu/base:library-screen")
  expect(tourViewsForAI({ screens: new Map() })).toBe(
    "No screen says it draws a view inside, for the view of a tour spot.",
  )
})

test("ツアーを受けるアクションとクエスチョンのページの形は、その説明を持ち、受ける形は変わらない", () => {
  for (const id of ["@matomezu/tour:tour-offer", "@matomezu/question:question-ask"]) {
    const action = CORE_CATALOG.actions.get(id)
    const shown = action?.describeArgs?.(CORE_CATALOG)
    expect({ id, says: shown?.description?.includes(PROJECTS) }).toEqual({ id, says: true })
    expect(shown).toHaveProperty("shape", (action?.args as z.ZodObject | undefined)?.shape)
  }
})
