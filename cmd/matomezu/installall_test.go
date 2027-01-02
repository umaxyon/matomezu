package main

import (
	"bytes"
	"errors"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"slices"
	"strings"
	"testing"
)

func TestStepFor(t *testing.T) {
	for _, c := range []struct {
		name                      string
		sight                     partSight
		recorded, later, updating bool
		want                      installStep
	}{
		{"no AI", sightNoAI, false, false, false, stepNothing},
		{"install adds", sightMissing, false, false, false, stepAdd},
		{"install adds what was removed", sightMissing, true, false, false, stepAdd},
		{"install refreshes", sightIn, true, false, false, stepRefresh},
		{"install leaves what is not supported yet", sightMissing, false, true, false, stepLater},
		{"update adds a new one", sightMissing, false, false, true, stepAdd},
		{"update leaves what the user removed", sightMissing, true, false, true, stepNothing},
		{"update refreshes", sightIn, false, false, true, stepRefresh},
		{"update leaves what is not supported yet", sightMissing, false, true, true, stepLater},
		{"update refreshes one not supported yet that the user added", sightIn, true, true, true, stepRefresh},
		{"disabled", sightDisabled, true, false, true, stepDisabled},
		{"unread", sightUnread, false, false, true, stepUnread},
		{"unread and not supported yet", sightUnread, false, true, true, stepLater},
	} {
		if got := stepFor(c.sight, c.recorded, c.later, c.updating); got != c.want {
			t.Errorf("%s = %v, want %v", c.name, got, c.want)
		}
	}
}

// fakeAI は、入れる先 1 つの作り物: 様子 sight と、入れたときの答え err
type fakeAI struct {
	name  string
	sight partSight
	later bool
	err   error
}

// fakeInstall は、作り物の入れる先 ais に入れ、入れた名前（update で新しくした物は +）・記録・出た文・答えを返す
func fakeInstall(updating, terminal bool, record pluginRecord, recordErr error, ais ...fakeAI) (put, known []string, out string, err error) {
	var b bytes.Buffer
	a := allInstaller{
		windows: func() []string { return nil },
		out:     &b, updating: updating, canAsk: func() bool { return terminal },
		locked:   func(run func() error) error { return run() },
		recorded: func() (pluginRecord, error) { return record, recordErr },
		record:   func(names ...string) error { known = append(known, names...); return nil },
	}
	for _, ai := range ais {
		a.targets = append(a.targets, aiTarget{
			name: ai.name, title: strings.ToUpper(ai.name), typed: ai.name, later: ai.later,
			sight: func() (partSight, error) {
				if ai.sight == sightUnread {
					return ai.sight, errors.New("broken list")
				}
				return ai.sight, nil
			},
			put: func(updating bool) error {
				if updating {
					put = append(put, ai.name+"+")
				} else {
					put = append(put, ai.name)
				}
				return ai.err
			},
		})
	}
	err = a.run()
	return put, known, b.String(), err
}

func TestInstallAllGoesOnAfterAFailure(t *testing.T) {
	put, known, out, err := fakeInstall(false, true, pluginRecord{}, nil,
		fakeAI{name: "a", sight: sightMissing},
		fakeAI{name: "b", sight: sightMissing, err: errors.New("no network")},
		fakeAI{name: "c", sight: sightMissing, err: notAllowed{errors.New("no")}},
		fakeAI{name: "d", sight: sightDisabled},
		fakeAI{name: "e", sight: sightIn},
		fakeAI{name: "f", sight: sightMissing, later: true},
		fakeAI{name: "g", sight: sightNoAI},
	)
	if err == nil || !strings.HasSuffix(err.Error(), "installed in: B (see above)") {
		t.Errorf("err = %v", err)
	}
	if want := []string{"a", "b", "c", "e"}; !slices.Equal(put, want) {
		t.Errorf("put %v, want %v", put, want)
	}
	// 失敗した b は残さない（次の update で試す）。断った c は残す
	if want := []string{"a", "c", "d", "e"}; !slices.Equal(known, want) {
		t.Errorf("recorded %v, want %v", known, want)
	}
	for _, want := range []string{
		"Found: A, B, C, D, E\nNot supported yet: F\n",
		"B: failed: no network\n",
		"\nResult\n" +
			"  A  installed\n" +
			"  B  failed     Try again: matomezu plugin install b\n" +
			"  C  skipped    To add it: matomezu plugin install c\n" +
			"  D  disabled   To use it: matomezu plugin enable d\n" +
			"  E  installed\n" +
			"Open a new session in each AI.\n",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("%q is missing:\n%s", want, out)
		}
	}
}

// 断った・訊けなかった・無効だけなら、失敗で終わらない
func TestInstallAllSucceedsWithoutFailures(t *testing.T) {
	if _, _, out, err := fakeInstall(false, true, pluginRecord{}, nil,
		fakeAI{name: "a", sight: sightMissing, err: notAllowed{errors.New("no")}}, fakeAI{name: "b", sight: sightDisabled}); err != nil || strings.Contains(out, "Open a new session") {
		t.Errorf("err = %v, out %s", err, out)
	}
}

