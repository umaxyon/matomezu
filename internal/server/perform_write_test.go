package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// refusing は、fail の間か、failOnce なら次の 1 回だけ、まとまりの書き込み（Apply）を断る置き場所。applied は書けたまとまりの数
type refusing struct {
	storage.Storage
	fail     bool
	failOnce bool
	applied  int
}

func (r *refusing) Apply(b storage.Batch) error {
	if r.fail || r.failOnce {
		r.failOnce = false
		return errors.New("refused")
	}
	if err := r.Storage.Apply(b); err != nil {
		return err
	}
	r.applied++
	return nil
}

// bulkHub は、ブック drawing と more を置いた置き場所（書けたまとまりを数える）の Hub と、つないだ窓（hello は読んである）
func bulkHub(t *testing.T, more ...string) (*Hub, *refusing, *client) {
	t.Helper()
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	putBook(t, store, drawing)
	for _, body := range more {
		putBook(t, store, body)
	}
	eng := testEngine(t)
	r := &refusing{Storage: store}
	hub, err := NewHub(r, eng)
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, hub.CloseAll)
	c := hub.Join("")
	cleanup(t, func() { hub.Leave(c.conn) })
	<-c.ch // hello
	r.applied = 0
	return hub, r, c
}

// bulkProject は、ハブにプロジェクトを 1 つ作ってその id を返す（窓 c への知らせと、書き込みの数は捨てる）
func bulkProject(t *testing.T, hub *Hub, store *refusing, c *client) string {
	t.Helper()
	done, err := hub.Perform(Perform{Actions: []engine.BulkAction{step("@matomezu/taskboard:project-add", `{"name":"P"}`, nil)}})
	if err != nil || !done.OK {
		t.Fatalf("project-add = %+v, %v", done, err)
	}
	records, _ := hub.Records("")
	project := ""
	for id := range records["@matomezu/taskboard:project"] {
		project = id
	}
	drained(c)
	store.applied = 0
	return project
}

// drained は、窓 c に届いている知らせ
func drained(c *client) []event {
	got := []event{}
	for {
		select {
		case ev := <-c.ch:
			got = append(got, ev)
		default:
			return got
		}
	}
}

// step は、アクションバルクの中のアクション 1 つ
func step(action, args string, on *engine.On, ids ...string) engine.BulkAction {
	return engine.BulkAction{Action: action, Args: json.RawMessage(args), On: on, Lang: "ja", IDs: ids}
}

// ページの物を変え、郵便（レコード）を送り、設定を変えるバルクは、1 回の書き込みで、窓への知らせは changed 1 つ（settings・records も載る）と ack
func TestABulkIsOneWriteAndOneChanged(t *testing.T) {
	t.Parallel()
	hub, store, c := bulkHub(t)
	done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/paper:item-place", `{"item":"@matomezu/box:shape-nest-box","at":{"x":1,"y":2}}`, &engine.On{Page: "p1"}, "k1"),
		step("@matomezu/base:mail-send", `{"from":"x","title":"t"}`, nil),
		step("@matomezu/base:settings-set", `{"values":{"@matomezu/base:skin":"@matomezu/base:dark"}}`, nil),
	}, Client: c.id, Seq: 1})
	if err != nil || !done.OK {
		t.Fatalf("perform = %+v, %v", done, err)
	}
	if store.applied != 1 {
		t.Fatalf("writes = %d; want 1", store.applied)
	}
	got := drained(c)
	if len(got) != 2 || got[0].name != "changed" || got[1].name != "ack" || !strings.Contains(string(got[1].data), `"ok":true`) {
		t.Fatalf("events = %v", got)
	}
	var change struct {
		Actions  []string              `json:"actions"`
		Pages    []struct{ ID string } `json:"pages"`
		Settings json.RawMessage       `json:"settings"`
		Records  []struct {
			Subject string `json:"subject"`
		} `json:"records"`
		Client string `json:"client"`
		Seq    int64  `json:"seq"`
	}
	if err := json.Unmarshal(got[0].data, &change); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(change.Actions, []string{"@matomezu/paper:item-place", "@matomezu/base:mail-send", "@matomezu/base:settings-set"}) ||
		len(change.Pages) != 1 || change.Pages[0].ID != "p1" || !strings.Contains(string(change.Settings), `"@matomezu/base:skin":"@matomezu/base:dark"`) ||
		len(change.Records) != 1 || change.Records[0].Subject != mailKind || change.Client != c.id || change.Seq != 1 {
		t.Fatalf("changed = %s", got[0].data)
	}
}

