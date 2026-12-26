// ツアーで見える要素に大きさを持たせ、動きを試すとき以外は鳥の描き直しを止める
import { afterAll, beforeAll } from "bun:test"

export function setupTourWindow(motion: () => boolean = () => false) {
  const rect = HTMLElement.prototype.getBoundingClientRect
  const media = globalThis.matchMedia
  beforeAll(() => {
    HTMLElement.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10)
    globalThis.matchMedia = (query: string) =>
      Object.defineProperty(media(query), "matches", { value: !motion() && query.includes("reduced-motion") })
  })
  afterAll(() => {
    HTMLElement.prototype.getBoundingClientRect = rect
    globalThis.matchMedia = media
  })
}
