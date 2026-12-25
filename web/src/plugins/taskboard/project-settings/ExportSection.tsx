// プロジェクト設定の全般のタブの末尾の「エクスポート」: 押すと、プロジェクトアーカイブを「プロジェクト名-今日の日付.zip」でブラウザのダウンロードで落とす（確かめは挟まない）。
// 頼んでいる間はボタンを押せず、落とせなければその下に出す（大きすぎるときは、その訳を）
import { useState } from "react"
import { useMessages } from "../../../plugin-api/ui"
import { ActionButton, Note, Problem, Section, useExportArchive } from "../../base/ui"
import { kit } from "../kit"
import { PROJECT } from "../project"

export function ExportSection({ project, name }: { project: string; name: string }) {
  const t = useMessages(kit)
  const exportArchive = useExportArchive()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<"too-large" | "failed" | null>(null)
  const run = () => {
    setBusy(true)
    setFailed(null)
    exportArchive(PROJECT.id, project, `${name}-${localDate(new Date())}`)
      .catch((e: unknown) => setFailed((e as { code?: unknown }).code === "E469" ? "too-large" : "failed"))
      .finally(() => setBusy(false))
  }
  return (
    <Section title={t("Export")}>
      <Note>{t("Tickets, stories, histories and worker books in one file")}</Note>
      <div>
        <ActionButton raised disabled={busy} onClick={run}>
          {t("Export")}
        </ActionButton>
      </div>
      {failed && (
        <div ref={intoSight}>
          <Problem>
            {t(failed === "too-large" ? "The project is too large to export" : "Could not export the project")}
          </Problem>
        </div>
      )}
    </Section>
  )
}

// 出した訳は、タブの末尾のボタンの下に隠れるので、見える所まで送る
const intoSight = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" })

// その日の、この窓の時刻での日付（2026-12-12 の形）
const localDate = (d: Date) =>
  `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, "0")}-${`${d.getDate()}`.padStart(2, "0")}`