func TestInstallAllFailsWhenNoAIIsFound(t *testing.T) {
	ais := []fakeAI{{name: "a", sight: sightNoAI}, {name: "b", sight: sightMissing, later: true}}
	_, _, out, err := fakeInstall(false, true, pluginRecord{}, nil, ais...)
	if err == nil || strings.Contains(err.Error(), "Muse") || !strings.Contains(out, "Not supported yet: B") {
		t.Errorf("err = %v, out %q", err, out)
	}
	if _, _, out, err := fakeInstall(true, true, pluginRecord{}, nil, ais...); err != nil || out != "" {
		t.Errorf("update: err = %v, out %q", err, out)
	}
}

func TestUpdateAddsOnlyNewAIs(t *testing.T) {
	put, known, out, err := fakeInstall(true, true, pluginRecord{Known: []string{"removed", "old"}}, nil,
		fakeAI{name: "old", sight: sightIn},
		fakeAI{name: "unrecorded", sight: sightIn},
		fakeAI{name: "removed", sight: sightMissing},
		fakeAI{name: "new", sight: sightMissing},
		fakeAI{name: "later", sight: sightMissing, later: true},
	)
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"old+", "unrecorded+", "new"}; !slices.Equal(put, want) {
		t.Errorf("put %v, want %v", put, want)
	}
	if want := []string{"old", "unrecorded", "new"}; !slices.Equal(known, want) {
		t.Errorf("recorded %v, want %v", known, want)
	}
	if !strings.HasPrefix(out, "New on this computer: NEW\n") || !strings.Contains(out, "To remove it from one: matomezu plugin remove") || strings.Contains(out, "LATER") || strings.Contains(out, "Result") {
		t.Errorf("out = %s", out)
	}
}

// WSL で Windows の側にだけ AI があれば、どこで打つかを伝える
func TestInstallAllPointsAtWindows(t *testing.T) {
	a := allInstaller{out: io.Discard, recorded: func() (pluginRecord, error) { return pluginRecord{}, nil }, windows: func() []string { return []string{"Codex"} }}
	if err := a.run(); err == nil || !strings.Contains(err.Error(), "On Windows: Codex.") || !strings.Contains(err.Error(), "in a Windows terminal") {
		t.Errorf("err = %v", err)
	}
}

// 答えない AI を 2 度待たない
func TestInstallAllAsksAnUnreadableAIOnce(t *testing.T) {
	asked := 0
	a := allInstaller{
		out: io.Discard, updating: true,
		recorded: func() (pluginRecord, error) { return pluginRecord{}, nil },
		targets: []aiTarget{{name: "a", title: "A", sight: func() (partSight, error) {
			asked++
			return sightUnread, errors.New("no answer")
		}}},
	}
	if err := a.run(); err == nil || asked != 1 {
		t.Errorf("asked %d times, err %v", asked, err)
	}
}

// ほかの AI の番の間に別の端末が外した物には、入れ直さない
func TestUpdateDecidesAgainInTheLock(t *testing.T) {
	sight, record := sightIn, pluginRecord{}
	var put []string
	a := allInstaller{
		out: io.Discard, updating: true, canAsk: func() bool { return true },
		locked:   func(run func() error) error { return run() },
		recorded: func() (pluginRecord, error) { return record, nil },
		record:   func(...string) error { return nil },
		targets: []aiTarget{
			{name: "first", sight: func() (partSight, error) { return sightIn, nil }, put: func(bool) error {
				put = append(put, "first")
				sight, record = sightMissing, pluginRecord{Known: []string{"second"}}
				return nil
			}},
			{name: "second", sight: func() (partSight, error) { return sight, nil }, put: func(bool) error {
				put = append(put, "second")
				return nil
			}},
		},
	}
	if err := a.run(); err != nil || !slices.Equal(put, []string{"first"}) {
		t.Errorf("put %v, err %v", put, err)
	}
}

// 名前を付けた install は、片方を断っても、もう片方に入れる。1 つも無ければ、無い訳を返す
func TestPutFound(t *testing.T) {
	missing := errors.New("grok was not found")
	target := func(name string, s partSight) aiTarget {
		return aiTarget{name: name, sight: func() (partSight, error) { return s, nil }, put: func(bool) error { return missing }}
	}
	for _, c := range []struct {
		name          string
		terminal, app partSight
		want          []string
	}{
		{"both", sightMissing, sightMissing, []string{"terminal", "app"}},
		{"only the app", sightNoAI, sightMissing, []string{"app"}},
		{"nothing", sightNoAI, sightNoAI, nil},
	} {
		var put []string
		err := putFound([]aiTarget{target("terminal", c.terminal), target("app", c.app)}, func(t aiTarget, _ partSight) error {
			put = append(put, t.name)
			if t.name == "terminal" {
				return notAllowed{errors.New("no")}
			}
			return nil
		})
		if !slices.Equal(put, c.want) || errors.Is(err, missing) != (c.want == nil) {
			t.Errorf("%s: put %v, err %v", c.name, put, err)
		}
	}
}

