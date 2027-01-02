package server

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// documentsOf は、書庫ホームの直下のシステムフォルダ（起動したときに足す base のドキュメントとワークルーム）の行の id（並びの順）
// workerBooksYard は、base の worker-books のバックヤードの行の id（起動したときに足す。一覧のアクションには、フォルダの全部の後ろに渡す）
const workerBooksYard = "library-backyard-@matomezu/base:worker-books"

// adminBookYard と projectInfoYard は、管理者のブック・マニュアル・プロジェクト情報のバックヤードの行の id
const (
	adminBookYard   = "library-backyard-@matomezu/base:admin-book"
	projectInfoYard = "library-backyard-@matomezu/taskboard:project-info"
)

// builtinYards は、ビルトインが定義するバックヤードの行の id（base の admin-book と tour-book と worker-books、マニュアル、タスクボードの project-info。一覧のアクションには、この順でフォルダの全部の後ろに渡す）
var builtinYards = []string{adminBookYard, "library-backyard-@matomezu/base:tour-book", workerBooksYard, manualYard, projectInfoYard}

// yardBooksOf は、管理者のブックとプロジェクト情報のバックヤードに直に在るブックの id（プロジェクト情報のブックなど。
// ワークルーム自身のブックの在る worker-books は見ない。h.mu を持たずに呼ぶ）
func yardBooksOf(t *testing.T, h *Hub) map[string]bool {
	t.Helper()
	h.mu.Lock()
	defer h.mu.Unlock()
	return yardBooksHeld(h)
}

// yardBooksHeld は、yardBooksOf を h.mu を持って呼ぶ物
func yardBooksHeld(h *Hub) map[string]bool {
	out := map[string]bool{}
	for _, y := range []string{adminBookYard, projectInfoYard, manualYard} {
		if f, ok := h.folders[y]; ok {
			for _, e := range f.entries {
				out[e] = true
			}
		}
	}
	return out
}

// yardEntriesHeld は、yardBooksHeld のブックと、その中のバインダ・ページ・バインダ背景の id（h.mu を持って呼ぶ）
func yardEntriesHeld(h *Hub) map[string]bool {
	out := map[string]bool{}
	var add func(id string)
	add = func(id string) {
		out[id] = true
		f, ok := h.folders[id]
		if !ok {
			return
		}
		if f.background != "" {
			out[f.background] = true
		}
		for _, e := range f.entries {
			add(e)
		}
	}
	for b := range yardBooksHeld(h) {
		add(b)
	}
	return out
}

// withoutYardBooks は、並び got から、バックヤードの物 yard を除いた物
func withoutYardBooks(yard map[string]bool, got []string) []string {
	return slices.DeleteFunc(slices.Clone(got), func(id string) bool { return yard[id] })
}

// endsWithYards は、フォルダの並び got が、ビルトインのバックヤードで終わるか
func endsWithYards(got []string) bool {
	return len(got) >= len(builtinYards) && slices.Equal(got[len(got)-len(builtinYards):], builtinYards)
}

func documentsOf(t *testing.T, h *Hub) []string {
	t.Helper()
	ids := []string{}
	for _, e := range h.folders[storage.HomeID].entries {
		var row struct {
			SystemFolder string `json:"systemFolder"`
		}
		if f, ok := h.folders[e]; ok && json.Unmarshal(f.body, &row) == nil && row.SystemFolder != "" {
			ids = append(ids, e)
		}
	}
	return ids
}

// documentsRef は、書庫ホームの並びの先頭に書く、システムフォルダのエントリ（JSON の並びの要素と、後ろの ,）
func documentsRef(t *testing.T, h *Hub) string {
	t.Helper()
	refs := ""
	for _, id := range documentsOf(t, h) {
		refs += `{"kind":"folder","id":"` + id + `"},`
	}
	return refs
}

// baseSystemFolders は、ビルトインが定義するシステムフォルダの数（base のドキュメント・サンプル・スクラップトレイ・ワークルーム、データのプラグインのデータセット、お気に入りのプラグインのお気に入り、画像のプラグインの画像、マニュアル、タスクボードのプロジェクト情報）
const baseSystemFolders = 9