// バルクの 2 つ目のアクションが断られたら、1 つ目の分も書かず、窓には changed を送らず ack（ok が false）だけ
func TestABulkRefusedAtTheSecondActionChangesNothing(t *testing.T) {
	t.Parallel()
	hub, store, c := bulkHub(t)
	done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/paper:item-place", `{"item":"@matomezu/box:shape-nest-box","at":{"x":1,"y":2}}`, &engine.On{Page: "p1"}, "k1"),
		step("@matomezu/paper:item-update", `{"item":"gone","props":{}}`, &engine.On{Page: "p1"}),
	}, Client: c.id, Seq: 1})
	if err != nil || done.OK {
		t.Fatalf("perform = %+v, %v", done, err)
	}
	if store.applied != 0 || hub.PageVersion("p1") != 1 {
		t.Fatalf("writes = %d, the page's version = %d", store.applied, hub.PageVersion("p1"))
	}
	if got := drained(c); len(got) != 1 || got[0].name != "ack" || !strings.Contains(string(got[0].data), `"ok":false`) {
		t.Fatalf("events = %v", got)
	}
}

// 同じ番号（Key）のバルクは二度行わない: 前の結果を返し、書かず、ack だけを送る
func TestABulkKeyIsPerformedOnce(t *testing.T) {
	t.Parallel()
	hub, store, c := bulkHub(t)
	bulk := Perform{Actions: []engine.BulkAction{
		step("@matomezu/paper:item-place", `{"item":"@matomezu/box:shape-nest-box","at":{"x":1,"y":2}}`, &engine.On{Page: "p1"}, "k1"),
		step("@matomezu/paper:item-place", `{"item":"@matomezu/box:shape-nest-box","at":{"x":100,"y":2}}`, &engine.On{Page: "p1"}, "k2"),
	}, Client: c.id, Seq: 1, Key: "x1"}
	first, err := hub.Perform(bulk)
	if err != nil || !first.OK {
		t.Fatalf("perform = %+v, %v", first, err)
	}
	drained(c)
	again, err := hub.Perform(bulk)
	if err != nil || string(again.Result) != string(first.Result) || store.applied != 1 || hub.PageVersion("p1") != 2 {
		t.Fatalf("again = %+v, %v; writes = %d", again, err, store.applied)
	}
	if got := drained(c); len(got) != 1 || got[0].name != "ack" {
		t.Fatalf("events = %v", got)
	}
}

// 書いたあと答えが届く前に常駐が落ちても、起動し直した常駐は、同じ番号（Key）で送り直されたバルクを二度行わず、前と同じ結果を答える
func TestABulkKeyIsPerformedOnceAcrossARestart(t *testing.T) {
	t.Parallel()
	hub, store, c := bulkHub(t)
	// id を窓で振っていない（先に行わずに送った）ので、もう一度行うと 2 つ目ができる
	bulk := Perform{Actions: []engine.BulkAction{
		step("@matomezu/paper:item-place", `{"item":"@matomezu/box:shape-nest-box","at":{"x":1,"y":2}}`, &engine.On{Page: "p1"}),
	}, Client: c.id, Seq: 1, Key: "x1"}
	first, err := hub.Perform(bulk)
	if err != nil || !first.OK {
		t.Fatalf("perform = %+v, %v", first, err)
	}
	again, err := NewHub(store, testEngine(t))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, again.CloseAll)
	version := again.PageVersion("p1")
	store.applied = 0
	second, err := again.Perform(bulk)
	if err != nil || !second.OK || len(second.Results) != 1 || string(second.Results[0]) != string(first.Results[0]) {
		t.Fatalf("sent again = %+v, %v; first = %+v", second, err, first)
	}
	if store.applied != 0 || again.PageVersion("p1") != version {
		t.Fatalf("writes = %d, the page's version = %d (was %d)", store.applied, again.PageVersion("p1"), version)
	}
}

