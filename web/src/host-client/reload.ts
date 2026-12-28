// 窓の読み直しと、読み直しをまたいで運ぶ物（carried.ts）: 窓を読み直す・同じタブでほかのページへ移るときは、書きかけと、確かめられていないアクションバルクを運び、
// 読み直した窓が同じ番号で送る（書いた窓が開いたときとデータの形が違う常駐には送らない）。
// 窓を閉じるときのために、まだ送り届けていないものは、窓が閉じても届くように送る

import type { Lang } from "../core/i18n/i18n"
import type { UnreadableNotice } from "../core/library-settle"
import type { Unfinished } from "../core/unfinished"
import type { MatomezuInstance } from "../store/instance"
import type { Build } from "../store/state"
import { type Carried, carriedOf, type Unconfirmed } from "./carried"
import type { Net } from "./net"
import type { SendQueue } from "./send-queue"

export interface ReloadDeps {
  net: Net
  queue: SendQueue
  instance: () => MatomezuInstance | null
  build: () => Build | undefined // 最初につないだ常駐の版とデータの形
  role: () => "user" | "visitor"
}

export function createReload({ net, queue, instance, build, role }: ReloadDeps) {
  // 読み直す前の窓が運んだ書きかけ（インスタンスとつなぐ前に読み直す窓（起動エラーの画面）は、これを運び直す）
  let carriedIn: readonly Unfinished[] = []
  // 読み直す前の窓が運べなかった・この窓が送らずに捨てた、運ばれたアクションバルクの数（まだ利用者に知らせていない物）
  let dropped = 0
  // 読み直す前の窓が運んだ、まだ列に戻すか捨てるかを決めていないアクションバルク（最初の hello を待つ間に読み直したら、運び直す）
  let carriedBulks: Unconfirmed | undefined
  let reloading = false
  let needsReload: (lang: Lang) => boolean = () => false // connect で渡された、この窓が訳を持たない言語か
  // 運ぶ物: 書きかけと知らせ notice と、まだ確かめられていないアクションバルク（形が違う常駐につながった窓は、もう捨てている）
  const carry = (notice?: UnreadableNotice) => {
    const unfinished = instance()?.unfinishedToCarry() ?? carriedIn
    const bulks = queue.unconfirmed()
    const opened = build()
    // データの形を知らせない常駐につないだ窓のバルクは、次の窓が形を比べられないので運ばず、数だけ運ぶ
    const lost = dropped + (opened ? 0 : bulks.length)
    const carried: Partial<Carried> = {
      ...(notice ? { notice } : {}),
      ...(unfinished.length ? { unfinished } : {}),
      ...(carriedBulks
        ? { unconfirmed: carriedBulks }
        : opened && bulks.length
          ? {
              unconfirmed: {
                dataVersion: opened.dataVersion,
                ...(opened.restored ? { restored: opened.restored } : {}),
                bulks,
              },
            }
          : {}),
      ...(lost ? { dropped: lost } : {}),
    }
    return Object.keys(carried).length > 0 ? JSON.stringify(carried) : undefined
  }
  // 窓を読み直す（書きかけ置き場の書きかけと、知らせ notice と、まだ確かめられていないアクションバルクを運ぶ）
  const reloadWindow = (notice?: UnreadableNotice) => {
    reloading = true
    net.reload(carry(notice))
  }
  // 利用者が窓を離れるときも運ぶ（matomezu が読み直すときは、もう運んだので運ばない）。窓を閉じたときのために、
  // まだ送り届けていないアクションバルクをまとめて、窓が閉じても届くように送る（運んだ物と重なっても、常駐は同じ番号の物を二度行わない）
  net.onLeave(() => {
    queue.sendOnLeave()
    return reloading ? undefined : carry()
  })
  // 窓を閉じると失うアクションがあれば、離れる前に確かめる（matomezu が読み直すときは運ぶので確かめない。ブラウザで読み直すときは見分けられず確かめる）
  net.onBeforeLeave(() => !reloading && queue.losesOnLeave())
  return {
    reloadWindow,
    setNeedsReload: (needs: (lang: Lang) => boolean) => {
      needsReload = needs
    },
    // 言語が、この窓の訳を持たない言語に変わっていれば、窓を読み直す。まだ確かめられていないアクションがある間と、窓の中だけの書き込みの間は待つ
    // （先に読み直すと、次の窓が古い言語で開いて、もう一度読み直す。窓の中だけの書き込みは、読み直すと消える）
    followLang: () => {
      const now = instance()
      if (!now || reloading || queue.count() > 0 || now.windowOnly()) return
      if (needsReload(now.state.getState().lang)) reloadWindow()
    },
    // 読み直す前の窓が運んだ物を受け取り、知らせと書きかけを返す（最初の hello を待つ前に呼ぶ。待つ間に読み直したら運び直す）
    receiveCarried: () => {
      const { notice, unfinished, unconfirmed, dropped: notCarried = 0 } = carriedOf(net.carried())
      carriedIn = unfinished
      carriedBulks = unconfirmed
      dropped = notCarried
      return { notice, unfinished }
    },
    // 最初の hello が来た: 運ばれたアクションバルクは、同じ形の常駐の利用者の窓なら列に戻す（送るのはインスタンスとつないでから）。ほかは送らずに捨てる
    restoreCarriedBulks: () => {
      const unconfirmed = carriedBulks
      const notCarried = dropped
      const now = build()
      carriedBulks = undefined
      if (
        unconfirmed &&
        role() !== "visitor" &&
        now?.dataVersion === unconfirmed.dataVersion &&
        now.restored === unconfirmed.restored
      )
        queue.restore(unconfirmed.bulks)
      else if (unconfirmed) {
        dropped += unconfirmed.bulks.length
        queue.logLine(
          `dropped ${unconfirmed.bulks.length} carried actions: written for data ${unconfirmed.dataVersion} (restored ${unconfirmed.restored ?? "-"}), the server has ${now?.dataVersion ?? "-"} (restored ${now?.restored ?? "-"}) (${role()})`,
        )
      }
      if (notCarried) queue.logLine(`${notCarried} actions were not carried: the window's storage was full`)
    },
    // 運べなかった・送らずに捨てたアクションバルクの数を取り出す（1 度だけ知らせる）
    takeDropped: () => {
      const count = dropped
      dropped = 0
      return count
    },
  }
}
