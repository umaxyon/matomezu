// 例外そのものを調べるテストと、問題のコードの並びを調べるテストで使う
import type { MatomezuError } from "../../web/src/core/errors"

export function thrown(run: () => unknown, otherwise: null | undefined = undefined) {
  try {
    run()
  } catch (e) {
    return e
  }
  return otherwise
}

export function thrownCodes(run: () => unknown) {
  const e = thrown(run, null)
  return e instanceof Error && e.name === "MatomezuError" ? (e as MatomezuError).details.map(p => p.code) : e
}
