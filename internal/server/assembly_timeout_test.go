package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
	"github.com/umaxyon/matomezu/internal/storage"
)

// shortLimit は、終わらない計算を打ち切るまでの時間。ふつうの組む計算が越えないよう、これを使うテストは、ほかのテストと並べない（中の組だけを並べる）
const shortLimit = 10 * time.Second

// changedPlugin は、見本の追加プラグイン name を変換し、コードの from を to に替えた物（from が空なら、入口のコードを to だけにする）
func changedPlugin(t *testing.T, eng *engine.Engine, name, from, to string) *plugin.Bundle {
	t.Helper()
	b, err := plugin.Build("../../test/added-plugins/"+name, eng.Modules())
	if err != nil {
		t.Fatal(err)
	}
	if from == "" {
		b.Engine = to
		return b
	}
	if !strings.Contains(b.Engine, from) {
		t.Fatalf("%s has no %q", name, from)
	}
	b.Engine = strings.Replace(b.Engine, from, to, 1)
	return b
}

// 組む計算か、組んだあとにデータを確かめる計算が終わらない追加プラグインがあっても、常駐は立ち、動いている間の組み直しも終わる。
// その追加プラグインだけを無効に戻して訳を残し、ほかの追加プラグインは有効のまま
func TestAPluginThatDoesNotEndIsTurnedOff(t *testing.T) {
	serial(t, "ふつうの組む計算が、短い時間切れ shortLimit を越えないようにする")
	const forever = "while (true) {}"
	// 組む途中にも作例のページで holds を呼ぶので、ブックのページ p1 でだけ終わらない
	cases := []struct {
		name, plugin, from, to string
		in                     timedOutIn
	}{
		{"the entry file", "ex8", "", forever, timedOutAssembly},
		{"the check of a page", "ex8", "duplicatesPages: true", "duplicatesPages: true, holds: function (p) { while (p.id === 'p1') {} return true }", timedOutData},
		{"the index key of a record", "ex13", `type: "number", of: `, `type: "number", of: true ? function () { ` + forever + ` } : `, timedOutData},
	}
	for _, c := range cases {
		for _, atStart := range []bool{true, false} {
			t.Run(fmt.Sprintf("%s, at the start %v", c.name, atStart), func(t *testing.T) {
				t.Parallel()
				eng := testEngine(t)
				store := joinStore(t)
				putBook(t, store, `{"id":"b1","title":"B1","lineup":[{"kind":"page","id":"p1","type":"ex8:deck","title":"P","paper":"@matomezu/base:a4","orientation":"portrait","cards":["a"]}]}`)
				if err := store.Apply(storage.Batch{Records: []storage.RecordWrite{{Subject: "ex13:memo", ID: "m1", Body: json.RawMessage(`{"id":"m1","board":"x","text":"t","order":1}`)}}}); err != nil {
					t.Fatal(err)
				}
				both := `["ex9","` + c.plugin + `"]`
				if atStart {
					if err := store.Apply(storage.Batch{Settings: &storage.UserBody{User: user, Body: json.RawMessage(`{"` + enabledPluginsSetting + `":` + both + `}`)}}); err != nil {
						t.Fatal(err)
					}
				}
				eng.SetLimitForTest(shortLimit)
				h, err := NewHub(store, eng, changedPlugin(t, eng, "ex9", " ", " "), changedPlugin(t, eng, c.plugin, c.from, c.to))
				if err != nil {
					t.Fatal(err)
				}
				if !atStart {
					enablePlugins(t, h, both)
				}
				p := h.PluginProblems()
				if on := pluginStates(h); !on["ex9"] || on[c.plugin] || !slices.Equal(enabledIDs(t, h), []string{"ex9"}) {
					t.Fatalf("on = %v, enabled = %v", on, enabledIDs(t, h))
				}
				if len(p.TimedOut) != 1 || p.TimedOut[c.plugin] != c.in || !strings.Contains(p.Failed[c.plugin], engine.ErrTimedOut.Error()) {
					t.Fatalf("timedOut = %v, failed = %v", p.TimedOut, p.Failed)
				}
				if !slices.ContainsFunc(warningTexts(h), func(l string) bool { return strings.HasPrefix(l, "W037 "+c.plugin) }) {
					t.Fatalf("warnings = %v", warningTexts(h))
				}
			})
		}
	}
}

