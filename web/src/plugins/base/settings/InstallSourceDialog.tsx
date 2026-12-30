// 追加プラグインをインストールするダイアログの 1 段目: インストール元（入力Formに打った、このマシンの場所・npm の名前・URL。落としたフォルダか zip・選んだ zip）を常駐に読んでもらう。
// 読めたら onStaged に渡し（確かめは EnabledPluginDialogs）、読めなければ理由の行を出す
import { useId, useRef, useState } from "react"
import type { PluginSource, StagedPlugin } from "../../../store/host-state"
import { useMessages } from "../../../ui/i18n"
import { useHoldUnfinished } from "../../../ui/unfinished-hooks"
import { ModalForm } from "../dialog-host/Confirm"
import { ActionButton, Note, Problem } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { TextField } from "../text/TextField"
import { HelpButton } from "../utils/HelpButton"
import { useDropZone } from "./drop-zone"
import { useInstallPlugin } from "./hooks"
import styles from "./InstallSourceDialog.module.css"
import { type ZipEntry, zipStored } from "./zip"

// 窓に落とされた追加プラグインの入れる元を、常駐へ送る zip にする: 落とされた物が zip ならそのまま、フォルダなら中のファイルを縮めない zip に包む。
// フォルダの中の、入れるときに写さない物（. で始まる物と node_modules。常駐の plugin.Skipped と同じ）は読まない（大きな依存のパッケージを送らないため）

// 写さない物の名前
const skipped = (name: string) => name === "node_modules" || name.startsWith(".")

// zip のファイルか（名前の末尾か種類で見る）
const isZipFile = (file: File) =>
  file.name.toLowerCase().endsWith(".zip") ||
  file.type === "application/zip" ||
  file.type === "application/x-zip-compressed"

const entriesOf = (dir: FileSystemDirectoryEntry) =>
  new Promise<FileSystemEntry[]>((resolve, reject) => {
    const reader = dir.createReader()
    const all: FileSystemEntry[] = []
    // readEntries は一度に全部を返さないので、空が返るまで読む
    const next = () =>
      reader.readEntries(batch => {
        if (batch.length === 0) resolve(all)
        else {
          all.push(...batch)
          next()
        }
      }, reject)
    next()
  })

const fileOf = (entry: FileSystemFileEntry) => new Promise<File>((resolve, reject) => entry.file(resolve, reject))

// フォルダ dir の中のファイルを、dir の名前から始まる道で集める
const filesIn = async (dir: FileSystemDirectoryEntry, at: string, out: ZipEntry[]) => {
  for (const entry of await entriesOf(dir)) {
    if (skipped(entry.name)) continue
    const path = `${at}/${entry.name}`
    if (entry.isDirectory) await filesIn(entry as FileSystemDirectoryEntry, path, out)
    else if (entry.isFile)
      out.push({ path, data: new Uint8Array(await (await fileOf(entry as FileSystemFileEntry)).arrayBuffer()) })
  }
}

// 落とされた物 1 つを、常駐へ送る zip にする（フォルダでも zip でもなければ undefined）
async function droppedPluginZip(items: DataTransferItemList): Promise<Blob | undefined> {
  const item = items[0]
  if (item?.kind !== "file") return undefined
  const entry = item.webkitGetAsEntry()
  if (entry?.isDirectory) {
    const files: ZipEntry[] = []
    await filesIn(entry as FileSystemDirectoryEntry, entry.name, files)
    return new Blob([zipStored(files)])
  }
  const file = item.getAsFile()
  return file && isZipFile(file) ? file : undefined
}

// 鍵を含みうる URL か（クエリ・# のあと・利用者名）。書きかけ置き場には預けない
const mayHoldKey = (path: string): boolean => /^\s*https?:\/\/.*[?#@]/i.test(path)

// 読めなかった理由（not-dropped は、落とした物がフォルダでも zip でもない。unreadable は、落としたフォルダをブラウザが読めない）
type Refused = "not-found" | "too-large" | "api-version" | "refused" | "not-dropped" | "unreadable"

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
  useHoldUnfinished(kit, { form: "install-source" }, "", mayHoldKey(path) ? "" : path, setPath) // 読むまで書きかけ置き場に預ける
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
  // 落とした物を zip にして読む（フォルダの中を読む間も、ほかの物を受けない）
  const readDropped = async (items: DataTransferItemList) => {
    if (busy) return
    setBusy(true)
    setRefused(null)
    try {
      const zip = await droppedPluginZip(items)
      if (zip) await read({ zip })
      else setRefused("not-dropped")
    } catch {
      setRefused("unreadable")
    } finally {
      setBusy(false)
    }
  }
  const readPath = () => {
    if (path.trim() !== "" && !busy) void read({ text: path })
  }
  return (
    <ModalForm title={t("Install an added plugin")} cancel={t("Cancel")} onCancel={onCancel} width={560}>
      <div className={styles.labelRow}>
        <label className={styles.label} htmlFor={pathId}>
          {t("A place on this machine, an npm name or a URL")}
        </label>
        <HelpButton
          text={t("A plugin's folder, a zip, a tgz, an npm name (@you/hello@1.2.0) or an https URL")}
          label={t("What can be given here")}
        />
      </div>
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
      <span className={styles.label}>{t("Or send it from the browser")}</span>
      <DropZone
        busy={busy}
        onDropped={items => void readDropped(items)}
        onZip={zip => void read({ zip })}
        onNotDropped={() => setRefused("not-dropped")}
      />
      <Note>{t("Files starting with . and node_modules are not sent")}</Note>
      {refused && (
        <Problem>
          {refused === "not-found"
            ? t("⚠ It is not found")
            : refused === "too-large"
              ? t("⚠ The zip is too large")
              : refused === "api-version"
                ? t("⚠ It does not fit this version of matomezu. Update the one that is older")
                : refused === "not-dropped"
                  ? t("⚠ Drop the plugin's folder or a zip")
                  : refused === "unreadable"
                    ? t("⚠ The folder could not be read")
                    : t("⚠ It could not be read. Ask the AI for the reason")}
        </Problem>
      )}
    </ModalForm>
  )
}

// フォルダか zip を落とす枠と、［zip を選ぶ…］
function DropZone({
  busy,
  onDropped,
  onZip,
  onNotDropped,
}: {
  busy: boolean
  onDropped: (items: DataTransferItemList) => void
  onZip: (zip: Blob) => void
  onNotDropped: () => void
}) {
  const t = useMessages(kit)
  const input = useRef<HTMLInputElement>(null)
  const drop = useDropZone(dropped => onDropped(dropped.items))
  return (
    // 落とす枠。キーで選ぶ道は中の［zip を選ぶ…］
    <div className={styles.drop} data-over={drop.over || undefined} {...drop.on}>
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
