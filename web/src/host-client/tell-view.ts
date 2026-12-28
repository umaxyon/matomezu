// 窓が見ているもの（ステージごとのブックとページ、カレントのステージの選択）と、窓がフォーカスされたことを、常駐に知らせる（POST /api/view。
// AI が「今の画面」を知るため）。中身は server-view.ts が作る。窓のインスタンスとつなぐ（connect）たびに作る

import type { MatomezuInstance } from "../store/instance"
import type { Net } from "./net"
import {
  bookNoteLocksOf,
  editLocksOf,
  openedEntriesOf,
  recordLocksOf,
  recordNoteLocksOf,
  tendingOf,
  viewOf,
} from "./server-view"

export function createTellView(
  net: Net,
  next: MatomezuInstance,
  deps: {
    client: () => string // 常駐が振った窓の id
    visitor: () => boolean // ビジターの窓か（知らせない）
  },
) {
  let told = ""
  let viewSeq = 0 // 知らせの番号（届く順が入れ替わっても、常駐が古い方を捨てられるように増やす）
  // 見ているものと、利用者が直している物と、窓が進めているレコード（どちらかが変わったときと、フォーカスされたときに知らせる）。
  // 窓の中だけの書き込みの間は知らせない（窓の中だけで作った物の id を常駐に渡さない。捨てて戻ったら、変わっていれば知らせる）
  const tell = (focused: boolean) => {
    if (deps.visitor() || next.windowOnly()) return
    const state = next.state.getState()
    const now = JSON.stringify({
      view: viewOf(next.catalog.core, state),
      editLocks: editLocksOf(state),
      recordLocks: recordLocksOf(state),
      recordNoteLocks: recordNoteLocksOf(state),
      bookNoteLocks: bookNoteLocksOf(state),
      tending: tendingOf(state),
      opened: openedEntriesOf(state),
      // 今の言語（常駐が裏窓と AI のアクションの言語にする。view の外なので AI の view には出ない）
      lang: state.lang,
    })
    if (now === told && !focused) return
    told = now
    viewSeq += 1
    // 送れなかったら（常駐がまだこのつながりを知らないときも）、知らせていないことにして、次に変わったときと次の hello で送り直す
    // （送らないままだと、利用者が直している物を常駐が知らず、AI の変更を断らない）
    const failed = () => {
      if (told === now) told = ""
    }
    void net
      .fetch("api/view", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client: deps.client(), ...JSON.parse(now), focused, seq: viewSeq }),
      })
      .then(res => {
        if (!res.ok) failed()
      })
      .catch(failed)
  }
  return {
    tell,
    // 変わっていなくても知らせ直す（つなぎ直したとき）
    tellAgain: () => {
      told = ""
      tell(net.focused())
    },
  }
}