// systemFolderRow は、/api/data の folders の、システムフォルダの行 1 つ（中身の無い物）
var systemFolderRow = regexp.MustCompile(`\{"id":"([^"]+)","folder":\{"folderRole":"folder","id":"[^"]+","systemFolder":"[^"]+","lineup":\[\]\},"version":\d+\},?`)

// backyardRow は、/api/data の folders の、バックヤードの行 1 つ（中身の無い物）
var backyardRow = regexp.MustCompile(`\{"id":"[^"]+","folder":\{"folderRole":"backyard","id":"[^"]+","backyard":"[^"]+","lineup":\[\]\},"version":\d+\},?`)

// yardBookRef は、/api/data の folders の、バックヤードの並びのブックのエントリ 1 つ（id を取る）
var yardBookRef = regexp.MustCompile(`\{"kind":"book","id":"([^"]+)","workKey":\{[^{}]*\}\},?`)

// withoutYardBooksJSON は、/api/data の答え body から、バックヤードに直に在るブック（プロジェクト情報のブックなど）の行と、
// その中のバインダ・ページ・バインダ背景の行と、バックヤードの並びのエントリを除いた物
func withoutYardBooksJSON(body string) string {
	type row struct {
		ID     string
		Folder struct {
			Lineup     []struct{ ID string }
			Background struct{ ID string }
		}
	}
	var data struct {
		Records        map[string]json.RawMessage
		Folders, Pages []json.RawMessage
	}
	texts, rows := map[string]string{}, map[string]row{}
	if json.Unmarshal([]byte(body), &data) == nil {
		// 配布済みの原本に結び付いたページ id の対応表も除く。
		const subject = "@matomezu/manual:manual-entries"
		if raw, ok := data.Records[subject]; ok {
			body = strings.Replace(body, `"`+subject+`":`+string(raw), "", 1)
		}
		for _, raw := range slices.Concat(data.Folders, data.Pages) {
			var r row
			if json.Unmarshal(raw, &r) == nil {
				texts[r.ID], rows[r.ID] = string(raw), r
			}
		}
	}
	var drop func(id string)
	drop = func(id string) {
		if text, ok := texts[id]; ok {
			body = strings.Replace(strings.Replace(body, text+",", "", 1), text, "", 1)
		}
		for _, e := range rows[id].Folder.Lineup {
			drop(e.ID)
		}
		if b := rows[id].Folder.Background.ID; b != "" {
			drop(b)
		}
	}
	for _, m := range yardBookRef.FindAllStringSubmatch(body, -1) {
		drop(m[1])
		body = strings.Replace(body, m[0], "", 1)
	}
	return strings.NewReplacer(",]", "]", ",}", "}").Replace(body)
}

// withoutDocuments は、/api/data の答え body から、起動したときに足す行（システムフォルダのドキュメントと、空のバックヤードと、バックヤードのブック）と、書庫ホームの並びのドキュメントのエントリを除いた物
func withoutDocuments(body string) string {
	body = withoutYardBooksJSON(body)
	body = backyardRow.ReplaceAllString(body, "")
	for _, m := range systemFolderRow.FindAllStringSubmatch(body, -1) {
		body = strings.Replace(body, m[0], "", 1)
		ref := `{"kind":"folder","id":"` + m[1] + `"}`
		body = strings.Replace(strings.Replace(body, ref+",", "", 1), ref, "", 1)
	}
	return body
}

