// 版に入ったチケット: 前の版のタグから付ける点までに main へ入った取り込みのコミットのうち、チケットの最後の取り込み（trailer の Done: true）の物のチケット。
// テスターが revert した取り込み（revert のコミットの Reverts）は数えない。戻したあとで頼み直して入った物は、その取り込みで数える
import { addresseeOf, revertedBy } from "../integration"

export type Commit = { sha: string; message: string }

/** 古い順のコミット commits から、版に入ったチケット（M-xxxx。重ねず、入った順） */
export function doneTicketsOf(commits: readonly Commit[]): string[] {
  const done = new Map<string, string>()
  for (const c of commits) {
    const reverted = revertedBy(c.message)
    if (reverted !== undefined) {
      done.delete(reverted)
      continue
    }
    const a = addresseeOf(c.message)
    if (a?.done) done.set(c.sha, a.ticket)
  }
  return [...new Set(done.values())]
}
