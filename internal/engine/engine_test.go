package engine

import (
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/plugin"
)

// serial は、ほかのテストと並べないテストの印。何もしない。why に並べない訳を書く（test/rules が、Test 関数の最初の文が t.Parallel() か serial かを見張る）
func serial(_ *testing.T, why string) {}

const book = `{"id":"b1","title":"T","lineup":[{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape"}]}`

// rows は、ブックの本文（並びにページとバインダの中身ごと持つ形）を、置き場所と同じ形のページとフォルダの本文に分ける
func rows(body string) (pages, folders []json.RawMessage) {
	marshal := func(v any) json.RawMessage {
		raw, err := json.Marshal(v)
		if err != nil {
			panic(err)
		}
		return raw
	}
	// refs は lineup のエントリを id だけにして返し、ページ（とバインダの中のページ）を pages に、バインダを binders に足す
	var binders []json.RawMessage
	var refs func(lineup json.RawMessage) json.RawMessage
	refs = func(lineup json.RawMessage) json.RawMessage {
		var entries []json.RawMessage
		if json.Unmarshal(lineup, &entries) != nil {
			return json.RawMessage("[]")
		}
		out := []map[string]string{}
		for _, e := range entries {
			var head struct{ Kind, ID string }
			if err := json.Unmarshal(e, &head); err != nil {
				panic(err)
			}
			out = append(out, map[string]string{"kind": head.Kind, "id": head.ID})
			if head.Kind == "page" {
				pages = append(pages, e)
				continue
			}
			var fields map[string]json.RawMessage
			if err := json.Unmarshal(e, &fields); err != nil {
				panic(err)
			}
			delete(fields, "kind")
			fields["folderRole"] = json.RawMessage(`"binder"`)
			fields["lineup"] = refs(fields["lineup"])
			binders = append(binders, marshal(fields))
		}
		return marshal(out)
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal([]byte(body), &fields); err != nil {
		panic(err)
	}
	fields["folderRole"] = json.RawMessage(`"book"`)
	fields["lineup"] = refs(fields["lineup"])
	return pages, append([]json.RawMessage{marshal(fields)}, binders...)
}

// onBook は、in に、ブックの本文 body を分けたページとフォルダを持たせる
func onBook(in Input, body string) Input {
	in.Pages, in.Folders = rows(body)
	return in
}

// inLibrary は、in の Folders に、ブック books を順に入れた書庫ホームの行を足す（一覧が対象のアクションに、ホストが渡す形）
func inLibrary(in Input, books ...string) Input {
	refs := []string{}
	for _, id := range books {
		refs = append(refs, `{"kind":"book","id":"`+id+`"}`)
	}
	in.Folders = append(in.Folders, json.RawMessage(`{"folderRole":"home","id":"library-home","lineup":[`+strings.Join(refs, ",")+`]}`))
	return in
}

// rowOf は、変わった行の並びから id の行の本文を返す（無いか、消えていれば空）
func rowOf(changes []RowChange, id string) string {
	for _, c := range changes {
		if c.ID == id && !c.Removed {
			return string(c.Row)
		}
	}
	return ""
}

// changed は、rows のうち changes にある id の行を、新しい本文に替えた並び
func changed(rows []json.RawMessage, changes []RowChange) []json.RawMessage {
	out := []json.RawMessage{}
	for _, r := range rows {
		var head struct{ ID string }
		_ = json.Unmarshal(r, &head)
		if to := rowOf(changes, head.ID); to != "" {
			r = json.RawMessage(to)
		}
		out = append(out, r)
	}
	return out
}

// patientLimit は、テストの 1 回の計算を待つ時間。ほかのテストと並んで遅いだけの計算を、終わらないと見て打ち切らない
const patientLimit = 5 * time.Minute

func newEngine(t *testing.T) *Engine {
	t.Helper()
	e, err := New()
	if err != nil {
		t.Fatal(err)
	}
	e.limit = patientLimit
	return e
}

func place(ids ...string) Input {
	return onBook(Input{Actions: []BulkAction{{
		Action: "@matomezu/paper:item-place",
		Args:   json.RawMessage(`{"item":"@matomezu/box:shape-nest-box","at":{"x":10,"y":20}}`),
		On:     &On{Page: "p1"},
		Lang:   "ja",
		IDs:    ids,
	}}}, book)
}

func TestPerformsTheSameActionAsTheScreen(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	out, err := e.Perform(place("abc-123"))
	if err != nil || !out.OK {
		t.Fatalf("Perform = %+v, %v", out, err)
	}
	// 変わるのはページ p1 だけで、ブックのフォルダは変わらない
	page := rowOf(out.Pages, "p1")
	if string(out.Result) != `{"item":"abc123","at":{"x":10,"y":20}}` || len(out.Books) != 1 || out.Books[0] != "b1" || len(out.Pages) != 1 || len(out.Folders) != 0 ||
		!strings.Contains(page, `"id":"abc123","x":10,"y":20,"item":"@matomezu/box:shape-nest-box"`) {
		t.Fatalf("out = %s %v %+v %+v", out.Result, out.Books, out.Pages, out.Folders)
	}
	again, _ := e.Perform(place("abc-123"))
	if rowOf(again.Pages, "p1") != page {
		t.Fatalf("the same input gave another page:\n%s\n%s", rowOf(again.Pages, "p1"), page)
	}
}

func TestMakesIdsWhenNoneAreGiven(t *testing.T) {
	t.Parallel()
	out, err := newEngine(t).Perform(place())
	if err != nil || !out.OK || !regexp.MustCompile(`^\{"item":"[0-9a-f]{10}","at":\{"x":10,"y":20\}\}$`).Match(out.Result) {
		t.Fatalf("Perform = %+v, %v", out, err)
	}
}

func TestRefusals(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	cases := map[string]Input{
		"unknown":  {Actions: []BulkAction{{Action: "nope", Lang: "ja"}}},
		"no-page":  {Actions: []BulkAction{{Action: "@matomezu/paper:item-place", Args: place().Actions[0].Args, On: &On{Page: "p9"}, Lang: "ja"}}, Pages: place().Pages, Folders: place().Folders},
		"bad-args": {Actions: []BulkAction{{Action: "@matomezu/paper:item-place", Args: json.RawMessage(`{}`), On: &On{Page: "p1"}, Lang: "ja"}}, Pages: place().Pages, Folders: place().Folders},
	}
	for want, in := range cases {
		out, err := e.Perform(in)
		if err != nil || out.OK || out.Reason != want {
			t.Errorf("%s: %+v, %v", want, out, err)
		}
	}
}

// アクションが断った訳を添えたら（ほかの形を動かす所に置くなど）、AI への説明はその訳
func TestARefusalCarriesTheActionsReason(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	first, err := e.Perform(place("a1"))
	if err != nil || !first.OK {
		t.Fatalf("Perform = %+v, %v", first, err)
	}
	in := place("a2")
	in.Pages = changed(in.Pages, first.Pages)
	out, err := e.Perform(in)
	if err != nil || out.OK || out.Reason != "refused" || !strings.HasPrefix(out.Detail, "it would move a1; a1 can hold children") {
		t.Fatalf("Perform on a1 = %+v, %v", out, err)
	}
}

// AI に見せる描いた位置と大きさ: w・h を書いていない箱は定義の大きさ、子で大きく描く内包ボックスは子が入る大きさで、子は紙の上の位置
func TestAIPlacedGivesWhereShapesAreDrawn(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	const drawn = `{"id":"b1","title":"T","lineup":[{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","items":[` +
		`{"id":"a","x":10,"y":20,"item":"@matomezu/box:shape-nest-box","w":64,"h":64,"props":{},"shapes":[` +
		`{"id":"c","x":8,"y":40,"item":"@matomezu/box:shape-nest-box","w":300,"h":100,"props":{}}]}]}]}`
	out, err := e.AIPlaced(json.RawMessage(drawn))
	if err != nil {
		t.Fatal(err)
	}
	var got map[string][]struct {
		ID         string
		X, Y, W, H float64
	}
	if err := json.Unmarshal(out, &got); err != nil || len(got["p1"]) != 2 {
		t.Fatalf("AIPlaced = %s, %v", out, err)
	}
	a, c := got["p1"][0], got["p1"][1]
	if a.ID != "a" || a.X != 10 || a.Y != 20 || a.W != 8+300+8 || a.H < 40+100 || c.ID != "c" || c.X != 18 || c.Y != 60 || c.W != 300 {
		t.Fatalf("placed = %+v", got)
	}
	if none, _ := e.AIPlaced(json.RawMessage(`{"type":"nope","id":"x"}`)); string(none) != "null" {
		t.Fatalf("AIPlaced of an unreadable book = %s", none)
	}
}

func TestLibraryAndSettingsActions(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	out, err := e.Perform(inLibrary(onBook(Input{Actions: []BulkAction{{
		Action: "@matomezu/base:book-create",
		Args:   json.RawMessage(`{"title":"New","into":"library-home"}`),
		Lang:   "ja",
		IDs:    []string{"nb"},
	}}}, book), "b1"))
	// 新しいブックは、書庫ホームの並びの先頭に入る
	if err != nil || !out.OK || len(out.Books) != 1 || out.Books[0] != "nb" || len(out.Pages) != 0 || len(out.Folders) != 2 || len(out.Created) != 1 || out.Created[0] != "nb" ||
		rowOf(out.Folders, "nb") != `{"id":"nb","title":"New","folderRole":"book","lineup":[]}` ||
		!regexp.MustCompile(`"lineup":\[\{[^}]*"nb"[^}]*\},\{[^}]*"b1"[^}]*\}\]`).MatchString(rowOf(out.Folders, "library-home")) {
		t.Fatalf("@matomezu/base:book-create = %+v, %v", out, err)
	}
	out, err = e.Perform(Input{Actions: []BulkAction{{Action: "@matomezu/base:settings-set", Args: json.RawMessage(`{"values":{"@matomezu/base:lang":"matomezu:en"}}`), Lang: "ja"}}, Settings: json.RawMessage(`{"@matomezu/base:lang":"matomezu:ja"}`)})
	if err != nil || !out.OK || string(out.Settings) != `{"@matomezu/base:lang":"matomezu:en"}` {
		t.Fatalf("@matomezu/base:settings-set = %+v %s, %v", out, out.Settings, err)
	}
}

// AI が読む設定は、利用者の設定の項目の値（無いか形に合わなければ既定）で、機能台帳に無い項目は出さない。利用者だけの項目は、AI が利用者に頼める物だけを出す
func TestAISettings(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	got, err := e.AISettings(json.RawMessage(`{"@matomezu/base:lang":"matomezu:ja","@gone/x:y":1,"@matomezu/base:skin":"nothing"}`))
	if err != nil || string(got) != `{"@matomezu/base:lang":"matomezu:ja","@matomezu/base:skin":"auto","@matomezu/base:keys":{"added":[],"removed":[]},"@matomezu/base:text-colors":{},"@matomezu/base:emoji-set":"@matomezu/base:emoji-set-noto","@matomezu/base:tool-picker-hold":"250","@matomezu/base:note-expiry":"60","@matomezu/base:mailbox-unread":"all","@matomezu/base:participant-alive":"60","@matomezu/base:context-scale":"auto","@matomezu/base:soft-break":"line-break","@matomezu/markdown:tab-key":{"writes":"tab","spaces":4},"@matomezu/markdown:line-numbers":true,"@matomezu/markdown:current-line":false,"@matomezu/markdown:show-whitespace":true,"@matomezu/workroom-note:workroom-note-limit":3000,"@matomezu/workroom-note:operations-note-limit":2000,"@matomezu/workroom-note:admin-note-limit":2000,"@matomezu/workroom-note:project-admin-note-limit":2000,"@matomezu/base:session-rename":true,"@matomezu/base:open-button":true,"@matomezu/base:update-check":true,"@matomezu/emoji:skin-tone":"none"}` {
		t.Fatalf("ai settings = %s, %v", got, err)
	}
	if got, err := e.AISettings(nil); err != nil || !strings.Contains(string(got), `"@matomezu/base:skin":"auto"`) {
		t.Fatalf("ai settings of nothing = %s, %v", got, err)
	}
}

func TestAICatalogDescribesActionsAndItems(t *testing.T) {
	t.Parallel()
	var c struct {
		Actions []struct {
			ID          string          `json:"id"`
			Target      string          `json:"target"`
			Description string          `json:"description"`
			Args        json.RawMessage `json:"args"`
		} `json:"actions"`
		Items []struct {
			ID    string          `json:"id"`
			Props json.RawMessage `json:"props"`
		} `json:"items"`
		Languages []struct {
			ID   string `json:"id"`
			Lang string `json:"lang"`
		} `json:"languages"`
		Settings []struct {
			ID     string          `json:"id"`
			Schema json.RawMessage `json:"schema"`
		} `json:"settings"`
	}
	if err := json.Unmarshal(newEngine(t).AICatalogForTest(), &c); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, a := range c.Actions {
		if a.Description == "" {
			t.Errorf("%s has no description for the AI", a.ID)
		}
		if a.ID == "@matomezu/paper:item-place" {
			found = a.Target == "page" && !strings.Contains(string(a.Args), `"page"`) && strings.Contains(string(a.Args), `"required"`)
		}
	}
	langs := []string{}
	for _, l := range c.Languages {
		langs = append(langs, l.ID+"="+l.Lang)
	}
	schemas := map[string]string{}
	for _, s := range c.Settings {
		schemas[s.ID] = string(s.Schema)
	}
	if !found || len(c.Items) == 0 || !strings.Contains(string(c.Items[0].Props), `"vAlign"`) ||
		strings.Join(langs, ",") != "matomezu:en=en,matomezu:ja=ja,@matomezu/language-de:de=de,@matomezu/language-ko:ko=ko,@matomezu/language-zh-cn:zh-cn=zh-CN,@matomezu/language-zh-tw:zh-tw=zh-TW,@matomezu/language-fr:fr=fr,@matomezu/language-es:es=es,@matomezu/language-pt-br:pt-br=pt-BR,@matomezu/language-vi:vi=vi,@matomezu/language-it:it=it" ||
		!strings.Contains(schemas["@matomezu/base:lang"], `"enum":["matomezu:en","matomezu:ja","@matomezu/language-de:de","@matomezu/language-ko:ko","@matomezu/language-zh-cn:zh-cn","@matomezu/language-zh-tw:zh-tw","@matomezu/language-fr:fr","@matomezu/language-es:es","@matomezu/language-pt-br:pt-br","@matomezu/language-vi:vi","@matomezu/language-it:it"]`) ||
		!strings.Contains(schemas["@matomezu/base:skin"], `"enum":["auto","@matomezu/base:dark","@matomezu/base:light","@matomezu/base:matomezu-light","@matomezu/base:matomezu-dark"]`) {
		t.Fatalf("ai catalog = %s", newEngine(t).AICatalogForTest())
	}
}

func TestAICatalogDescribesSystemFolders(t *testing.T) {
	t.Parallel()
	var c struct {
		Index struct {
			SystemFolders []struct {
				ID          string `json:"id"`
				Title       string `json:"title"`
				Description string `json:"description"`
			} `json:"systemFolders"`
		} `json:"index"`
	}
	if err := json.Unmarshal(newEngine(t).AICatalogForTest(), &c); err != nil {
		t.Fatal(err)
	}
	// 画像のページの作り方は、画像のフォルダの説明が AI に伝える（MCP の import_image はそれを指すだけ）
	for _, f := range c.Index.SystemFolders {
		if f.ID == "@matomezu/image:images" && f.Title != "" && strings.Contains(f.Description, "import_image") {
			return
		}
	}
	t.Fatalf("system folders = %+v", c.Index.SystemFolders)
}

func TestAICatalogDescribesPageTypesAndItemKinds(t *testing.T) {
	t.Parallel()
	var c struct {
		PageTypes []struct {
			ID       string          `json:"id"`
			Grouping string          `json:"grouping"`
			Grows    json.RawMessage `json:"grows"`
			Items    []string        `json:"items"`
			Themes   []string        `json:"themes"`
		} `json:"pageTypes"`
		Items []struct {
			ID   string `json:"id"`
			Kind string `json:"kind"`
		} `json:"items"`
	}
	if err := json.Unmarshal(newEngine(t).AICatalogForTest(), &c); err != nil {
		t.Fatal(err)
	}
	types := map[string]string{}
	grows := map[string]string{}
	themes := map[string]string{}
	for _, b := range c.PageTypes {
		types[b.ID] = fmt.Sprint(b.Grouping, " ", strings.Join(b.Items, ","))
		grows[b.ID] = string(b.Grows)
		themes[b.ID] = strings.Join(b.Themes, ",")
	}
	// タイプごとに使えるテーマ（テーマタイプの重なりは engine が計算して出す）
	if themes["@matomezu/drawing:drawing"] != "@matomezu/base:standard,@matomezu/base:sticky,@matomezu/base:simple,@matomezu/base:matomezu,@matomezu/base:calm,@matomezu/base:letterpress,@matomezu/base:fruit" ||
		themes["@matomezu/markdown:markdown"] != "@matomezu/base:standard,@matomezu/markdown:github-like" {
		t.Fatalf("themes = %v", themes)
	}
	// 利用者が選ぶ向きの一覧・タイプが決める・いつも可変ページ
	if grows["@matomezu/drawing:drawing"] != `["right-down","right","down","all"]` || grows["@matomezu/tree:tree"] != `"by-type"` ||
		grows["@matomezu/markdown:markdown"] != `"always"` {
		t.Fatalf("grows = %v", grows)
	}
	kinds := map[string]string{}
	for _, i := range c.Items {
		kinds[i.ID] = i.Kind
	}
	if !strings.HasPrefix(types["@matomezu/drawing:drawing"], "none ") || !strings.HasPrefix(types["@matomezu/slide-page:slide"], "binder ") || !strings.Contains(types["@matomezu/drawing:drawing"], "@matomezu/box:shape-nest-box") ||
		kinds["@matomezu/box:shape-box"] != "shape" || kinds["@matomezu/line:connector-line"] != "connector" {
		t.Fatalf("book types = %v, item kinds = %v", types, kinds)
	}
}

func TestAICatalogDescribesListRows(t *testing.T) {
	t.Parallel()
	var c struct {
		Actions []struct {
			ID   string          `json:"id"`
			Args json.RawMessage `json:"args"`
		} `json:"actions"`
	}
	if err := json.Unmarshal(newEngine(t).AICatalogForTest(), &c); err != nil {
		t.Fatal(err)
	}
	args := map[string]string{}
	for _, a := range c.Actions {
		args[a.ID] = string(a.Args)
	}
	for _, id := range []string{"@matomezu/list:row-add", "@matomezu/list:row-update", "@matomezu/list:row-remove", "@matomezu/list:row-check", "@matomezu/list:row-lines-set"} {
		if args[id] == "" {
			t.Fatalf("%s is not in the ai catalog", id)
		}
	}
	for _, field := range []string{`"caption"`, `"rule"`, `"bodyAlign"`} {
		if !strings.Contains(args["@matomezu/list:row-add"], field) || !strings.Contains(args["@matomezu/list:row-update"], field) {
			t.Fatalf("row props lack %s: %s", field, args["@matomezu/list:row-add"])
		}
	}
}

// 線の道筋の計算（route）を通るアクションも、画面と同じに行える: つないだ箱が近ければどけ、手で直した区間が引けるかを確かめる
func TestConnectsItemsWithALine(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	two := `{"id":"b1","title":"T","lineup":[{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","items":[` +
		`{"id":"a","x":100,"y":100,"item":"@matomezu/box:shape-nest-box","w":100,"h":64,"props":{}},` +
		`{"id":"b","x":400,"y":300,"item":"@matomezu/box:shape-nest-box","w":100,"h":64,"props":{}}]}]}`
	out, err := e.Perform(onBook(Input{Actions: []BulkAction{{
		Action: "@matomezu/line:line-connect",
		Args:   json.RawMessage(`{"from":"a","to":"b","props":{"exitAt":0.4024,"enterAt":0.9024,"via":[300]}}`),
		On:     &On{Page: "p1"},
		Lang:   "ja",
		IDs:    []string{"l1"},
	}}}, two))
	if err != nil || !out.OK || string(out.Result) != `{"line":"l1"}` {
		t.Fatalf("Perform = %+v, %v", out, err)
	}
	if page := rowOf(out.Pages, "p1"); !strings.Contains(page, `{"id":"l1","item":"@matomezu/line:connector-line","from":"a","to":"b","props":{"exitAt":0.4024,"enterAt":0.9024,"via":[300]}}`) {
		t.Fatalf("page = %s", page)
	}
}

func usePlugin(t *testing.T, e *Engine, dir string) []string {
	t.Helper()
	b, err := plugin.Build(dir, e.Modules())
	if err != nil {
		t.Fatal(err)
	}
	ids, err := e.UseAllForTest([]*plugin.Bundle{b})
	if err != nil {
		t.Fatal(err)
	}
	return ids
}

// ビルトインだけの組の AI の一覧はプロセスで 1 つを使い回すが、ある engine が組み直しても、ほかの engine と後から作る engine の AI の一覧は変わらない
func TestTheSharedBuiltinCatalogIsNotChangedByUseFor(t *testing.T) {
	t.Parallel()
	before := newEngine(t)
	want := string(before.AICatalogForTest())
	a := newEngine(t)
	if ids := usePlugin(t, a, "../../test/added-plugins/ex2"); len(ids) != 1 || ids[0] != "ex2" {
		t.Fatalf("ids = %v", ids)
	}
	if !strings.Contains(string(a.AICatalogForTest()), `"id":"ex2:diamond"`) {
		t.Fatalf("the engine that used ex2 has no ex2 in its catalog")
	}
	after := newEngine(t)
	if got := string(after.AICatalogForTest()); got != want || strings.Contains(got, "ex2:") {
		t.Fatalf("a new engine's catalog changed after another engine used ex2")
	}
	if got := string(before.AICatalogForTest()); got != want {
		t.Fatalf("an earlier engine's catalog changed after another engine used ex2")
	}
}

// 組をビルトインプラグインだけに戻したエンジンは、新しいエンジンと同じに見える（internal/server のテストが、使い終えたエンジンを戻して使い回す）
func TestAnEngineBackToTheBuiltinsLooksNew(t *testing.T) {
	t.Parallel()
	fresh := newEngine(t)
	e := newEngine(t)
	b, err := plugin.Build("../../test/added-plugins/ex2", e.Modules())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.UseFor([]*plugin.Bundle{b}, json.RawMessage(`{}`), nil, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := e.UseFor(nil, nil, nil, nil); err != nil {
		t.Fatal(err)
	}
	same := func(what string, got, want []string) {
		t.Helper()
		if !slices.Equal(got, want) {
			t.Fatalf("%s = %v, want %v", what, got, want)
		}
	}
	if !slices.Equal(e.Warnings(), fresh.Warnings()) {
		t.Fatalf("warnings = %v, want %v", e.Warnings(), fresh.Warnings())
	}
	same("disabled", e.Disabled(), fresh.Disabled())
	same("warned", e.Warned(), fresh.Warned())
	same("enabled", e.Enabled(), fresh.Enabled())
	if string(e.AICatalogForTest()) != string(fresh.AICatalogForTest()) {
		t.Fatal("the AI catalog differs from a new engine's")
	}
}

// 追加プラグインは、利用者が設定で有効にするまで無効で、無効の間は名乗りと文言だけで組む（アクション・種類は AI にも出ない。残った物は warning にしない）。設定が変われば、有効になる
func TestAnAddedPluginIsOffUntilTheUserTurnsItOn(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	b, err := plugin.Build("../../test/added-plugins/ex2", e.Modules())
	if err != nil {
		t.Fatal(err)
	}
	off := json.RawMessage(`{}`)
	if _, err := e.UseFor([]*plugin.Bundle{b}, off, nil, nil); err != nil {
		t.Fatal(err)
	}
	if got := e.Disabled(); len(got) != 1 || got[0] != "ex2" {
		t.Fatalf("disabled = %v, want [ex2]", got)
	}
	if c := string(e.AICatalogForTest()); strings.Contains(c, `ex2:`) {
		t.Fatalf("an off plugin shows up in the AI catalog: %s", c)
	}
	// 無効のプラグインの物が残っていても、機能台帳に無い事の warning にしない（外したプラグインの物はする）
	left := map[string]map[string]json.RawMessage{
		"ex2:thing":  {"t1": json.RawMessage(`{"id":"t1"}`)},
		"gone:thing": {"t2": json.RawMessage(`{"id":"t2"}`)},
	}
	if lines, err := e.CheckRecords(left); err != nil || len(lines) != 1 || !strings.Contains(lines[0].String(), "record t2") {
		t.Fatalf("records left by an off plugin and a removed plugin = %v, %v", lines, err)
	}
	on := json.RawMessage(`{"@matomezu/base:enabled-plugins":["ex2"]}`)
	if now, err := e.DisabledFor(on, nil); err != nil || len(now) != 0 {
		t.Fatalf("disabled for the enabled setting = %v, %v", now, err)
	}
	if now, err := e.DisabledFor(off, nil); err != nil || len(now) != 1 {
		t.Fatalf("disabled for the empty setting = %v, %v", now, err)
	}
	if _, err := e.UseFor([]*plugin.Bundle{b}, on, nil, nil); err != nil {
		t.Fatal(err)
	}
	if len(e.Disabled()) != 0 || !strings.Contains(string(e.AICatalogForTest()), `"id":"ex2:diamond"`) {
		t.Fatalf("the enabled plugin is not assembled: disabled = %v", e.Disabled())
	}
}

func TestUsesAnAddedPlugin(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	if ids := usePlugin(t, e, "../../test/added-plugins/ex2"); len(ids) != 1 || ids[0] != "ex2" {
		t.Fatalf("ids = %v", ids)
	}
	if c := string(e.AICatalogForTest()); !strings.Contains(c, `"id":"ex2:diamond"`) || !strings.Contains(c, `"ex2:flow"`) {
		t.Fatalf("the AI catalog lacks the added plugin: %s", c)
	}
	out, err := e.Perform(inLibrary(Input{Actions: []BulkAction{{
		Action: "@matomezu/base:book-create",
		Args:   json.RawMessage(`{"title":"Flow","into":"library-home","page":{"type":"ex2:flow"}}`),
		Lang:   "ja",
		IDs:    []string{"fb", "fp"},
	}}}))
	if err != nil || !out.OK || len(out.Books) != 1 || out.Books[0] != "fb" || !strings.Contains(rowOf(out.Pages, "fp"), `"id":"fp","type":"ex2:flow"`) ||
		!strings.Contains(rowOf(out.Folders, "fb"), `"lineup":[{"kind":"page","id":"fp"}]`) {
		t.Fatalf("@matomezu/base:book-create = %+v, %v", out, err)
	}
}

func TestKeepsTheCatalogWhenAnAddedPluginDoesNotAssemble(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	b := &plugin.Bundle{Dir: "bad", Manifest: plugin.Manifest{ID: "bad", Engine: "index.ts"}, Engine: `module.exports.default = { id: "bad", items: [{ id: "@matomezu/box:shape-box" }] }`}
	if _, err := e.UseAllForTest([]*plugin.Bundle{b}); err == nil || !strings.Contains(err.Error(), "E301") {
		t.Fatalf("err = %v", err)
	}
	none := &plugin.Bundle{Dir: "none", Manifest: plugin.Manifest{ID: "none", Engine: "index.ts"}, Engine: `module.exports.x = 1`}
	if _, err := e.UseAllForTest([]*plugin.Bundle{none}); err == nil || !strings.Contains(err.Error(), "export the plugin as default") {
		t.Fatalf("err = %v", err)
	}
	noID := &plugin.Bundle{Dir: "noid", Manifest: plugin.Manifest{ID: "noid", Engine: "index.ts"}, Engine: `module.exports.default = {}`}
	if _, err := e.UseAllForTest([]*plugin.Bundle{noID}); err == nil || !strings.Contains(err.Error(), "export the plugin as default") {
		t.Fatalf("err = %v", err)
	}
	other := &plugin.Bundle{Dir: "other", Manifest: plugin.Manifest{ID: "other", Engine: "index.ts"}, Engine: `module.exports.default = { id: "another" }`}
	if _, err := e.UseAllForTest([]*plugin.Bundle{other}); err == nil || !strings.Contains(err.Error(), `the id in matomezu.json is "other", but index.ts exports "another"`) {
		t.Fatalf("err = %v", err)
	}
	if out, err := e.Perform(place("p")); err != nil || !out.OK {
		t.Fatalf("Perform after a refused plugin = %+v, %v", out, err)
	}
}

// 追加プラグインは、ホストのエンジンの中でも matomezu の parseMarkdown で Markdown の原文を読める（名前の付いた文字の参照も、DOM なしで戻す）
func TestAnAddedPluginReadsMarkdownInTheEngine(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	b := &plugin.Bundle{Dir: "reader", Manifest: plugin.Manifest{ID: "reader", Engine: "index.ts"}, Engine: `
var m = globalThis.__matomezuModules["matomezu"];
module.exports.default = {
  id: "reader",
  messages: { id: "reader:messages", messages: { "reader:read": { en: "Read" } } },
  actions: [{
    id: "reader:read", title: "reader:read", aiDescription: "", target: "book", attach: { books: true },
    args: m.z.strictObject({ text: m.z.string() }),
    run: function (b, args) {
      var doc = m.parseMarkdown(args.text);
      var h = doc.blocks[0];
      return { next: b, result: { kinds: doc.blocks.map(function (x) { return x.kind }), heading: h.children[0].value, footnotes: doc.footnotes.length } }
    }
  }]
}`}
	if _, err := e.UseAllForTest([]*plugin.Bundle{b}); err != nil {
		t.Fatal(err)
	}
	args, _ := json.Marshal(map[string]string{"text": "# A &amp; &copy;\n\n| a |\n|-|\n| x |\n\nn[^1]\n\n[^1]: f\n"})
	out, err := e.Perform(onBook(Input{Actions: []BulkAction{{Action: "reader:read", Args: args, On: &On{Book: "b1"}, Lang: "en"}}}, book))
	if err != nil || !out.OK {
		t.Fatalf("Perform = %+v, %v", out, err)
	}
	if got, want := string(out.Result), `{"kinds":["heading","table","paragraph"],"heading":"A & ©","footnotes":1}`; got != want {
		t.Fatalf("result = %s; want %s", got, want)
	}
}

// 新しい組で MCP 公開ツールの actions が返す物を作る所（アクションの describeArgs）が投げたら、組み直しは失敗し、定義も機能台帳も前のまま
func TestKeepsTheCatalogWhenTheAICatalogCannotBeMade(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	before := string(e.AICatalogForTest())
	b := &plugin.Bundle{Dir: "thrower", Manifest: plugin.Manifest{ID: "thrower", Engine: "index.ts"}, Engine: `
var m = globalThis.__matomezuModules["matomezu"];
module.exports.default = {
  id: "thrower",
  messages: { id: "thrower:messages", messages: { "thrower:throw": { en: "Throw" } } },
  actions: [{
    id: "thrower:boom", title: "thrower:throw", aiDescription: "", target: "book", attach: { books: true },
    args: m.z.strictObject({}),
    describeArgs: function () { throw new Error("boom") },
    run: function (b) { return { next: b, result: {} } }
  }]
}`}
	if _, err := e.UseAllForTest([]*plugin.Bundle{b}); err == nil || !strings.Contains(err.Error(), "boom") {
		t.Fatalf("err = %v", err)
	}
	if got := string(e.AICatalogForTest()); got != before {
		t.Fatalf("the AI catalog changed: %s", got)
	}
	out, err := e.Perform(Input{Actions: []BulkAction{{Action: "thrower:boom", Args: json.RawMessage(`{}`), On: &On{Book: "b1"}, Lang: "en"}}})
	if err != nil || out.OK || out.Reason != "unknown" {
		t.Fatalf("the failed plugin's action = %+v, %v; want unknown", out, err)
	}
}

func TestWarningLinesUseTheTable(t *testing.T) {
	t.Parallel()
	e, err := New()
	if err != nil {
		t.Fatal(err)
	}
	lines, err := e.WarningLines(json.RawMessage(`[
		{"code":"W016","plugin":"acme","params":{"widget":"acme:w","target":"acme:x","slot":"top"}},
		{"code":"W999","plugin":"x","params":{}},
		{"code":"constructor","plugin":"x","params":{}},
		{"code":"__proto__","plugin":"x","params":{}},
		{"code":"W010","plugin":"acme","params":{"layout":"default","kind":"widget","id":"acme:w"}},
		"broken"
	]`))
	if err != nil {
		t.Fatal(err)
	}
	if len(lines) != 2 || lines[0].String() != "W016 acme: widget acme:w: place names acme:x in slot top, which is not there (not placed)" ||
		lines[1].String() != "W010 acme: layout default: widget acme:w is skipped, as its plugin is not there" {
		t.Fatalf("lines = %q", lines)
	}
}

// ブックごと読めないのは、ブックの形が壊れた物（W005）だけ。タイプの無いページ（W027）は読めるブックの中の読めないページで、warning にそのページの id が付く
func TestCheckBooksSaysWhetherABookIsUnreadable(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	noType := json.RawMessage(`{"id":"x1","title":"S","lineup":[{"kind":"page","id":"p1","type":"@foo/stamps:board","title":"P","paper":"@matomezu/base:a4","orientation":"landscape"},{"kind":"page","id":"p3","type":"@matomezu/drawing:drawing","title":"Q","paper":"@matomezu/base:a4","orientation":"landscape","items":[]}]}`)
	star := json.RawMessage(`{"id":"y1","title":"T","lineup":[{"kind":"page","id":"p2","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","items":[{"id":"s","item":"@foo/stars:star","x":1,"y":1,"props":{}}]}]}`)
	broken := json.RawMessage(`{"id":"z1","title":"U","lineup":"no"}`)
	found, err := e.CheckBooks(nil, []json.RawMessage{noType, star, broken})
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]BookWarning{}
	params := map[string]map[string]string{}
	for _, n := range found {
		n.Warning = Warning{}
		params[n.Code] = n.Params
		n.Params = nil
		got[n.Code] = n
	}
	// 文に埋める値も返す（画面に warning の形で渡す）
	if p := params["W027"]; p["book"] != "x1" || p["title"] != "S" || p["type"] != "@foo/stamps:board" {
		t.Fatalf("CheckBooks params = %+v", params)
	}
	want := map[string]BookWarning{
		"W027": {Book: "x1", Code: "W027", Unreadable: true},
		"W007": {Book: "y1", Code: "W007"},
		"W005": {Book: "z1", Code: "W005", Unreadable: true},
	}
	if len(got) != len(want) {
		t.Fatalf("CheckBooks = %+v", found)
	}
	for code, w := range want {
		if !reflect.DeepEqual(got[code], w) {
			t.Fatalf("CheckBooks = %+v; want %+v", found, w)
		}
	}
}

// 利用者トリガートークのときに行うアクションは、runsWhenUserTalks を名乗ったものだけ（ビルトインでは伝言の note-talked）
func TestTalkActions(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	ids, err := e.TalkActions()
	if err != nil || len(ids) != 1 || ids[0] != "@matomezu/base:note-talked" {
		t.Fatalf("talk actions = %v, %v", ids, err)
	}
}

func TestAICatalogIndexListsEverythingAndEntriesGiveTheFullText(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	var idx struct {
		Version string                     `json:"version"`
		Index   map[string]json.RawMessage `json:"index"`
	}
	raw := e.AICatalogIndex()
	if err := json.Unmarshal(raw, &idx); err != nil {
		t.Fatal(err)
	}
	// 表の形と大きさは test/engine/ai-catalog.test.ts が確かめる。ここでは、目次がそのまま返ることを見る
	if len(idx.Index["actions"]) == 0 || len(idx.Index["mails"]) == 0 {
		t.Fatalf("the index misses a table: %s", raw)
	}
	// 言語パックとスキンは目次に載せない（設定の全文が値の並びを持つ。パックやスキンが増えても目次は伸びない）
	if strings.Contains(string(raw), `"languages"`) || strings.Contains(string(raw), `"skins"`) {
		t.Fatalf("the index lists the language packs or the skins: %s", raw)
	}
	if len(idx.Version) != 12 || idx.Version != strings.TrimSpace(idx.Version) {
		t.Fatalf("version = %q", idx.Version)
	}

	var got struct {
		Version string                       `json:"version"`
		Actions []map[string]json.RawMessage `json:"actions"`
		Items   []map[string]json.RawMessage `json:"items"`
		Unknown []string                     `json:"unknown"`
	}
	if err := json.Unmarshal(e.AICatalogEntries([]string{"@matomezu/paper:item-place", "@matomezu/box:shape-box", "nope"}), &got); err != nil {
		t.Fatal(err)
	}
	if got.Version != idx.Version || len(got.Actions) != 1 || len(got.Items) != 1 || strings.Join(got.Unknown, ",") != "nope" ||
		!strings.Contains(string(got.Actions[0]["args"]), `"required"`) || !strings.Contains(string(got.Items[0]["props"]), `"vAlign"`) {
		t.Fatalf("entries = %+v", got)
	}
}

// 頭のプラグイン名を付け忘れた名前（間違えた名前も）は、アクションの名前の終わりが 1 つだけに合うなら全文と正しい名前を返し、2 つ以上なら候補の名前だけ、合わなければ unknown
func TestAICatalogEntriesAcceptsANameWithoutThePlugin(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	e.aiCatalog = json.RawMessage(`{"index":{},"actions":[{"id":"@a/one:go","args":1},{"id":"@b/two:go","args":2},{"id":"@a/one:solo","args":3},{"id":"@a/one:xgo","args":4}],"items":[{"id":"@a/one:solo"}]}`)
	var got struct {
		Actions   []map[string]json.RawMessage `json:"actions"`
		Items     []map[string]json.RawMessage `json:"items"`
		Corrected map[string]string            `json:"corrected"`
		Ambiguous map[string][]string          `json:"ambiguous"`
		Unknown   []string                     `json:"unknown"`
	}
	if err := json.Unmarshal(e.AICatalogEntries([]string{"solo", "go", "o", "nope", "@a/one:go", "@c/three:solo"}), &got); err != nil {
		t.Fatal(err)
	}
	if len(got.Actions) != 2 || string(got.Actions[0]["id"]) != `"@a/one:go"` || string(got.Actions[1]["id"]) != `"@a/one:solo"` || len(got.Items) != 0 ||
		got.Corrected["solo"] != "@a/one:solo" || got.Corrected["@c/three:solo"] != "@a/one:solo" || len(got.Corrected) != 2 ||
		strings.Join(got.Ambiguous["go"], ",") != "@a/one:go,@b/two:go" || len(got.Ambiguous) != 1 ||
		strings.Join(got.Unknown, ",") != "nope,o" {
		t.Fatalf("entries = %+v", got)
	}
}

// 正しい id と、それに合う短い id・プラグインの部分を間違えた id を一緒に渡しても、正した id を返し、アクションは 1 度だけ
func TestAICatalogEntriesTellsTheCorrectedNameBesideTheRightOne(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	e.aiCatalog = json.RawMessage(`{"index":{},"actions":[{"id":"@a/one:solo","args":3}]}`)
	var got struct {
		Actions   []map[string]json.RawMessage `json:"actions"`
		Corrected map[string]string            `json:"corrected"`
		Unknown   []string                     `json:"unknown"`
	}
	if err := json.Unmarshal(e.AICatalogEntries([]string{"@a/one:solo", "solo", "@c/three:solo"}), &got); err != nil {
		t.Fatal(err)
	}
	if len(got.Actions) != 1 || got.Corrected["solo"] != "@a/one:solo" || got.Corrected["@c/three:solo"] != "@a/one:solo" || len(got.Corrected) != 2 || len(got.Unknown) != 0 {
		t.Fatalf("entries = %+v", got)
	}
}

// perform が無いと断った id に近いアクション: id で終わる物。無ければ名前の部分（プラグインの部分を間違えた id）で終わる物。AI に見せないアクションは表に無いので出ない
func TestActionsLike(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	e.aiCatalog = json.RawMessage(`{"index":{},"actions":[{"id":"@a/one:go"},{"id":"@b/two:go"},{"id":"@a/one:solo"},{"id":"@a/one:xgo"}],"items":[{"id":"@a/one:item"}]}`)
	for _, c := range []struct{ id, want string }{
		{"solo", "@a/one:solo"},
		{"one:solo", "@a/one:solo"},
		{"@c/three:solo", "@a/one:solo"},
		{"go", "@a/one:go,@b/two:go"},
		{"two:go", "@b/two:go"},
		{"@c/three:go", "@a/one:go,@b/two:go"},
		{"o", ""},
		{"item", ""},
		{"nope", ""},
	} {
		if got := strings.Join(e.ActionsLike(c.id), ","); got != c.want {
			t.Errorf("ActionsLike(%q) = %q, want %q", c.id, got, c.want)
		}
	}
}

func TestAICatalogVersionChangesWithTheAddedPlugins(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	version := func() string {
		var v struct {
			Version string `json:"version"`
		}
		_ = json.Unmarshal(e.AICatalogIndex(), &v)
		return v.Version
	}
	before := version()
	if before != version() {
		t.Fatal("the version changes without any plugin change")
	}
	usePlugin(t, e, "../../test/added-plugins/ex2")
	if version() == before {
		t.Fatal("the version did not change after adding a plugin")
	}
}

// AICatalogForTest は AI の一覧の全部（表ごとの全文と目次。本番は目次か、ids の全文だけを返す）
func (e *Engine) AICatalogForTest() json.RawMessage {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.aiCatalog
}

// 走った時間は、刻みの遅れを上限までしか足さない（プロセスが丸ごと止まった間は、時間切れに数えない）
func TestRunStepSkipsAStall(t *testing.T) {
	t.Parallel()
	if got := runStep(runTick); got != runTick {
		t.Fatalf("runStep(%v) = %v", runTick, got)
	}
	if got := runStep(45 * time.Second); got != runTickMax {
		t.Fatalf("runStep(45s) = %v", got)
	}
}

// 止まらない追加プラグインのアクションは、待つ秒数（TimeoutSec）で打ち切って、種類 timed-out で断り、そのあともエンジンは使える。秒数が範囲の外なら bad-args
func TestStopsAnActionThatDoesNotEnd(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	b := &plugin.Bundle{Dir: "stuck", Manifest: plugin.Manifest{ID: "stuck", Engine: "index.ts"}, Engine: `
var m = globalThis.__matomezuModules["matomezu"];
module.exports.default = {
  id: "stuck",
  messages: { id: "stuck:messages", messages: { "stuck:spin": { en: "Spin" } } },
  actions: [{
    id: "stuck:spin", title: "stuck:spin", aiDescription: "", target: "book", attach: { books: true },
    args: m.z.strictObject({}),
    run: function (b) { while (true) {} }
  }]
}`}
	if _, err := e.UseAllForTest([]*plugin.Bundle{b}); err != nil {
		t.Fatal(err)
	}
	spin := onBook(Input{Actions: []BulkAction{{Action: "stuck:spin", Args: json.RawMessage(`{}`), On: &On{Book: "b1"}, Lang: "en"}}, TimeoutSec: 1}, book)
	out, err := e.Perform(spin)
	if err != nil || out.OK || out.Reason != "refused" || out.Kind != KindTimedOut || !strings.Contains(out.Detail, "timed out after 1 seconds") {
		t.Fatalf("Perform = %+v, %v", out, err)
	}
	// 打ち切ったあとの答えは、新しいエンジンと同じ（行の本文は鍵で引くので、途中で止まっても覚えが食い違わない）
	out, err = e.Perform(place("p9"))
	if err != nil || !out.OK {
		t.Fatalf("Perform after a timeout = %+v, %v", out, err)
	}
	if fresh, err := newEngine(t).Perform(place("p9")); err != nil || !reflect.DeepEqual(out, fresh) {
		t.Fatalf("Perform after a timeout = %+v, a new engine = %+v, %v", out, fresh, err)
	}
	for _, sec := range []int{-1, 61} {
		spin.TimeoutSec = sec
		if out, err := e.Perform(spin); err != nil || out.OK || out.Reason != "bad-args" {
			t.Fatalf("TimeoutSec %d: Perform = %+v, %v", sec, out, err)
		}
	}
}

// AI に見せるページ: 背景を持つタイプ（図面）のページは、背景の形の図形の情報を見せず、背景の文字だけを background に入れる。背景を持たないタイプはそのまま
func TestAIPageShowsOnlyTheTextsOfABackground(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	pageOf := func(typ string) string {
		return `{"kind":"page","id":"p1","type":"` + typ + `","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","slide":[` +
			`{"id":"s1","item":"@matomezu/slide:slide-text","x":1,"y":2,"w":300,"h":40,"props":{"text":"社外秘"}},` +
			`{"id":"s2","item":"@matomezu/slide:slide-ellipse","x":5,"y":6,"w":100,"h":60,"props":{"fill":"#f6c177","stroke":"#286983","width":3}}]}`
	}
	drawing := pageOf("@matomezu/drawing:drawing")
	out, err := e.AIPage(json.RawMessage(drawing), PageWhere{}, PartPage)
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		Slide      json.RawMessage `json:"slide"`
		Background struct {
			Texts []string `json:"texts"`
		} `json:"background"`
	}
	if err := json.Unmarshal(out, &got); err != nil || got.Slide != nil || len(got.Background.Texts) != 1 || got.Background.Texts[0] != "社外秘" {
		t.Fatalf("AIPage = %s, %v", out, err)
	}
	slide := pageOf("@matomezu/slide-page:slide")
	same, err := e.AIPage(json.RawMessage(slide), PageWhere{}, PartPage)
	if err != nil || string(same) != slide {
		t.Fatalf("AIPage of a slide page = %s, %v", same, err)
	}
}

