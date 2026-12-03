// 物 el が、スクロールする入れ物 root の見える所から margin（px）の内に入ったかを返すフック（一度入ったら、それからはずっと true）。
// 描くと重い物（絵文字の絵・スクラップトレイのサムネイルの絵など）を、見える所に近づくまで描かないのに使う

import { type RefObject, useEffect, useState } from "react"

export function useCameNear(
  el: RefObject<HTMLElement | null>,
  root: RefObject<HTMLElement | null>,
  margin: number,
): boolean {
  const [near, setNear] = useState(false)
  useEffect(() => {
    const target = el.current
    if (near || target === null) return
    const seen = new IntersectionObserver(entries => entries.some(e => e.isIntersecting) && setNear(true), {
      root: root.current,
      rootMargin: `${margin}px 0px`,
    })
    seen.observe(target)
    return () => seen.disconnect()
  }, [el, root, margin, near])
  return near
}
