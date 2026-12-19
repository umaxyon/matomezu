// メニューの 1 行（アイコン・名前・キー）。右クリックのメニューのコマンドの行と、メニューが自分で並べる行（ページのタイプの一覧など）が使う
import type { ReactNode } from "react"
import { OneLineText } from "../text/OneLineText"
import styles from "./ContextMenuHost.module.css"

export function MenuRow(props: {
  icon?: ReactNode
  // アイコンの描き方: line は線の絵（メニューの字の色で描く）、picture は自分の色を持つ絵（ページのタイプのアイコンなど。色を変えない）
  iconLook?: "line" | "picture"
  label: string
  // 名前の字の出どころ: data はデータから来た字（絵文字を描き、1 行で … で切る）。書かなければ画面の文言
  labelLook?: "message" | "data"
  // 選ぶ物の行か: chosen は今選ばれている物（頭に印）、unchosen はほかの選べる物（印の幅だけ空ける）
  choice?: "chosen" | "unchosen"
  tail?: ReactNode
  keyLabel?: string | null
  title?: string
  disabled?: boolean
  onPick(): void
}) {
  const choosing = props.choice !== undefined
  return (
    <button
      type="button"
      {...(choosing ? { role: "menuitemradio", "aria-checked": props.choice === "chosen" } : { role: "menuitem" })}
      className={styles.item}
      title={props.title}
      disabled={props.disabled}
      onClick={props.onPick}
    >
      {choosing && (
        <span className={styles.check} aria-hidden="true">
          {props.choice === "chosen" && (
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 8.5l3.2 3L13 4.5" />
            </svg>
          )}
        </span>
      )}
      {props.icon && <span className={props.iconLook === "picture" ? styles.picture : styles.icon}>{props.icon}</span>}
      {props.labelLook === "data" ? (
        <OneLineText text={props.label} className={`${styles.label} ${styles.dataLabel}`} />
      ) : (
        <span className={styles.label}>{props.label}</span>
      )}
      {props.tail && <span className={styles.tail}>{props.tail}</span>}
      {props.keyLabel && <kbd className={styles.key}>{props.keyLabel}</kbd>}
    </button>
  )
}
