// ホストに頼むホストクライアント: 画面は自分で先にアクションを行い、同じアクションを常駐に送る（POST /api/perform。send-queue.ts）。
// 常駐はアクションを 1 つずつ順に行い、変わったブックと設定をつながっている全部の画面に知らせる（/api/events。internal/server/hub.go。受ける処理は server-events.ts）。
// 画面は、常駐が決めた状態（確かめた状態。confirmed-state.ts）の上で、まだ確かめられていない自分のアクションを行い直したものを出す（store の receive）。
// 自分のアクションは、その番号（seq）が知らせに返ってきたら確かめ終わり。断られたものは行い直さないので、画面から消える。observe は、常駐の答え（ack の ok と reason）を返す。
// アクションは 1 つずつ順に送る。届かなかったもの（送れなかった・常駐が 5xx を返した）は消さずに送り直し、つなぎ直したら、確かめられていないものを全部
// 新しいつながりで送り直す（つながりは窓の中で振る番号で見分ける。常駐の窓の id は、常駐を起動し直すと前と同じ物がまた振られる）。常駐が同じアクションを二度行わないように、アクションごとに一意の番号（key）を振り、送り直しても変えない。
// 送り直しても届かなかったものだけを外してトーストで知らせる。つながっていない間も画面の編集は止めず、つながったらまとめて送る。
// ここは部品を組み立て、知らせのつながり（つなぐ・切れた・hello・つなぎ直し）を受け持つ。つなぎ直しはブラウザに任せるが、黙って切れたつながりは link-watch.ts が見張る。
// つながりが切れた・読み直せなかった・古い版を捨てた・中身を持つ物を名乗れなかった（答えが遅いときも）などは、常駐のログにも書き残す（POST /api/log。切れている間の分は、つながってから送る）

import type { z } from "zod"
import { fail, matomezuError, problem } from "../core/errors"
import { unheldRecordOf } from "../core/held-records"
import type { UnreadableNotice } from "../core/library-settle"
import type { Unfinished } from "../core/unfinished"
import type { Warning } from "../core/warnings"
import type { MatomezuInstance } from "../store/instance"
import type { Build, ForeignChange } from "../store/state"
import { createAddedPlugins } from "./added-plugins"
import type { HostClient, Loaded } from "./client"
import { createConfirmedState } from "./confirmed-state"
import { createDuringRead, type During } from "./during-read"
import { createHolding } from "./hold"
import { createHostState } from "./host-state"
import { createLinkWatch } from "./link-watch"
import { browserNet, type Events, type Net } from "./net"
import { createReload } from "./reload"
import { createSendQueue, RETRY_MS } from "./send-queue"
import { listenServerEvents } from "./server-events"
import { serverRequests } from "./server-requests"
import { DataSchema, HelloSchema } from "./server-schemas"
import { createTellView } from "./tell-view"

// 常駐が答えなかった（常駐から開いていない）
export class NoServer {}

// 同じブラウザのビジターの窓が多すぎて、常駐がこの窓をつながなかった
export class TooManyWindows {}

export const TOO_MANY_WINDOWS_RETRY_MS = 10_000 // 窓が多すぎてつながらなかったとき、つなぎ直すまでの間