// 窓が離れるときにまとめて送ったバルクは、並びの順に行う。断られた物があっても続け、行い終えた番号の物は二度行わない。
// 書けなければそこで止め、窓が同じ番号で送り直すと、順のとおりに残る
func TestBulksSentOnLeaveArePerformedInOrder(t *testing.T) {
	t.Parallel()
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	putBook(t, store, drawing)
	r := &refusing{Storage: store}
	s, hub := newServerOn(t, Options{}, r)
	place := func(key string) string {
		x := 200 * int(key[1]-'0')
		return fmt.Sprintf(`{"actions":[{"action":"@matomezu/paper:item-place","args":{"item":"@matomezu/box:shape-nest-box","at":{"x":%d,"y":2}},"on":{"page":"p1"},"lang":"ja","ids":[%q]}],"key":"x-%s"}`, x, key, key)
	}
	gone := `{"actions":[{"action":"@matomezu/paper:item-update","args":{"item":"gone","props":{}},"on":{"page":"p1"},"lang":"ja"}],"key":"x-gone"}`
	leave := func(bulks ...string) int {
		code, _ := send(t, "POST", s.URL+"/api/perform-bulks", `{"bulks":[`+strings.Join(bulks, ",")+`]}`, nil)
		return code
	}
	order := func() string {
		pages, _ := hub.tablesForTest()
		found := []string{}
		for _, p := range pages {
			for _, id := range regexp.MustCompile(`"id":"(k\d)"`).FindAllStringSubmatch(string(p.Body), -1) {
				found = append(found, id[1])
			}
		}
		return strings.Join(found, " ")
	}
	if code := leave(place("k1"), `{"actions":[],"key":"x-empty"}`); code != 400 || order() != "" {
		t.Fatalf("with an empty bulk = %d, %q", code, order())
	}
	if code := leave(); code != 400 {
		t.Fatalf("no bulks = %d", code)
	}
	if code := leave(place("k1"), gone, place("k2")); code != 200 || order() != "k1 k2" {
		t.Fatalf("after a refused bulk = %d, %q", code, order())
	}
	r.failOnce = true // k3 だけ書けない。止まらずに続ければ、k4 が先に残る
	if code := leave(place("k2"), place("k3"), place("k4")); code != 500 || order() != "k1 k2" {
		t.Fatalf("when one cannot be written = %d, %q", code, order())
	}
	if code := leave(place("k3"), place("k4")); code != 200 || order() != "k1 k2 k3 k4" {
		t.Fatalf("sent again = %d, %q", code, order())
	}
}

// 前のアクションが足したページを宛先にしたアクションも通る（置き場所に無いページが宛先なら、エンジンに全部のブックを渡す）
func TestABulkActsOnAPageItAdded(t *testing.T) {
	t.Parallel()
	hub, _, c := bulkHub(t)
	done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/base:page-add", `{"type":"@matomezu/drawing:drawing","title":"追加"}`, &engine.On{Book: "b1"}, "p2"),
		step("@matomezu/paper:item-place", `{"item":"@matomezu/box:shape-nest-box","at":{"x":1,"y":2}}`, &engine.On{Page: "p2"}, "k1"),
	}, Client: c.id, Seq: 1})
	if err != nil || !done.OK {
		t.Fatalf("perform = %+v, %v", done, err)
	}
	pages, _ := hub.tablesForTest()
	added := ""
	for _, p := range pages {
		if p.ID == "p2" {
			added = string(p.Body)
		}
	}
	if !strings.Contains(added, `"id":"k1"`) {
		t.Fatalf("the added page = %s", added)
	}
}

// AI 編集チケットの変え方は、それを返したアクションの対象の種類の中で Key を見分ける: 種類の違う 2 つの変え方が、それぞれの種類の物に当たる
func TestAIEditTicketChangesMatchTheirOwnSubject(t *testing.T) {
	t.Parallel()
	hub, _, _ := bulkHub(t)
	hub.mu.Lock()
	defer hub.mu.Unlock()
	hub.aiEditTickets = []AIEditTicket{{Key: "k", Subject: "ex:a", Book: "b1", At: "t0"}, {Key: "k", Subject: "ex:b", Book: "b1", At: "t0"}}
	plan, err := hub.planWrites(engine.Output{OK: true, AIEditTickets: []engine.AIEditTicketChange{
		{Subject: "ex:b", Book: "b1", Key: "k", Outcome: "failed", Changed: []string{"x"}},
		{Subject: "ex:a", Book: "b1", Key: "k", Outcome: "closed"},
	}}, "window", "", "t1", "")
	if err != nil || plan == nil || plan.tickets == nil {
		t.Fatalf("plan = %+v, %v", plan, err)
	}
	if got := *plan.tickets; len(got) != 1 || got[0].Subject != "ex:b" || !got[0].Failed || !slices.Equal(got[0].Changed, []string{"x"}) {
		t.Fatalf("tickets = %+v", got)
	}
}

// AI の Perform の AI 編集チケットは、フォローステップだけがバックヤードの中で変えた物（FollowOnly）を、見られるのを待たない（窓は、それを見えたと返さない）
func TestAIEditTicketDoesNotWaitForFollowOnlyRows(t *testing.T) {
	t.Parallel()
	hub, _, _ := bulkHub(t)
	hub.mu.Lock()
	defer hub.mu.Unlock()
	pages, _ := hub.tables()
	var row json.RawMessage
	for _, p := range pages {
		if p.ID == "p1" {
			row = p.Body
		}
	}
	unseenOf := func(out engine.Output) []string {
		plan, err := hub.planWrites(out, "ai", "a1", "t1", "w")
		if err != nil || plan == nil {
			t.Fatalf("plan = %+v, %v", plan, err)
		}
		if plan.tickets == nil {
			return nil
		}
		for _, k := range *plan.tickets {
			if k.Act == "a1" {
				return k.Unseen
			}
		}
		return nil
	}
	changed := engine.Output{OK: true, Pages: []engine.RowChange{{ID: "p1", Row: row}}}
	if got := unseenOf(changed); !slices.Equal(got, []string{"p1"}) {
		t.Fatalf("unseen = %v; want [p1]", got)
	}
	changed.FollowOnly = []string{"p1"}
	if got := unseenOf(changed); got != nil {
		t.Fatalf("unseen with followOnly = %v; want none", got)
	}
}

