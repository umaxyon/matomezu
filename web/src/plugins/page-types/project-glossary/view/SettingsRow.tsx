// プロジェクトの設定の全般のタブの、用語集の On/Off の行「プロジェクト用語集を使う」と、On で起きる事の注記（taskboard のスロット project-settings-general に置く）。
// プロジェクト情報のブックに見える用語集のページが在れば On。切り替えるとすぐ書く（設定のダイアログのキャンセルでは戻らない）。切り替えられなければ押せない
import { useEffect } from "react"
import { NO_BOOK, pagesOf } from "../../../../plugin-api"
import {
  NO_BACKYARD_BOOK,
  useActions,
  useAllowedOn,
  useBackyardBook,
  useBookById,
  useMessages,
} from "../../../../plugin-api/ui"
import { Field, Switch } from "../../../base/ui"
import { GLOSSARY_SWITCH } from "../actions"
import { isGlossaryPage, PROJECT_INFO_BACKYARD, PROJECT_SUBJECT } from "../glossary"
import { kit } from "../kit"
import styles from "./GlossaryView.module.css"

export function SettingsRow({ project }: { project: string }) {
  const t = useMessages(kit)
  const book = useBackyardBook(PROJECT_INFO_BACKYARD, { subject: PROJECT_SUBJECT, id: project })
  // 開いていないブックの中身は、描いている間だけ持つ
  const { holdContents, perform } = useActions()
  useEffect(() => (book === NO_BACKYARD_BOOK ? undefined : holdContents([book])), [book, holdContents])
  const shown = useBookById(book)
  const on = shown !== NO_BOOK && pagesOf(shown).some(isGlossaryPage)
  const state = on ? "off" : "on"
  const allowed = useAllowedOn(GLOSSARY_SWITCH.id, { project, state }).ok
  return (
    <Field label={t("Use the project glossary")}>
      {id => (
        <>
          <Switch
            id={id}
            label={t("Use the project glossary")}
            checked={on}
            disabled={!allowed}
            onChange={() => perform(GLOSSARY_SWITCH.id, { project, state })}
          />
          <p className={styles.note}>{t("AI proposes new terms")}</p>
        </>
      )}
    </Field>
  )
}
