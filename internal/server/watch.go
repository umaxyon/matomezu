package server

// AI を起こす知らせ: 利用者トリガートークを待たずに AI に届ける知らせ。参加の要求が受け入れられた・断られた（窓のアクションで）知らせと、
// ほかの AI から届いた AI 間メッセージ（message.go）がある。常駐は AI の種類を知らない。
//
// 知らせは送り先の参加者ごとのキューに入れ、受け取られるまで持つ（置き場所に残し、常駐を起動し直しても残る。wake_kept.go）。キューは 1 人 wakeQueueMax 件までで、超えたら古い物から捨てる。
// 受け取る道は 2 つ:
//   - 起こす知らせの通り道（wakeLine。この中では「通り道」と略す）: AI の側が matomezu watch でこの口につなぐ。watch は届いた知らせを AI に渡し（標準出力に書くか、渡すコマンドを呼ぶ）、
//     結果を POST /api/ai/watch/ack で返す。常駐は知らせを通り道に貸し、結果が返るまで、ほかの道（ほかの通り道・呼び出しの結果）では渡さない:
//     delivered（渡せた）ならキューから外し、absent（その AI のプログラムにその会話が無い）なら通り道には流さず呼び出しの結果だけで渡し、
//     woken（決まり文で会話を起こせたが、中身は渡していない）なら、その参加者に溜まっている物を全部、呼び出しの結果だけで渡し、
//     failed（失敗）なら間を置いて流し直す。通り道が切れたら、貸していた知らせを戻す（渡せたのに結果が届かなかった物は、もう一度渡る）。
//     同じ参加者の知らせは順に貸す。ahead=1 の通り道は自分が借りた知らせの結果を待たずに続きを受け取れる。ほかは一度に 1 つだけ貸す。ただし、同じアクションバルクから出た続きの知らせは、改行を含む知らせを受ける通り道になら、
//     1 回の知らせに入るだけ一緒に貸し（行ごとの送り手の頭は保つ。送った順のまま）、結果も全部に同じに当てる（同じ書き込みで同じ AI を何度も起こさない）。
//     通り道は AI のプログラムのプロセス id（host）ごと。参加者の送り先エッジのプロセス id は、join のときに MCP が添えた物。
//     MCP と通り道の両方が、AI のプログラムが立てたときのセッション id を添えていれば、それも合う通り道だけ（プロセス id が別の AI のプログラムに使い回されたときに届けない）。
//     流す知らせには、送り先の参加者に結んだセッション id を添える（渡すコマンドが、どの会話に渡すかを決める）
//   - 参加者が決まった /api/ai の呼び出しの結果（aiwire.NoticeHeader。join_calls.go の Called）: 参加の知らせのほかを渡す（参加の知らせは、その呼び出しが返す「参加しました」が兼ねる）。
//     サブエージェントの呼び出しだと分かるときは、呼び出しの結果に載せずキューに残す（送り先は親の会話。親の次の呼び出しか、通り道で渡る）。
//     呼び出しの結果に載せた物は渡せたとする。呼び出しの結果に載せた物が AI に渡ったかをフックが確かめると名乗ったセッションの参加者には、確かめた答えが来るまで持つ（replied.go）
//
// 通り道ごとに、受け取る側が名乗った形で流す（常駐は AI の種類を知らない）: 1 行の上限（maxLine。超える行は改行で分ける）、1 回の知らせの上限（maxNotice）、
// 知らせと知らせの間（gap。続けて流すと AI の側が 1 回の知らせにまとめ、上限を超えるため）、改行を含む知らせを 1 つで受けるか（breaks。受けるなら AI 間メッセージを送り手の行と本文の行に分ける）。1 回の知らせに入りきらない AI 間メッセージは、通り道には「届いた」の短い知らせだけを流し、
// 本文はキューに残して、その参加者の次の呼び出しの結果で渡す。
// 流す前に、もう役目の終わった知らせは捨てる: 受け入れは参加を伝え済み（Told）なら、断り・キャンセルは伝え済み（記録が無いか、伝えた印がある。departure.go）なら。参加者が受け入れ済みでなくなった AI 間メッセージも捨てる。
// 参加の知らせの行は英語の短い文で、中身（「参加しました」）は、話しかけのフックか、その参加者の次の呼び出しの結果が添える
//
//	GET  /api/ai/watch?host=<プロセス id>&session=<立てたときのセッション id>（どちらか一方は要る）[&hostSpace=<host が通じる範囲の印>][&maxLine=<UTF-16 の長さ>][&maxNotice=<UTF-16 の長さ>][&gap=<ミリ秒>][&breaks=1][&ahead=1][&sessions=1][&refresh=<方式の並び>][&clearIn=same][&clearListed=1]
//	     SSE。event: wake、data: {"line", "id", "session", "text"}（text は改行を含みうる。session は送り先の参加者に結んだセッション id、分からなければ空）。一緒に貸した知らせがあれば、その番号の並び with も付く。
//	     sessions=1 を添えると、この通り道に届く参加中の会話のセッション id 一覧も、つながった直後と変わったときに event: sessions、data: {"sessions": [...]} で流す
//	     refresh に受け取れる方式（clear・compact）をコンマで区切って渡すと、リフレッシュの頼みを event: refresh、data: {"session", "mode"} で流す（会話に送る文 text、作業名 title はあるときだけ）。
//	     clearIn=same はクリアしてもセッション id が変わらない印。clearListed=1 はクリアできると AI のプログラムが伝えたセッションだけをクリアできる印
//	POST /api/ai/watch/ack {"line", "id", "result"}  result は delivered・absent・failed・held・woken。{} を返す

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// wakeItem は、キューの知らせ 1 つ
type wakeItem struct {
	seq         int64        // キューの中で見分ける番号
	participant string       // 送り先の参加者の id
	kind        string       // wakeAccepted・wakeDeclined・wakeCancelled・wakeMessage・wakeStall・wakeMerge・wakeHost・wakeRally・wakeMessageCancelled・wakeAwaiting・wakeDropped・wakeHandoff・wakeRefreshFailed
	line        string       // 流す 1 行（続ける指示は含まない）
	event       string       // 続ける指示を選ぶきっかけ（空なら指示を続けない）。渡す直前に、送り先の参加者で選ぶ（instructedHeld）
	head        string       // AI 間メッセージの、送り手を名乗る頭（messageHead・remoteMessageHead）
	peer        string       // ほかのホストから届いた AI 間メッセージの、送り手のホスト id
	asUser      bool         // 頭に as-user の印が付いている
	body        string       // AI 間メッセージの本文（JSON の文字列にした物。改行を受ける通り道には、送り手の行のあとの行で流す）
	pointed     bool         // 1 回の知らせに入りきらず、通り道に「届いた」だけを渡した（本文は呼び出しの結果で渡す）
	replyOnly   bool         // 通り道の AI のプログラムにその会話が無かった（absent）。呼び出しの結果だけで渡す（決まり文で起こした物も）
	wokenAt     time.Time    // 決まり文で会話を起こした（WakeWoken）時点（起こしていなければゼロ）。中身は呼び出しの結果を待つ
	unread      bool         // 起こしたのに、AI が MCP 公開ツールを呼ばずにターンを終えた（未配達と数える。起こし直さない）
	lentTo      int64        // 貸している通り道の番号（0 は貸していない）
	lentPointer bool         // 貸したのが「届いた」だけの知らせか
	notBefore   time.Time    // 失敗のあと、次に流せる時点
	awaited     []awaitedRef // 送り先の AI の応えを待つ物の知らせの、応えを待つアノテーション（wake_awaiting.go）
	// ここから下は、AI 間メッセージの、送り手と送り先を引く値（leavers.go）
	envelope string // 封筒の id
	from     string // 同じホストの AI が送り手なら、その参加者の id
	fromRoom string // 送り手のワークルームの名前（送り手が利用者なら空）
	toRoom   string // 送り先のワークルームの名前
	gist     string // 本文の頭（gistOf。送り手に捨てた事を知らせるときに、どの 1 通かを示す）
	pinned   bool   // 送り先の参加者を名指した 1 通（その参加者が入っているときだけ届く。引き継いだ参加者へ移さない）
	// failed は、渡す前に捨てたら行う、届かなかった結果の先（このホストのアクションが undelivered を書いた 1 通だけ）。
	// undelivered は、捨てたら送り手のホストへ知らせて、そのホストが届かなかった結果の先を行う 1 通か（leavers.go の tellDroppedHeld）
	failed      *pendingReceive
	undelivered bool
	// unapproved は、送り手のホストが as-user なので承認を待たずに入れた 1 通の、承認待ちの形（ほかは無い）。渡す前に as-user でなくなったら asUser を外し、
	// 通り道に貸していなければ承認待ちへ移す（followPeerLines・putWakesLocked）
	unapproved *pendingMessage
	// cancelEnvelope は、ほかのホストから運ばれた、キャンセルを運ぶ封筒の id（送り手へのキャンセルの知らせ。起動し直したあと、同じ封筒を二度入れないよう覚え直す。wake_kept.go）
	cancelEnvelope string

	// handoff は、会話を空にする頼み（wakeHandoff）の前の作業（refresh.go）
	handoff engine.WorkKey

	// ifReplaced は、渡す前に後の 1 通が代わったら、その前の別の行に置く文と、書いたプラグイン（代わる物でなければ空）。
	// superseded は、渡している途中に後の 1 通が代わった（渡せずに戻ったら捨てる。message_host.go の replaceHostHeld）
	ifReplaced ifReplaced
	superseded bool

	// mergeOf は、マージ催促（wakeMerge）をした作業とブランチ（役目を終えたかを見直すのに使う。spent_notices.go）
	mergeOf *mergeOf

	// act は、この知らせを出したアクションバルクの番号（アクションバルクから出た物でなければ空。残さない。起動し直したあとは一緒に貸さない）
	act string
	// lentWith は、一緒に貸した知らせの頭の番号（頭そのものと、一緒に貸していない物は 0。結果は頭の番号で返る）
	lentWith int64
	// heldBy は、会話が動くまで渡せない（WakeHeld）と答えた通り道の番号（0 は無い）。貸しは外れているので、呼び出しの結果と、引き継いだ参加者には渡る。
	// 通り道は、会話が動いたら failed を返す（一緒に貸した物も頭の番号で戻すので、それまで lentWith を残す）
	heldBy int64
	// replied は、呼び出しの結果に載せた時点（AI に渡ったかを、まだ確かめていない。載せていないか、渡っていないと分かった物は 0。replied.go）
	replied time.Time
	// repliedText は、呼び出しの結果に載せた文（選んだ指示も続けた、渡したままの文。載せていなければ空）
	repliedText string
	// unheard は、呼び出しの結果に載せたのに、AI に渡っていなかった
	unheard bool
}

