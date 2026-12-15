// プロジェクトを作るダイアログを開くボタン。帯に置く［＋］（band）と、プロジェクトが無いときの［＋ プロジェクトを作る］（empty）。
// プロジェクトを作れない窓（ビジターの窓など）には出さない
import { PROBE_ARG, useActions, useAllowedOn, useMessages } from "../../../plugin-api/ui"
import { ActionButton, useLandmarkRef } from "../../base/ui"
import { PlusIcon } from "../icons"
import { kit } from "../kit"
import { PROJECT_ADD } from "../project/actions"
import { PROJECT_CREATE_LANDMARK } from "../tour"
import { PROJECT_CREATE_DIALOG } from "./dialog"
import styles from "./ProjectCreate.module.css"

export function ProjectCreateButton({ look }: { look: "band" | "empty" }) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const landmark = useLandmarkRef<HTMLButtonElement>(PROJECT_CREATE_LANDMARK.id)
  const making = useAllowedOn(PROJECT_ADD.id, { name: PROBE_ARG })
  if (!making.ok && making.hidden) return null
  const open = () => openDialog(PROJECT_CREATE_DIALOG.id)
  return look === "band" ? (
    <button
      ref={landmark}
      type="button"
      className={styles.band}
      aria-label={t("Make a project")}
      title={t("Make a project")}
      onClick={open}
    >
      <PlusIcon />
    </button>
  ) : (
    <ActionButton onClick={open}>
      <PlusIcon />
      {t("Make a project")}
    </ActionButton>
  )
}