func TestFindOnPathSkipsOtherOS(t *testing.T) {
	windows, linux := t.TempDir(), t.TempDir()
	name := "ai"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	for _, dir := range []string{windows, linux} {
		if err := os.WriteFile(filepath.Join(dir, name), nil, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("PATH", windows+string(os.PathListSeparator)+linux)
	skipped, err := filepath.EvalSymlinks(windows)
	if err != nil {
		t.Fatal(err)
	}
	got := findOnPath("ai", func(real string) bool { return strings.HasPrefix(real, skipped) })
	if len(got) != 1 || filepath.Dir(got[0]) != linux {
		t.Errorf("found %v, want the one in %s", got, linux)
	}
}

// 画面からの更新では訊けない。入れずに続け、記録もしない（端末からの update が訊く）。前から入っている物は、新しくできなくても記録する
func TestUpdateWithoutATerminal(t *testing.T) {
	put, known, _, err := fakeInstall(true, false, pluginRecord{}, nil,
		fakeAI{name: "asks", sight: sightMissing, err: notAllowed{errors.New("cannot ask")}},
		fakeAI{name: "old", sight: sightIn, err: errors.New("locked")},
	)
	if err == nil || !slices.Equal(put, []string{"asks", "old+"}) || !slices.Equal(known, []string{"old"}) {
		t.Errorf("put %v, recorded %v, err %v", put, known, err)
	}
}

// 記録か、入っているかを読めなければ、外した物に入れてしまわないよう足さず、失敗に数える
func TestUpdateAddsNothingItCannotTell(t *testing.T) {
	put, _, _, err := fakeInstall(true, true, pluginRecord{}, errors.New("broken"),
		fakeAI{name: "old", sight: sightIn}, fakeAI{name: "new", sight: sightMissing})
	if err == nil || !slices.Equal(put, []string{"old+"}) {
		t.Errorf("broken record: put %v, err %v", put, err)
	}
	if _, known, out, _ := fakeInstall(true, true, pluginRecord{}, errors.New("broken"), fakeAI{name: "old", sight: sightIn}); len(known) != 0 || strings.Contains(out, "failed") {
		t.Errorf("broken record: recorded %v, out %s", known, out)
	}
	put, known, _, err := fakeInstall(true, true, pluginRecord{}, nil, fakeAI{name: "a", sight: sightUnread})
	if err == nil || len(put)+len(known) != 0 {
		t.Errorf("unread: put %v, recorded %v, err %v", put, known, err)
	}
}

func TestRecordPlugins(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("MATOMEZU_HOME", dir)
	if r, err := readPluginRecord(); err != nil || len(r.Known) != 0 {
		t.Fatalf("before: %+v, %v", r, err)
	}
	// 新しい版が書いた、知らない名前も残す
	if err := os.WriteFile(filepath.Join(dir, "client-plugins.json"), []byte(`{"known":["future"]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, names := range [][]string{{"codex"}, {"codex", "grok"}} {
		if err := recordPlugins(names...); err != nil {
			t.Fatal(err)
		}
	}
	if r, err := readPluginRecord(); err != nil || !reflect.DeepEqual(r.Known, []string{"future", "codex", "grok"}) {
		t.Fatalf("after: %+v, %v", r, err)
	}
}

// 外した AI は記録に残る。全部を外したときは、ここに無い AI と、まだ対応を始めていない AI は残さない（あとの update で入る）
func TestRemovedTargets(t *testing.T) {
	here := func(names ...string) func(aiClient) bool {
		return func(c aiClient) bool { return slices.Contains(names, c.name) }
	}
	for _, c := range []struct {
		name string
		want map[string]bool
		got  []string
	}{
		{"all", nil, []string{"claude-code", "codex"}},
		{"grok", map[string]bool{"grok": true}, []string{"grok", "grok-app"}},
		{"muse", map[string]bool{"muse": true}, []string{"muse"}},
	} {
		if got := removedTargets(c.want, here("claude-code", "codex", "muse"), here()); !slices.Equal(got, c.got) {
			t.Errorf("%s: %v, want %v", c.name, got, c.got)
		}
	}
	if got := removedTargets(nil, here(), here("grok")); !slices.Equal(got, []string{"grok-app"}) {
		t.Errorf("only the app: %v", got)
	}
}

func TestPartsSight(t *testing.T) {
	for _, c := range []struct {
		name                       string
		found, installed, unopened bool
		want                       partSight
	}{
		{"no program", false, true, false, sightNoAI},
		{"installed", true, true, false, sightIn},
		{"settings that cannot be opened", true, false, true, sightUnread},
		{"missing", true, false, false, sightMissing},
	} {
		p := configParts{installed: func() bool { return c.installed }, unopened: func() bool { return c.unopened }}
		got, _ := p.sight(func(string) (string, error) {
			if c.found {
				return "/bin/x", nil
			}
			return "", errors.New("not found")
		}, "x")
		if got != c.want {
			t.Errorf("%s = %v, want %v", c.name, got, c.want)
		}
	}
}
