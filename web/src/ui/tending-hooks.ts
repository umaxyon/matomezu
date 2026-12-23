// 窓が進めているレコードのフック（matomezu/ui）: 画面が利用者の代わりに物事を進めるプラグインが、進めている窓が閉じたことをほかの窓に知らせ、AI の呼び出しの記録を読む

import { useEffect, useId } from "react"
import type { RecordedCall } from "../store/state"
import { useInstance, useMatomezuState } from "./store-context"

// 描いている間、レコード ids をこの窓が進めていると名乗る（窓が閉じるか、つながりが切れると、常駐が外す）
export function useTendRecords(ids: readonly string[]): void {
  const { setTending } = useInstance()
  const key = useId()
  const joined = ids.join(" ")
  // biome-ignore lint/correctness/useExhaustiveDependencies: レコードの並びは joined で比べる
  useEffect(() => setTending(key, [...ids]), [setTending, key, joined])
  useEffect(() => () => setTending(key, []), [setTending, key])
}

// どこかの窓（この窓も）が進めているレコードの id。窓を読み込み直す間やつなぎ直す間は、短い間だけ外れる
export const useTendedRecords = (): readonly string[] => useMatomezuState(s => s.tendedRecords)

const NO_CALLS: readonly RecordedCall[] = []

// 役 recorded-calls のレコード record の参加者の、MCP 公開ツールの呼び出し（古い順。記録が無ければ空）
export const useRecordedCalls = (record: string): readonly RecordedCall[] =>
  useMatomezuState(s => s.recordedCalls[record] ?? NO_CALLS)
