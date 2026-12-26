// 書庫の画面で読めない物のフォルダを開いている間の中身の一覧: 読めない物の一覧（種類のアイコン・名前・元の場所・読めない訳・移った日時。新しい順、形に合わない物は名前だけで最後）。
// 一覧の上に、読めない訳の分かるプラグインごとの帯（PluginGuides）を出す。
// 選んだ行には「完全に消す」だけを出す（戻すのは、読めるようになれば常駐がする。ビジターの窓では、常駐が断るので出さない）。行は開けない・ドラッグできない。完全に消すのは、戻せないので確かめてから

import { useState } from "react"
import { isVisitor } from "../../../core/actor"
import { BROKEN } from "../../../core/folders"
import { useMessages } from "../../../ui/i18n"
import { useActor, useMatomezuState } from "../../../ui/store-context"
import { useActions, useSettings } from "../../../ui/view-hooks"
import { Confirm } from "../dialog-host/Confirm"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { OneLineText } from "../text/OneLineText"
import { dateTimeText } from "../utils/shown-time"
import { useLibraryRows, useNameOf, usePurgeUnreadable } from "./hooks"
import { RowIcon } from "./icons"
import styles from "./LibraryView.module.css"
import { NO_TYPE, type UnreadableRow, unreadableRowsOf } from "./library-rows"
import { PluginGuides } from "./PluginGuides"
import { type RowCell, RowTable } from "./RowTable"
import { pluginGuidesOf, useReasonOf, useReasonText } from "./reasons"

// useLibraryRows の鍵（読めない物の行）
const UNREADABLE_ROWS = "unreadable"

export function UnreadableView({
  picked,
  onPick,
}: {
  picked: string | undefined
  onPick(id: string | undefined): void
}) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const rows = useLibraryRows(UNREADABLE_ROWS, (s, naming) => unreadableRowsOf(s.unreadableFolder, s, naming))
  const nameOf = useNameOf()
  const purge = usePurgeUnreadable()
  const purgeable = !isVisitor(useActor())
  const { showToast } = useActions()
  const reasonOf = useReasonOf()
  const reasonText = useReasonText()
  const owners = useMatomezuState(s => s.hostPlugins?.problems?.owners)
  const reasonOfRow = (row: UnreadableRow & { shape: "fits" }) => reasonOf(row.code, row.type, owners?.[row.id] ?? [])
  const guides = pluginGuidesOf(
    rows.flatMap(row => (row.shape === BROKEN ? [] : [{ reason: reasonOfRow(row), count: 1 }])),
  )
  const [purging, setPurging] = useState<UnreadableRow | null>(null)
  const cells: readonly RowCell<UnreadableRow>[] = [
    {
      head: "",
      width: "20px",
      render: row => (
        <RowIcon row={{ kind: row.shape === BROKEN ? "page" : row.kind, type: NO_TYPE }} className={styles.icon} />
      ),
    },
    {
      head: t("Name"),
      width: "minmax(0, 2fr)",
      render: row => <OneLineText className={`${styles.label} ${styles.unreadable}`} text={nameOf(row)} />,
    },
    {
      head: t("Was in"),
      width: "minmax(0, 1fr)",
      render: row =>
        row.shape === BROKEN ? null : (
          <OneLineText
            className={styles.place}
            text={row.place.trash ? t("Trash ({place})", { place: nameOf(row.place) }) : nameOf(row.place)}
          />
        ),
    },
    {
      head: t("Why it cannot be read"),
      width: "minmax(0, 1.5fr)",
      render: row =>
        row.shape === BROKEN ? null : <OneLineText className={styles.place} text={reasonText(reasonOfRow(row))} />,
    },
    {
      head: t("Moved"),
      width: "max-content",
      render: row =>
        row.shape === BROKEN ? null : <time className={styles.when}>{dateTimeText(row.moved, lang)}</time>,
    },
  ]
  return (
    <>
      <PluginGuides guides={guides} />
      {rows.length === 0 ? (
        <p className={styles.empty}>{t("Nothing is unreadable")}</p>
      ) : (
        <RowTable
          label={t("Unreadable")}
          cells={cells}
          rows={rows}
          picked={picked}
          onPick={onPick}
          actions={row =>
            purgeable && (
              <ActionButton danger onClick={() => setPurging(row)}>
                {t("Delete for good")}
              </ActionButton>
            )
          }
        />
      )}
      {purging && (
        <Confirm
          message={t('"{name}" will be deleted for good', { name: nameOf(purging) })}
          detail={
            purging.shape !== BROKEN && purging.kind !== "page"
              ? [t("Everything inside will be deleted too")]
              : undefined
          }
          ok={t("Delete for good")}
          cancel={t("Cancel")}
          onOk={() => {
            const { id } = purging
            setPurging(null)
            purge(id).then(
              () => onPick(undefined),
              () => showToast({ kind: "warn", message: kit.message("Could not delete") }),
            )
          }}
          onCancel={() => setPurging(null)}
        />
      )}
    </>
  )
}
