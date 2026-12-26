// アーカイブのフック: 常駐にレコードのアーカイブ（zip）を頼み、ブラウザのダウンロードで落とす。アーカイブのファイルのインポートの下見を頼む

import { useCallback } from "react"
import { isVisitor } from "../../../core/actor"
import type { ArchivePreviewAnswer, ArchiveWatch, ImportArchiveAnswer } from "../../../store/host-state"
import { useActor, useInstance } from "../../../ui/store-context"

// 種類 subject の id のレコードのアーカイブを、ファイル name（.zip を付けて）で落とす関数。頼めないか落とせなければ投げる（進み具合とやめる合図は watch）
export function useExportArchive(): (subject: string, id: string, name: string, watch?: ArchiveWatch) => Promise<void> {
  const instance = useInstance()
  return useCallback(
    async (subject, id, name, watch) =>
      instance.downloadFile(`${name}.zip`, await instance.exportArchive(subject, id, watch)),
    [instance],
  )
}

// プロジェクトアーカイブのファイル file の、元のレコードのフィールドを edits で直したインポートの下見を頼む関数（進み具合とやめる合図は watch）。頼めないか、やめたら投げる
export function usePreviewArchive(): (
  file: Blob,
  edits: Readonly<Record<string, string>>,
  watch?: ArchiveWatch,
) => Promise<ArchivePreviewAnswer> {
  const instance = useInstance()
  return useCallback((file, edits, watch) => instance.previewArchive(file, edits, watch), [instance])
}

// プロジェクトアーカイブのファイル file を、edits で直してインポートする関数（replace は入れ替えると決めたか。進み具合とやめる合図は watch）。頼めなければ投げる
export function useImportArchive(): (
  file: Blob,
  edits: Readonly<Record<string, string>>,
  replace: boolean,
  watch?: ArchiveWatch,
) => Promise<ImportArchiveAnswer> {
  const instance = useInstance()
  return useCallback((file, edits, replace, watch) => instance.importArchive(file, edits, replace, watch), [instance])
}

// この窓からアーカイブをインポートできるか（利用者の窓だけ。ビジターの窓では、入口を出さない）
export const useCanImportArchive = (): boolean => !isVisitor(useActor())
