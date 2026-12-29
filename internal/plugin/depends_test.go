package plugin

import (
	"reflect"
	"testing"
)

func mf(id, version string, deps map[string]string) Manifest {
	return Manifest{ID: id, Version: version, Dependencies: deps}
}

func offOf(ids ...string) func(string) bool {
	return func(id string) bool {
		for _, o := range ids {
			if o == id {
				return true
			}
		}
		return false
	}
}

// 依存先が足りない訳の表: 無い・無効・版が合わない・輪・推移的に止まる
func TestUnsatisfiedDependencies(t *testing.T) {
	parts := mf("parts", "1.2.0", nil)
	oldParts := Unmet{Kind: UnmetVersion, Dependency: "parts", Range: "^2.0.0", Version: "1.2.0"}
	cases := []struct {
		name string
		ms   []Manifest
		off  []string
		want map[string][]Unmet
	}{
		{"all fit", []Manifest{parts, mf("lane", "0.1.0", map[string]string{"parts": "^1.0.0"})}, nil, map[string][]Unmet{}},
		{"missing", []Manifest{mf("lane", "0.1.0", map[string]string{"parts": "^1.0.0"})}, nil,
			map[string][]Unmet{"lane": {{Kind: UnmetMissing, Dependency: "parts"}}}},
		{"off", []Manifest{parts, mf("lane", "0.1.0", map[string]string{"parts": "^1.0.0"})}, []string{"parts"},
			map[string][]Unmet{"lane": {{Kind: UnmetOff, Dependency: "parts"}}}},
		{"version", []Manifest{parts, mf("lane", "0.1.0", map[string]string{"parts": "^2.0.0"})}, nil,
			map[string][]Unmet{"lane": {{Kind: UnmetVersion, Dependency: "parts", Range: "^2.0.0", Version: "1.2.0"}}}},
		{"a prerelease does not fit a plain range", []Manifest{mf("parts", "1.3.0-beta.1", nil), mf("lane", "0.1.0", map[string]string{"parts": "^1.0.0"})}, nil,
			map[string][]Unmet{"lane": {{Kind: UnmetVersion, Dependency: "parts", Range: "^1.0.0", Version: "1.3.0-beta.1"}}}},
		{"transitive", []Manifest{
			mf("lane", "0.1.0", map[string]string{"parts": "^1.0.0"}),
			mf("board", "1.0.0", map[string]string{"lane": "*"}),
		}, nil, map[string][]Unmet{
			"lane":  {{Kind: UnmetMissing, Dependency: "parts"}},
			"board": {{Kind: UnmetOff, Dependency: "lane", Causes: []Cause{{Plugin: "lane", Unmet: Unmet{Kind: UnmetMissing, Dependency: "parts"}}}}},
		}},
		{"the user's off has no reason", []Manifest{mf("lane", "0.1.0", map[string]string{"parts": "^1.0.0"})}, []string{"lane"}, map[string][]Unmet{}},
		{"cycle", []Manifest{
			mf("a", "1.0.0", map[string]string{"b": "*"}),
			mf("b", "1.0.0", map[string]string{"a": "*"}),
			mf("c", "1.0.0", map[string]string{"a": "*"}),
			parts,
		}, nil, map[string][]Unmet{
			"a": {{Kind: UnmetCycle}},
			"b": {{Kind: UnmetCycle}},
			"c": {{Kind: UnmetOff, Dependency: "a", Causes: []Cause{{Plugin: "a", Unmet: Unmet{Kind: UnmetCycle}}}}},
		}},
		{"a dependency stopped later is listed too", []Manifest{
			mf("a", "1.0.0", map[string]string{"m": "*", "z": "*"}),
			mf("z", "1.0.0", map[string]string{"q": "*"}),
		}, nil, map[string][]Unmet{
			"a": {{Kind: UnmetMissing, Dependency: "m"}, {Kind: UnmetOff, Dependency: "z", Causes: []Cause{{Plugin: "z", Unmet: Unmet{Kind: UnmetMissing, Dependency: "q"}}}}},
			"z": {{Kind: UnmetMissing, Dependency: "q"}},
		}},
		{"the causes come from the end of the chain, each once", []Manifest{
			mf("top", "1.0.0", map[string]string{"left": "*", "right": "*"}),
			mf("upper", "1.0.0", map[string]string{"top": "*"}),
			mf("left", "1.0.0", map[string]string{"base": "*"}),
			mf("right", "1.0.0", map[string]string{"base": "*", "quiet": "*"}),
			mf("base", "1.0.0", map[string]string{"parts": "^2.0.0"}),
			mf("quiet", "1.0.0", nil),
			parts,
		}, []string{"quiet"}, map[string][]Unmet{
			"base":  {oldParts},
			"left":  {{Kind: UnmetOff, Dependency: "base", Causes: []Cause{{Plugin: "base", Unmet: oldParts}}}},
			"right": {{Kind: UnmetOff, Dependency: "base", Causes: []Cause{{Plugin: "base", Unmet: oldParts}}}, {Kind: UnmetOff, Dependency: "quiet"}},
			"top": {
				{Kind: UnmetOff, Dependency: "left", Causes: []Cause{{Plugin: "base", Unmet: oldParts}}},
				{Kind: UnmetOff, Dependency: "right", Causes: []Cause{{Plugin: "base", Unmet: oldParts}, {Plugin: "right", Unmet: Unmet{Kind: UnmetOff, Dependency: "quiet"}}}},
			},
			"upper": {{Kind: UnmetOff, Dependency: "top", Causes: []Cause{{Plugin: "base", Unmet: oldParts}, {Plugin: "right", Unmet: Unmet{Kind: UnmetOff, Dependency: "quiet"}}}}},
		}},
		{"every unmet dependency", []Manifest{parts, mf("lane", "0.1.0", map[string]string{"parts": "^1.0.0", "glue": "*", "zz": "*"})}, []string{"parts"},
			map[string][]Unmet{"lane": {{Kind: UnmetMissing, Dependency: "glue"}, {Kind: UnmetOff, Dependency: "parts"}, {Kind: UnmetMissing, Dependency: "zz"}}}},
	}
	for _, c := range cases {
		if got := Unsatisfied(c.ms, offOf(c.off...)); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: got %+v, want %+v", c.name, got, c.want)
		}
	}
}