// 置き場所が書けなかった Perform は、エラーを返して何も変えない（メモリも窓への知らせも）。同じ番号（Key）で行い直すと、行われる
func TestPerformChangesNothingWhenTheWriteFails(t *testing.T) {
	t.Parallel()
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	putBook(t, store, drawing)
	eng := testEngine(t)
	r := &refusing{Storage: store, fail: true}
	hub, err := NewHub(r, eng)
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, hub.CloseAll)
	c := hub.Join("")
	defer hub.Leave(c.conn)
	<-c.ch // hello

	do := func() (Performed, error) {
		return hub.Perform(Perform{Actions: []engine.BulkAction{{Action: "@matomezu/base:page-add", Args: json.RawMessage(`{"type":"@matomezu/drawing:drawing","title":"追加"}`), On: &engine.On{Book: "b1"}}}, Client: c.id, Seq: 1, Key: "k1"})
	}
	if _, err := do(); err == nil || !strings.Contains(err.Error(), "refused") {
		t.Fatalf("perform = %v; want the refused error", err)
	}
	entries := func() int {
		got, err := store.Entries()
		if err != nil {
			t.Fatal(err)
		}
		return len(got)
	}
	pages, folders := hub.tablesForTest()
	if len(pages) != 1 || pages[0].Version != 1 || len(folders) != 4 || folders[0].Version != 1 || strings.Contains(string(folders[0].Body), "追加") || entries() != 2 {
		t.Fatalf("the book changed: %+v %+v", pages, folders)
	}
	if book := hub.Book("b1"); book == nil || book.Version != 1 || strings.Contains(string(book.Body), "追加") {
		t.Fatalf("the assembled book changed: %+v", book)
	}
	select {
	case ev := <-c.ch:
		t.Fatalf("a window was told something: %s", ev.name)
	default:
	}
	r.fail = false
	done, err := do()
	if err != nil || !done.OK {
		t.Fatalf("perform again = %+v, %v", done, err)
	}
	// 起動したときに書けなかったシステムフォルダ（ドキュメント）は、書庫を整える次の時（起動し直す・機能台帳が変わる）まで足さない（書庫を整える失敗の warning W033 を持つ）
	pages, folders = hub.tablesForTest()
	b1 := slices.IndexFunc(folders, func(f storage.Folder) bool { return f.ID == "b1" })
	if len(pages) != 2 || len(folders) != 4 || b1 < 0 || folders[b1].Version != 2 || entries() != 3 || len(documentsOf(t, hub)) != 0 || hub.settleWarning == (engine.Warning{}) {
		t.Fatalf("the book did not change: %+v %+v", pages, folders)
	}
	if book := hub.Book("b1"); book == nil || book.Version != 2 || !strings.Contains(string(book.Body), "追加") {
		t.Fatalf("the assembled book did not change: %+v", book)
	}
	if ev := <-c.ch; ev.name != "changed" {
		t.Fatalf("the window was told %s; want changed", ev.name)
	}
}

