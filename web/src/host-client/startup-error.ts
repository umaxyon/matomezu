// 追加プラグインのどれかを組めずに起動を止める窓の、組めなかった物を集め、起動エラーの画面に出す物（種類 plugins-not-added）を作る。
// 原因は組めなかった追加プラグインの id と理由の文。直す手は、出している物をホストで無効に戻す（もう無効か外れている物はホストが飛ばす。できたらホストクライアントが窓を読み直す）。利用者の窓は、画面を出す前に一度行い、直せれば画面を出さない。
// 途中で断られたら、断られた物から後ろが残る（それより前の物は無効になっている）
import type { MatomezuError } from "../core/errors"
import type { StartupCause, StartupError, StartupFixOutcome } from "../store/options"
import type { HostClient, Loaded } from "./client"

// 組めなかった追加プラグイン: 読み込めなかった物（loadFailed）と、use（インスタンスの use で足す）が E317 で断った物（details の E318 の順）。
// どれも組めれば空。use が E317 のほかを投げたら、そのまま投げる
export function pluginsNotAdded(loadFailed: Loaded["failed"], use: () => void): StartupCause[] {
  const causes = loadFailed.map(f => ({ name: f.id, reason: reasonOf(f.error) }))
  try {
    use()
  } catch (e) {
    if ((e as Partial<MatomezuError>).code !== "E317") throw e
    for (const d of (e as MatomezuError).details)
      causes.push({ name: String(d.params.plugin), reason: String(d.params.reason) })
  }
  return causes
}

// 原因 causes の起動エラーの画面に出す物（直す手のある物。直せない窓には、原因 causes だけの { kind: "plugins-not-added", causes } を渡す）。直す手は disable でホストで無効に戻す（利用者の窓は、画面を出す前に一度 fix を行い、直せなかったときだけ画面を出す）
export function pluginsNotAddedError(
  causes: readonly StartupCause[],
  disable: HostClient["disableScreenPlugins"],
): Required<StartupError> {
  const fix = async (shown: readonly StartupCause[]): Promise<StartupFixOutcome> => {
    try {
      const answer = await disable(shown)
      if (answer.state !== "refused") return answer.state === "disabled" ? { state: "fixed" } : answer
      const from = shown.findIndex(c => c.name === answer.id)
      return { state: "refused", reason: answer.reason, causes: from < 0 ? shown : shown.slice(from) }
    } catch (e) {
      return { state: "refused", reason: reasonOf(e), causes: shown }
    }
  }
  return { kind: "plugins-not-added", causes, fix }
}

// error を理由の文にする
const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))
