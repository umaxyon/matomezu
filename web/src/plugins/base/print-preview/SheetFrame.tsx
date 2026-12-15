// 印刷区画 1 つの中身: ページの原点を印刷区画の左上にずらして、印刷区画のレイヤー（スロット sheet-layers。ページの中身は、ページのタイプの印刷区画 1 つのビュー printSheet）で描き、
// 中身は、ステージの外で見るだけに描くページとして描く（描いている場所は、その印刷区画のページ。中からは何も行えない。ui/scope.tsx）。
// 名前（ブック名かバインダ名とページ名。左上）と印刷区画の番号（下の真ん中）を中身の上に重ねる。印刷プレビューの画面と、刷る物の両方が使う（外の枠は使う側が置く）
import type { Page } from "../../../core/schema/book"
import { PageScope } from "../../../ui/scope"
import { PageLook } from "../book-look/use-page-look-style"
import { OneLineText } from "../text/OneLineText"
import styles from "./PrintPreviewView.module.css"
import type { SheetLabels } from "./print-pages"
import { Printing } from "./printing"
import { SheetLayers } from "./SheetLayers"

export interface SheetAt {
  column: number
  row: number
  w: number
  h: number
}

export function SheetFrame({
  zoom,
  entry,
  page,
  sheet,
  background,
  measured,
  labels,
}: {
  zoom: number // 描いている倍率（画面の 1px に描く紙の大きさの比。刷るときは 1）
  entry: string // ページを持つステージエントリの id
  page: Page | undefined
  sheet: SheetAt
  background: boolean // 背景を刷るか
  measured: unknown
  labels: SheetLabels
}) {
  return (
    <>
      {page && (
        // 印刷区画の左上が原点になるよう、ページの原点をずらす（はみ出した所は印刷区画の枠が切る）
        <div className={styles.origin} style={{ left: -sheet.column * sheet.w, top: -sheet.row * sheet.h }}>
          <Printing>
            <PageScope outermost={entry} page={page.id} zoom={zoom}>
              <PageLook>
                <SheetLayers
                  page={page}
                  column={sheet.column}
                  row={sheet.row}
                  paper={{ w: sheet.w, h: sheet.h }}
                  background={background}
                  measured={measured}
                />
              </PageLook>
            </PageScope>
          </Printing>
        </div>
      )}
      {labels.title !== null && <OneLineText className={styles.title} text={labels.title} data-sheet-title />}
      {labels.number !== null && (
        <span className={styles.sheetNumber} data-sheet-number>
          {labels.number}
        </span>
      )}
    </>
  )
}