// 2 冊のブックを置き直す history-revert（画面の戻す・やり直す）は 1 回の書き込み: 片方のブックを認可ステップが止めたら、どちらのブックも変わらない。
// 止められなければ、2 冊とも変わり、窓への知らせは 1 つ
func TestRevertOfTwoBooksIsOneWrite(t *testing.T) {
	t.Parallel()
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	putBook(t, store, drawing)
	putBook(t, store, `{"id":"b2","title":"U","lineup":[{"kind":"page","id":"p2","type":"@matomezu/drawing:drawing","title":"Q","paper":"@matomezu/base:a4","orientation":"landscape"}]}`)
	eng := testEngine(t)
	hub, err := NewHub(store, eng)
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, hub.CloseAll)
	c := hub.Join("")
	defer hub.Leave(c.conn)
	<-c.ch // hello

	seq := int64(0)
	do := func(action, args string, on *engine.On) Performed {
		t.Helper()
		seq++
		done, err := hub.Perform(Perform{Actions: []engine.BulkAction{{Action: action, Args: json.RawMessage(args), On: on}}, Client: c.id, Seq: seq})
		if err != nil {
			t.Fatal(err)
		}
		return done
	}
	titles := func() string {
		return titleOf(t, hub, "b1") + " " + titleOf(t, hub, "b2")
	}
	drain := func() []string {
		names := []string{}
		for {
			select {
			case ev := <-c.ch:
				names = append(names, ev.name)
			default:
				return names
			}
		}
	}
	revert := `{"outermosts":[{"kind":"book","id":"b1"},{"kind":"book","id":"b2"}],"pages":{},"folders":{"b1":{"fields":{"title":{"set":"T2","was":"T"}}},"b2":{"fields":{"title":{"set":"U2","was":"U"}}}}}`
	if done := do("@matomezu/base:book-lock", `{}`, &engine.On{Book: "b2"}); !done.OK {
		t.Fatalf("lock = %+v", done)
	}
	drain()
	if done := do("@matomezu/base:history-revert", revert, nil); done.OK || done.Reason != "denied" {
		t.Fatalf("revert of a locked book = %+v; want denied", done)
	}
	if got := titles(); got != "T U" {
		t.Fatalf("titles = %q; want nothing changed", got)
	}
	if names := drain(); slices.Contains(names, "changed") {
		t.Fatalf("a window was told %v", names)
	}
	if done := do("@matomezu/base:book-unlock", `{}`, &engine.On{Book: "b2"}); !done.OK {
		t.Fatalf("unlock = %+v", done)
	}
	drain()
	if done := do("@matomezu/base:history-revert", revert, nil); !done.OK {
		t.Fatalf("revert = %+v", done)
	}
	if got := titles(); got != "T2 U2" {
		t.Fatalf("titles = %q; want both changed", got)
	}
	changed := 0
	for _, name := range drain() {
		if name == "changed" {
			changed++
		}
	}
	if changed != 1 {
		t.Fatalf("changed notices = %d; want 1", changed)
	}
}

// titleOf は、ブック id の名前
func titleOf(t *testing.T, hub *Hub, id string) string {
	t.Helper()
	book := hub.Book(id)
	if book == nil {
		t.Fatalf("no book %s", id)
	}
	var head struct {
		Title string `json:"title"`
	}
	if err := json.Unmarshal(book.Body, &head); err != nil {
		t.Fatal(err)
	}
	return head.Title
}

// 前のアクションが作ったレコードを宛先にしたアクションも通り、同じレコードの変更は 1 つにまとまって 1 回で書かれる
func TestABulkActsOnARecordItAdded(t *testing.T) {
	t.Parallel()
	hub, store, c := bulkHub(t)
	project := bulkProject(t, hub, store, c)
	done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/taskboard:ticket-add", `{"project":"`+project+`","name":"widget","lane":"unsorted"}`, nil, "t1"),
		step("@matomezu/taskboard:ticket-complete", `{}`, &engine.On{Record: "t1"}, "h1"),
	}, Client: c.id, Seq: 1})
	if err != nil || !done.OK || store.applied != 1 {
		t.Fatalf("perform = %+v, %v; writes = %d", done, err, store.applied)
	}
	got := drained(c)
	if len(got) != 2 || got[0].name != "changed" || strings.Count(string(got[0].data), `"id":"t1","record"`) != 1 {
		t.Fatalf("events = %v", got)
	}
}

