// 常駐が知らせる AI の呼び出しの記録（役 recorded-calls のレコードの id → 古い順の呼び出し）を、窓が持つ分に合わせる

import type { MatomezuState, RecordedCall } from "../store/state"

export type RecordedCalls = MatomezuState["recordedCalls"]

// 1 つのレコードに持つ呼び出しの数（常駐の recordedCallsMax と同じ）
const CALLS_MAX = 300

const same = (a: RecordedCall, b: RecordedCall) => a.seq === b.seq && a.time === b.time

// 知らされた呼び出し call を足す（もう持っていれば変えない）
export const withCall = (held: RecordedCalls, record: string, call: RecordedCall): RecordedCalls => {
  const calls = held[record] ?? []
  return calls.some(c => same(c, call)) ? held : { ...held, [record]: [...calls, call].slice(-CALLS_MAX) }
}

// レコード record が無くなったので、その記録を消す
export const withoutCalls = (held: RecordedCalls, record: string): RecordedCalls => {
  const { [record]: _, ...rest } = held
  return rest
}

// 読んだ物 read（在るレコードの全部）に、窓が持つ分を時刻の順に合わせる。読んでいる間に知らされた呼び出しも、起動し直した常駐が失った呼び出しも残る。
// read に無いレコードの分は消す
export const withReadCalls = (held: RecordedCalls, read: RecordedCalls): RecordedCalls =>
  Object.fromEntries(
    Object.entries(read).map(([record, got]) => {
      const missing = (held[record] ?? []).filter(c => !got.some(g => same(g, c)))
      const calls = [...got, ...missing].sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.seq - b.seq))
      return [record, calls.slice(-CALLS_MAX)]
    }),
  )
