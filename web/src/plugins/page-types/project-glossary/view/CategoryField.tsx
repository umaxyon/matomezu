// 用語の分類の入力Form: 今ある分類 categories を候補に出し、候補に無い分類も書ける
import { useId } from "react"
import { useMessages } from "../../../../plugin-api/ui"
import { Field, TextField } from "../../../base/ui"
import { kit } from "../kit"
import styles from "./GlossaryView.module.css"

export function CategoryField({
  categories,
  value,
  onChange,
}: {
  categories: readonly string[]
  value: string
  onChange: (value: string) => void
}) {
  const t = useMessages(kit)
  const list = useId()
  return (
    <Field label={t("Category")}>
      {id => (
        <>
          <TextField
            id={id}
            className={styles.field}
            list={list}
            value={value}
            onChange={e => onChange(e.currentTarget.value)}
          />
          <datalist id={list}>
            {categories.map(c => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </>
      )}
    </Field>
  )
}
