// HTML のページの文書を描く枠（iframe）: ステージのビューと、印刷の測るだけのビュー・印刷区画のビューが使う。読み込んだら、読んだ木 tree を組み（frame.tsx の drawInto）、
// 枠の高さを中の文書に合わせる（minHeight より短くしない）: 測るときは枠を minHeight にしてから中の高さを読む（100vh などの、枠の高さに合わせて伸びる物で、
// 伸び続けないように）。中の大きさが変わったら（画像を読み終えたなど）と、字を読み終えたら測り直す。組んだら onDrawn、高さを決めたら onHeight で知らせる
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { HtmlDocument } from "../../../base"
import { useFontsCss, usePageFont } from "../../../base/ui"
import { type DrawnText, drawInto, frameSrcdoc } from "./frame"

// 組んだ文書: 枠の文書と、描いた字のノード
export interface Drawn {
  doc: Document
  texts: readonly DrawnText[]
}

export function HtmlFrame({
  tree,
  title,
  className,
  minHeight,
  frameRef,
  onDrawn,
  onHeight,
}: {
  tree: HtmlDocument
  title: string | undefined
  className: string | undefined
  minHeight: number
  frameRef?: (el: HTMLIFrameElement | null) => void
  onDrawn(drawn: Drawn): void
  onHeight(height: number): void
}) {
  const fontsCss = useFontsCss()
  const family = usePageFont()
  const frame = useRef<HTMLIFrameElement | null>(null)
  const [loaded, setLoaded] = useState<Document | null>(null)
  const latest = useRef({ onDrawn, onHeight, minHeight })
  latest.current = { onDrawn, onHeight, minHeight }
  const measure = useRef(() => {
    const f = frame.current
    const doc = f?.contentDocument
    if (!f || !doc?.documentElement) return
    const least = latest.current.minHeight
    f.style.height = `${least}px`
    const h = Math.max(least, Math.ceil(doc.documentElement.scrollHeight))
    f.style.height = `${h}px`
    latest.current.onHeight(h)
  })
  useLayoutEffect(() => {
    if (!loaded) return
    latest.current.onDrawn({ doc: loaded, texts: drawInto(loaded, tree, fontsCss, family) })
    measure.current()
    // 字のファイルを読み、字を読み終えたら測り直す（読む前は代わりの字で描いている）
    const fonts = loaded.querySelector<HTMLLinkElement>("head > link[rel=stylesheet]")
    let live = true
    const afterFonts = () => {
      loaded.fonts.ready.then(() => {
        if (live) measure.current()
      })
    }
    fonts?.addEventListener("load", afterFonts)
    return () => {
      live = false
      fonts?.removeEventListener("load", afterFonts)
    }
  }, [loaded, tree, fontsCss, family])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 短くしない高さが替われば測り直す
  useLayoutEffect(() => measure.current(), [minHeight])
  useEffect(() => {
    if (!loaded) return
    const again = () => measure.current()
    const watch = new ResizeObserver(again)
    watch.observe(loaded.documentElement)
    if (loaded.body) watch.observe(loaded.body)
    // 字を読み終えると、文書の高さが同じでも字の行の位置が変わる（印刷で切る所が変わる）
    loaded.fonts.addEventListener("loadingdone", again)
    return () => {
      watch.disconnect()
      loaded.fonts.removeEventListener("loadingdone", again)
    }
  }, [loaded])
  return (
    <iframe
      ref={el => {
        frame.current = el
        frameRef?.(el)
      }}
      className={className}
      title={title}
      sandbox="allow-same-origin"
      srcDoc={frameSrcdoc(fontsCss)}
      onLoad={e => setLoaded(e.currentTarget.contentDocument)}
    />
  )
}