// 常駐は起動したとき、書庫を整えて（settleLibrary）書庫ホームの先頭にドキュメントの行を足し（もう在れば足さない）、AI の read_folder には英語の名前と印で見せる。
// 名前の当たる書庫ホームの直下の物には番号を付け、足した物と番号を付けた物をログに書く。プラグインが変わったときも足りなければ足す
func TestSystemFoldersAreAddedAtStartAndWhenPluginsChange(t *testing.T) {
	serial(t, "os.Stderr を差し替えて常駐の書いた物を読む")
	store := libraryStore(t, false)
	putBook(t, store, `{"id":"b9","title":"Documents","lineup":[]}`)
	var hub *Hub
	logged := stderrDuring(t, func() { _, hub = newServerOn(t, Options{}, store) })
	if !strings.Contains(logged, "added the system folder: @matomezu/base:documents") || !strings.Contains(logged, `the title of b9 was taken in its folder; it is now "Documents 2"`) {
		t.Fatalf("the log at start:\n%s", logged)
	}
	docs := documentsOf(t, hub)
	if len(docs) != baseSystemFolders || !slices.Equal(hub.folders[storage.HomeID].entries[:baseSystemFolders], docs) {
		t.Fatalf("system folders %v in home %v", docs, hub.folders[storage.HomeID].entries)
	}
	if b := hub.Book("b9"); b == nil || !strings.Contains(string(b.Body), `"title":"Documents 2"`) {
		t.Fatalf("the book with the same title = %+v", b)
	}
	got := hub.AIFolder("", "")
	if got == nil {
		t.Fatal("read_folder answered nothing")
	}
	order := []string{}
	for _, e := range got.Lineup[:baseSystemFolders] {
		order = append(order, e.Title)
	}
	if want := []string{"Workrooms", "Project info", "Favorites", "Documents", "Images", "Datasets", "Scrap tray", "Manuals", "Samples"}; !slices.Equal(order, want) {
		t.Fatalf("read_folder = %v; want %v", order, want)
	}
	if inner := hub.AIFolder(docs[3], ""); inner == nil || inner.Title != "Documents" || inner.SystemFolder != "@matomezu/base:documents" {
		t.Fatalf("read_folder of the documents = %+v", inner)
	}
	// 起動し直しても足さない
	_, again := newServerOn(t, Options{}, store)
	if now := documentsOf(t, again); !slices.Equal(now, docs) {
		t.Fatalf("after a restart = %v; want %v", now, docs)
	}
	// システムフォルダを足す追加プラグインを入れると、その行をビルトインの物の後（order を書いていないため）に足す。アンインストールしても行は残り、名前は空になる
	dir := pluginDir(t, "a", map[string]string{
		"index.ts": `export default { id: "a", messages: { id: "a:messages", messages: { "a:Extra": { en: "Extra" } } }, ` +
			`systemFolders: [{ id: "a:extra", title: "a:Extra", aiDescription: "x" }] }`,
		"ui.tsx": "export default 1",
	})
	again.SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
	if _, err := again.InstallPlugin(pathSource(dir), false); err != nil {
		t.Fatal(err)
	}
	turnOn(t, again, "a")
	now := documentsOf(t, again)
	if len(now) != baseSystemFolders+1 || !slices.Equal(now[:baseSystemFolders], docs) || again.AIFolder("", "").Lineup[baseSystemFolders].Title != "Extra" {
		t.Fatalf("after installing a plugin = %v %+v", now, again.AIFolder("", "").Lineup)
	}
	// 利用者の設定で無効にした間は、その行をゴミ箱に入れられる。有効に戻すと、ゴミ箱の外に無いので新しい行を足す（設定のアクションのあと、h.mu を放してから行う）
	set := func(enabled string) {
		t.Helper()
		out, err := again.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"`+enabledPluginsSetting+`":`+enabled+`}}`), nil))
		if err != nil || !out.OK {
			t.Fatalf("settings-set %s = %+v, %v", enabled, out, err)
		}
	}
	set(`[]`)
	if out, err := again.Perform(performOne("@matomezu/base:entry-trash", json.RawMessage(`{"entry":"`+now[baseSystemFolders]+`"}`), nil)); err != nil || !out.OK {
		t.Fatalf("trash the extra folder while its plugin is off = %+v, %v", out, err)
	}
	trashed := now[baseSystemFolders]
	set(`["a"]`)
	now = documentsOf(t, again)
	if len(now) != baseSystemFolders+1 || !slices.Equal(now[:baseSystemFolders], docs) || now[baseSystemFolders] == trashed || !again.inTrash(trashed) {
		t.Fatalf("after turning the plugin on again = %v (trashed %s)", now, trashed)
	}
	if err := again.UninstallPlugin("a"); err != nil {
		t.Fatal(err)
	}
	if left := documentsOf(t, again); !slices.Equal(left, now) || again.AIFolder("", "").Lineup[baseSystemFolders].Title != "" {
		t.Fatalf("after uninstalling = %v %+v", left, again.AIFolder("", "").Lineup)
	}
}

// stderrDuring は、do の間に常駐が標準エラーに書いた物
func stderrDuring(t *testing.T, do func()) string {
	t.Helper()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	was := os.Stderr
	os.Stderr = w
	got := make(chan string)
	go func() {
		b, _ := io.ReadAll(r)
		got <- string(b)
	}()
	defer func() { os.Stderr = was }()
	do()
	w.Close()
	os.Stderr = was
	return <-got
}

// AI が言語を初めて日本語に選ぶと、同じバルクで、利用者の「ドキュメント」に番号が付く（ロックの掛かったブックにも。そのあとに別のバルクは行わない）
func TestChoosingTheLanguageFirstNumbersTheTitlesInTheSameBulk(t *testing.T) {
	t.Parallel()
	store := libraryStore(t, false)
	// ページのあるブック（常駐は、このバルクにページをページメタだけの行で渡すので、ページの中身が無くてもブックは書庫に入り、番号が付く）
	putBook(t, store, `{"id":"b9","title":"ドキュメント","lineup":[{"kind":"page","id":"p9","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","items":[{"id":"a","item":"@matomezu/box:shape-nest-box","x":10,"y":10,"props":{},"blocks":[{"id":"a-b0","text":"中身"}]}]}]}`)
	s, hub := newServerOn(t, Options{}, store)
	ai := joinedAI(t, s)
	if out, err := hub.Perform(performOne("@matomezu/base:book-lock", json.RawMessage(`{}`), &engine.On{Book: "b9"})); err != nil || !out.OK {
		t.Fatalf("book-lock = %+v, %v", out, err)
	}
	acts := hub.acts
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:settings-set","args":{"values":{"@matomezu/base:lang":"matomezu:ja"}}}`, ai); got != `{"ok":true,"result":{}}` {
		t.Fatalf("the AI chooses Japanese = %s", got)
	}
	// ページの中身はそのまま（ページメタだけの行で書き戻さない）
	if b := hub.Book("b9"); b == nil || !strings.Contains(string(b.Body), `"title":"ドキュメント 2"`) || !strings.Contains(string(b.Body), `"text":"中身"`) {
		t.Fatalf("the book with the same title after choosing Japanese = %+v", b)
	}
	// 設定と重なった名前の変更が 1 回、その後にマニュアルの訳の更新が 1 冊につき 1 回。
	if want := acts + 1 + int64(len(hub.folders[manualYard].entries)); hub.acts != want {
		t.Fatalf("acts after choosing the language = %d; want %d", hub.acts, want)
	}
}

