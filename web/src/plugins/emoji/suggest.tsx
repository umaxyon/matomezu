// : と名前の入力サジェスト: 書いている所の前が : と英字 2 字以上なら、当たる絵文字（最大 6 行。絵・:名前:・日本語の名前）を出し、選んだら最近使った物に足す
import { useCallback, useRef } from "react"
import { useSettings } from "../../plugin-api/ui"
import { EmojiText, NO_PLUGIN_FILE, NO_SUGGESTIONS, NOT_LOADED, type Suggestion } from "../base/ui"
import styles from "./suggest.module.css"
import { colonQuery, nameIn, suggestEmoji, withSkinTone } from "./table"
import { useEmojiTable, useRecent, useSkinTone } from "./use-emoji"

const MAX = 6

// 入力サジェストを返す関数（表を読み終えたとき・肌色と言語を変えたときだけ替わる）
export function useEmojiSuggest() {
  const table = useEmojiTable()
  const { tone } = useSkinTone()
  const { lang } = useSettings()
  const { add } = useRecent()
  const latestAdd = useRef(add)
  latestAdd.current = add
  return useCallback(
    (before: string) => {
      const query = colonQuery(before)
      if (query === null || table === NOT_LOADED || table === NO_PLUGIN_FILE) return NO_SUGGESTIONS
      const items = suggestEmoji(table, query, MAX).map((e): Suggestion => {
        const char = withSkinTone(e, tone)
        const name = e.names[0]
        return {
          id: e.char,
          text: char,
          label: (
            <span className={styles.row}>
              <span className={styles.glyph}>
                <EmojiText text={char} />
              </span>
              {name === undefined ? null : <span className={styles.name}>:{name}:</span>}
              <span className={styles.local}>{nameIn(e, lang)}</span>
            </span>
          ),
        }
      })
      return items.length === 0
        ? NO_SUGGESTIONS
        : { replaces: query, items, chosen: (item: Suggestion) => latestAdd.current(item.text) }
    },
    [table, tone, lang],
  )
}
