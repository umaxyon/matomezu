package server

// アクションバルクを行う: 1 回の Perform を順に行い、変わった物を置き場所に書き、窓に知らせる。同じ鍵の頼みは覚えた答えを返す

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// 覚えておく、行ったアクションバルクの番号（key）の数。窓は答えが届かなかったバルクを同じ番号で送り直すので、同じ番号は二度行わない
const performedKeys = 1024

// Perform の頼み: アクションバルク（Actions を順に行い、全部通るか全部断る）。Client と Seq は送った窓とその番号（窓の外からなら空）。
// Key は窓がバルクごとに振る一意の番号（つなぎ直しても変えない）。同じ番号のバルクは二度行わない
type Perform struct {
	catalogInitial bool
	catalogValue   string
	Actions        []engine.BulkAction `json:"actions"`
	Client         string              `json:"client,omitempty"`
	Seq            int64               `json:"seq,omitempty"`
	Key            string              `json:"key,omitempty"`
	// TimeoutSec は、バルクを待つ秒数（省略は 5、上限 60）
	TimeoutSec int `json:"timeoutSec,omitempty"`
	// Versions は、AI が添えた読んだページの版（ページの id → 版。エンドポイント(MCP)だけが入れる。窓からは受けない）
	Versions map[string]int64 `json:"-"`
	By       string           `json:"-"` // 頼んだのが AI なら "ai"（エンドポイント(MCP)だけが入れる。窓からは受けない）
	// Participant は、エンドポイント(MCP)が受け取った参加者の id（窓からは受けない）
	Participant string `json:"-"`
	// ended は、常駐がセッションが終わったと見て参加者を外す頼みか（leave だけが入れる。外れた記録の訳。departure.go）
	ended bool
	// chain は、レシーバーを届いた 1 通から行う頼みの、その 1 通と鎖（receiver.go。ほかの頼みでは空）
	chain chain
	// pairedHost は、ペアリングしたホストから届いた 1 通でレシーバーを行う頼みの、そのホストの id（アクターはペアリングしたホスト。ほかの頼みでは空）
	pairedHost string
	// talkedWorkroom は、利用者トリガートークのときに行う頼みの、話した AI のワークルームの id（入っていなければ noWorkroom。ほかの頼みでは空）
	talkedWorkroom string
	// taken は、この書き込みのためにペアリングしたホストから取った物（書くと決まってから置き場に入れる。無ければ nil。peer_taken.go）
	taken *takenFiles
}

// readVersions は、AI が添えた読んだ版 read に、常駐が持つそのページの今の版を添えた物（無いページの今の版は 0。h.mu を持って呼ぶ）
func (h *Hub) readVersions(read map[string]int64) map[string]engine.ReadVersion {
	if len(read) == 0 {
		return nil
	}
	out := make(map[string]engine.ReadVersion, len(read))
	for id, v := range read {
		out[id] = engine.ReadVersion{Read: v, Now: h.pages[id].version}
	}
	return out
}

// writtenVersions は、書いたページの新しい版（消したページは入れない。無ければ nil）
func writtenVersions(plan *writePlan) map[string]int64 {
	var out map[string]int64
	for _, w := range plan.pages {
		if w.removed {
			continue
		}
		if out == nil {
			out = map[string]int64{}
		}
		out[w.id] = w.version
	}
	return out
}

// performOne は、アクション 1 つのバルクの頼み
func performOne(action string, args json.RawMessage, on *engine.On) Perform {
	return Perform{Actions: []engine.BulkAction{{Action: action, Args: args, On: on}}}
}

// ErrNoActions は、アクションが 1 つも無いバルク
var ErrNoActions = errors.New("a perform needs at least one action")

