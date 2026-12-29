// 書庫の画面の検索の入力と、その横の、ツリーで追うかを入り切りするボタン
import { useEffect, useId, useState } from "react"
import { useMessages } from "../../../ui/i18n"
import { ActionButton, controlClass } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { TextField } from "../text/TextField"
import { IconButton } from "../utils/IconButton"
import { Tip } from "../utils/Tip"
import { RevealIcon } from "./icons"
import styles from "./LibraryView.module.css"
import { NO_SEARCH, searchWord } from "./search"

// ツリーで追うかを入り切りするボタン（検索の入力の横）: 絵は線で描いた左右向きの矢印 2 本（⇄）。入っている間は薄い地の色を敷く（IconButton の aria-pressed の見た目）。
// 乗せるとすぐ出る吹き出し（Tip）で題を出す
function FollowButton({ label, follows, onToggle }: { label: string; follows: boolean; onToggle: () => void }) {
  return (
    <Tip text={label}>
      <IconButton label={label} title={undefined} aria-pressed={follows} data-library-follow onClick={onToggle}>
        <RevealIcon />
      </IconButton>
    </Tip>
  )
}

// query: 探している言葉（探していなければ undefined）
export function LibrarySearch({
  query,
  onSearch,
  onStop,
  follows,
  onToggleFollow,
}: {
  query: string | undefined
  onSearch(words: string): void
  onStop(): void
  follows: boolean
  onToggleFollow(): void
}) {
  const t = useMessages(kit)
  // 入力Formに打っている途中の言葉（探している言葉は query）
  const [typed, setTyped] = useState(query ?? "")
  const searchForm = useId()
  // 検索をやめたら（フォルダの中へ入った・コマンドがやめた）、入力Formも空にする
  useEffect(() => {
    if (query === undefined) setTyped("")
  }, [query])
  return (
    <search>
      <form
        id={searchForm}
        className={styles.search}
        onSubmit={e => {
          e.preventDefault()
          if (searchWord(typed) === NO_SEARCH) onStop()
          else onSearch(typed.trim())
        }}
      >
        <TextField
          className={controlClass}
          aria-label={t("Search by name")}
          placeholder={t("Search by name")}
          value={typed}
          onChange={e => {
            setTyped(e.target.value)
            // 入力Formを空にしたら、元の表示に戻す
            if (e.target.value === "") onStop()
          }}
        />
        <ActionButton form={searchForm} raised>
          {t("Search")}
        </ActionButton>
        <FollowButton label={t("Follow in the tree")} follows={follows} onToggle={onToggleFollow} />
      </form>
    </search>
  )
}
