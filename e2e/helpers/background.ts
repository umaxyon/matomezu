import type { Page } from "@playwright/test"

// 背景の帯（背景を置く・広げるときに出る）
export const band = (page: Page) => page.locator("[data-background-band]")

// 中身の外枠から離れた印刷区画に置く背景の楕円
export const farEllipse = {
  id: "far",
  x: 1500,
  y: 1000,
  item: "@matomezu/slide:slide-ellipse",
  w: 300,
  h: 200,
  props: { fill: "#f6c177", stroke: "#286983", width: 3 },
}