// Performed は行った結果（断ったら Detail に AI への説明。認可ステップが止めたら Permission にそのステップの id）
type Performed struct {
	OK         bool   `json:"ok"`
	Reason     string `json:"reason,omitempty"`
	Permission string `json:"permission,omitempty"`
	Detail     string `json:"detail,omitempty"`
	Kind       string `json:"kind,omitempty"` // 断りの種類（アクションが添えた名前か、土台の種類）
	Message    string `json:"-"`              // アクションが添えた、画面に出す断りの文言の鍵（ack で窓に返すだけで、AI には見せない）
	// 名前が重なる断り（title-taken）で、重なった相手がシステムフォルダのときの、その印（定義の id。AI に見せる名前は英語なので、利用者の言語で重なった相手が分かるように）
	SystemFolder string          `json:"systemFolder,omitempty"`
	Result       json.RawMessage `json:"result,omitempty"`
	// Results は、アクションごとの結果（バルクの順。AI がいくつものアクションを 1 回で頼んだときに、エンドポイント(MCP)が返す）
	Results []json.RawMessage `json:"-"`
	// Library は、書庫の履歴に入るアクションが変えたページとフォルダごとの前と後（engine.Output の Library。ack で送った窓に返す）
	Library json.RawMessage `json:"-"`
	// At は、断られたアクションがバルクの何番目か（0 から。分からなければ無い）
	At     *int   `json:"-"`
	Notice string `json:"notice,omitempty"` // AI への知らせ（可変ページの中身をずらして位置が変わったなど）
	// Versions は、AI のバルクが書いたページの新しい版（ページの id → 版。消したページは入れない。AI が次の書き込みの versions に添える）
	Versions map[string]int64 `json:"versions,omitempty"`
}

// Perform はアクションバルクを行い、変わったものを 1 回で書いて知らせる。行い終えた番号（Key）がまた届いたら、行わずに前の結果を返す（ack も送る）。
// アクションが返したレシーバー宛ての matomezu ペイロードは、書き終えて鍵を外したあとに、順に行ってから返す（receiver.go）
func (h *Hub) Perform(p Perform) (Performed, error) {
	done, receives, err := h.performOnce(p)
	if err != nil {
		return Performed{}, err
	}
	h.receiveAll(receives)
	return done, nil
}

