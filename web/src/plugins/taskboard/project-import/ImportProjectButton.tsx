// プロジェクトの一覧の題の行の［インポート］（アイコン）: 押すとファイルを選ばせ、選んだらプロジェクトのインポートのダイアログを開く。
// インポートできない窓（ビジターの窓）には出さない
import { useRef, useState } from "react"
import { useMessages } from "../../../plugin-api/ui"
import { LineIcon, useCanImportArchive, useLandmarkRef } from "../../base/ui"
import { kit } from "../kit"
import { PROJECT_IMPORT_LANDMARK } from "../tour"
import { ImportProjectDialog } from "./ImportProjectDialog"
import styles from "./ImportProjectDialog.module.css"

export function ImportProjectButton() {
  const t = useMessages(kit)
  const can = useCanImportArchive()
  const landmark = useLandmarkRef<HTMLButtonElement>(PROJECT_IMPORT_LANDMARK.id)
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  if (!can) return null
  return (
    <>
      <button
        ref={landmark}
        type="button"
        className={styles.import}
        title={t("Import a project")}
        aria-label={t("Import a project")}
        onClick={() => input.current?.click()}
      >
        <ImportIcon />
      </button>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        className={styles.file}
        onChange={e => {
          const picked = e.target.files?.[0]
          e.target.value = ""
          if (picked) setFile(picked)
        }}
      />
      {file && <ImportProjectDialog file={file} onClose={() => setFile(null)} />}
    </>
  )
}

// インポート: 受け皿へ下りる矢
const ImportIcon = () => (
  <LineIcon size={15}>
    <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 15v4h14v-4" />
  </LineIcon>
)
