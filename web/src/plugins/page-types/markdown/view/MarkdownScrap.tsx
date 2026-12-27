// マークダウンのページのスクラップのビュー（プレゼンテーションのビューの定義の scrapView）: ステージ（MarkdownView.tsx）と同じく、紙の幅で文書を余白（テーマキー markdown-page-padding）
// 付きで続けて描く（印刷区画で切らない。高さは文書に合わせ、紙の高さより短くしない）。スクラップの範囲は、この文書の上の座標。描いた広さは onSize で知らせ、測るまで読み込みを待たせる
import { useLayoutEffect, useMemo, useRef, useState } from "react"
import type { Size } from "../../../../plugin-api"
import { useCoreCatalog, useUserSetting } from "../../../../plugin-api/ui"
import { paperSize, SOFT_BREAK, softBreakOf } from "../../../base"
import { MarkdownDocumentView, type PrintSheetProps, usePrintHold } from "../../../base/ui"
import { pageText } from "../page-fields"
import { documentOf } from "./MarkdownPrint"
import styles from "./MarkdownView.module.css"

export function MarkdownScrap({ page, onSize }: Pick<PrintSheetProps, "page"> & { onSize?(size: Size): void }) {
  const catalog = useCoreCatalog()
  const paper = paperSize(catalog, page)
  const text = pageText(page)
  const document = useMemo(() => documentOf(page.id, text), [page.id, text])
  const softBreak = softBreakOf(useUserSetting(SOFT_BREAK.id))
  const ref = useRef<HTMLElement>(null)
  const [measured, setMeasured] = useState(false)
  usePrintHold(measured)
  const latest = useRef(onSize)
  latest.current = onSize
  // 描いた高さを知らせる（テーマや字体・画像の読み込みで変わったら、知らせ直す）
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      latest.current?.({ w: paper.w, h: Math.ceil(el.offsetHeight) })
      setMeasured(true)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [paper.w])
  return (
    <article ref={ref} className={styles.document} style={{ width: paper.w, minHeight: paper.h }}>
      <MarkdownDocumentView document={document} softBreak={softBreak} />
    </article>
  )
}