func TestRefusesABuiltinDependency(t *testing.T) {
	m := mf("lane", "0.1.0", map[string]string{"@matomezu/box": "*"})
	if err := BuiltinDependency(m, func(id string) bool { return id == "@matomezu/box" }); err == nil {
		t.Fatal("a built-in dependency was not refused")
	}
	if err := BuiltinDependency(m, func(string) bool { return false }); err != nil {
		t.Fatal(err)
	}
}

// 起動は依存先を先に足す。依存の無い物どうしは元の順
func TestDependencyOrder(t *testing.T) {
	b := func(id string, deps ...string) *Bundle {
		m := map[string]string{}
		for _, d := range deps {
			m[d] = "*"
		}
		return &Bundle{Manifest: mf(id, "1.0.0", m)}
	}
	ids := func(bs []*Bundle) []string {
		var out []string
		for _, x := range bs {
			out = append(out, x.Manifest.ID)
		}
		return out
	}
	got := ids(DependencyOrder([]*Bundle{b("board", "lane"), b("x"), b("lane", "parts", "gone"), b("parts")}))
	if want := []string{"parts", "lane", "board", "x"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("order = %v, want %v", got, want)
	}
	if got := ids(DependencyOrder([]*Bundle{b("a", "b"), b("b", "a")})); len(got) != 2 {
		t.Fatalf("a cycle lost a plugin: %v", got)
	}
}

// 版の範囲は npm と同じ書き方: ^・~・空白の AND・||・ハイフン・x・プレリリース
func TestVersionRanges(t *testing.T) {
	cases := []struct {
		version, r string
		want       bool
	}{
		{"1.2.3", "^1.2.0", true}, {"2.0.0", "^1.2.0", false}, {"0.2.5", "^0.2.0", true}, {"0.3.0", "^0.2.0", false},
		{"1.2.9", "~1.2.0", true}, {"1.3.0", "~1.2.0", false},
		{"1.5.0", ">=1.2.0 <2.0.0", true}, {"2.0.0", ">=1.2.0 <2.0.0", false},
		{"3.1.0", "^1.0.0 || ^3.0.0", true}, {"2.1.0", "^1.0.0 || ^3.0.0", false},
		{"1.4.0", "1.2.0 - 1.5.0", true}, {"1.6.0", "1.2.0 - 1.5.0", false},
		{"1.9.0", "1.x", true}, {"2.0.0", "1.x", false}, {"7.0.0", "*", true},
		{"1.2.0", "1.2.0", true}, {"1.2.1", "1.2.0", false},
		{"1.3.0-beta.2", "^1.3.0-beta.1", true}, {"1.3.0-beta.1", "^1.2.0", false},
	}
	for _, c := range cases {
		if got := fits(c.version, c.r); got != c.want {
			t.Errorf("%s in %q: got %v, want %v", c.version, c.r, got, c.want)
		}
	}
}

// 確かめる組: 依存先を推移的に入れ、依存先が入っていない・版が合わない・輪の物（自分か依存先）は確かめない
func TestClosures(t *testing.T) {
	ms := []Manifest{
		mf("parts", "1.0.0", nil),
		mf("lane", "1.0.0", map[string]string{"parts": "*"}),
		mf("board", "1.0.0", map[string]string{"lane": "*"}),
		mf("odd", "1.0.0", map[string]string{"gone": "*"}),
		mf("top", "1.0.0", map[string]string{"odd": "*"}),
	}
	got := Closures(ms)
	want := map[string][]string{"parts": {}, "lane": {"parts"}, "board": {"lane", "parts"}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("closures = %v, want %v", got, want)
	}
}