const (
	wakeAccepted  = "accepted"  // 参加の要求が受け入れられた
	wakeDeclined  = "declined"  // 参加の要求が断られた
	wakeCancelled = "cancelled" // 参加の要求を利用者がキャンセルした
	wakeMessage   = "message"   // AI 間メッセージと、利用者が送り手の matomezu ペイロード
	wakeStall     = "stall"     // 停滞の知らせ（stall.go）
	wakeMerge     = "merge"     // マージ催促（stall.go）
	wakeHost      = "host"      // 常駐メッセージ（フォローステップが返した、常駐からの知らせ。message.go）
	wakeRally     = "rally"     // AI ラリーを上限で止め、送り先に届けなかったという知らせ（rally.go）

	wakeMessageCancelled = "message-cancelled" // ほかのホストへ送った、承認待ちの AI 間メッセージを、そのホストの利用者がキャンセルした（送り手に。pending_message.go）
	wakeAwaiting         = "awaiting"          // 利用者が窓で、送り先の AI の応えを待つ物（伝言・マーク）を付けた・再送した（wake_awaiting.go）
	wakeDropped          = "dropped"           // 送り手の AI へ: 送った AI 間メッセージを、受け取られる前に捨てた（leavers.go）
	wakeHandoff          = "handoff"           // 前の作業の事とノートを書いて会話を空にする頼みを、作業が替わった常駐メッセージのあとに先に渡す（refresh.go）
	wakeRefreshFailed    = "refresh-failed"    // watch 側でのリフレッシュに失敗した事を、元の会話へ 1 度知らせる（refresh.go）
)

