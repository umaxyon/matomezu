// シーケンス図のページのフィールドの受け方（base の page-add・page-update が使う）: 作るときは、ライフラインに key（この中だけの名前）を付けて受け、
// シーケンスステップの from・to はその key で指す。全部に id を振って書き、振った id を返す（ライフラインは key と id の対、シーケンスステップは同じ入れ子）。
// 直すときは何も受けない（どちらも、シーケンス図のアクションで替える）
import { z } from "zod"
import type { CoreCatalog } from "../../../plugin-api"
import { ColorSchema, enumRef, type PageFieldsWay, pageFieldsWay } from "../../base"
import { LIFELINE_ICON_ID } from "./lifeline-icon"
import { giveStepIds, lifelinesNamed, NewStepSchema } from "./new-step"
import { pictureProblem, pictureSchemaIn } from "./picture"
import { type Lifeline, nameText } from "./steps"

const newLifelineSchema = (catalog: CoreCatalog) =>
  z.strictObject({
    key: z.string().min(1).describe("A name used only in this call: from and to of the steps point at it."),
    caption: nameText(),
    icon: enumRef(LIFELINE_ICON_ID).optional(),
    color: ColorSchema.optional(),
    picture: pictureSchemaIn(catalog)
      .superRefine((picture, on) => {
        const problem = pictureProblem(catalog, picture)
        if (problem !== null) on.addIssue({ code: "custom", message: problem })
      })
      .optional()
      .describe("A picture to draw with the name under it, instead of a box."),
  })

export const pageFieldsInput: { add: PageFieldsWay; update: PageFieldsWay } = {
  add: pageFieldsWay({
    args: (catalog: CoreCatalog) =>
      z.strictObject({
        lifelines: z.array(newLifelineSchema(catalog)).min(1).describe("Those who take part, left to right."),
        steps: z
          .array(NewStepSchema)
          .optional()
          .describe(
            "What passes between them, top to bottom, nested (write no ids; the ids given come back in fields.steps in the same nesting, and those of the lifelines in fields.lifelines with their key). from and to take a key of lifelines.",
          ),
      }),
    write: (_page, input, makeId) => {
      const ids = new Map<string, string>()
      const lifelines: Lifeline[] = []
      for (const { key, ...rest } of input.lifelines) {
        if (ids.has(key)) return { declined: `fields.lifelines: the key ${key} is written twice` }
        const id = makeId()
        ids.set(key, id)
        lifelines.push({ id, ...rest })
      }
      const steps = input.steps ?? []
      const lost = lifelinesNamed(steps).find(key => !ids.has(key))
      if (lost !== undefined) return { declined: `fields.steps: ${lost} is not a key of fields.lifelines` }
      const given = giveStepIds(steps, makeId, key => ids.get(key) ?? key)
      return {
        fields: { lifelines, steps: given.steps },
        result: { lifelines: [...ids].map(([key, id]) => ({ key, id })), steps: given.ids },
      }
    },
  }),
  update: pageFieldsWay({ args: z.strictObject({}), write: () => ({ fields: {} }) }),
}
