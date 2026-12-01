// データから来る文字（紙の上の文字と、ブックから来る名前）を描く: 絵で描く字（emojiGlyph）は、選んだ絵文字セットの絵を 1em の箱に描く。
// 箱の中には字をそのまま置いて透明にし、絵は背景に描く（範囲を選んでの写し・ページ内の検索・読み上げは字のまま）。
// 選んだセットに絵が無い字は Noto の絵、Noto にも無いか読めなければ字を見せる。印刷区画の中では、絵が読めるか諦めるまで印刷を待たせる
import { useEffect, useMemo, useState } from "react"
import { NO_PLUGIN_FILE_URL } from "../../../core/assets"
import { useCatalog } from "../../../ui/store-context"
import { useUserSetting } from "../../../ui/view-hooks"
import { usePluginFileUrl } from "../assets/hooks"
import { usePrintHold } from "../print-preview/print-hold"
import styles from "./EmojiText.module.css"
import { type EmojiPlace, emojiPlaceOf, NOTO_PLACE, USER_EMOJI_SET } from "./emoji-set"
import { emojiFileName, emojiGlyph, graphemes, mayHaveEmoji } from "./graphemes"
import { type Font, textWidth } from "./text"

export function EmojiText({ text }: { text: string }) {
  return mayHaveEmoji(text) ? <EmojiRuns text={text} /> : text
}

function EmojiRuns({ text }: { text: string }) {
  const urls = useEmojiUrls()
  const parts = useMemo(() => {
    const out: string[] = []
    let plain = ""
    for (const g of graphemes(text)) {
      if (!emojiGlyph(g)) {
        plain += g
        continue
      }
      if (plain !== "") out.push(plain)
      plain = ""
      out.push(EMOJI + g)
    }
    if (plain !== "") out.push(plain)
    return out
  }, [text])
  return parts.map((p, i) =>
    p.startsWith(EMOJI) ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: 区切りは文字の順の並びで、並べ替えない
      <EmojiGlyph key={i} glyph={p.slice(EMOJI.length)} urls={urls(p.slice(EMOJI.length))} />
    ) : (
      p
    ),
  )
}

// 区切りの頭の印（絵で描く字の区切り）。データの文字に出ない私用の符号
const EMOJI = "\u{F0000}"

// 字 g の絵の URL を、試す順に（選んだセット、Noto。同じなら 1 つ。配れない物は入れない）
function useEmojiUrls(): (g: string) => readonly string[] {
  const catalog = useCatalog().core
  const chosen = useUserSetting(USER_EMOJI_SET.id)
  const fileUrl = usePluginFileUrl()
  return useMemo(() => {
    const places: EmojiPlace[] = [emojiPlaceOf(catalog, chosen)]
    if (places[0]?.plugin !== NOTO_PLACE.plugin || places[0]?.dir !== NOTO_PLACE.dir) places.push(NOTO_PLACE)
    return g => places.map(p => fileUrl(p.plugin, `${p.dir}/${emojiFileName(g)}`)).filter(u => u !== NO_PLUGIN_FILE_URL)
  }, [catalog, chosen, fileUrl])
}

// 字の絵: urls を順に読んでみて、読めた最初の絵の URL（loaded）。読んでいる間は url に今試す物、どれも読めなければ url も undefined（字を見せる）。
// 印刷区画の中では、読めるか諦めるまで印刷を待たせる
function useEmojiPicture(urls: readonly string[]): { url: string | undefined; loaded: boolean } {
  const key = urls.join(" ")
  const [shown, setShown] = useState<{ key: string; at: number }>({ key, at: 0 })
  const at = shown.key === key ? shown.at : 0
  const [loaded, setLoaded] = useState<string | null>(null)
  const url = urls[at]
  usePrintHold(url === undefined || loaded === url)
  useEffect(() => {
    if (url === undefined) return
    let live = true
    const img = new Image()
    img.onload = () => live && setLoaded(url)
    img.onerror = () => live && setShown({ key, at: at + 1 })
    img.src = url
    return () => {
      live = false
    }
  }, [url, key, at])
  return { url, loaded: url !== undefined && loaded === url }
}