// performOnce は、h.mu を持ってアクションバルク p を行い、結果と、あとで行うレシーバー宛ての 1 通を返す
func (h *Hub) performOnce(p Perform) (Performed, []pendingReceive, error) {
	if len(p.Actions) == 0 {
		return Performed{}, nil, ErrNoActions
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.performHeld(p)
}

func (h *Hub) performHeld(p Perform) (Performed, []pendingReceive, error) {
	if done, ok := h.performed.get(p.Key); ok && p.Key != "" {
		h.ack(p, done)
		return done, nil, nil
	}
	// 時点の無いアクション（AI やホストが頼んだ物）は、ここで時計を 1 回読んで時点と日付を決める（前に決めた時点より後）
	h.actionNow = laterThan(h.actionNow, time.Now())
	in := engine.Input{CatalogValue: p.catalogValue, Actions: stamped(p.Actions, h.actionNow), Settings: h.settings, UserLang: h.userLangHeld(), Actor: h.actorOfHeld(p), TimeoutSec: p.TimeoutSec, Received: p.chain.received, TalkedWorkroom: p.talkedWorkroom}
	if err := h.performInputs(&in); err != nil {
		if _, detail := timedOutRefusal("finding what the action needs", "an action", err); detail != "" {
			done := Performed{OK: false, Reason: reasonRefused, Kind: engine.KindTimedOut, Detail: detail}
			h.remember(p.Key, done)
			h.ack(p, done)
			return done, nil, nil
		}
		return Performed{}, nil, err
	}
	in.Watched = h.watched()
	in.WatchedRecords = h.watchedRecords()
	in.WatchedRecordAnnotations = h.watchedRecordAnnotations()
	in.WatchedBookAnnotations = h.watchedBookAnnotations()
	in.Versions = h.readVersions(p.Versions)
	var source engine.Source = hubSource{h}
	if p.taken != nil {
		source = takenSource{hubSource{h}, p.taken}
	}
	out, err := h.engine.PerformWith(in, source)
	// フォローステップがバックヤードの中に行う事の先のブックか、ブックが新しく置いた参照エントリの指す先を渡していなければ、その行を足して行い直す
	// （どちらもアクションのあとに決まるので、先には渡せない。1 回ごとに足りない物が減るので、ブックの数で止まる）。足せる行が無ければ断る
	for tries := 0; err == nil && !out.OK && out.Reason == "needs-rows" && tries < len(h.order)+1; tries++ {
		if !h.addNeededInputs(&in, out.Needs) {
			out = engine.Output{OK: false, Reason: reasonRefused, At: out.At}
			break
		}
		out, err = h.engine.PerformWith(in, source)
	}
	if err != nil {
		return Performed{}, nil, err
	}
	done := Performed{OK: out.OK, Reason: out.Reason, Permission: out.Permission, Detail: out.Detail, Kind: out.Kind, Message: out.Message, SystemFolder: out.SystemFolder, Result: out.Result, Results: out.Results, Library: out.Library, At: out.At, Notice: out.Notice}
	if !out.OK {
		if out.At != nil && *out.At >= 0 && *out.At < len(p.Actions) {
			fmt.Fprintf(os.Stderr, "%s refused at the action %d of %d (%s): %s\n", stamp(), *out.At, len(p.Actions), p.Actions[*out.At].Action, out.Reason)
		} else if len(p.Actions) > 0 {
			// どのアクションでもない断り（時間切れなど）も残す。レシーバー宛ての 1 通は、断られると送り手に返らない
			fmt.Fprintf(os.Stderr, "%s refused the %d actions from %s: %s %s\n", stamp(), len(p.Actions), p.Actions[0].Action, out.Reason, out.Detail)
		}
		h.remember(p.Key, done)
		h.ack(p, done)
		return done, nil, nil
	}
	// AI とペアリングしたホストのアクションは、窓に出ているステージエントリ（ブックと、ブックの外のページ）をゴミ箱に入れない（AI は利用者に聞く）
	if (p.By == "ai" || p.pairedHost != "") && h.trashesShown(out.Trashing) {
		done = Performed{OK: false, Reason: "open-on-screen"}
		h.remember(p.Key, done)
		h.ack(p, done)
		return done, nil, nil
	}
	by := "host"
	if p.By == "ai" {
		by = "ai"
	} else if p.Client != "" {
		by = "window"
	}
	// 窓のアクションで要求中の参加者が受け入れられた・断られた・キャンセルされたら、その AI に知らせる（watch.go。受け取られるまでキューで持つ）
	var requested, cancelled map[string]bool
	if by == "window" {
		requested = h.requestedParticipants()
		if len(requested) > 0 {
			cancelled = h.cancelledIn(p.Actions)
		}
	}
	// アクションが返した matomezu ペイロードは、送り手が画面の利用者か参加の確定した AI で、全部の送り先に届けられるときだけ送る（でなければ、何も変えずにバルクごと断る）。
	// 窓から始まり、AI を挟まずに利用者のままの鎖のレシーバーが返した物も、窓から送った物とみなす
	sends := p.chain.next(by == "window")
	envelopes, receives, unsent, envelopesRefused := h.payloadDeliveries(out.Payloads, in.Actor, p.Participant, sends, time.Now())
	if envelopesRefused != nil {
		h.remember(p.Key, *envelopesRefused)
		h.ack(p, *envelopesRefused)
		return *envelopesRefused, nil, nil
	}
	// noRecipient が report で送らなかった 1 通は、アクションの結果の知らせに足す（同じ頼みがまた届いたときの答えにも載る）
	if by != "ai" {
		unsent = nil // 結果の知らせを読むのは AI だけ（ほかが行ったときは skip と同じ）
	}
	done.Notice = strings.Join(slices.DeleteFunc(append([]string{done.Notice}, unsent...), func(l string) bool { return l == "" }), "\n")
	// リフレッシュリクエストは、会話を空にできると名乗った参加者のときだけ受ける（でなければ、何も変えずにバルクごと断る。refresh.go）
	if refused := h.refreshRefused(out.RefreshRequest, p.Participant); refused != nil {
		h.remember(p.Key, *refused)
		h.ack(p, *refused)
		return *refused, nil, nil
	}
	hostEnvelopes, err := h.hostEnvelopes(out.HostMessages, in.Actor, sends.byWindow)
	if err != nil {
		return Performed{}, nil, err
	}
	act := h.actPrefix + "-" + strconv.FormatInt(h.acts+1, 10)
	shared := h.sharedWithUnreadable()
	out = withoutSharedRemovals(out, shared)
	plan, err := h.planWrites(out, by, act, stamp(), openerWorkroom(in.Actor))
	if err != nil {
		return Performed{}, nil, err
	}
	if plan != nil {
		keepSharedPlaces(plan, shared)
	}
	if k, hidden := h.writesHiddenRecord(out); plan != nil && hidden {
		// 今の定義と違う版で書いて残したレコード（定義より新しい版の物など）と同じ id へ書く。残した物を消さないよう、何も変えずに断る
		done = Performed{OK: false, Reason: reasonRefused, Kind: "other-version-record", Message: hiddenRecordMessage,
			Detail: fmt.Sprintf("the record %s of %s was written by another version of its plugin and is kept unused (see the warnings in actions), so it cannot be written until that version of the plugin is back", k.id, k.subject)}
		h.remember(p.Key, done)
		h.ack(p, done)
		return done, nil, nil
	}
	if plan == nil || h.touchesUnreadable(out) {
		// 新しく足すページ・フォルダの id が、状態にもう在る（エンジンが受けたブックの外に）か、読めない物のフォルダの物の行を書き換える。何も変えずに断る
		done = Performed{OK: false, Reason: reasonRefused}
		h.remember(p.Key, done)
		h.ack(p, done)
		return done, nil, nil
	}
	if by == "window" && p.Key != "" {
		// 番号と結果も同じまとまりで書く（書いたあと答えが窓に届く前に常駐が落ちても、送り直されたバルクを二度行わない）
		results, err := json.Marshal(resultsOf(done.Results))
		if err != nil {
			return Performed{}, nil, err
		}
		plan.batch.Performed = &storage.PerformedBulk{User: user, Key: p.Key, Results: results, Keep: performedKeys}
	}
	// 断りが全部済んだので、書き込みが指す、ほかのホストから取った物を先に置き場に入れる
	if err := p.taken.keep(h.store, h.takenUse(p.taken, plan, out.Payloads)); err != nil {
		return Performed{}, nil, err
	}
	// 変わった物の全部を 1 つのまとまりで書く。書けなければ、置き場所もメモリも窓も何も変わらず、行い直せる
	if err := h.store.Apply(plan.batch); err != nil {
		return Performed{}, nil, err
	}
	// 起動時は書庫を整えるだけ。窓への通知や、退室した参加者のリプライ待ちを片付ける通常操作の後処理は行わない。
	if p.catalogInitial {
		plan.quiet = true
		h.applyWrites(plan, out, p, by, act)
		return done, nil, nil
	}
	h.acts++
	leaving, leavingRooms := h.leavingParticipants(out.Records)
	h.applyWrites(plan, out, p, by, act)
	if by == "ai" {
		done.Versions = writtenVersions(plan)
	}
	h.noteDepartures(leaving, leavingRooms, p) // 消えた参加者を、その会話に伝えるまで覚える（departure.go。知らせのキューの stale より先）
	// このアクションバルクから出た知らせを、同じ参加者へは 1 回の知らせにまとめて渡せるよう、配る間だけ印を付ける（watch_queue.go の nextWake）
	h.wakeAct = act
	defer func() { h.wakeAct = "" }()
	var toHosts []delivery
	for _, e := range envelopes {
		if e.toHost != "" {
			toHosts = append(toHosts, e)
			continue
		}
		h.deliver(e)
	}
	h.carryLaterHeld(toHosts) // ほかのホストへは、ホストごとのキューで、答えを待たずに運ぶ（peer_payload.go）
	for _, e := range hostEnvelopes {
		h.deliverHost(e)
	}
	h.wakeOnParticipants(requested, cancelled)
	// 外れた参加者のキューは、引き継いだ参加者へ移すか捨てる（leavers.go。参加の知らせの後ろに並べる）。移さなかった承認待ちは捨てて送り手に知らせ、リプライを待つ 1 通は知らせずに消す
	h.settleLeaversHeld(leaving)
	h.signalWatchSessionsLocked()
	h.dropGonePendingHeld() // pending_message.go
	h.dropGoneRepliesHeld() // receiver.go
	if by == "window" {
		h.wakeOnAwaited(out.Awaited)
	}
	h.keepRefresh(out.RefreshRequest, p.Participant)
	done.Notice = h.ownHostNoticeHeld(out.HostMessages, in.Actor, p.Participant, done.Notice)
	done.Notice = h.askHandoffAheadHeld(hostEnvelopes, out.HostMessages, in.Actor, p.Participant, done.Notice)
	h.remember(p.Key, done)
	h.ack(p, done)
	return done, receives, nil
}

// performInputs は、バルク in.Actions を行う前に、エンジンへ渡すページ・フォルダ・アノテーション・レコード・番号の表を in に入れる（h.mu を持って呼ぶ）。
// アクションごとに要るブック（レコードが対象なら引数から答えた読むだけの物、宛先があればそのブック）の和と、そのアノテーションと、それらのブックから書庫の一番上までのフォルダを渡す。
// 宛先がブックに入っていないページなら、そのページ（バインダの中なら、そのバインダと中のページの全部）と、そのアノテーションと、そこから書庫ホームまでのフォルダを渡す。
// 一覧のアクション（宛先が無く、レコードが対象でない）か、宛先がブックの外のバインダのアクションか、0 番目でなく宛先が置き場所に無い（バルクの前のアクションが作ったページなど）アクションを含むなら、
// 全部のブックと、ブックに入っていないページとバインダの全部（ゴミ箱の中の物も）と、アノテーションの全部と、書庫ホーム・ゴミ箱・フォルダ・バックヤードの全部
// （バックヤードは、バックヤードにまだ無いブックを作って置くアクションのため）
func (h *Hub) performInputs(in *engine.Input) error {
	all := false
	names := 0     // 書庫からページメタだけを読むアクションの数（バルクの全部がそうなら、ページはページメタだけの行で渡す）
	yards := false // レコードが対象のアクションがある（フォローステップがバックヤードの中のブックを引くので、バックヤードの行も渡す）
	books := []string{}
	entries := []string{} // 宛先のページがブックに入っていないときの、渡すエントリ（そのページか、それを持つバインダ）
	named := []string{}   // 宛先がブックそのもののときの、そのブック（名前を変えうるので、隣のエントリの行も渡す）
	// 読めない物のフォルダに移ったブックは渡さない（書庫に入らないので、名指したアクションは無い物として断られる）
	add := func(id string) {
		if id != "" && !slices.Contains(books, id) && !h.inUnreadable(id) {
			books = append(books, id)
		}
	}
	// 読むだけの物: ブックか、ブックの中の物ならそのブック。ブックに入っていなければ、そのバインダか、そのページ（バインダの中なら、そのバインダ）
	addEntry := func(id string) {
		book := id
		if !h.hasBook(id) {
			book = h.bookOfEntry(id)
		}
		if book != "" {
			add(book)
			return
		}
		e := id
		if !h.binderNotInBook(id) {
			e = h.entryNotInBook(id)
		}
		if e != "" && !slices.Contains(entries, e) {
			entries = append(entries, e)
		}
	}
	for i, step := range in.Actions {
		needs, err := h.engine.ActionNeeds(step.Action, step.Args)
		if err != nil {
			return fmt.Errorf("%s: %w", step.Action, err)
		}
		// fill があれば、入れる id は行うまで分からないので、全部
		if len(step.Fill) > 0 {
			all = true
		}
		h.counterInputs(in, needs)
		if needs.Names {
			names++
		}
		switch {
		case needs.Subject != "":
			for _, id := range needs.Entries {
				addEntry(id)
			}
			h.recordInputs(in, needs, step.On)
			yards = true
		case needs.Names:
		case step.On == nil:
			all = true
		case step.On.Subject != "":
			// レコードのアノテーション: ブックは要らない（レコードとアノテーションは、エンジンが読み口から引く）
		default:
			// 宛先がページなら、そのページを持っているブック。ブックに入っていないページなら、そのページか、それを持つバインダ（entryNotInBook）。
			// 置き場所にあるが、ゴミ箱の中に在るページ（ゴミ箱の中のブックのページも）は、何も足さない。
			// 置き場所に無い宛先は、前のアクションが作った物でありうるので全部のブック。0 番目のアクションの宛先は前のアクションが作った物ではないので、何も足さない
			book := h.bookOn(step.On)
			_, known := h.pages[step.On.Page]
			switch {
			case book != "" && (step.On.Page != "" || h.hasBook(book)):
				add(book)
				if step.On.Page == "" && !slices.Contains(named, book) {
					named = append(named, book)
				}
			case step.On.Page != "" && known:
				if e := h.entryNotInBook(step.On.Page); e != "" && !slices.Contains(entries, e) {
					entries = append(entries, e)
				}
			case step.On.Page == "" && h.binderNotInBook(book):
				// 宛先がブックの外のバインダ（ブックが対象のアクションを、そのバインダに行う）なら、一覧のアクションと同じく全部
				// （行った後の書庫を、書庫が対象のアクションと同じ決まりで確かめる）
				all = true
			case i == 0:
			default:
				all = true
			}
		}
	}
	in.Annotations = map[string]json.RawMessage{}
	if names == len(in.Actions) {
		h.namesInputs(in)
		// 名前のほかに中身も読むと名乗った物は、ページメタだけの行を本物の行に替える
		h.addBookInputs(in, books)
		h.addEntryInputs(in, entries)
		return nil
	}
	all = all || names > 0
	if all {
		order := slices.DeleteFunc(slices.Clone(h.order), h.inUnreadable)
		in.Pages, in.Folders = h.rowsOf(append(order, h.entriesNotInBooks()...))
		in.Folders = append(append(in.Folders, h.openRows()...), h.backyardRows()...)
		for page, list := range h.annotations {
			if !h.inUnreadable(page) {
				in.Annotations[page] = list
			}
		}
		return nil
	}
	// 渡す物を指す参照エントリを持つブックも（指す物を消す・ブックに入れると、同じ書き込みでその参照エントリを外すため）
	for _, b := range h.referringBooks(append(slices.Clone(books), entries...)) {
		add(b)
	}
	needed := append(slices.Clone(books), entries...)
	in.Pages, in.Folders = h.rowsOf(needed)
	in.Folders = append(in.Folders, h.openRowsAbove(needed)...)
	// ブックやページだけが対象でも認可が直上のバックヤードを読めるようにする。
	if !yards {
		for _, id := range books {
			if h.folders[h.places[id]].role == storage.RoleBackyard {
				yards = true
				break
			}
		}
	}
	if yards {
		in.Folders = append(in.Folders, h.backyardRows()...)
	}
	// 宛先がブックそのものか、ブックに入っていないページなら、同じフォルダに直に入っている隣のエントリの行も
	// （名前の重なりを確かめるため。隣のブック・フォルダの中の行は渡さない）
	near := h.neighborRows(append(slices.Clone(named), entries...), needed)
	in.Pages = append(in.Pages, near.pages...)
	in.Folders = append(in.Folders, near.folders...)
	in.MetaPages, in.MetaFolders = near.metaPages, near.metaFolders
	for _, id := range books {
		maps.Copy(in.Annotations, h.annotationsIn(id))
	}
	for _, id := range entries {
		pages := []string{id}
		if binder, ok := h.folders[id]; ok {
			pages = binder.contained() // バインダ背景のページのアノテーションも渡す
		}
		for _, page := range pages {
			if list, ok := h.annotations[page]; ok {
				in.Annotations[page] = list
			}
		}
	}
	return nil
}

// ack は、アクションバルクを送った窓に行い終えたことを知らせる。行えたなら、アクションごとの結果（results。バルクの順）と、書庫の履歴に入る分の前と後（library）も添える
// （窓が先に行わずに送ったアクションの結果と書庫の履歴の段を、窓が受け取る。覚えた番号の送り直しには changed が無いので、ack に載せる）。
// 断ったなら、断りの種類（kind）と画面に出す文言の鍵（message）と止めた認可ステップ（permission）も添える（窓が、先に行わずに送った戻す・やり直すの断りを、画面で行ったときと同じに分ける）。h.mu を持って呼ぶ
func (h *Hub) ack(p Perform, done Performed) {
	if c, ok := h.clients[p.Client]; ok {
		event := map[string]any{"seq": p.Seq, "ok": done.OK, "reason": done.Reason}
		if done.OK {
			event["results"] = resultsOf(done.Results)
			if len(done.Library) > 0 {
				event["library"] = done.Library
			}
		} else {
			if done.Kind != "" {
				event["kind"] = done.Kind
			}
			if done.Message != "" {
				event["message"] = done.Message
			}
			if done.Permission != "" {
				event["permission"] = done.Permission
			}
		}
		h.send(c.conn, "ack", event)
	}
}

// resultsOf は、アクションごとの結果の並び（結果の無いアクションは null）
func resultsOf(results []json.RawMessage) []json.RawMessage {
	out := make([]json.RawMessage, len(results))
	for i, r := range results {
		if len(r) == 0 {
			r = json.RawMessage("null")
		}
		out[i] = r
	}
	return out
}

// remember は、行い終えたアクションの番号と結果を覚える。performedKeys を超えたら古いものから忘れる（h.mu を持って呼ぶ）
func (h *Hub) remember(key string, done Performed) {
	if key == "" {
		return
	}
	h.performed.keep(key, done, performedKeys)
}

// loadPerformed は、置き場所に残した、窓の行い終えたアクションバルクの番号と結果を、行った順に読み込む（h を作るときに呼ぶ）。
// 読めない物は捨ててログに残す。書庫の前と後（Library）は残さない（消した物の中身が残り続けるため。起動し直したあとに送り直されたバルクは、書庫の履歴の段を作らない）
func (h *Hub) loadPerformed() error {
	kept, err := h.store.PerformedBulks(user)
	if err != nil {
		return err
	}
	for _, k := range kept {
		done := Performed{OK: true}
		if err := json.Unmarshal(k.Results, &done.Results); err != nil {
			fmt.Fprintf(os.Stderr, "could not read the kept results of the actions %s (dropped them): %v\n", k.Key, err)
			continue
		}
		h.performed.keep(k.Key, done, performedKeys)
	}
	return nil
}

// openerWorkroom は、アクター actor が開く AI 編集チケットに持たせるワークルーム（AIEditTicket.Workroom）: AI なら入っているワークルームの id（入っていなければ noWorkroom）、AI でなければ空
func openerWorkroom(actor *engine.Actor) string {
	if actor == nil || actor.Kind != "ai" {
		return ""
	}
	if actor.Workroom == "" {
		return noWorkroom
	}
	return actor.Workroom
}

// actorOfHeld は、アクターを決める。AI のワークルームはアクションと同じロックの中で引く。引いてからアクションを行うまでに参加者が入れ替わらない
func (h *Hub) actorOfHeld(p Perform) *engine.Actor {
	if p.pairedHost != "" {
		return &engine.Actor{Kind: "paired-host", HostID: p.pairedHost}
	}
	if p.By == "ai" {
		return h.actorOfParticipantHeld(p.Participant)
	}
	return nil
}

// namesInputs は、書庫から名前だけを読むアクションだけのバルクに、エンジンへ渡す書庫を in に入れる（h.mu を持って呼ぶ）: 全部のブックと、ブックに入っていないページとバインダの全部の、
// 名前を見るためだけの行（metaRowsOf。ゴミ箱の中の物も）と、書庫ホーム・ゴミ箱・フォルダ・バックヤードの全部の行。ページの中身とアノテーションは渡さない
func (h *Hub) namesInputs(in *engine.Input) {
	order := slices.DeleteFunc(slices.Clone(h.order), h.inUnreadable)
	in.MetaPages, in.MetaFolders = h.metaRowsOf(append(order, h.entriesNotInBooks()...))
	in.Folders = append(h.openRows(), h.backyardRows()...)
}

// metaRowsOf は、ブック・バインダ・ページ ids の、名前を見るためだけの行（rowsOf と同じ行の、ページをページメタだけの行にした物）。
// ブックごと読めないブックは、渡さない（本物の行で渡しても、エンジンが書庫の表から外す。h.mu を持って呼ぶ）
func (h *Hub) metaRowsOf(ids []string) (pages, folders []json.RawMessage) {
	shown := slices.DeleteFunc(slices.Clone(ids), func(id string) bool { return h.bookWarnings[id].Unreadable })
	return h.rowsOfWith(shown, h.pageMeta)
}

// addNeededInputs は、エンジンが needs-rows で答えた物 ids（ブックか、参照エントリの指す先）の行を in に足す（指す先は referredEntry で決めた物）。
// 1 つも足せなければ偽（h.mu を持って呼ぶ）
func (h *Hub) addNeededInputs(in *engine.Input, ids []string) bool {
	books := []string{}
	entries := []string{}
	for _, id := range ids {
		e, isBook := id, h.hasBook(id)
		if !isBook {
			e, isBook = h.referredEntry(id)
		}
		switch {
		case e == "" || h.inUnreadable(e):
		case isBook:
			books = append(books, e)
		default:
			entries = append(entries, e)
		}
	}
	if len(books) == 0 && len(entries) == 0 {
		return false
	}
	h.addBookInputs(in, books)
	h.addEntryInputs(in, entries)
	return true
}

// addEntryInputs は、エンジンに渡す in に、ブックに入っていないエントリ entries の行（バインダなら中のページも）を足す（h.mu を持って呼ぶ）
func (h *Hub) addEntryInputs(in *engine.Input, entries []string) {
	pages, folders := h.rowsOf(entries)
	in.Pages = append(in.Pages, pages...)
	in.Folders = append(in.Folders, folders...)
	for _, id := range entries {
		dropMetaRows(in, append(h.rowsUnder(id), id))
	}
}

// dropMetaRows は、in の名前を見るためだけの行から、id が ids の物を外す（その物の本物の行を渡すとき）
func dropMetaRows(in *engine.Input, ids []string) {
	drop := func(rows []json.RawMessage) []json.RawMessage {
		return slices.DeleteFunc(rows, func(r json.RawMessage) bool {
			var head struct {
				ID string `json:"id"`
			}
			return json.Unmarshal(r, &head) == nil && slices.Contains(ids, head.ID)
		})
	}
	in.MetaPages, in.MetaFolders = drop(in.MetaPages), drop(in.MetaFolders)
}

// addBookInputs は、エンジンに渡す in に、ブック books の行（中の物も）とそのページのアノテーションを足す（h.mu を持って呼ぶ）
func (h *Hub) addBookInputs(in *engine.Input, books []string) {
	for _, id := range books {
		if !h.hasBook(id) || h.inUnreadable(id) {
			continue
		}
		pages, folders := h.rowsOf([]string{id})
		in.Pages = append(in.Pages, pages...)
		in.Folders = append(in.Folders, folders...)
		dropMetaRows(in, h.rowsUnder(id)) // 隣のブックとして名前を見るためだけに渡していたなら、その行は本物の行に替える
		maps.Copy(in.Annotations, h.annotationsIn(id))
	}
}