// 読めないブックの名前が、システムフォルダの名前と同じでも、読めない物のフォルダへ移り、番号は付かない（読めない物のフォルダの中は名前が重なってよい）
func TestAnUnreadableBookWithTheSystemFolderTitleMovesWithoutANumber(t *testing.T) {
	t.Parallel()
	store := libraryStore(t, false)
	folders, err := store.Folders()
	if err != nil {
		t.Fatal(err)
	}
	var home struct {
		Lineup []json.RawMessage `json:"lineup"`
	}
	for _, f := range folders {
		if f.ID == storage.HomeID {
			if err := json.Unmarshal(f.Body, &home); err != nil {
				t.Fatal(err)
			}
		}
	}
	v := versionsOf(t, store)
	if err := store.Apply(storage.Batch{
		Folders: []storage.RowWrite{
			{ID: "bx", Body: json.RawMessage(`{"folderRole":"book","id":"bx","title":"Documents","lineup":[],"locked":"no"}`)},
			{ID: storage.HomeID, Base: v[storage.HomeID], Body: storage.HomeBody(append(home.Lineup, storage.RefOf("book", "bx")))},
		},
		Entries: []storage.EntryPut{{ID: "bx", Folder: storage.HomeID}},
	}); err != nil {
		t.Fatal(err)
	}
	_, hub := newServerOn(t, Options{}, store)
	hub.mu.Lock()
	moved := hub.inUnreadable("bx")
	hub.mu.Unlock()
	if !moved || len(documentsOf(t, hub)) != baseSystemFolders {
		t.Fatalf("the unreadable book is in the unreadable folder %v, the documents %v", moved, documentsOf(t, hub))
	}
	hub.mu.Lock()
	body := string(hub.folders["bx"].body)
	hub.mu.Unlock()
	if !strings.Contains(body, `"title":"Documents"`) {
		t.Fatalf("the unreadable book = %s", body)
	}
}

