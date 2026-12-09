// HTML のページのスクラップのビュー（プレゼンテーションのビューの定義の scrapView）: ステージ（HtmlView.tsx）と同じく、紙の幅で文書を左上から余白なしに描く
// （高さは文書に合わせ、紙の高さより短くしない）。スクラップの範囲は、この文書の上の座標。描いた広さは onSize で知らせ、高さを決めるまで読み込みを待たせる
import { useState } from "react"
import type { Size } from "../../../../plugin-api"
import { useCoreCatalog } from "../../../../plugin-api/ui"
import { paperSize } from "../../../base"
import { type PrintSheetProps, usePrintHold } from "../../../base/ui"
import { HtmlFrame } from "./HtmlFrame"
import { treeOf } from "./HtmlPrint"
import styles from "./HtmlView.module.css"

export function HtmlScrap({ page, onSize }: Pick<PrintSheetProps, "page"> & { onSize?(size: Size): void }) {
  const catalog = useCoreCatalog()
  const paper = paperSize(catalog, page)
  const tree = treeOf(page)
  const [height, setHeight] = useState<number | null>(null)
  usePrintHold(height !== null)
  return (
    <article className={styles.printed} style={{ width: paper.w, height: height ?? paper.h }}>
      <HtmlFrame
        tree={tree}
        title={page.title}
        className={styles.frame}
        minHeight={paper.h}
        onDrawn={() => {}}
        onHeight={h => {
          onSize?.({ w: paper.w, h })
          setHeight(h)
        }}
      />
    </article>
  )
}
