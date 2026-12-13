// バックアップのフック: 常駐が持つバックアップの一覧と設定を聞き、今すぐ取る・設定を変える・リストアするのを頼む
import { useCallback, useEffect, useMemo, useState } from "react"
import type { BackupConfigured, BackupList, BackupRestoring, BackupSettings } from "../../../store/host-state"
import { useInstance } from "../../../ui/store-context"

// 一覧がまだ届いていないときの値と、聞けないとき（常駐が無い・利用者の窓でない）の値
export const BACKUPS_LOADING = "loading"
export const BACKUPS_UNAVAILABLE = "unavailable"

// 常駐が持つバックアップの一覧と設定（開いたときに聞く）と、頼む口。頼んだ答えの一覧は、この一覧に入れる。頼めなければ投げる
export function useBackups(): {
  list: BackupList | typeof BACKUPS_LOADING | typeof BACKUPS_UNAVAILABLE
  take: () => Promise<void>
  configure: (settings: BackupSettings) => Promise<BackupConfigured>
  restore: (name: string) => Promise<BackupRestoring>
  reload: () => void
} {
  const instance = useInstance()
  const [list, setList] = useState<BackupList | typeof BACKUPS_LOADING | typeof BACKUPS_UNAVAILABLE>(BACKUPS_LOADING)
  const reload = useCallback(() => {
    // 聞けなければ、前に聞けた一覧はそのまま（リストアで常駐が立ち直る間も）
    instance.backups().then(setList, () => setList(was => (was === BACKUPS_LOADING ? BACKUPS_UNAVAILABLE : was)))
  }, [instance])
  useEffect(reload, [reload])
  return useMemo(
    () => ({
      list,
      reload,
      take: async () => setList(await instance.takeBackup()),
      configure: async settings => {
        const answer = await instance.configureBackups(settings)
        if (answer.ok) setList(answer.backups)
        return answer
      },
      restore: name => instance.restoreBackup(name),
    }),
    [instance, list, reload],
  )
}

// 今すぐバックアップを取るのを頼む関数（取った一覧は返さない。ほかのプラグインのダイアログの［バックアップを取る］が使う）。頼めなければ投げる
export function useTakeBackup(): () => Promise<void> {
  const instance = useInstance()
  return useCallback(async () => {
    await instance.takeBackup()
  }, [instance])
}