// バックヤードの持ち主が中のブックを映すと名乗ったシステムフォルダ（taskboard のプロジェクト情報）を read_folder で読むと、そのバックヤードの並びのブックが出る。
// list_books には出ない
func TestReadFolderShowsTheBooksOfTheBackyardShownUnderTheSystemFolder(t *testing.T) {
	t.Parallel()
	store := libraryStore(t, false)
	yard := "library-backyard-@matomezu/taskboard:project-info"
	split, ok := storage.SplitBook(json.RawMessage(`{"id":"p1","title":"Alpha","lineup":[]}`), map[string]bool{})
	if !ok {
		t.Fatal("the book cannot be split")
	}
	b := storage.Batch{
		Folders: []storage.RowWrite{{ID: yard, Body: json.RawMessage(`{"folderRole":"backyard","id":"` + yard + `","backyard":"@matomezu/taskboard:project-info","lineup":[{"kind":"book","id":"p1","workKey":{"subject":"@matomezu/taskboard:project","id":"k"}}]}`)}},
		Entries: []storage.EntryPut{{ID: "p1", Folder: yard}},
	}
	for _, f := range split.Folders {
		b.Folders = append(b.Folders, storage.RowWrite{ID: f.ID, Body: f.Body})
	}
	if err := store.Apply(b); err != nil {
		t.Fatal(err)
	}
	_, hub := newServerOn(t, Options{}, store)
	var info string
	for _, e := range hub.AIFolder("", "").Lineup {
		if e.SystemFolder == "@matomezu/taskboard:project-info" {
			info = e.ID
		}
	}
	got := hub.AIFolder(info, "")
	if info == "" || got == nil || len(got.Lineup) != 1 || got.Lineup[0].ID != "p1" || got.Lineup[0].Kind != storage.KindBook || got.Lineup[0].Title != "Alpha" {
		t.Fatalf("read_folder of the project info = %+v", got)
	}
	for _, b := range hub.AIBooks() {
		if b.ID == "p1" {
			t.Fatalf("list_books has the project's book: %+v", hub.AIBooks())
		}
	}
}

