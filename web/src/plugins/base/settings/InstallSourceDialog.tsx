// 追加プラグインをインストールするダイアログの 1 段目: 入れる元（このマシンの場所のパス・落としたフォルダか zip・選んだ zip）を常駐に読んでもらう。
// 読めたら onStaged に渡し（確かめは EnabledPluginDialogs）、読めなければ理由の行を出す（場所が無い・大きすぎる・ほかは「理由は AI に聞いてください」）
import { useId, useRef, useState } from "react"
import type { PluginSource, StagedPlugin } from "../../../store/host-state"
import { useMessages } from "../../../ui/i18n"
import { ModalForm } from "../dialog-host/Confirm"
import { ActionButton, Note, Problem } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { TextField } from "../text/TextField"
import { useInstallPlugin } from "./hooks"
import styles from "./InstallSourceDialog.module.css"
import { droppedPluginZip, isZipFile } from "./plugin-source"

// 読めなかった理由（not-dropped は、落とした物がフォルダでも zip でもない）
type Refused = "not-found" | "too-large" | "refused" | "not-dropped"

export function InstallSourceDialog({
  onStaged,
  onCancel,
}: {
  onStaged: (plugin: StagedPlugin) => void
  onCancel: () => void
}) {
  const t = useMessages(kit)
  const { stagePlugin } = useInstallPlugin()
  const [path, setPath] = useState("")
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<Refused | null>(null)
  const pathId = useId()
  const read = async (source: PluginSource) => {
    setBusy(true)
    setRefused(null)
    try {
      const answer = await stagePlugin(source)
      if (answer.state === "staged") onStaged(answer.plugin)
      else setRefused(answer.state)
    } catch {
      setRefused("refused")
    } finally {
      setBusy(false)
    }
  }
  const readPath = () => {
    if (path.trim() !== "" && !busy) void read({ path })
  }
  return (
    <ModalForm title={t("Install an added plugin")} cancel={t("Cancel")} onCancel={onCancel} width={560}>
      <label className={styles.label} htmlFor={pathId}>
        {t("A place on this machine")}
      </label>
      <div className={styles.pathRow}>
        <TextField
          id={pathId}
          className={styles.path}
          value={path}
          onChange={e => setPath(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) readPath()
          }}
        />
        <ActionButton disabled={path.trim() === "" || busy} onClick={readPath}>
          {t("Read")}
        </ActionButton>
      </div>
      <Note>{t("The plugin's folder (the one with matomezu.json), its matomezu.json, or a zip")}</Note>
      <span className={styles.label}>{t("Or send it from the browser")}</span>
      <DropZone busy={busy} onZip={zip => void read({ zip })} onNotDropped={() => setRefused("not-dropped")} />
      <Note>{t("Files starting with . and node_modules are not sent")}</Note>
      {refused && (
        <Problem>
          {refused === "not-found"
            ? t("⚠ It is not found")
            : refused === "too-large"
              ? t("⚠ The zip is too large")
              : refused === "not-dropped"
                ? t("⚠ Drop the plugin's folder or a zip")
                : t("⚠ It could not be read. Ask the AI for the reason")}
        </Problem>
      )}
    </ModalForm>
  )
}

// フォルダか zip を落とす枠と、［zip を選ぶ…］
function DropZone({
  busy,
  onZip,
  onNotDropped,
}: {
  busy: boolean
  onZip: (zip: Blob) => void
  onNotDropped: () => void
}) {
  const t = useMessages(kit)
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 落とす枠。キーで選ぶ道は中の［zip を選ぶ…］
    <div
      className={styles.drop}
      data-over={over || undefined}
      onDragOver={e => {
        if (!e.dataTransfer.types.includes("Files")) return
        e.preventDefault()
        e.stopPropagation() // 受けるので上へ伝えない（伝えると、WindowRoot が受けない物として止める）
        e.dataTransfer.dropEffect = "copy"
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={e => {
        e.preventDefault()
        e.stopPropagation()
        setOver(false)
        if (busy) return
        void droppedPluginZip(e.dataTransfer.items).then(zip => (zip ? onZip(zip) : onNotDropped()))
      }}
    >
      <span>{t("Drop the plugin's folder or a zip here")}</span>
      <ActionButton disabled={busy} onClick={() => input.current?.click()}>
        {t("Choose a zip…")}
      </ActionButton>
      <input
        ref={input}
        className={styles.file}
        type="file"
        accept=".zip,application/zip"
        tabIndex={-1}
        aria-hidden
        onChange={e => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file && isZipFile(file)) onZip(file)
          else if (file) onNotDropped()
        }}
      />
    </div>
  )
}