// 読ませる部分（PagePart）がエンジンに渡る: PartBackground は背景の形だけのページを、図形の情報も含めて答える（中身は test/engine/ai-page.test.ts）。背景を持たないタイプのページは null
func TestAIPageBackgroundAnswersTheBackgroundShapes(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	page := `{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","items":[],"slide":[` +
		`{"id":"s1","item":"@matomezu/slide:slide-text","x":1,"y":2,"w":300,"h":40,"props":{"text":"社外秘"}}]}`
	out, err := e.AIPage(json.RawMessage(page), PageWhere{}, PartBackground)
	if err != nil || !strings.Contains(string(out), `"slide":[{"id":"s1"`) || !strings.Contains(string(out), `"x":1`) {
		t.Fatalf("AIPage of the background = %s, %v", out, err)
	}
	markdown := `{"kind":"page","id":"p2","type":"@matomezu/markdown:markdown","title":"M","text":"# M"}`
	none, err := e.AIPage(json.RawMessage(markdown), PageWhere{}, PartBackground)
	if err != nil || string(none) != "null" {
		t.Fatalf("AIPage of the background of a page without one = %s, %v", none, err)
	}
}

// read_records の全文は、種類の aiFull を通す: アンサー控えの写したページは、read_page と同じく背景を名前だけにする。aiFull を書かない種類は、渡したまま
func TestAIFullsShowTheReceiptPagesAsReadPageDoes(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	page := `{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","slide":[` +
		`{"id":"s1","item":"@matomezu/slide:slide-text","x":1,"y":2,"w":300,"h":40,"props":{"text":"社外秘"}}]}`
	receipt := json.RawMessage(`{"id":"s1","book":"b1","title":"相談","workroom":"r1","answers":{},"sent":[],"pages":[` + page +
		`],"openedAt":"2026-12-05T00:00:00.000Z","submittedAt":"2026-12-05T00:01:00.000Z"}`)
	fulls, err := e.AIFulls("@matomezu/base:answer-receipt", []json.RawMessage{receipt}, nil)
	if err != nil || len(fulls) != 1 {
		t.Fatalf("AIFulls = %s, %v", fulls, err)
	}
	var got struct {
		Pages []struct {
			Slide      json.RawMessage `json:"slide"`
			Background struct {
				Texts []string `json:"texts"`
			} `json:"background"`
		} `json:"pages"`
	}
	if err := json.Unmarshal(fulls[0], &got); err != nil || len(got.Pages) != 1 || got.Pages[0].Slide != nil || len(got.Pages[0].Background.Texts) != 1 {
		t.Fatalf("receipt = %s, %v", fulls[0], err)
	}
	ticket := json.RawMessage(`{"id":"t1"}`)
	same, err := e.AIFulls("@matomezu/taskboard:ticket", []json.RawMessage{ticket}, nil)
	if err != nil || len(same) != 1 || string(same[0]) != string(ticket) {
		t.Fatalf("AIFulls of a kind without aiFull = %s, %v", same, err)
	}
}

