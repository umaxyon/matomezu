// マーカー（==文字==）の見た目: 字の下半分に引く半透明の帯。色はページのテーマの markerColor（無ければ既定の黄色）。
// 帯は CSS 変数 --text-marker の色で描き、ページの見た目（usePageLookStyle）と入力Form（RichInput）がその変数を置く
import { HEX } from "../../../core/color"
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import { problem } from "../../../core/errors"
import type { Page } from "../../../core/schema/book"
import { pageTheme } from "../book-look"

declare module "../../../core/catalog" {
  interface ThemeExtras {
    // そのテーマのブックのマーカーの色（#rrggbb。帯はこの色を半透明にして引く）
    markerColor?: string
  }
}

export const MARKER_COLOR = "#ffe14d"
const MARKER_VAR = "--text-marker"
export const MARKER_BACKGROUND = `linear-gradient(transparent 55%, color-mix(in srgb, var(${MARKER_VAR}, ${MARKER_COLOR}) 75%, transparent) 55%)`

// テーマの markerColor が #rrggbb か（E068）。台帳アセンブルのときの確かめ
export const THEME_MARKER_COLOR_CHECK: CatalogCheckDef = catalog =>
  [...catalog.themes.values()].flatMap(t =>
    t.markerColor === undefined || HEX.test(t.markerColor) ? [] : [problem("E068", { id: t.id, color: t.markerColor })],
  )

// ページ page のマーカーの色: テーマの markerColor か、既定の黄色
export const markerColorOf = (catalog: CoreCatalog, page: Pick<Page, "type">): string =>
  catalog.themes.get(pageTheme(catalog, page))?.markerColor ?? MARKER_COLOR

// マーカーの色を、ブックの要素（入力Formの要素）に置く CSS 変数にする
export const markerVars = (color: string): Record<string, string> => ({ [MARKER_VAR]: color })
