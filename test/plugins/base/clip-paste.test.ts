// 貼り付けのコマンドが写しを読む所（pasteFromClipboard・windowClipIn）: 断りのトースト・イベントの外の置き場の物・確かめた写しを置くこと・ファイルを渡すこと
import { expect, test } from "bun:test"
import { NO_CLIP_DATA, NO_CLIP_EVENT, OTHER_HOST, OTHER_VERSION } from "../../../web/src/core/clipboard"
import { pasteFromClipboard, windowClipIn } from "../../../web/src/plugins/base/clip-paste"
import type { CommandActions } from "../../../web/src/store/commands/def"

const KIND = "clip"

// クリップボードが read で read を返し、置き場が windowClip を返すときに、貼った物・置いた物・トースト・ファイルを渡したかを数える
function run(read: unknown, windowClip: unknown = NO_CLIP_DATA, opts = { files: false }) {
  const pasted: unknown[] = []
  const kept: unknown[] = []
  const toasts: string[] = []
  let files = 0
  const a = {
    clipboard: {
      read: () => read,
      keep: (_: string, data: unknown) => kept.push(data),
      passFiles: () => {
        files++
        return false
      },
    },
    showToast: (t: { message: string }) => {
      toasts.push(t.message)
      return ""
    },
  } as unknown as CommandActions
  const check = (data: unknown) => (typeof data === "object" && data !== null && "ok" in data ? data : NO_CLIP_DATA)
  pasteFromClipboard({ windowClip: () => windowClip }, a, KIND, check, clip => pasted.push(clip), opts)
  return { pasted, kept, toasts, files }
}

test("ほかの常駐の写しと、プラグインの版が違う写しは、トーストで断り、貼らずファイルも渡さない", () => {
  expect(run(OTHER_HOST, NO_CLIP_DATA, { files: true })).toEqual({
    pasted: [],
    kept: [],
    toasts: ["@matomezu/base:It was copied in another matomezu"],
    files: 0,
  })
  expect(run(OTHER_VERSION, NO_CLIP_DATA, { files: true })).toEqual({
    pasted: [],
    kept: [],
    toasts: ["@matomezu/base:The plugins were updated, so this copy cannot be pasted"],
    files: 0,
  })
})

test("イベントの中なら、確かめた写しを matomezuクリップ置き場にも置いて貼る。確かめに通らない物は貼らない", () => {
  expect(run({ ok: 1 })).toEqual({ pasted: [{ ok: 1 }], kept: [{ ok: 1 }], toasts: [], files: 0 })
  expect(run({ no: 1 })).toEqual({ pasted: [], kept: [], toasts: [], files: 0 })
})

test("イベントの外なら、matomezuクリップ置き場の物を置き直さずに貼る。置いた時とプラグインの版が違えば、トーストで断る", () => {
  expect(run(NO_CLIP_EVENT, { ok: 2 })).toEqual({ pasted: [{ ok: 2 }], kept: [], toasts: [], files: 0 })
  expect(run(NO_CLIP_EVENT, OTHER_VERSION)).toEqual({
    pasted: [],
    kept: [],
    toasts: ["@matomezu/base:The plugins were updated, so this copy cannot be pasted"],
    files: 0,
  })
  expect(run(NO_CLIP_EVENT, NO_CLIP_DATA)).toEqual({ pasted: [], kept: [], toasts: [], files: 0 })
})

test("写しが無ければ、files のときだけ貼ったファイルを渡す", () => {
  expect(run(NO_CLIP_DATA).files).toBe(0)
  expect(run(NO_CLIP_DATA, NO_CLIP_DATA, { files: true }).files).toBe(1)
  expect(run({ no: 1 }, NO_CLIP_DATA, { files: true }).files).toBe(1)
  expect(run(NO_CLIP_EVENT, NO_CLIP_DATA, { files: true }).files).toBe(1)
})

test("右クリックのメニューが読む置き場の物は、無いときとプラグインの版が違うときに NO_CLIP_DATA", () => {
  expect(windowClipIn({ windowClip: () => ({ ok: 3 }) }, KIND)).toEqual({ ok: 3 })
  expect(windowClipIn({ windowClip: () => NO_CLIP_DATA }, KIND)).toBe(NO_CLIP_DATA)
  expect(windowClipIn({ windowClip: () => OTHER_VERSION }, KIND)).toBe(NO_CLIP_DATA)
})
