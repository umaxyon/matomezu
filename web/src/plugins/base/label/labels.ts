import { type Anchor, isIdAnchor, isRangeAnchor, textField } from "../../../core/annotation"
import { type CoreCatalog, pageType } from "../../../core/core-catalog"
import { idsIn } from "../../../core/ids"
import { connectorsOf, walkShapes } from "../../../core/placed"
import type { Page } from "../../../core/schema/book"
import { spanFits, type TextSpan } from "../../../core/text-span"
import { NO_SHAPE_DEF, shapeDefOf } from "../place/placed"
import { plainText } from "../text/rich"

export type AnchorLabel = { text: string } | { title: string }

// 本文の書き方の名前から、装飾を外した 1 行（空白だけなら null）
function plain(text: string | null | undefined): { text: string } | null {
  if (typeof text !== "string") return null
  const line = plainText(text, "rich").replaceAll("\n", " ").trim()
  return line === "" ? null : { text: line }
}

// ページの並び pages（ステージで開いている物のページの全部）の結び付く物の名前（どのページにも無ければ null）。スパンは、ページ page の字（page が無ければ null）
export function anchorLabel(
  catalog: CoreCatalog,
  pages: readonly Page[],
  anchor: Anchor,
  page?: string,
): AnchorLabel | null {
  if (isRangeAnchor(anchor)) return null
  if (!isIdAnchor(anchor)) {
    const on = pages.find(p => p.id === page)
    return on ? spanLabel(catalog, on, anchor) : null
  }
  const id = anchor
  for (const page of pages) {
    const type = pageType(catalog, page.type)
    // 中の形は別に歩くので、形の中の物から外す
    const shape = walkShapes(page).find(({ shape }) => idsIn({ ...shape, shapes: undefined }).includes(id))?.shape
    if (shape) {
      const def = shapeDefOf(catalog, shape.item)
      if (def === NO_SHAPE_DEF) return { title: shape.item }
      const caption =
        shape.id === id && def.captionProp
          ? (shape.props as Record<string, unknown> | undefined)?.[def.captionProp]
          : undefined
      const name = def.labelOf ? def.labelOf(shape, id) : typeof caption === "string" ? caption : ""
      return plain(name) ?? { title: def.title }
    }
    const line = connectorsOf(page).find(c => c.id === id)
    if (line) {
      const def = catalog.items.get(line.item)
      return plain(def?.kind === "connector" ? def.labelOf?.(line) : null) ?? { title: def?.title ?? line.item }
    }
    if (idsIn(page).includes(id)) return plain(type.labelOf?.(page, id)) ?? { title: type.title }
  }
  return null
}

// 続く空白を 1 つにした 1 行
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim()

// ページ page のスパンの名前: タイプの spanLabelOf が返す画面に見える字。書かないか空ならスパンの字（どちらも続く空白は 1 つに）。字に収まらなければ null
function spanLabel(catalog: CoreCatalog, page: Page, span: TextSpan): AnchorLabel | null {
  const text = textField(page, span.field)
  if (!spanFits(span, text)) return null
  const name =
    oneLine(pageType(catalog, page.type).spanLabelOf?.(page, span) ?? "") || oneLine(text.slice(span.start, span.end))
  return name === "" ? null : { text: name }
}
