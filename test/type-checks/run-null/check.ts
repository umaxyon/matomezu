// アクションの run は、断るときわけ（{ declined: 英語の文 }）を返す。null を返せば、defineAction の型が誤りにする
// （@ts-expect-error の行が誤りにならなければ、確かめが落ちる）
import { defineMessages, pluginKit, z } from "matomezu"

const kit = pluginKit("run-null", defineMessages({ silent: { en: "Silent", ja: "黙る" } }))

export const SILENT = kit.defineAction({
  id: "silent",
  title: "silent",
  aiDescription: "",
  target: "page",
  permissionScope: "page",
  args: z.strictObject({}),
  // @ts-expect-error run は null で断れない
  run: () => null,
})