// 映したブックのページのアノテーションも、read_folder の待つ数と、AI の応えを待つ物（/api/ai/awaiting）に出る
func TestTheAIAwaitsTheAnnotationsOfAShownBackyardBook(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	yard := "library-backyard-@matomezu/taskboard:project-info"
	split, ok := storage.SplitBook(json.RawMessage(`{"id":"p1","title":"Alpha","lineup":[{"kind":"page","id":"pg1","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","items":[{"id":"r1","x":40,"y":40,"item":"@matomezu/box:shape-nest-box","w":64,"h":64,"props":{},"blocks":[{"id":"r1-b0","text":"A"}]}]}]}`), map[string]bool{})
	if !ok {
		t.Fatal("the book cannot be split")
	}
	b := storage.Batch{
		Folders: []storage.RowWrite{{ID: yard, Body: json.RawMessage(`{"folderRole":"backyard","id":"` + yard + `","backyard":"@matomezu/taskboard:project-info","lineup":[{"kind":"book","id":"p1","workKey":{"subject":"@matomezu/taskboard:project","id":"k"}}]}`)}},
		Entries: []storage.EntryPut{{ID: "p1", Folder: yard}},
	}
	for _, f := range split.Folders {
		b.Folders = append(b.Folders, storage.RowWrite{ID: f.ID, Body: f.Body})
	}
	for _, p := range split.Pages {
		b.Pages = append(b.Pages, storage.RowWrite{ID: p.ID, Body: p.Body})
	}
	for id, folder := range split.Entries {
		b.Entries = append(b.Entries, storage.EntryPut{ID: id, Folder: folder})
	}
	if err := store.Apply(b); err != nil {
		t.Fatal(err)
	}
	s, hub := joinWorld(t, store)
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	hub.mu.Lock()
	room := hub.actorOfParticipantHeld(a).Workroom
	hub.mu.Unlock()
	postPerform(t, s.URL, `{"action":"@matomezu/base:note-add","args":{"workroom":"`+room+`","anchors":["r1"],"text":"x","removeOnRead":false},"on":{"page":"pg1"},"lang":"ja","ids":["c1"],"now":"2026-11-02T00:00:00.000Z"}`)
	var info string
	for _, e := range hub.AIFolder("", "").Lineup {
		if e.SystemFolder == "@matomezu/taskboard:project-info" {
			info = e.ID
		}
	}
	var folder struct {
		Lineup []struct {
			ID       string
			Awaiting int
		}
	}
	read, _ := call(t, "GET", s.URL+"/api/ai/folder?folder="+info, "", map[string]string{aiwire.ParticipantHeader: a})
	if json.Unmarshal([]byte(read), &folder) != nil || len(folder.Lineup) != 1 || folder.Lineup[0].ID != "p1" || folder.Lineup[0].Awaiting != 1 {
		t.Fatalf("read_folder of the project info = %s", read)
	}
	var awaiting struct {
		Awaiting []struct{ Entry stageEntry }
	}
	got, _ := call(t, "GET", s.URL+"/api/ai/awaiting?session=SA", "", nil)
	if json.Unmarshal([]byte(got), &awaiting) != nil || len(awaiting.Awaiting) != 1 || awaiting.Awaiting[0].Entry.ID != "p1" {
		t.Fatalf("awaiting = %s", got)
	}
}

// AI の read_page は、リリースノートのページに、ビューと同じ日ごとの行を drawn で添える（目次は日と月ごとの数、item は行の id で 1 行）
func TestReadPageGivesTheLinesOfAReleaseNotesPage(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	result := func(step string) json.RawMessage {
		t.Helper()
		_, got := postPerform(t, s.URL, step)
		var done struct {
			OK     bool
			Result json.RawMessage
		}
		if json.Unmarshal([]byte(got), &done) != nil || !done.OK {
			t.Fatalf("perform = %s", got)
		}
		return done.Result
	}
	var project struct{ Project string }
	_ = json.Unmarshal(result(`{"action":"@matomezu/taskboard:project-add","args":{"name":"P","prefix":"R","storyPrefix":"Q"}}`), &project)
	var ticket struct{ Ticket string }
	_ = json.Unmarshal(result(`{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project.Project+`","name":"t","lane":"unsorted"}}`), &ticket)
	result(`{"action":"@matomezu/taskboard:ticket-complete","args":{},"on":{"record":"` + ticket.Ticket + `"}}`)
	var written struct{ Book, Page string }
	_ = json.Unmarshal(result(`{"action":"@matomezu/taskboard:release-note-write","args":{"ticket":"`+ticket.Ticket+`","releaseNote":{"state":"written","text":"できた"}}}`), &written)
	if b := hub.Book(written.Book); b != nil {
		for _, p := range pagesOfBook(b.Body) {
			var head struct{ ID string }
			_ = json.Unmarshal(p, &head)
			written.Page = head.ID
		}
	}
	if written.Page == "" {
		t.Fatalf("release-note-write made no page: %+v", written)
	}
	read := func(query string) string {
		t.Helper()
		got, _ := call(t, "GET", s.URL+"/api/ai/pages/"+written.Page+query, "", nil)
		return got
	}
	line := ticket.Ticket + ":release-note"
	if got := read(""); !strings.Contains(got, `"drawn":[{"date":`) || !strings.Contains(got, `"id":"`+line+`"`) || !strings.Contains(got, `"text":"できた"`) {
		t.Fatalf("read_page = %s", got)
	}
	if got := read("?outline=1"); !strings.Contains(got, `"count":1}`) || strings.Contains(got, "できた") {
		t.Fatalf("read_page outline = %s", got)
	}
	if got := read("?item=" + line); !strings.Contains(got, `"text":"できた"`) {
		t.Fatalf("read_page item = %s", got)
	}
}
