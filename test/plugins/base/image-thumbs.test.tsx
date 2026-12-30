// 画像の並び（ImageThumbs）: ダイアログの中で押すと、開いているダイアログを閉じずに大きな画像を重ね、Escape で閉じると元のダイアログに戻る。ダイアログの外では、画像のダイアログを開く
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { defineMessages } from "../../../web/src/core/i18n/messages"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { Dialog } from "../../../web/src/plugins/base/dialog-host/Dialog"
import { DialogHost } from "../../../web/src/plugins/base/dialog-host/DialogHost"
import { ImageThumbs } from "../../../web/src/plugins/base/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { pluginKit } from "../../../web/src/store/kit"
import { definePlugin } from "../../../web/src/store/plugin"
import { KeyListener } from "../../../web/src/ui/keys"
import { definePluginUi } from "../../../web/src/ui/plugin"
import { StageScope } from "../../../web/src/ui/scope"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { SAMPLE_BOOKS } from "../../sample-books"
import { dialogDef, showFirstBook } from "../../support"

afterEach(cleanup)

const IMAGES = ["a".repeat(64), "b".repeat(64)]
const kit = pluginKit("probe", defineMessages({}))
const PROBE = dialogDef({ id: "probe:answers", title: "@matomezu/base:Settings" })
let showImages: (images: readonly string[]) => void = () => {} // 控えの画像を替える（ほかの窓や AI が外したときの代わり）
function Answers({ onClose }: { onClose: () => void }) {
  const [images, setImages] = useState<readonly string[]>(IMAGES)
  showImages = setImages
  return (
    <Dialog title="控え" onClose={onClose}>
      <ImageThumbs images={images} />
    </Dialog>
  )
}
const probe = definePluginUi(definePlugin(kit.plugin({ dialogs: [PROBE] })), {
  dialogViews: {
    "probe:answers": Answers,
  },
})

const setup = () =>
  createMatomezu({
    plugins: BUILTIN_UI,
    added: [probe],
    partial: true,
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    books: SAMPLE_BOOKS,
    assetsHost: { put: async () => ({ ok: false, reason: "failed" }) as never, url: id => `memory:${id}` },
  })
const dialog = (name: string) => screen.queryByRole("dialog", { name, hidden: true })
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name, hidden: true }))

test("ダイアログの中の画像を押すと、ダイアログの上に重ねて見せ、最後まで送ったあとの Escape でも重ねた画像だけが閉じる", () => {
  const store = setup()
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <KeyListener />
      <DialogHost />
    </MatomezuProvider>,
  )
  const opener = store.state.getState().window.screens[0]!.id
  act(() => store.actions.openDialog(opener, "probe:answers" as never, undefined as never))
  press("画像 1 を大きく見る")
  expect(dialog("画像 1 / 2")).toBeTruthy()
  expect(dialog("控え")).toBeTruthy()
  screen.getByRole("button", { name: "次の画像", hidden: true }).focus()
  press("次の画像")
  expect(dialog("画像 2 / 2")).toBeTruthy()
  expect(document.activeElement).toBe(dialog("画像 2 / 2"))
  fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape" })
  expect(dialog("画像 2 / 2")).toBeNull()
  expect(dialog("控え")).toBeTruthy()
  expect(store.state.getState().dialog?.id).toBe("probe:answers" as never)
})

test("見ている間に画像が 1 枚に減り、焦点のあった［次の画像］が消えても、Escape で重ねた画像だけが閉じる", () => {
  const store = setup()
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <KeyListener />
      <DialogHost />
    </MatomezuProvider>,
  )
  const opener = store.state.getState().window.screens[0]!.id
  act(() => store.actions.openDialog(opener, "probe:answers" as never, undefined as never))
  press("画像 1 を大きく見る")
  screen.getByRole("button", { name: "次の画像", hidden: true }).focus()
  act(() => showImages(IMAGES.slice(0, 1)))
  expect(screen.queryByRole("button", { name: "次の画像", hidden: true })).toBeNull()
  fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape" })
  expect(dialog("画像 1 / 1")).toBeNull()
  expect(dialog("控え")).toBeTruthy()
  expect(store.state.getState().dialog?.id).toBe("probe:answers" as never)
})

test("書く所の画像も、押すと大きく見せ、× は開かずに外す", () => {
  const store = setup()
  showFirstBook(store)
  const removed: string[] = []
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <StageScope stage="s1">
        <ImageThumbs images={IMAGES} onRemove={id => removed.push(id)} />
      </StageScope>
    </MatomezuProvider>,
  )
  press("画像 2 を外す")
  expect(removed).toEqual([IMAGES[1]!])
  expect(store.state.getState().dialog).toBeNull()
  press("画像 1 を大きく見る")
  expect(store.state.getState().dialog).toMatchObject({ id: "@matomezu/base:image-view" })
})

test("ダイアログの外の画像を押すと、画像のダイアログを開く", () => {
  const store = setup()
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <StageScope stage="s1">
        <ImageThumbs images={IMAGES} />
      </StageScope>
    </MatomezuProvider>,
  )
  press("画像 2 を大きく見る")
  expect(store.state.getState().dialog).toMatchObject({
    id: "@matomezu/base:image-view",
    args: { images: IMAGES, at: 1 },
  })
})
