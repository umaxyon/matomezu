// アーカイブのフック: 常駐にレコードのアーカイブ（zip）を頼み、ブラウザのダウンロードで落とす。アーカイブのファイルのインポートの下見を頼む

import { useCallback } from "react"
import { isVisitor } from "../../../core/actor"
import type { ArchivePreviewAnswer, ImportArchiveAnswer } from "../../../store/host-state"
import { useActor, useInstance } from "../../../ui/store-context"

// 種類 subject の id のレコードのアーカイブを、ファイル name（.zip を付けて）で落とす関数。頼めないか落とせなければ投げる（大きすぎてインポートできない物になるなら、code が E469 の error）
export function useExportArchive(): (subject: string, id: string, name: string) => Promise<void> {
  const instance = useInstance()
  return useCallback(
    async (subject, id, name) => instance.downloadFile(`${name}.zip`, await instance.exportArchive(subject, id)),
    [instance],
  )
}

// プロジェクトアーカイブのファイル file の、元のレコードのフィールドを edits で直したインポートの下見を頼む関数。頼めなければ投げる
export function usePreviewArchive(): (
  file: Blob,
  edits: Readonly<Record<string, string>>,
) => Promise<ArchivePreviewAnswer> {
  const instance = useInstance()
  return useCallback((file, edits) => instance.previewArchive(file, edits), [instance])
}

// プロジェクトアーカイブのファイル file を、edits で直してインポートする関数（replace は入れ替えると決めたか）。頼めなければ投げる
export function useImportArchive(): (
  file: Blob,
  edits: Readonly<Record<string, string>>,
  replace: boolean,
) => Promise<ImportArchiveAnswer> {
  const instance = useInstance()
  return useCallback((file, edits, replace) => instance.importArchive(file, edits, replace), [instance])
}

// この窓からアーカイブをインポートできるか（利用者の窓だけ。ビジターの窓では、入口を出さない）
export const useCanImportArchive = (): boolean => !isVisitor(useActor())
