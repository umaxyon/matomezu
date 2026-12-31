// 版の更新のフック
import { useMemo } from "react"
import type { AiProgram, BundledPlugin, UpdateStatus } from "../../../store/host-state"
import type { StaleBuild } from "../../../store/state"
import { useInstance, useMatomezuState } from "../../../ui/store-context"

// つなぎ直した常駐が、窓を開いたときと別の版か（同じなら null）
export const useStaleBuild = (): StaleBuild | null => useMatomezuState(s => s.staleBuild)

// 窓を読み込み直す（開いていたブックとページは URL に残る）
export const useReloadWindow = (): (() => void) => useInstance().reloadWindow

// 新しい版の確かめの結果がまだ届いていないときの値（useUpdateStatus）
export const NO_UPDATE_STATUS = "none"
// 新しい版をまだ知らないときの値
export const NO_LATEST = "none"
// まだ確かめていないときの値
export const NOT_CHECKED = "none"
// 画面から版を上げられないときの値（入れた道具を見分けられない）
export const NO_UPDATE_RUN = "none"

// プラグインに渡す、新しい版の確かめの結果（ホストが渡す UpdateStatus の、無い物を名前の付いた値にした物）。
// latest は新しい版、checkedAt は確かめた時、run は画面から版を上げる様子（ready は上げられる、running は上げている、failed は上げられなかったか、途中でできなかった事がある）
export interface UpdateCheck {
  state: UpdateStatus["state"]
  version: string
  latest: string | typeof NO_LATEST
  checkedAt: string | typeof NOT_CHECKED
  run: NonNullable<UpdateStatus["run"]> | typeof NO_UPDATE_RUN
}

// ホストが渡す確かめの結果 s の、プラグインに渡す形
const checkOf = (s: UpdateStatus): UpdateCheck => ({
  state: s.state,
  version: s.version,
  latest: s.latest ?? NO_LATEST,
  checkedAt: s.checkedAt ?? NOT_CHECKED,
  run: s.run ?? NO_UPDATE_RUN,
})

// 新しい版の確かめの結果（常駐が持つ物。まだ届いていなければ NO_UPDATE_STATUS）
export const useUpdateStatus = (): UpdateCheck | typeof NO_UPDATE_STATUS => {
  const status = useMatomezuState(s => s.updateStatus)
  return useMemo(() => (status ? checkOf(status) : NO_UPDATE_STATUS), [status])
}

// 更新した matomezu のフックを、利用者が承認し直すまで止めている AI のプログラム（無ければ空）
export const useHooksStopped = (): readonly AiProgram[] => {
  const stopped = useMatomezuState(s => s.updateStatus?.hooksStopped)
  const programs = useMatomezuState(s => s.aiPrograms)
  return useMemo(() => programs.filter(p => stopped?.includes(p.id)), [stopped, programs])
}

// 新しい版を今確かめるのをホストに頼む（結果は useUpdateStatus に入る）。頼めなければ投げる
export const useCheckUpdate = (): (() => Promise<void>) => useInstance().checkUpdate

// 版を上げ始めるのをホストに頼む（様子は useUpdateStatus の run に入る。上げられないか、もう上げていれば false）。頼めなければ投げる
export const useRunUpdate = (): (() => Promise<boolean>) => useInstance().runUpdate

// 最後に版を上げたときの出力をホストに聞く。聞けなければ投げる
export const useUpdateLog = (): (() => Promise<string>) => useInstance().updateLog

// 同梱プラグインから入れた物より同梱の版が新しい同梱プラグイン（無ければ空）
const NO_BUNDLED: readonly BundledPlugin[] = []
export const useBundledNewer = (): readonly BundledPlugin[] => {
  const bundled = useMatomezuState(s => s.hostPlugins?.bundled)
  return useMemo(() => bundled?.filter(b => b.state === "newer") ?? NO_BUNDLED, [bundled])
}