// エンジンへ渡すブックは、アクションごとの宛先のブックの和（その後ろに、ブックから書庫ホームまでのフォルダ）。置き場所に無いページが宛先なら全部のブックと、書庫ホーム・ゴミ箱・フォルダの全部。宛先のレコードも和
func TestBulkInputsAreTheUnionOfTheActions(t *testing.T) {
	t.Parallel()
	const other = `{"id":"b2","title":"U","lineup":[{"kind":"page","id":"p2","type":"@matomezu/drawing:drawing","title":"Q","paper":"@matomezu/base:a4","orientation":"landscape"}]}`
	hub, _, _ := bulkHub(t, other)
	hub.mu.Lock()
	defer hub.mu.Unlock()
	update := func(page string) engine.BulkAction {
		return step("@matomezu/base:page-update", `{"title":"x"}`, &engine.On{Page: page})
	}
	folders := func(steps ...engine.BulkAction) []string {
		t.Helper()
		in := engine.Input{Actions: steps}
		if err := hub.performInputs(&in); err != nil {
			t.Fatal(err)
		}
		ids := []string{}
		for _, f := range in.Folders {
			var head struct{ ID string }
			_ = json.Unmarshal(f, &head)
			ids = append(ids, head.ID)
		}
		return ids
	}
	if got := folders(update("p1")); !slices.Equal(got, []string{"b1", storage.HomeID}) {
		t.Fatalf("one page = %v", got)
	}
	if got := folders(update("p2"), update("p1")); !slices.Equal(got, []string{"b2", "b1", storage.HomeID}) {
		t.Fatalf("two pages = %v", got)
	}
	added := step("@matomezu/base:page-add", `{"type":"@matomezu/drawing:drawing","title":"追加"}`, &engine.On{Book: "b1"}, "p3")
	// システムフォルダの行は、並びの順を問わない。バックヤードは最後
	if got := withoutYardBooks(yardEntriesHeld(hub), folders(added, update("p3"))); len(got) < 4+len(builtinYards) || !slices.Equal(got[:4], []string{"b1", "b2", storage.HomeID, storage.TrashID}) ||
		!slices.Equal(slices.Sorted(slices.Values(got[4:len(got)-len(builtinYards)])), slices.Sorted(slices.Values(documentsOf(t, hub)))) ||
		!endsWithYards(got) {
		t.Fatalf("a page the bulk adds = %v", got)
	}
	if got := folders(update("p9"), update("p1")); !slices.Equal(got, []string{"b1", storage.HomeID}) {
		t.Fatalf("a page that is nowhere, at the first action = %v", got)
	}
	hub.recordTables[mailKind] = map[string]recordEntry{"m1": {body: json.RawMessage(`{"id":"m1"}`), version: 1}, "m2": {body: json.RawMessage(`{"id":"m2"}`), version: 1}}
	in := engine.Input{Actions: []engine.BulkAction{
		step("@matomezu/base:mail-seen", `{}`, &engine.On{Record: "m1"}),
		step("@matomezu/base:mail-seen", `{}`, &engine.On{Record: "m2"}),
	}}
	if err := hub.performInputs(&in); err != nil {
		t.Fatal(err)
	}
	if len(in.Records[mailKind]) != 2 || in.Records[mailKind]["m1"] == nil || in.Records[mailKind]["m2"] == nil {
		t.Fatalf("records = %v", in.Records)
	}
}

// ゴミ箱のブックのページを宛先にしたアクションは、それだけのバルクでも、宛先の無いアクションと混ぜたバルクでも、同じ no-page で断られ、何も書かれない
func TestABulkOnATrashedPageIsRefusedAlike(t *testing.T) {
	t.Parallel()
	hub, store, c := bulkHub(t)
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{step("@matomezu/base:entry-trash", `{"entry":"b1"}`, nil)}}); err != nil || !done.OK {
		t.Fatalf("entry-trash = %+v, %v", done, err)
	}
	drained(c)
	store.applied = 0
	update := step("@matomezu/base:page-update", `{"title":"x"}`, &engine.On{Page: "p1"})
	settings := step("@matomezu/base:settings-set", `{"values":{"@matomezu/base:skin":"@matomezu/base:dark"}}`, nil)
	for name, actions := range map[string][]engine.BulkAction{"alone": {update}, "after settings-set": {settings, update}} {
		done, err := hub.Perform(Perform{Actions: actions, Client: c.id, Seq: 1})
		if err != nil || done.OK || done.Reason != "no-page" {
			t.Errorf("%s = %+v, %v; want no-page", name, done, err)
		}
		if got := drained(c); len(got) != 1 || got[0].name != "ack" {
			t.Errorf("%s: events = %v", name, got)
		}
	}
	if store.applied != 0 {
		t.Fatalf("writes = %d; want 0", store.applied)
	}
}

// エンジンの返した物に、同じページ・フォルダ・レコードが 2 つあれば、書く前に、それを名指す error で止める
func TestPlanWritesStopsOnARepeatedChange(t *testing.T) {
	t.Parallel()
	hub, _, _ := bulkHub(t)
	hub.mu.Lock()
	defer hub.mu.Unlock()
	row := json.RawMessage(`{}`)
	cases := map[string]engine.Output{
		"pages p1":       {OK: true, Pages: []engine.RowChange{{ID: "p1", Row: row}, {ID: "p1", Row: row}}},
		"folders b1":     {OK: true, Folders: []engine.RowChange{{ID: "b1", Row: row}, {ID: "b1", Removed: true}}},
		"record ex:a r1": {OK: true, Records: []engine.RecordChange{{Subject: "ex:a", ID: "r1", Record: row}, {Subject: "ex:a", ID: "r1", Record: row}}},
	}
	for want, out := range cases {
		if plan, err := hub.planWrites(out, "window", "", "t", ""); err == nil || plan != nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: plan = %v, %v", want, plan, err)
		}
	}
	// 種類の違う同じ id は別のレコード
	other := engine.Output{OK: true, Records: []engine.RecordChange{{Subject: "ex:a", ID: "r1", Record: row}, {Subject: "ex:b", ID: "r1", Record: row}}}
	if _, err := hub.planWrites(other, "window", "", "t", ""); err != nil {
		t.Fatalf("two subjects = %v", err)
	}
}

