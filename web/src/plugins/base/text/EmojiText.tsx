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

// 1 つの絵文字: urls を順に読んでみて、読めた最初の絵を描く。どれも読めなければ字を見せる
function EmojiGlyph({ glyph, urls }: { glyph: string; urls: readonly string[] }) {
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
  if (url === undefined) return <span className={styles.glyph}>{glyph}</span>
  return (
    <span
      className={`${styles.glyph} ${styles.drawn}`}
      style={loaded === url ? { backgroundImage: `url("${url}")` } : undefined}
    >
      {glyph}
    </span>
  )
}
