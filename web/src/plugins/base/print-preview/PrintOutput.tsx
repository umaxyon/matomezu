// 刷る物: 印刷プレビューで並べた印刷区画を、倍率 1 で、印刷区画 1 つを紙 1 枚に描く（印刷プレビューのビューが、刷れる間だけ置く）。
// 画面では見えず、刷るときだけこれを出す（画面を隠すのは PRINT_ONLY_RULES）。紙は印刷区画の大きさの名前付きの @page で、余白 0（print-pages.ts）。
// ステージの中は倍率とずらしと切り取りが掛かり改ページが効かないので、body の直下に描き、ページのテーマの値を包み直す
import { createPortal } from "react-dom"
import type { Page } from "../../../core/schema/book"
import { usePageLookStyle } from "../book-look/use-page-look-style"
import styles from "./PrintOutput.module.css"
import {
  PRINT_ONLY_ATTR,
  PRINT_ONLY_RULES,
  PRINT_OUTPUT_ATTR,
  pageNameOf,
  pageRules,
  type SheetLabels,
} from "./print-pages"
import { type SheetAt, SheetFrame } from "./SheetFrame"

export interface OutputSheet extends SheetAt {
  key: string
  page: Page | undefined
  entry: string // ページを持つステージエントリの id（参照エントリの指す先のページなら、指す先の物）
  measured: unknown
  labels: SheetLabels
}

// background は、背景を刷るか
export function PrintOutput({ sheets, background }: { sheets: readonly OutputSheet[]; background: boolean }) {
  const style = usePageLookStyle() // 外の枠は開いているページの見た目。印刷区画の中は、印刷区画ごとのページの見た目（SheetFrame）
  return createPortal(
    <div className={styles.output} style={style} {...{ [PRINT_OUTPUT_ATTR]: sheets.length }} aria-hidden="true">
      <style>{pageRules(sheets)}</style>
      <style {...{ [PRINT_ONLY_ATTR]: "" }}>{PRINT_ONLY_RULES}</style>
      {sheets.map(s => (
        <div
          key={s.key}
          className={styles.sheet}
          style={{ width: s.w, height: s.h, page: pageNameOf(s) }}
          data-print-sheet={pageNameOf(s)}
          data-sheet-page={s.page?.id}
        >
          <SheetFrame
            zoom={1}
            entry={s.entry}
            page={s.page}
            sheet={s}
            background={background}
            measured={s.measured}
            labels={s.labels}
          />
        </div>
      ))}
    </div>,
    document.body,
  )
}
