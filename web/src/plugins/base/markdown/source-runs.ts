// 見える字と原文の対応（MarkdownRun の並び）を作り、引く。作るのは parse.ts、引くのはスパンの名前（visible-text.ts）と描いた文書の上の位置（マークダウンのページの検索・鳥の道具）
import { NO_CHARACTER_REFERENCE, readCharacterReference } from "./character-reference"
import type { MarkdownRange, MarkdownRun } from "./parse"

// 突き合わせの読み方: text は文中の普通の字（エスケープと文字参照を読む）、code はコードと生の HTML（字のまま。表の中の \| だけ | に読む）
type RunMode = "text" | "code"

const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/
// 見える字に出ない原文の字（行の頭と終わりの空白・引用の >・コードの両端の空白と、行の終わりの空白のあとの改行）
const HIDDEN = new Set([" ", "\t", ">", "\n", "\r"])

// 見える字 value を、原文 source の range の中と頭から突き合わせて、対応を作る（value のすべての字がどれか 1 つに入る）。
// 突き合わせが崩れたら、value 全体と range 全体の置き換え 1 つにする
export function runsOf(source: string, range: MarkdownRange, value: string, mode: RunMode): MarkdownRun[] {
  const runs: MarkdownRun[] = []
  const push = (at: number, length: number, start: number, end: number) => {
    const last = runs.at(-1)
    const same = length === end - start
    if (last && same && isSameRun(last) && last.at + last.length === at && last.range.end === start) {
      last.length += length
      last.range.end = end
    } else runs.push({ at, length, range: { start, end } })
  }
  let i = 0
  let j = range.start
  while (i < value.length) {
    if (j >= range.end) return [{ at: 0, length: value.length, range: { ...range } }]
    const c = source[j]
    const v = value[i]
    const next = source[j + 1]
    if (
      mode === "text" &&
      c === "\\" &&
      j + 1 < range.end &&
      next !== undefined &&
      next === v &&
      ASCII_PUNCTUATION.test(next)
    ) {
      push(i, 1, j, j + 2)
      i += 1
      j += 2
      continue
    }
    if (mode === "text" && c === "&") {
      const ref = readCharacterReference(source.slice(j, Math.min(range.end, j + 40)))
      if (ref !== NO_CHARACTER_REFERENCE && value.startsWith(ref.value, i)) {
        push(i, ref.value.length, j, j + ref.length)
        i += ref.value.length
        j += ref.length
        continue
      }
    }
    if (c === v) {
      push(i, 1, j, j + 1)
      i += 1
      j += 1
      continue
    }
    if (mode === "code" && c === "\\" && next === "|" && v === "|") {
      push(i, 1, j, j + 2)
      i += 1
      j += 2
      continue
    }
    if (c === undefined || !HIDDEN.has(c)) return [{ at: 0, length: value.length, range: { ...range } }]
    j += 1
  }
  return runs
}

// 見える字を頭から割った並び pieces（字 text を持つ物。コードの色の並びなど）を、対応 runs の境でも割り、対応ごとにまとめる。
// 割った物は、元の物の中身に、見える字の中の頭の位置 head を足す
export function splitByRuns<P extends { text: string }>(
  pieces: readonly P[],
  runs: readonly MarkdownRun[],
): { run: MarkdownRun; pieces: (P & { head: number })[] }[] {
  return runs.map(run => {
    const [from, to] = [run.at, run.at + run.length]
    let at = 0
    const inside = pieces.flatMap(p => {
      const head = at
      at += p.text.length
      const text = p.text.slice(Math.max(from - head, 0), Math.max(to - head, 0))
      return text ? [{ ...p, text, head: Math.max(head, from) }] : []
    })
    return { run, pieces: inside }
  })
}

// 原文と字ごとに 1:1 の対応か（違えば置き換え: 中の位置は引けない）
export const isSameRun = (run: MarkdownRun): boolean => run.length === run.range.end - run.range.start

// 対応の見える字が、原文の範囲にかからないときの値
export const NO_PART = "none"

// 対応 run の見える字のうち、原文の [start, end) にかかる所（見える字の中の [from, to)）。置き換えは、少しでもかかればまるごと
export function visiblePartOf(
  run: MarkdownRun,
  start: number,
  end: number,
): { from: number; to: number } | typeof NO_PART {
  const { range } = run
  if (!(range.start < end && start < range.end)) return NO_PART
  if (!isSameRun(run)) return { from: run.at, to: run.at + run.length }
  return {
    from: run.at + Math.max(start, range.start) - range.start,
    to: run.at + Math.min(end, range.end) - range.start,
  }
}

// 対応 run の見える字の頭から offset 字目（0〜length）の、原文の位置。置き換えの中は、side が start なら頭へ、end なら終わりへ寄せる
export function sourceOffsetOf(run: MarkdownRun, offset: number, side: "start" | "end"): number {
  const at = Math.min(Math.max(offset, 0), run.length)
  if (isSameRun(run)) return run.range.start + at
  if (at === 0) return run.range.start
  if (at === run.length) return run.range.end
  return side === "start" ? run.range.start : run.range.end
}

// 見える字の範囲の、原文の範囲が決まらないときの値
export const NO_SOURCE_RANGE = "none"

// 見える字の [from, to)（from < to）の、原文の範囲。対応の境では、頭は後ろの対応の頭、終わりは前の対応の終わり（間の原文の字は入れない）。
// 頭か終わりが置き換えの中に入るときは、範囲が決まらないので NO_SOURCE_RANGE
export function sourceRangeOf(
  runs: readonly MarkdownRun[],
  from: number,
  to: number,
): MarkdownRange | typeof NO_SOURCE_RANGE {
  const head = runs.find(r => r.at <= from && from < r.at + r.length)
  const tail = runs.find(r => r.at < to && to <= r.at + r.length)
  if (!head || !tail || from >= to) return NO_SOURCE_RANGE
  const start = isSameRun(head) ? head.range.start + from - head.at : from === head.at ? head.range.start : undefined
  const end = isSameRun(tail)
    ? tail.range.start + to - tail.at
    : to === tail.at + tail.length
      ? tail.range.end
      : undefined
  return start === undefined || end === undefined ? NO_SOURCE_RANGE : { start, end }
}

// 対応 runs を、見える字の [from, to) にかかる所に切り詰める（字ごとの対応は原文の範囲も詰め、置き換えはまるごと残す）
export function runsWithin(runs: readonly MarkdownRun[], from: number, to: number): MarkdownRun[] {
  return runs.flatMap(r => {
    const [head, tail] = [Math.max(from, r.at), Math.min(to, r.at + r.length)]
    if (head >= tail) return []
    if (!isSameRun(r)) return [r]
    const start = r.range.start + head - r.at
    return [{ at: head, length: tail - head, range: { start, end: start + tail - head } }]
  })
}