// filling は、手順 a に fill の fills を足した物
func filling(a engine.BulkAction, fills ...engine.Fill) engine.BulkAction {
	a.Fill = fills
	return a
}

// 常駐の道でも、バルクの中の前のアクションが作ったページの id を、fill で、あとのアクションの宛先と引数に入れられる
func TestABulkFillsFromAnEarlierResult(t *testing.T) {
	t.Parallel()
	hub, _, c := bulkHub(t)
	done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/base:page-add", `{"type":"@matomezu/drawing:drawing"}`, &engine.On{Book: "b1"}, "np"),
		filling(step("@matomezu/base:page-update", `{"title":"足した"}`, nil), engine.Fill{Into: "on.page", Result: 0, Path: "page"}),
		filling(step("@matomezu/base:page-remove", `{}`, &engine.On{Book: "b1"}), engine.Fill{Into: "args.page", Result: 0, Path: "page"}),
	}, Client: c.id, Seq: 1})
	if err != nil || !done.OK {
		t.Fatalf("bulk = %+v, %v", done, err)
	}
	if strings.Contains(string(hub.Book("b1").Body), `"np"`) {
		t.Fatalf("b1 = %s; want the page made and removed in the bulk gone", hub.Book("b1").Body)
	}
}

// fill のあるアクションには、入れる id が行うまで分からないので、全部のブックを渡す（レコードが対象で、読むブックを引数から答えるアクションも）
func TestAStepWithFillGetsAllBooks(t *testing.T) {
	t.Parallel()
	other := `{"id":"b2","title":"U","lineup":[{"kind":"page","id":"q1","type":"@matomezu/drawing:drawing","title":"Q","paper":"@matomezu/base:a4","orientation":"landscape"}]}`
	hub, _, _ := bulkHub(t, other)
	in := engine.Input{Actions: []engine.BulkAction{
		step("@matomezu/base:mail-send", `{"from":"x","title":"t"}`, nil),
		filling(step("@matomezu/base:proposal-send", `{"from":"x","title":"t","changes":[]}`, nil), engine.Fill{Into: "args.book", Result: 0, Path: "mail"}),
	}}
	hub.mu.Lock()
	err := hub.performInputs(&in)
	hub.mu.Unlock()
	if err != nil {
		t.Fatal(err)
	}
	if ids := idsOf(in.Pages); !slices.Contains(ids, "p1") || !slices.Contains(ids, "q1") {
		t.Fatalf("pages to the engine = %v; want those of every book", ids)
	}
}

// AI が並べたアクションの fill は、AI の道（/api/ai/perform）でも落ちずに行う前に当たる
func TestAIBulkKeepsItsFill(t *testing.T) {
	t.Parallel()
	hub, s := hubAt(t, filepath.Join(t.TempDir(), "data.db"))
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+boxed+`,"base":0}`, nil)
	body := `{"actions":[` +
		`{"action":"@matomezu/base:page-add","args":{"type":"@matomezu/drawing:drawing"},"on":{"book":"b1"}},` +
		`{"action":"@matomezu/base:page-update","args":{"title":"足した"},"fill":[{"into":"on.page","result":0,"path":"page"}]}]}`
	_, got := send(t, "POST", s.URL+"/api/ai/perform", body, writerAI(t, s.URL))
	got = fullIDs(hub, got)
	var done struct {
		OK      bool
		Results []struct{ Page string }
	}
	if json.Unmarshal([]byte(got), &done) != nil || !done.OK || len(done.Results) != 2 {
		t.Fatalf("bulk = %s", got)
	}
	book := string(hub.Book("b1").Body)
	if !strings.Contains(book, `"id":"`+done.Results[0].Page+`"`) || !strings.Contains(book, `"title":"足した"`) {
		t.Fatalf("b1 = %s; want the page made, with its title", book)
	}
}

// tablesForTest は、全部のページとフォルダ（版つき。ゴミ箱の中の分も。id の順）
func (h *Hub) tablesForTest() ([]storage.Page, []storage.Folder) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.tables()
}

