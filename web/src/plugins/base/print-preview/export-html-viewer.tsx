// 書き出した HTML のスクリプト: ページタブで見せるページを替え、紙をドラッグ（指 1 本）で動かし、ホイールとつまむ（指 2 本）と拡大縮小の帯で拡大縮小する。
// 書き出した HTML に、この関数の文をそのまま入れて動かす（外の物を何も指さない。document と Math と window だけを使う）。
// はじめとタブを替えたときは、幅に合わせる（100% より大きくしない）。拡大縮小の帯: －・倍率・＋・幅に合わせる・全体（全体は紙が全部入る大きさ）

export function exportViewer(): void {
  const view = document.querySelector<HTMLElement>(".mz-view")
  const world = document.querySelector<HTMLElement>(".mz-world")
  if (!view || !world) return
  const tabs = Array.from(document.querySelectorAll<HTMLElement>(".mz-tab"))
  const tabButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".mz-tabs [data-tab]"))
  const shown = document.querySelector<HTMLElement>(".mz-zoom output")
  const MIN = 0.1
  const MAX = 4
  const STEP = 1.25
  let zoom = 1
  let x = 0
  let y = 0
  let current = 0
  const clamp = (z: number) => Math.min(MAX, Math.max(MIN, z))
  const apply = () => {
    world.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`
    if (shown) shown.textContent = `${Math.round(zoom * 100)}%`
  }
  // 倍率を z にする（窓の中の点 (px, py) の下の紙を動かさない）
  const zoomAt = (z: number, px: number, py: number) => {
    const next = clamp(z)
    x = px - ((px - x) * next) / zoom
    y = py - ((py - y) * next) / zoom
    zoom = next
    apply()
  }
  // 幅に合わせる（all なら紙が全部入る大きさ）。most は、それより大きくしない倍率
  const fit = (all: boolean, most: number) => {
    const tab = tabs[current]
    if (!tab) return
    const w = tab.offsetWidth
    const h = tab.offsetHeight
    if (w === 0 || h === 0) return
    const vw = view.clientWidth
    const vh = view.clientHeight
    zoom = clamp(Math.min(most, all ? Math.min(vw / w, vh / h) : vw / w))
    x = (vw - w * zoom) / 2
    y = all ? Math.max(0, (vh - h * zoom) / 2) : 0
    apply()
  }
  const select = (i: number) => {
    current = i
    tabs.forEach((t, n) => {
      t.hidden = n !== i
    })
    tabButtons.forEach((b, n) => {
      b.setAttribute("aria-selected", n === i ? "true" : "false")
    })
    fit(false, 1)
  }
  tabButtons.forEach((b, n) => {
    b.addEventListener("click", () => select(n))
  })
  const center = () => ({ x: view.clientWidth / 2, y: view.clientHeight / 2 })
  const actions: Record<string, () => void> = {
    out: () => zoomAt(zoom / STEP, center().x, center().y),
    in: () => zoomAt(zoom * STEP, center().x, center().y),
    width: () => fit(false, MAX),
    all: () => fit(true, MAX),
  }
  for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>(".mz-zoom [data-zoom]"))) {
    b.addEventListener("click", () => actions[b.dataset.zoom ?? ""]?.())
  }
  const local = (e: { clientX: number; clientY: number }) => {
    const r = view.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  view.addEventListener(
    "wheel",
    e => {
      e.preventDefault()
      const at = local(e)
      zoomAt(zoom * Math.exp(-e.deltaY * 0.002), at.x, at.y)
    },
    { passive: false },
  )
  // 押している指（ポインタ）: 1 本なら動かし、2 本ならつまむ
  const pointers = new Map<number, { x: number; y: number }>()
  let pinch: { distance: number; zoom: number } | null = null
  const spread = () => {
    const [a, b] = Array.from(pointers.values())
    if (!a || !b) return null
    return { distance: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
  }
  view.addEventListener("pointerdown", e => {
    view.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, local(e))
    view.classList.add("mz-grabbing")
    const s = spread()
    pinch = s ? { distance: s.distance, zoom } : null
  })
  view.addEventListener("pointermove", e => {
    const before = pointers.get(e.pointerId)
    if (!before) return
    const at = local(e)
    if (pinch) {
      const was = spread()
      pointers.set(e.pointerId, at)
      const now = spread()
      if (!was || !now || pinch.distance === 0) return
      x += now.mid.x - was.mid.x
      y += now.mid.y - was.mid.y
      zoomAt((pinch.zoom * now.distance) / pinch.distance, now.mid.x, now.mid.y)
      return
    }
    pointers.set(e.pointerId, at)
    x += at.x - before.x
    y += at.y - before.y
    apply()
  })
  const release = (e: PointerEvent) => {
    pointers.delete(e.pointerId)
    const s = spread()
    pinch = s ? { distance: s.distance, zoom } : null
    if (pointers.size === 0) view.classList.remove("mz-grabbing")
  }
  view.addEventListener("pointerup", release)
  view.addEventListener("pointercancel", release)
  select(0)
}
