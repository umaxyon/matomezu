// アーカイブのフック: 常駐にレコードのアーカイブ（zip）を頼み、ブラウザのダウンロードで落とす

import { useCallback } from "react"
import { useInstance } from "../../../ui/store-context"

// 種類 subject の id のレコードのアーカイブを、ファイル name（.zip を付けて）で落とす関数。頼めないか落とせなければ投げる
export function useExportArchive(): (subject: string, id: string, name: string) => Promise<void> {
  const instance = useInstance()
  return useCallback(
    async (subject, id, name) => instance.downloadFile(`${name}.zip`, await instance.exportArchive(subject, id)),
    [instance],
  )
}
