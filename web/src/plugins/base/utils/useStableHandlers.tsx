// 受け口（関数）の集まりを、描き直しても同じ物のまま渡す: 返す物の関数は、呼ばれたときに最後に描いたときの関数を呼ぶ。
// memo にしたコンポーネントへ受け口を渡しても、描き直しの引き金にならない。返す物の関数の顔ぶれは、初めに渡した物で決まる
import { useRef } from "react"

// biome-ignore lint/suspicious/noExplicitAny: 受け口の引数は、渡す側の関数のまま
type Handlers = Record<string, (...args: any[]) => unknown>

export function useStableHandlers<H extends Handlers>(handlers: H): H {
  const latest = useRef(handlers)
  latest.current = handlers
  const stable = useRef<H | null>(null)
  if (stable.current === null)
    stable.current = Object.fromEntries(
      Object.keys(handlers).map(k => [k, (...args: unknown[]) => latest.current[k]?.(...args)]),
    ) as H
  return stable.current
}