func TestAIPageOutlineListsTheTopItemsWithTheirSizes(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	page := `{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","items":[` +
		`{"id":"g1","item":"@matomezu/box:shape-group","x":0,"y":0,"w":200,"h":100,"props":{},"children":[{"id":"c1","item":"@matomezu/box:shape-box","x":1,"y":1,"w":50,"h":30,"props":{"text":"箱"}}]}]}`
	out, err := e.AIPageOutline(json.RawMessage(page), PageWhere{}, PartPage)
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		Title string `json:"title"`
		Items []struct {
			ID   string `json:"id"`
			Item string `json:"item"`
			Size int    `json:"size"`
		} `json:"items"`
	}
	if err := json.Unmarshal(out, &got); err != nil || got.Title != "P" || len(got.Items) != 1 || got.Items[0].ID != "g1" ||
		got.Items[0].Item != "@matomezu/box:shape-group" || got.Items[0].Size <= 0 || strings.Contains(string(out), "c1") {
		t.Fatalf("AIPageOutline = %s, %v", out, err)
	}
	// 背景を持つタイプのページは、目次でも背景の形を見せず、背景の文字だけにする（AIPage と同じ）
	background := `{"kind":"page","id":"p3","type":"@matomezu/drawing:drawing","title":"B","paper":"@matomezu/base:a4","orientation":"landscape","items":[],"slide":[` +
		`{"id":"s1","item":"@matomezu/slide:slide-text","x":1,"y":2,"w":300,"h":40,"props":{"text":"社外秘"}}]}`
	hidden, err := e.AIPageOutline(json.RawMessage(background), PageWhere{}, PartPage)
	if err != nil || strings.Contains(string(hidden), `"slide"`) || !strings.Contains(string(hidden), "社外秘") {
		t.Fatalf("AIPageOutline of a page with a background = %s, %v", hidden, err)
	}
	noItems := `{"kind":"page","id":"p2","type":"@matomezu/markdown:markdown","title":"M","text":"# M"}`
	same, err := e.AIPageOutline(json.RawMessage(noItems), PageWhere{}, PartPage)
	if err != nil || string(same) != noItems {
		t.Fatalf("AIPageOutline of a page without items = %s, %v", same, err)
	}
}

