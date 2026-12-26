// AI が書く文の字数の上限
import type { z } from "zod"

// 字数 max までを受ける形（超えたら、AI への断りの文 message）。字数は字（コードポイント）で数える
export const textUpTo = (schema: z.ZodString, max: number, message: string) =>
  schema.refine(t => [...t].length <= max, `${message} (at most ${max} characters)`)
