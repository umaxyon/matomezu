package firewall

import "testing"

// 出力は macOS 27 の socketfilterfw が出した物
const listApps = `Total number of apps = 3
1 : /Users/u/.matomezu/bin/0.0.0-lab.261123075645/matomezu
             (Block incoming connections)
2 : /Applications/Google Chrome.app
             (Allow incoming connections)
3 : /usr/bin/python3
             (Allow incoming connections)
`

func TestParseMacGlobal(t *testing.T) {
	for _, c := range []struct {
		out                   string
		enabled, blockAll, ok bool
	}{
		{"Firewall is enabled. (State = 1)", true, false, true},
		{"Firewall is disabled. (State = 0)", false, false, true},
		{"Firewall is blocking all non-essential incoming connections. (State = 2)", true, true, true},
		{"something else", false, false, false},
	} {
		e, b, ok := ParseMacGlobal(c.out)
		if e != c.enabled || b != c.blockAll || ok != c.ok {
			t.Errorf("%q: got %v %v %v", c.out, e, b, ok)
		}
	}
}

func TestParseMacBlockAll(t *testing.T) {
	if on, ok := ParseMacBlockAll("Firewall has block all state set to enabled."); !on || !ok {
		t.Error("enabled")
	}
	if on, ok := ParseMacBlockAll("Firewall has block all state set to disabled."); on || !ok {
		t.Error("disabled")
	}
	if _, ok := ParseMacBlockAll(""); ok {
		t.Error("empty")
	}
}

func TestParseMacApps(t *testing.T) {
	apps := ParseMacApps(listApps)
	want := []MacApp{
		{"/Users/u/.matomezu/bin/0.0.0-lab.261123075645/matomezu", true},
		{"/Applications/Google Chrome.app", false},
		{"/usr/bin/python3", false},
	}
	if len(apps) != len(want) {
		t.Fatalf("got %v", apps)
	}
	for i := range want {
		if apps[i] != want[i] {
			t.Errorf("%d: got %v, want %v", i, apps[i], want[i])
		}
	}
}

func TestDecideMac(t *testing.T) {
	apps := ParseMacApps(listApps)
	self := func(p string) bool { return p == apps[0].Path }
	other := func(string) bool { return false }
	for _, c := range []struct {
		name string
		r    MacReading
		is   func(string) bool
		want MacState
	}{
		{"off", MacReading{Enabled: false, BlockAll: true, Apps: apps}, self, ""},
		{"block all", MacReading{Enabled: true, BlockAll: true}, other, MacBlockAll},
		{"own row blocked", MacReading{Enabled: true, Apps: apps}, self, MacBlocked},
		{"blocked row is not matomezu", MacReading{Enabled: true, Apps: apps}, other, ""},
		{"no rows", MacReading{Enabled: true}, self, ""},
	} {
		if got := DecideMac(c.r, c.is); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}

func TestSameMacApp(t *testing.T) {
	idents := map[string]string{"/a/matomezu": "matomezu", "/b/tool": "a.out", "/c/other": "other"}
	identOf := func(p string) (string, bool) { id, ok := idents[p]; return id, ok }
	for _, c := range []struct {
		path, self string
		want       bool
	}{
		{"/a/matomezu", "matomezu", true},
		{"/b/tool", "a.out", true}, // 識別子が同じほかの Go の道具の行も、matomezu を止める
		{"/c/other", "matomezu", false},
		{"/gone/0.0.0/matomezu", "matomezu", false}, // もう無い場所は、名前が matomezu でも分からないので同じとしない
		{"/gone/tool", "matomezu", false},
		{"/a/matomezu", "", false}, // 自分の識別子が読めなければ同じとしない
	} {
		if got := SameMacApp(c.path, c.self, identOf); got != c.want {
			t.Errorf("%s (self %q): got %v", c.path, c.self, got)
		}
	}
}
