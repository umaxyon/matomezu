// プロジェクト設定の全般のタブの末尾の「エクスポート」: 押すと、プロジェクトアーカイブを「プロジェクト名-今日の日付.zip」でブラウザのダウンロードで落とす（確かめは挟まない）。
// 頼んでいる間はボタンを押せず、その下に進み具合の棒を出す。落とせなければ、そこに訳を出す。設定を閉じても、終われば落ちる
import { useState } from "react"
import { useMessages } from "../../../plugin-api/ui"
import { ActionButton, type ArchiveProgress, Note, Problem, Section, useExportArchive } from "../../base/ui"
import { ArchiveProgressBar } from "../archive-progress/ArchiveProgressBar"
import { kit } from "../kit"
import { PROJECT } from "../project"

export function ExportSection({ project, name }: { project: string; name: string }) {
  const t = useMessages(kit)
  const exportArchive = useExportArchive()
  const [progress, setProgress] = useState<ArchiveProgress | null>(null)
  const [failed, setFailed] = useState(false)
  const run = () => {
    setProgress({ step: "exporting", percent: 0 })
    setFailed(false)
    exportArchive(PROJECT.id, project, `${name}-${localDate(new Date())}`, { told: setProgress })
      .catch(() => setFailed(true))
      .finally(() => setProgress(null))
  }
  return (
    <Section title={t("Export")}>
      <Note>{t("Tickets, stories, histories and worker books in one file")}</Note>
      <div>
        <ActionButton raised disabled={progress !== null} onClick={run}>
          {t("Export")}
        </ActionButton>
      </div>
      {progress && (
        <div ref={intoSight}>
          <ArchiveProgressBar progress={progress} />
        </div>
      )}
      {failed && (
        <div ref={intoSight}>
          <Problem>{t("Could not export the project")}</Problem>
        </div>
      )}
    </Section>
  )
}

// 出した棒と訳は、タブの末尾のボタンの下に隠れるので、見える所まで送る
const intoSight = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" })

// その日の、この窓の時刻での日付（2026-12-12 の形）
const localDate = (d: Date) =>
  `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, "0")}-${`${d.getDate()}`.padStart(2, "0")}`
