// 止まった鳥の絵: 大きくしてもぼけない、線と面の絵（絵の組の still.json。kinds.ts）。正面・左・右の 3 つの向きを持つ。
// 面は、配色の 3 色（外羽・内羽・旗）のどれかに明るさ shade を掛けて塗る物（計算は歩く絵と同じ recolor.ts の tinted）と、決まった色で塗る物。
// 座標は 1 コマ 448 四角の素材の px で、見せる範囲は STILL_BOX。素材から書き出すのは scripts/bird-stills.ts
import { z } from "zod"
import type { Facing } from "../utils/facing"
import type { BirdColors } from "./colors"
import { parseHex, tinted } from "./recolor"

// 見せる範囲（どの種類も同じ。旗まで入れた 5 羽の 3 つの向きが入る）
export const STILL_BOX = { x: 82, y: 135, w: 328, h: 248 } as const

const PathSchema = z.string().regex(/^[MCZ\d .-]+$/i)
const StillFaceSchema = z.union([
  z.strictObject({ part: z.enum(["feather", "inner", "flag"]), shade: z.number().min(0).max(2), d: PathSchema }),
  z.strictObject({ fill: z.string().regex(/^#[0-9a-f]{6}$/), d: PathSchema }),
])
export type StillFace = z.infer<typeof StillFaceSchema>

// 1 つの向きの絵: 体の外形（面はこの中だけに描く）と、面（描く順）
const StillSchema = z.strictObject({ outline: PathSchema, faces: z.array(StillFaceSchema) })
export type Still = z.infer<typeof StillSchema>

const StillsSchema = z.strictObject({ front: StillSchema, left: StillSchema, right: StillSchema } satisfies Record<
  Facing,
  typeof StillSchema
>)
export type Stills = z.infer<typeof StillsSchema>
export const parseStills = (json: unknown): Stills => StillsSchema.parse(json)

// 面を塗る色
export const faceFill = (face: StillFace, colors: BirdColors): string =>
  "fill" in face ? face.fill : `rgb(${tinted(parseHex(colors[face.part]), face.shade).map(Math.round).join(" ")})`