// logWake は、起こす知らせが通り道に届いたかを調べるための 1 行を常駐のログに書く
func logWake(format string, args ...any) {
	fmt.Fprintf(os.Stderr, "%s wake: %s\n", stamp(), fmt.Sprintf(format, args...))
}

// wakeLineMax は、参加の知らせの 1 行の長さの上限（文字数）
const wakeLineMax = 300

// wakeQueueMax は、参加者 1 人のキューの上限（件）
const wakeQueueMax = 50

// wakeRetry は、失敗した知らせを流し直すまでの間（ターンが終わったと知れば、待たずに流す。retryWakesHeld）
const wakeRetry = 10 * time.Second

func (o Options) aiWatch(w http.ResponseWriter, r *http.Request) {
	host := r.URL.Query().Get("host")
	if host == "" && r.URL.Query().Get("session") == "" {
		http.Error(w, "host or session is needed (the process id of the AI's program, or the session id it started with)", http.StatusBadRequest)
		return
	}
	q := r.URL.Query()
	number := func(name string) int {
		n, _ := strconv.Atoi(q.Get(name))
		return max(n, 0)
	}
	line := o.Hub.OpenWakesWith(host, q.Get("hostSpace"), q.Get("session"), WakeLimits{
		MaxLine:     number("maxLine"),
		MaxNotice:   number("maxNotice"),
		Gap:         time.Duration(number("gap")) * time.Millisecond,
		Breaks:      q.Get("breaks") == "1",
		Ahead:       q.Get("ahead") == "1",
		Sessions:    q.Get("sessions") == "1",
		ClearIn:     parseClearIn(q.Get("clearIn")),
		ClearListed: q.Get("clearListed") == "1",
		Refresh:     parseRefreshQuery(q.Get("refresh")),
	})
	defer o.Hub.CloseWakes(line)
	out, ok := openSSE(w)
	if !ok {
		return
	}
	tick := o.keepTicker()
	defer tick.Stop()
	for {
		select {
		case <-line.ready:
			if sessions, ok := o.Hub.nextWatchSessions(line); ok {
				data, _ := json.Marshal(aiwire.WatchSessions{Sessions: sessions})
				if out.send("sessions", data) != nil {
					return
				}
			}
			for {
				ref, ok := o.Hub.nextWatchRefresh(line)
				if !ok {
					break
				}
				data, _ := json.Marshal(ref)
				if out.send("refresh", data) != nil {
					o.Hub.rollbackWatchRefresh(ref.Session, ref.Mode, ref.Text)
					return
				}
			}
			for {
				wake, ok := o.Hub.nextWake(line, time.Now())
				if !ok {
					break
				}
				data, _ := json.Marshal(wake)
				if out.send("wake", data) != nil {
					return
				}
				if line.limits.Gap > 0 {
					select {
					case <-time.After(line.limits.Gap):
					case <-line.closed:
						return
					case <-r.Context().Done():
						return
					}
				}
			}
		case <-tick.C:
			if out.keep() != nil {
				return
			}
		case <-line.closed:
			return
		case <-r.Context().Done():
			return
		}
	}
}