// 1 つの絵文字（HTML の中）
function EmojiGlyph({ glyph, urls }: { glyph: string; urls: readonly string[] }) {
  const { url, loaded } = useEmojiPicture(urls)
  if (url === undefined) return <span className={styles.glyph}>{glyph}</span>
  return (
    <span
      className={`${styles.glyph} ${styles.drawn}`}
      style={loaded ? { backgroundImage: `url("${url}")` } : undefined}
    >
      {glyph}
    </span>
  )
}

// SVG の 1 行の文字（<text> の代わり）: 絵で描く字は、<text> の中では透明な字のまま残し（幅を取る・選ぶ・探す）、その上に 1em の <image> を重ねる。
// 絵の横の位置は textWidth で測る（font は描く字の大きさと太さ。CSS の字と同じにする）。傾けるなどは transform（全体にかける）
export function EmojiSvgText({
  text,
  x,
  y,
  font,
  textAnchor = "start",
  transform,
  className,
}: {
  text: string
  x: number
  y: number
  font: Font
  textAnchor?: "start" | "middle" | "end"
  transform?: string
  className?: string
}) {
  if (!mayHaveEmoji(text))
    return (
      <text className={className} x={x} y={y} textAnchor={textAnchor} transform={transform}>
        {text}
      </text>
    )
  return (
    <EmojiSvgRuns
      text={text}
      x={x}
      y={y}
      font={font}
      textAnchor={textAnchor}
      transform={transform}
      className={className}
    />
  )
}

// 字の箱の上の端は、字の並びの線（ベースライン）から 0.88 em 上（和文の字の箱）
const EM_TOP = 0.88

function EmojiSvgRuns({
  text,
  x,
  y,
  font,
  textAnchor,
  transform,
  className,
}: {
  text: string
  x: number
  y: number
  font: Font
  textAnchor: "start" | "middle" | "end"
  transform: string | undefined
  className: string | undefined
}) {
  const urls = useEmojiUrls()
  const { parts, glyphs } = useMemo(() => {
    const all = graphemes(text)
    const width = textWidth(text, font)
    const left = x - (textAnchor === "end" ? width : textAnchor === "middle" ? width / 2 : 0)
    const parts: { text: string; emoji: boolean }[] = []
    const glyphs: { glyph: string; x: number }[] = []
    let before = ""
    for (const g of all) {
      const emoji = emojiGlyph(g)
      if (emoji) glyphs.push({ glyph: g, x: left + textWidth(before, font) })
      const last = parts.at(-1)
      if (last && !last.emoji && !emoji) last.text += g
      else parts.push({ text: g, emoji })
      before += g
    }
    return { parts, glyphs }
  }, [text, x, font, textAnchor])
  return (
    <g transform={transform}>
      <text className={className} x={x} y={y} textAnchor={textAnchor}>
        {parts.map((p, i) =>
          p.emoji ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: 区切りは文字の順の並びで、並べ替えない
            <tspan key={i} fillOpacity={0}>
              {p.text}
            </tspan>
          ) : (
            p.text
          ),
        )}
      </text>
      {glyphs.map(g => (
        <EmojiSvgGlyph
          key={g.x}
          glyph={g.glyph}
          x={g.x}
          y={y}
          size={font.size}
          urls={urls(g.glyph)}
          className={className}
        />
      ))}
    </g>
  )
}

// SVG の 1 つの絵文字: 左の端 x・ベースライン y の 1em の絵。どれも読めなければ字を見せる
function EmojiSvgGlyph({
  glyph,
  x,
  y,
  size,
  urls,
  className,
}: {
  glyph: string
  x: number
  y: number
  size: number
  urls: readonly string[]
  className: string | undefined
}) {
  const { url, loaded } = useEmojiPicture(urls)
  if (url === undefined)
    return (
      <text className={className} x={x + size / 2} y={y} textAnchor="middle">
        {glyph}
      </text>
    )
  return loaded ? <image href={url} x={x} y={y - size * EM_TOP} width={size} height={size} /> : null
}
