// 列挙の印（enumRef）: アクションの引数・アイテムの項目・ページのフィールド・設定の項目などの形（zod）のうち、列挙の値の id が入る所に、どの列挙の値かを付ける。
// AI に見せる形は、印の所に機能台帳の値の id と aiDescription を並べる（engine/ai-schema.ts）。アクションの引数で受けた値が機能台帳に無ければ、perform がまとめて断る（enumArgsIssues）。
// 写した物・動かした物の値と、読み込んだデータは確かめない（値を足したプラグインを外しても、その値を持つ物を動かせる）。
// 印は zod の globalRegistry の meta に置く（.describe・.optional などで作り直しても付いてくる）。付けるのは base の enumRef
import { z } from "zod"
import type { CoreCatalog } from "./core-catalog"
import type { ActionDef } from "./def/action"
import { actionIdShape } from "./def/action"
import { enumValuesOf } from "./enum"
import { markedPaths } from "./id-ref"

// 印の meta の名前
export const ENUM_REF = "enumRef"

// 形 schema に付いた列挙の印（列挙の id。無ければ undefined）
export const enumRefOf = (schema: z.ZodType): string | undefined => {
  const mark = z.globalRegistry.get(schema)?.[ENUM_REF]
  return typeof mark === "string" ? mark : undefined
}

type Catalog = Pick<CoreCatalog, "enumValues" | "enums">

// 列挙 enumId の値を AI に見せる説明（値の id と aiDescription を 1 行ずつ）
export function enumValuesText(catalog: Catalog, enumId: string): string {
  const values = enumValuesOf(catalog, enumId).map(v => `${v.id}: ${v.aiDescription}`)
  return `One of the values of the enum ${enumId}:\n${values.join("\n")}`
}

// アクション action の引数の値 args（形を通した後の値）のうち、列挙の印の所にある、機能台帳に無い値の断り（zod の issue の形）。無ければ空
export function enumArgsIssues(
  action: Pick<ActionDef, "args" | "describeArgs" | "argsShapeFor" | "permissionScope">,
  args: unknown,
  catalog: CoreCatalog,
): z.core.$ZodIssue[] {
  const marked = markedPaths(actionIdShape(action, args, catalog), args, enumRefOf)
  if (marked.length === 0) return []
  const issues: z.core.$ZodIssue[] = []
  for (const { path, mark } of marked) {
    const value = path.reduce<unknown>((v, k) => (v as Record<string | number, unknown>)[k], args)
    if (enumValuesOf(catalog, mark).some(v => v.id === value)) continue
    issues.push({
      code: "custom",
      path: [...path],
      input: value,
      message: `${String(value)} is not a value of the enum ${mark}. ${enumValuesText(catalog, mark)}`,
    })
  }
  return issues
}