// レコードを消すと、そのレコードのアノテーションも同じ書き込みで消える（置き場所からもハブからも）
func TestRemovingARecordDropsItsAnnotations(t *testing.T) {
	t.Parallel()
	hub, store, c := bulkHub(t)
	project := bulkProject(t, hub, store, c)
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/taskboard:ticket-add", `{"project":"`+project+`","name":"widget","lane":"unsorted"}`, nil, "t1"),
	}, Client: c.id, Seq: 1}); err != nil || !done.OK {
		t.Fatalf("add = %+v, %v", done, err)
	}
	note := json.RawMessage(`[{"id":"n1","annotation":"@matomezu/base:note","anchors":["t1"],"props":{"text":"hi"}}]`)
	key := storage.RecordKey{Subject: "@matomezu/taskboard:ticket", Record: "t1"}
	if err := store.Apply(storage.Batch{RecordAnnotations: []storage.RecordBody{{Subject: key.Subject, Record: key.Record, Body: note}}}); err != nil {
		t.Fatal(err)
	}
	hub.recordAnnotations[key] = note
	// 消せるのは完了の物だけ
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/taskboard:ticket-complete", `{}`, &engine.On{Record: "t1"}),
		step("@matomezu/taskboard:ticket-remove", `{}`, &engine.On{Record: "t1"}),
	}, Client: c.id, Seq: 2}); err != nil || !done.OK {
		t.Fatalf("remove = %+v, %v", done, err)
	}
	if all, _ := store.RecordAnnotations(); len(all) != 0 {
		t.Fatalf("stored = %v", all)
	}
	if _, ok := hub.recordAnnotations[key]; ok {
		t.Fatal("the hub still holds the annotations of the removed ticket")
	}
}

func TestReadRecordsShowsTheAnnotationsOfARecord(t *testing.T) {
	t.Parallel()
	hub, store, c := bulkHub(t)
	project := bulkProject(t, hub, store, c)
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/taskboard:ticket-add", `{"project":"`+project+`","name":"widget","lane":"unsorted"}`, nil, "t1"),
	}, Client: c.id, Seq: 1}); err != nil || !done.OK {
		t.Fatalf("add = %+v, %v", done, err)
	}
	note := json.RawMessage(`[{"id":"n1","annotation":"@matomezu/base:note","anchors":["t1"],"props":{"text":"hi"}}]`)
	key := storage.RecordKey{Subject: "@matomezu/taskboard:ticket", Record: "t1"}
	if err := store.Apply(storage.Batch{RecordAnnotations: []storage.RecordBody{{Subject: key.Subject, Record: key.Record, Body: note}}}); err != nil {
		t.Fatal(err)
	}
	hub.recordAnnotations[key] = note
	out, refusal, ok, err := hub.AIRecords(RecordsQuery{Kind: key.Subject, ID: "t1"})
	if err != nil || !ok || refusal != "" {
		t.Fatalf("read = %s, %q, %v, %v", out, refusal, ok, err)
	}
	var answer struct {
		Annotations []struct {
			ID     string `json:"id"`
			Record struct {
				Subject string `json:"subject"`
				ID      string `json:"id"`
			} `json:"record"`
		} `json:"annotations"`
	}
	if err := json.Unmarshal(out, &answer); err != nil {
		t.Fatal(err)
	}
	if len(answer.Annotations) != 1 || answer.Annotations[0].ID != "n1" || answer.Annotations[0].Record.Subject != key.Subject || answer.Annotations[0].Record.ID != "t1" {
		t.Fatalf("annotations = %s", out)
	}
}

func TestTalkAndExpiryReachTheNotesOfARecord(t *testing.T) {
	t.Parallel()
	hub, store, c := bulkHub(t)
	project := bulkProject(t, hub, store, c)
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/taskboard:ticket-add", `{"project":"`+project+`","name":"widget","lane":"unsorted"}`, nil, "t1"),
	}, Client: c.id, Seq: 1}); err != nil || !done.OK {
		t.Fatalf("add = %+v, %v", done, err)
	}
	note := json.RawMessage(`[{"id":"n1","annotation":"@matomezu/base:note","anchors":["t1"],"props":{"workroom":"r1","text":"x","bubble":true,"addedAt":"2026-11-05T00:00:00.000Z","removeOnRead":false,"readAt":"2026-11-05T00:01:00.000Z"}}]`)
	key := storage.RecordKey{Subject: "@matomezu/taskboard:ticket", Record: "t1"}
	if err := store.Apply(storage.Batch{RecordAnnotations: []storage.RecordBody{{Subject: key.Subject, Record: key.Record, Body: note}}}); err != nil {
		t.Fatal(err)
	}
	hub.recordAnnotations[key] = note
	talked := time.Date(2026, 11, 5, 1, 0, 0, 0, time.UTC)
	if err := hub.Talked(talked, "r1"); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(hub.recordAnnotations[key]), `"talkedAt":"2026-11-05T01:00:00.000Z"`) {
		t.Fatalf("after talking = %s", hub.recordAnnotations[key])
	}
	if err := hub.Expire(talked.Add(30 * 24 * time.Hour)); err != nil {
		t.Fatal(err)
	}
	if _, ok := hub.recordAnnotations[key]; ok {
		t.Fatalf("after expiry = %s", hub.recordAnnotations[key])
	}
	if all, _ := store.RecordAnnotations(); len(all) != 0 {
		t.Fatalf("stored = %v", all)
	}
}