// 有効のまま入れ替えた新しい版で、データを確かめる計算が終わらないとき。まだデータを新しい版に移し替えていなければ、前の版に戻して断り、
// 有効の設定も、レコードも残す。もう移し替えていれば、前の版では読めないので、戻さずに新しい版を無効のまま残す
func TestAReplacementThatDoesNotEnd(t *testing.T) {
	serial(t, "ふつうの組む計算が、短い時間切れ shortLimit を越えないようにする")
	const never = "function () { while (true) {} }"
	const secondTime = "(() => { let n = 0; return () => { while (n > 0) {} n++; return 1 } })()"
	for _, c := range []struct {
		name, of string
		moved    bool
	}{{"before the data is moved", never, false}, {"after the data is moved", secondTime, true}} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			eng := testEngine(t)
			store := joinStore(t)
			if err := store.Apply(storage.Batch{
				Records:  []storage.RecordWrite{{Subject: "ex13:memo", ID: "m1", Body: json.RawMessage(`{"id":"m1","board":"x","text":"t","order":1}`)}},
				Settings: &storage.UserBody{User: user, Body: json.RawMessage(`{"` + enabledPluginsSetting + `":["ex13"]}`)},
			}); err != nil {
				t.Fatal(err)
			}
			h, err := NewHub(store, eng, changedPlugin(t, eng, "ex13", " ", " "))
			if err != nil {
				t.Fatal(err)
			}
			eng.SetLimitForTest(shortLimit)
			next := changedPlugin(t, eng, "ex13", `type: "number", of: `, `type: "number", of: true ? `+c.of+` : `)
			const described = `aiDescription: "A short memo on a board.`
			if !strings.Contains(next.Engine, described) {
				t.Fatalf("ex13 has no %q", described)
			}
			next.Engine = strings.Replace(next.Engine, described, "version: 2, migrate: { 1: (m) => m }, "+described, 1)
			h.mu.Lock()
			err = h.replacePluginOn(next)
			used, kept := h.plugins[0], len(h.recordTables["ex13:memo"])
			h.mu.Unlock()
			failed := h.PluginProblems().Failed["ex13"]
			if c.moved {
				if err != nil || used != next || pluginStates(h)["ex13"] || len(enabledIDs(t, h)) != 0 || failed == "" {
					t.Fatalf("err = %v, the new one is used = %v, on = %v, enabled = %v, failed = %q", err, used == next, pluginStates(h), enabledIDs(t, h), failed)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), "the installed one stays") {
				t.Fatalf("err = %v", err)
			}
			if used == next || !pluginStates(h)["ex13"] || !slices.Equal(enabledIDs(t, h), []string{"ex13"}) || failed != "" || kept != 1 {
				t.Fatalf("on = %v, enabled = %v, failed = %q, records = %d", pluginStates(h), enabledIDs(t, h), failed, kept)
			}
		})
	}
}

// 前から組めなかった追加プラグインの訳は、ほかの追加プラグインを無効に戻しても残る
func TestATimeoutKeepsTheReasonsOfTheOthers(t *testing.T) {
	serial(t, "ふつうの組む計算が、短い時間切れ shortLimit を越えないようにする")
	eng := testEngine(t)
	store := joinStore(t)
	if err := store.Apply(storage.Batch{
		Records:  []storage.RecordWrite{{Subject: "ex13:memo", ID: "m1", Body: json.RawMessage(`{"id":"m1","board":"x","text":"t","order":1}`)}},
		Settings: &storage.UserBody{User: user, Body: json.RawMessage(`{"` + enabledPluginsSetting + `":["ex9","ex13"]}`)},
	}); err != nil {
		t.Fatal(err)
	}
	eng.SetLimitForTest(shortLimit)
	h, err := NewHub(store, eng,
		changedPlugin(t, eng, "ex9", "", `throw new Error("broken")`),
		changedPlugin(t, eng, "ex13", `type: "number", of: `, `type: "number", of: true ? function () { while (true) {} } : `))
	if err != nil {
		t.Fatal(err)
	}
	p := h.PluginProblems()
	if len(p.Failed) != 2 || len(p.TimedOut) != 1 || p.TimedOut["ex13"] != timedOutData || len(enabledIDs(t, h)) != 0 {
		t.Fatalf("failed = %v, timedOut = %v, enabled = %v", p.Failed, p.TimedOut, enabledIDs(t, h))
	}
}

// どの追加プラグインの計算か分からない時間切れは、止めずに続ける。ほかの失敗は返す
func TestATimeoutOfNoPluginGoesOn(t *testing.T) {
	t.Parallel()
	if err := goOnPastTimeout(fmt.Errorf("engine: %w", engine.ErrTimedOut), nil); err != nil {
		t.Errorf("a timeout of no plugin = %v", err)
	}
	if err := goOnPastTimeout(errors.New("broken"), nil); err == nil {
		t.Error("a failure that is not a timeout is passed over")
	}
}