export function serverClient(net: Net = browserNet): HostClient {
  // 実行ログを出している画面。呼び出しが足された・消されたときと、書庫などが変わった（warning が変わりうる）ときと、読み直したときに知らせる
  const developerLogWatchers = new Set<() => void>()
  const tellDeveloperLog = () => {
    for (const told of developerLogWatchers) told()
  }
  let client = ""
  let role: "user" | "visitor" = "user" // 最初の hello が知らせた、このブラウザの画面 cookie の役
  let warnings: readonly Warning[] = [] // 画面が見つけた warning（つなぎ直すたびに知らせ直す）
  // ビジターの窓は、常駐の、利用者の窓だけの口（warning・見ているもの）に送らない
  const tellWarnings = () => {
    if (!client || role === "visitor") return
    void net
      .fetch("api/warnings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client, warnings }),
      })
      .catch(() => {})
  }
  // 内蔵ブラウザの窓なら、つなぐたびに、タブの鍵の様子（pane）を受け始める。頼みが届かなければ、同じつながりの間は頼み直す
  const listenPane = () => {
    if (!net.pane) return
    const to = client
    const again = () => {
      net.later(() => client === to && listenPane(), RETRY_MS)
    }
    void net
      .fetch("api/pane/listen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client }),
      })
      .then(res => res.status >= 500 && again(), again)
  }
  let retell: (() => void) | null = null // 見ているものを知らせ直す（connect で作る。常駐は窓の見ているものをつながりごとに持つので、つなぎ直したら知らせ直す）
  let instance: MatomezuInstance | null = null
  let events: Events | null = null
  let build: Build | undefined // 最初につないだ常駐の版とデータの形（つなぎ直したときに比べる）
  let formStale = false // データの形が違う常駐につながった。読み込み直すまで、データを変える頼みを送らない
  const queue = createSendQueue({
    net,
    client: () => client,
    online: () => watch.online(),
    onlineWithin: ms => watch.onlineWithin(ms),
    link: () => watch.link(),
    instance: () => instance,
    show: () => show(),
    visitor: () => role === "visitor",
    formStale: () => formStale,
  })
  const { settle, pump, tellAIEditTickets, tellLog, logLine } = queue
  const watch = createLinkWatch({
    net,
    events: () => events,
    attachAgain: () => attach(net.events("api/events"), null),
    instance: () => instance,
    logLine,
  })
  const { lost, heard, checkQuiet } = watch
  const during = createDuringRead()
  const confirmed = createConfirmedState({
    during,
    lighten: (subject, record) =>
      unheldRecordOf(instance?.catalog.core.subjects.get(subject)?.heldLater, record as Record<string, unknown>),
    logLine,
  })
  const hostState = createHostState({ during, instance: () => instance })
  const addedPlugins = createAddedPlugins(net)
  const reload = createReload({ net, queue, instance: () => instance, build: () => build, role: () => role })
  const { reloadWindow, followLang } = reload

  // change は、この窓のでない変更の知らせのとき（その変更を、まだ見ていない画面の履歴の段にする）
  const show = (change?: ForeignChange) => {
    instance?.receive(confirmed.world(), queue.bulks(), change)
    followLang()
  }
  let begun = 0 // 始めた読みの数
  let taken = 0 // 入れた読みのうち、いちばん後に始めた物の番号
  // 読んで入れる。後に始めた読みをもう入れていれば、その間に変わった物を古い物に戻すので、答えを捨てる（前のつながりの読みが遅れて届いたなど）
  const read = async () => {
    const order = ++begun
    const now = during.begin()
    try {
      // 窓の id があれば添え、中身を持たないページをページメタだけで受ける（まだ名乗っていなければ、何も中身を持たない窓として）。id が無ければ全部を中身ごと
      const res = await net
        .fetch(client ? `api/data?client=${encodeURIComponent(client)}` : "api/data")
        .catch(() => null)
      if (!res || res.status === 404) throw new NoServer()
      if (!res.ok) fail("E401", { status: `${res.status}` })
      const data = DataSchema.parse(await res.json())
      confirmed.keepStartMigrated(data)
      if (order < taken) return logLine("dropped a late answer of an older read")
      taken = order
      take(data, now)
      net.onDataReady?.()
    } finally {
      during.end(now)
    }
  }
  // 読んだ状態を入れる。読んでいる間に届いた知らせは、全部を入れてから、その上に当て直す
  const take = (data: z.output<typeof DataSchema>, { ids, replays }: During) => {
    confirmed.take(data, ids)
    hostState.take(data)
    addedPlugins.take(data)
    for (const replay of replays) replay()
    tellDeveloperLog()
  }
  // つなぎ直したときに読み直し、読み直した状態の上に、まだ確かめられていないアクションを出して送り直す。
  // 読めなければ送り直しは先に済ませ、同じつながりのうちは少し待って読み直す（読めるまで、知らせで変わった物のほかは古いまま）
  const reread = (at: number) => {
    void read().then(
      () => {
        show()
        void pump()
      },
      e => {
        logLine("could not read the server again:", e)
        show()
        void pump()
        if (at === watch.link()) net.later(() => at === watch.link() && reread(at), RETRY_MS)
      },
    )
  }

  // 知らせを受ける処理を source に付ける。first はつながって最初の hello を待つ間だけの約束（hello で果たし、つながらなければ NoServer、窓が多すぎれば TooManyWindows で断る）
  const attach = (source: Events, first: { resolve: () => void; reject: (e: unknown) => void } | null) => {
    events = source
    const on = (name: string, listener: (data: string) => void) =>
      source.on(name, data => {
        if (events !== source) return
        heard(source)
        // 形の合わない知らせは、そのまま捨てる（例外を外に出さない）
        try {
          listener(data)
        } catch (e) {
          logLine(`ignored a malformed ${name} notice: ${e instanceof Error ? e.message : String(e)}`)
        }
      })
    if (!first) heard(source)
    source.onError(() => {
      if (events !== source) return
      if (first) {
        source.close()
        const rejected = first.reject
        // 知らせが断られたのは、常駐が止まっているからか、このブラウザを知らないからか
        void net
          .fetch("api/data")
          .then(async res =>
            res.status === 403 && (await res.text()).trim() === "cookie-required"
              ? matomezuError(problem("E402"))
              : new NoServer(),
          )
          .catch(() => new NoServer())
          .then(rejected)
        return
      }
      // つなぎ直しはブラウザに任せる（つながると hello が来る）
      lost("lost the connection to the server")
      // このブラウザの画面 cookie が取り消されていれば、もうつながらない。窓を読み込み直して開き方の案内を出す（軽い口で確かめる）
      void net
        .fetch("api/screen/browsers")
        .then(async res => {
          if (res.status === 403 && (await res.text()).trim() === "cookie-required") {
            logLine("this browser's screen cookie was revoked; reloading")
            reloadWindow()
          }
        })
        .catch(() => {})
    })
    // 常駐は訳を知らせてすぐ閉じる。ブラウザに任せるとすぐつなぎ直し続けるので、閉じて間をあける
    on("too-many-windows", () => {
      source.close()
      if (first) {
        first.reject(new TooManyWindows())
        return
      }
      lost("too many windows are open in this browser; connecting again later")
      net.later(() => {
        if (events === source) attach(net.events("api/events"), null)
      }, TOO_MANY_WINDOWS_RETRY_MS)
    })
    on("hello", data => {
      const was = client
      const hello = HelloSchema.parse(JSON.parse(data))
      client = hello.client
      watch.opened()
      listenPane()
      hostState.dropWaiting()
      if (first) {
        build = hello.build
        role = hello.role ?? "user"
        first.resolve()
        first = null
        return
      }
      // 常駐が別の版に替わったか、配る画面が変わった（画面の印は両方にあるときだけ比べる）: 読み込み直すよう促す。
      // データの形も違えば、まだ確かめられていないアクションを送らずに捨て、知らせも聞かない（古い画面で新しい形を読まない）
      const now = hello.build
      const webChanged = build?.web !== undefined && now?.web !== undefined && build.web !== now.web
      const restored = build && now && build.restored !== now.restored
      if (
        build &&
        now &&
        (build.version !== now.version || build.dataVersion !== now.dataVersion || restored || webChanged)
      ) {
        // データの形が違うか、データがリストアされたら、まだ確かめられていないアクションは前のデータの上で書いた物なので送らない
        const formChanged = build.dataVersion !== now.dataVersion || restored
        const reason =
          build.version !== now.version
            ? "version"
            : build.dataVersion !== now.dataVersion
              ? "form"
              : restored
                ? "restored"
                : "screen"
        const dropped = formChanged ? queue.discard() : 0
        logLine(
          `the server is now ${now.version} (data ${now.dataVersion}, web ${now.web ?? "-"}); this window has ${build.version} (data ${build.dataVersion}, web ${build.web ?? "-"})`,
        )
        instance?.setStaleBuild({ from: build, to: now, reason, dropped })
        if (formChanged) {
          // 常駐とはつながったので、切れていると見せるのはやめる（読み込み直すよう促すダイアログだけを出す）
          watch.recovered()
          formStale = true
          closeEvents()
          show()
          return
        }
      }
      // つなぎ直した: 読み直した状態の上に、まだ確かめられていないアクションを出し、新しいつながりで全部送り直す（送ったものの答えは前のつながりに届くので）。
      // warning と見ているものは新しいつながりで知らせ直す
      watch.recovered()
      logLine(`reconnected as ${client} (was ${was}): sending ${queue.count()} actions again`)
      tellWarnings()
      tellLog()
      void tellAIEditTickets()
      retell?.()
      reread(watch.link())
    })
    listenServerEvents(on, {
      net,
      confirmed,
      hostState,
      settle,
      client: () => client,
      instance: () => instance,
      show,
      tellDeveloperLog,
      reloadWindow,
    })
  }
  // ブックのデータを変える頼み（アクションのほか）を送る。formStale の間は送らずに、届かなかったのと同じに返す
  // （この口を通さず直に送る物は server-requests.ts の頭に書く。更新は形の違いを直す道でもあるので、直に送る）
  const sendWrite = (path: string, body: unknown) => sendWriteBody(path, "application/json", JSON.stringify(body))
  const sendWriteBody = (path: string, type: string, body: BodyInit, signal?: AbortSignal) =>
    formStale
      ? Promise.resolve(null)
      : net.fetch(path, { method: "POST", headers: { "Content-Type": type }, body, signal }).catch(() => null)
  // 知らせのつながりを閉じ、見張りを止める
  const closeEvents = () => {
    watch.stop()
    events?.close()
  }
  // 知らせにつなぎ、最初の hello を待つ。つながらなければ NoServer、窓が多すぎれば TooManyWindows
  const listen = () => new Promise<void>((resolve, reject) => attach(net.events("api/events"), { resolve, reject }))

  // 読んだブックと設定に、追加プラグインのコードを読んで添える（load・loadToDraw）
  const withPlugins = async (
    notice: UnreadableNotice | undefined,
    unfinished: readonly Unfinished[],
  ): Promise<Loaded> => {
    const added = await addedPlugins.load()
    return {
      saved: confirmed.libraryRows(),
      settings: confirmed.settings(),
      ...added,
      ...(notice ? { unreadableNotice: notice } : {}),
      ...(unfinished.length ? { unfinished } : {}),
    }
  }

  // 確かめた状態を読まない頼み（server-requests.ts）
  const requests = serverRequests(net, {
    sendWrite,
    sendWriteBody,
    updated: hostState.applyUpdateStatus,
    reloadWindow: () => reloadWindow(),
  })
  return {
    load: async (): Promise<Loaded> => {
      const { notice, unfinished } = reload.receiveCarried()
      await listen()
      reload.restoreCarriedBulks()
      // 知らせにはつながったが読めなかったら、つながりを閉じる（読み直すときは新しく作る）
      await read().catch(e => {
        closeEvents()
        throw e
      })
      // 常駐が起動したときに版を移し替えた分は、運んだ知らせに添える（無ければ、その分だけの知らせ）
      const migrated = confirmed.takeStartMigrated()
      return withPlugins(
        migrated
          ? { ...(notice ?? { moved: [], returned: 0 }), migrated: [...(notice?.migrated ?? []), ...migrated] }
          : notice,
        unfinished,
      )
    },
    loadToDraw: async (): Promise<Loaded> => {
      await read()
      return withPlugins(undefined, [])
    },
    observe: (done, answered) => queue.add(done, answered),
    log: logLine,
    reportWarnings: list => {
      warnings = list
      tellWarnings()
    },
    closeEvents: () => closeEvents(),
    ...requests,
    watchDeveloperLog: told => {
      developerLogWatchers.add(told)
      return () => developerLogWatchers.delete(told)
    },
    visible: () => net.visible(),
    role: () => role,
    reportAIEditTicket: change => queue.reportAIEditTicket(change),
    reload: () => reloadWindow(),
    connect: (next, unloaded = () => false) => {
      instance = next
      reload.setNeedsReload(unloaded)
      show()
      // 読み直す前の窓から運んだアクションバルクを送る。運べなかった・送らずに捨てた物があれば、送れなかったときと同じトーストで 1 回知らせる
      void pump()
      if (reload.takeDropped()) next.actions.showToast({ kind: "warn", message: "An edit could not be saved" })
      hostState.giveTo(next)
      const { tell, tellAgain } = createTellView(net, next, {
        client: () => client,
        visitor: () => role === "visitor",
      })
      tell(net.focused())
      // 中身を持つステージエントリを名乗る（hold.ts。つなぐたびに作る。答えは確かめた状態に当てる）
      const holding = createHolding(net, {
        client: () => client,
        link: () => watch.link(),
        entries: () => next.heldEntries(),
        records: () => confirmed.recordsToHold(next.state.getState().askedRecords, queue.count() > 0),
        paused: () => next.windowOnly(),
        online: () => watch.online(),
        logLine,
        asking: confirmed.asking,
        applied: (asked, answer, current) => {
          confirmed.held(asked, answer, current)
          show()
        },
      })
      const tellHeld = holding.tell
      tellHeld()
      retell = () => {
        tellAgain()
        tellHeld()
      }
      let windowOnly = next.windowOnly()
      const stopView = next.state.subscribe(() => {
        tell(false)
        tellHeld()
        // 窓の中だけの書き込みの間に変わった言語は、終わってから確かめる
        if (windowOnly && !next.windowOnly()) followLang()
        windowOnly = next.windowOnly()
      })
      const stopFocus = net.onFocus(() => {
        checkQuiet()
        tell(true)
      })
      // 裏のタブから前に出たら、まだ見ていない変更が見えたかを確かめ直す
      const stopVisible = net.onVisible(() => next.checkSeen())
      return () => {
        stopView()
        holding.stop()
        stopFocus()
        stopVisible()
        instance = null
        retell = null
        closeEvents()
      }
    },
  }
}
