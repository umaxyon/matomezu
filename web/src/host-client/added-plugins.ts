// 常駐が足した追加プラグイン: 見た目の JS を import() して、default で出したものを渡す（CSS も読む）

import type { z } from "zod"
import { fail } from "../core/errors"
import type { Loaded } from "./client"
import type { Net } from "./net"
import type { DataSchema } from "./server-schemas"

type Data = z.output<typeof DataSchema>

export function createAddedPlugins(net: Net) {
  // 無効の物には ui が無い（コードを読まない）
  let plugins: NonNullable<Data["plugins"]> = []
  let closures: NonNullable<Data["pluginClosures"]> = {} // 見た目を確かめる追加プラグインごとの依存先（常駐が決めた組。古い常駐は送らない）
  return {
    // 読んだ状態 data の、追加プラグインの一覧を入れる
    take: (data: Data) => {
      plugins = data.plugins ?? []
      closures = data.pluginClosures ?? {}
    },
    // 追加プラグインのコードを読む
    load: async (): Promise<Pick<Loaded, "plugins" | "failed" | "disabled" | "closures">> => {
      // 1 つが読み込めなくても、ほかのプラグインとブックは読み、読み込めなかった物は理由と一緒に返す（読み込めた物だけ CSS も足す。画面の入口は、それが在れば起動を止める）
      const settled = await Promise.allSettled(
        plugins.map(async p => {
          // 無効の物はコードを読まず、id だけで組む（画面と同じ権限で動くので、無効の間に動けば自分を有効にできる）
          if (!net.importModule || p.ui === undefined) return { id: p.id, ui: {} }
          const ui: unknown = (await net.importModule(p.ui)).default
          // default で、manifest と同じ id のプラグインを出していなければ、読み込めなかった物にする（ホストのエンジンと同じ確かめ）
          if (typeof ui !== "object" || ui === null || (ui as { id?: unknown }).id !== p.id)
            fail("E316", { plugin: p.id })
          if (p.css) net.addStyle(p.css)
          return ui
        }),
      )
      const added: unknown[] = []
      const failed: { id: string; error: unknown }[] = []
      plugins.forEach((p, i) => {
        const r = settled[i]
        if (r?.status === "fulfilled") added.push(r.value)
        else failed.push({ id: p.id, error: r?.reason })
      })
      return {
        plugins: added,
        failed,
        disabled: plugins.filter(p => !net.importModule || p.disabled).map(p => p.id),
        closures,
      }
    },
  }
}
