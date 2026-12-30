// 設定の保存の終わりを、一覧と今すぐ取るのが待つ。保存が終わらなければ、一覧はそのまま聞き、今すぐ取るのは取らずに投げる
import { afterEach, beforeEach, expect, jest, test } from "bun:test"
import { BACKUP_WAIT_MS, createBackupWait } from "../../web/src/store/backup-wait"
import type { BackupConfigured, BackupList } from "../../web/src/store/host-state"

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

const LIST: BackupList = {
  database: "",
  daily: "on",
  keep: 7,
  dir: "",
  defaultDir: "",
  entries: [],
  restoreFailed: false,
}

function waitWithStuckSave() {
  const calls: string[] = []
  const listed = (call: string) => {
    calls.push(call)
    return Promise.resolve(LIST)
  }
  const save = Promise.withResolvers<BackupConfigured>()
  const wait = createBackupWait(() => ({
    list: () => listed("list"),
    take: () => listed("take"),
    configure: settings => {
      calls.push(`configure ${JSON.stringify(settings)}`)
      return save.promise
    },
    restore: async () => ({ ok: true }),
  }))
  return { wait, calls, save }
}

test("保存が終わってから、一覧を聞き、取る", async () => {
  const { wait, calls, save } = waitWithStuckSave()
  const all = [wait.configure({ keep: 30 }), wait.list(), wait.take()]
  await Promise.resolve()
  expect(calls).toEqual(['configure {"keep":30}'])
  save.resolve({ ok: true, backups: LIST })
  await Promise.all(all)
  expect(calls.slice(1).sort()).toEqual(["list", "take"])
})

test("保存に失敗しても、次の保存と一覧は進む", async () => {
  const { wait, calls, save } = waitWithStuckSave()
  const first = wait.configure({ keep: 30 })
  const second = wait.configure({ daily: "off" })
  save.reject(new Error("no answer"))
  await expect(first).rejects.toThrow()
  await expect(second).rejects.toThrow()
  await wait.list()
  expect(calls).toEqual(['configure {"keep":30}', 'configure {"daily":"off"}', "list"])
})

test("保存が終わらなければ、一覧は待つのをやめて聞き、今すぐ取るのは取らずに投げる", async () => {
  const { wait, calls } = waitWithStuckSave()
  void wait.configure({ keep: 30 })
  const list = wait.list()
  const take = wait.take()
  take.catch(() => {})
  jest.advanceTimersByTime(BACKUP_WAIT_MS)
  expect(await list).toBe(LIST)
  await expect(take).rejects.toThrow()
  expect(calls).toEqual(['configure {"keep":30}', "list"])
})
