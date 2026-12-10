// 列挙の印を付ける（印の意味と、印を読む所は core/enum-ref.ts）
import { z } from "zod"
import { ENUM_REF } from "../../../core/enum-ref"

// 列挙 enumId の値の id が入る所の形（schema を渡せばその形に印を付ける。無ければ空でない字）
export function enumRef<T extends z.ZodType = z.ZodString>(enumId: string, schema?: T): T {
  return (schema ?? z.string().min(1)).meta({ [ENUM_REF]: enumId }) as T
}