// parseClearIn は、知らない値なら空（別の会話になる）
func parseClearIn(raw string) string {
	if raw == aiwire.ClearInSame {
		return raw
	}
	return ""
}

func parseRefreshQuery(raw string) []string {
	if raw == "" {
		return nil
	}
	var out []string
	for _, p := range strings.Split(raw, ",") {
		p = strings.TrimSpace(p)
		if (p == aiwire.RefreshClear || p == aiwire.RefreshCompact) && !slices.Contains(out, p) {
			out = append(out, p)
		}
	}
	slices.Sort(out)
	return out
}

func (o Options) aiWatchAck(w http.ResponseWriter, r *http.Request) {
	var ack aiwire.WakeAck
	if !readJSON(w, r, &ack) {
		return
	}
	switch ack.Result {
	case aiwire.WakeDelivered, aiwire.WakeAbsent, aiwire.WakeFailed, aiwire.WakeHeld, aiwire.WakeWoken:
	default:
		http.Error(w, "result is delivered, absent, failed, held or woken", http.StatusBadRequest)
		return
	}
	o.Hub.AckWake(ack.Line, ack.ID, ack.Result, time.Now())
	writeJSON(w, struct{}{})
}

func (o Options) aiWatchRefreshAck(w http.ResponseWriter, r *http.Request) {
	var ack aiwire.RefreshAck
	if !readJSON(w, r, &ack) {
		return
	}
	if ack.Result != aiwire.WakeFailed && ack.Result != aiwire.RefreshShortened && ack.Result != aiwire.RefreshOvertaken {
		http.Error(w, "result is failed, shortened or overtaken", http.StatusBadRequest)
		return
	}
	if err := o.Hub.AckWatchRefresh(ack.Session, ack.Mode, ack.Result); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, struct{}{})
}
