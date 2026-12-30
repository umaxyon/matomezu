// バックアップの設定の保存を、頼んだ順に 1 つずつ常駐に頼む所。一覧と設定を聞くのと、今すぐ取るのは、進んでいる保存が終わってから頼む
// （設定画面を閉じて開き直しても保存する前の値を見せず、残す数を増やした直後に取っても前の数で古いバックアップを消さないように）。
// 保存が BACKUP_WAIT_MS 待っても終わらなければ、一覧はそのまま聞き、今すぐ取るのは取らずに投げる。
// インスタンスごとに 1 つ作る（createMatomezuInstance）
import { fail } from "../core/errors"
import type { StoreOptions } from "./options"

export const BACKUP_WAIT_MS = 5000

type BackupHost = NonNullable<StoreOptions["backupHost"]>

export function createBackupWait(host: () => BackupHost): Pick<BackupHost, "list" | "take" | "configure"> {
  let saving: Promise<unknown> = Promise.resolve() // 頼んだ保存が全部終わると済む（失敗しても済む）
  // 今までに頼んだ保存が終わったか（待ちきれなければ false）
  const saved = async (): Promise<boolean> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<boolean>(resolve => {
      timer = setTimeout(() => resolve(false), BACKUP_WAIT_MS)
    })
    try {
      return await Promise.race([saving.then(() => true), late])
    } finally {
      clearTimeout(timer)
    }
  }
  return {
    list: async () => {
      await saved()
      return await host().list()
    },
    take: async () => {
      if (!(await saved())) fail("E444", { request: "take", status: "the settings are still being saved" })
      return await host().take()
    },
    configure: settings => {
      const asked = saving.then(() => host().configure(settings))
      saving = asked.catch(() => {})
      return asked
    },
  }
}