// UseAllForTest は追加プラグインを全部有効にして組み直す（UseFor に設定を渡さない形。ホストは UseFor を使う）
func (e *Engine) UseAllForTest(bundles []*plugin.Bundle) (ids []string, err error) {
	return e.UseFor(bundles, nil, nil, nil)
}

// 参加者のセッションが終わったときに常駐が行うアクションは、アクションの定義が役 runsWhenAIEnds で名乗る（Go は id を知らない）
func TestEndActionsAreNamedByTheDefinition(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	ids, err := e.EndActions()
	if err != nil || ids == nil || ids.Leave != "@matomezu/base:participant-remove" {
		t.Fatalf("end actions = %+v, %v", ids, err)
	}
}

// ページが 1 枚も無い書庫（書庫ホームだけ）でも、木の決まりを確かめられる
func TestChecksALibraryWithNoPages(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	home := json.RawMessage(`{"folderRole":"home","id":"library-home","lineup":[]}`)
	line, err := e.CheckLibrary([]json.RawMessage{home}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if line != (Warning{}) {
		t.Fatalf("a library of the home alone has a warning: %q", line)
	}
}

func TestLockTurnsAPanicIntoAnErrorAndFreesTheEngine(t *testing.T) {
	t.Parallel()
	e := &Engine{}
	thrown := func() (err error) {
		defer e.lock(&err)()
		panic("boom")
	}
	if err := thrown(); err == nil || err.Error() != "engine: boom" {
		t.Fatalf("err = %v", err)
	}
	if !e.mu.TryLock() {
		t.Fatal("the engine is still locked")
	}
}

// 追加プラグインを外して 0 個にすると、ビルトインプラグインだけの組に戻る（AI の一覧・warning・無効の物・warning のあるプラグインが、作ったばかりのエンジンと同じ）
func TestUsingNoAddedPluginsGoesBackToTheBuiltinAssembly(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	ai, warnings, disabled, warned := string(e.AICatalogForTest()), e.Warnings(), e.Disabled(), e.Warned()
	if ids := usePlugin(t, e, "../../test/added-plugins/ex2"); len(ids) != 1 {
		t.Fatalf("ids = %v", ids)
	}
	if _, err := e.UseFor(nil, json.RawMessage(`{}`), nil, map[string][]string{}); err != nil {
		t.Fatal(err)
	}
	if got := string(e.AICatalogForTest()); got != ai {
		t.Fatalf("the AI catalog differs from the builtin one")
	}
	if !slices.Equal(e.Warnings(), warnings) || len(e.Disabled()) != len(disabled) || !slices.Equal(e.Warned(), warned) {
		t.Fatalf("warnings = %v, disabled = %v, warned = %v; want %v, %v, %v", e.Warnings(), e.Disabled(), e.Warned(), warnings, disabled, warned)
	}
}

// 依存先だけで組めると確かめが通った物も、依存先の顔ぶれが変われば確かめ直す（通った物を覚えるのは、同じ依存先と同じコードの組だけ）
func TestACheckedPluginIsCheckedAgainWhenItsDependenciesChange(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	var bundles []*plugin.Bundle
	for _, name := range []string{"ex9", "ex14"} {
		b, err := plugin.Build("../../test/added-plugins/"+name, e.Modules())
		if err != nil {
			t.Fatal(err)
		}
		bundles = append(bundles, b)
	}
	declared := map[string][]string{"ex9": {}, "ex14": {"ex9"}}
	// 1 回目は確かめで組んだ物をそのまま使い、2 回目は確かめずに組む。どちらも同じ組になる
	var ai []string
	var warnings [][]Warning
	for range 2 {
		if _, err := e.UseFor(bundles, nil, nil, declared); err != nil {
			t.Fatal(err)
		}
		ai, warnings = append(ai, string(e.AICatalogForTest())), append(warnings, e.Warnings())
	}
	if ai[0] != ai[1] || !slices.Equal(warnings[0], warnings[1]) {
		t.Fatalf("the set assembled by the check differs from the one assembled anew: warnings %v and %v", warnings[0], warnings[1])
	}
	_, err := e.UseFor(bundles, nil, nil, map[string][]string{"ex9": {}, "ex14": {}})
	var undeclared *UndeclaredError
	if !errors.As(err, &undeclared) || undeclared.Plugin != "ex14" || !strings.Contains(err.Error(), "E326 plugin ex14:") {
		t.Fatalf("UseFor without ex9 in the dependencies of ex14 = %v", err)
	}
}
