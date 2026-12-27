// 設定画面の追加プラグインの節の、同梱プラグインの物: まだ入れていない同梱プラグインを並べる小見出し「同梱プラグイン」(?) と行（名前・id と版・概要・［インストール…］）と、
// 同梱プラグインから入れた物の行に出す、同梱の新しい版の 1 行（［更新…］）。押すと、常駐に同梱プラグインを入れる元として読んでもらい、
// 読めたらいつものインストールの確かめ（EnabledPluginDialogs）へ渡す。読めなければトーストで知らせる
import { useState } from "react"
import type { BundledPlugin, StagedPlugin } from "../../../store/host-state"
import { useMessages } from "../../../ui/i18n"
import { useActions } from "../../../ui/view-hooks"
import { rowClass } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { HelpButton } from "../utils/HelpButton"
import { useInPane } from "../window-io/hooks"
import { UsualBrowserOnly } from "../window-io/UsualBrowserOnly"
import styles from "./EnabledPluginsSetting.module.css"
import { useInstallPlugin } from "./hooks"

// 同梱プラグイン id を入れる元として読み、読めたら onStaged に渡す（読んでいる間は busy に id）
function useStageBundled(onStaged: (plugin: StagedPlugin) => void) {
  const { stagePlugin } = useInstallPlugin()
  const { showToast } = useActions()
  const [busy, setBusy] = useState<string | null>(null)
  const stage = async (id: string) => {
    setBusy(id)
    try {
      const answer = await stagePlugin({ bundled: id })
      if (answer.state === "staged") onStaged(answer.plugin)
      else showToast({ kind: "warn", message: kit.message("Could not install. Ask the AI for the reason") })
    } catch {
      showToast({ kind: "warn", message: kit.message("Could not install. Ask the AI for the reason") })
    } finally {
      setBusy(null)
    }
  }
  return { busy, stage }
}

// まだ入れていない同梱プラグインの小見出しと行（無ければ何も出さない）
export function BundledPluginRows({
  bundled,
  onStaged,
}: {
  bundled: readonly BundledPlugin[]
  onStaged: (plugin: StagedPlugin) => void
}) {
  const t = useMessages(kit)
  const { busy, stage } = useStageBundled(onStaged)
  const inPane = useInPane()
  const absent = bundled.filter(b => b.state === "absent")
  if (absent.length === 0) return null
  return (
    <div className={styles.bundled}>
      <p className={styles.bundledHead}>
        <strong>{t("Bundled plugins")}</strong>{" "}
        <span className={styles.originHelp}>
          <HelpButton
            text={t("Plugins distributed bundled with matomezu itself")}
            label={t("What bundled plugins are")}
          />
        </span>
      </p>
      {absent.map(b => (
        <div key={b.id} className={`${rowClass} ${styles.row} ${styles.bundledRow}`}>
          <div className={styles.body}>
            <span>
              <strong>{b.title} </strong>
              <small>{t("{id} v{version}", { id: b.id, version: b.version })}</small>
              {b.description ? (
                <>
                  <br />
                  <small>{b.description}</small>
                </>
              ) : null}
            </span>
          </div>
          <button
            type="button"
            className={styles.open}
            disabled={busy !== null || inPane}
            onClick={() => void stage(b.id)}
          >
            {t("Install a bundled plugin…")}
          </button>
        </div>
      ))}
    </div>
  )
}

// 同梱プラグインから入れた物 b の行に出す、同梱の新しい版の 1 行（新しい版が無ければ何も出さない）
export function BundledNewerLine({
  bundled,
  onStaged,
}: {
  bundled: BundledPlugin | undefined
  onStaged: (plugin: StagedPlugin) => void
}) {
  const t = useMessages(kit)
  const { busy, stage } = useStageBundled(onStaged)
  const inPane = useInPane()
  if (bundled?.state !== "newer") return null
  return (
    <span className={styles.bundledNewer}>
      <span>{t("A new version v{version} is bundled with matomezu", { version: bundled.version })}</span>
      <button
        type="button"
        className={styles.open}
        disabled={busy !== null || inPane}
        onClick={() => void stage(bundled.id)}
      >
        {t("Update a bundled plugin…")}
      </button>
      <UsualBrowserOnly />
    </span>
  )
}
