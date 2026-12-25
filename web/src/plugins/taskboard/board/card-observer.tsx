// 1 レーンで見張りを共有する。スクロールのたびに全カードの位置を読まず、縦の並びでも最大化した横の並びでも
// 見える範囲の前後に出入りした物だけを描き直す。空の時もアンカーと Tab の行き先は同じ要素に残す
export function cardObserver() {
  const changes = new Map<Element, (near: boolean) => void>()
  let view: IntersectionObserver | undefined
  let sizes: ResizeObserver | undefined
  return (el: HTMLDivElement, change: (near: boolean) => void) => {
    view ??= new IntersectionObserver(
      entries => {
        for (const entry of entries) changes.get(entry.target)?.(entry.isIntersecting)
      },
      { root: el.parentElement, rootMargin: "320px" },
    )
    sizes ??= new ResizeObserver(entries => {
      for (const entry of entries) {
        const card = entry.target
        const height = entry.borderBoxSize[0]?.blockSize
        if (height && card instanceof HTMLElement && card.hasAttribute("data-card"))
          card.style.setProperty("--card-measured", `${height}px`)
      }
    })
    changes.set(el, change)
    view.observe(el)
    sizes.observe(el)
    return () => {
      el.style.removeProperty("--card-measured")
      changes.delete(el)
      view?.unobserve(el)
      sizes?.unobserve(el)
      if (!changes.size) {
        view?.disconnect()
        sizes?.disconnect()
        view = undefined
        sizes = undefined
      }
    }
  }
}
