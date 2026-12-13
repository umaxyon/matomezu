package plugin

import "testing"

// 打った文は、http(s):// で始まれば URL、場所の形か在る場所なら場所、ほかは npm の名前
func TestSourceFromText(t *testing.T) {
	t.Parallel()
	exists := func(p string) bool { return p == "here" }
	for text, want := range map[string]Source{
		" https://example.com/a.zip ": {Kind: OriginURL, URL: "https://example.com/a.zip"},
		"HTTP://localhost/a.tgz":      {Kind: OriginURL, URL: "HTTP://localhost/a.tgz"},
		"/home/me/hello":              {Kind: OriginPath, Path: "/home/me/hello"},
		"./hello":                     {Kind: OriginPath, Path: "./hello"},
		"~/hello":                     {Kind: OriginPath, Path: "~/hello"},
		`C:\Users\me\hello`:           {Kind: OriginPath, Path: `C:\Users\me\hello`},
		"here":                        {Kind: OriginPath, Path: "here"},
		"@you/hello@1.2.0":            {Kind: OriginNpm, Spec: "@you/hello@1.2.0"},
		"hello":                       {Kind: OriginNpm, Spec: "hello"},
	} {
		if got := SourceFromText(text, exists); got != want {
			t.Errorf("%q = %+v, want %+v", text, got, want)
		}
	}
}

// 同梱プラグインから入れた物どうしは同じ所から来たと見て、ほかの種類とは同じと見ない
func TestSameBundled(t *testing.T) {
	t.Parallel()
	bundled := Origin{Kind: OriginBundled}
	if !bundled.Same(Origin{Kind: OriginBundled}) {
		t.Error("two bundled origins are not the same")
	}
	for _, other := range []Origin{{Kind: OriginPath, Path: "/a"}, {Kind: OriginNpm, Registry: "r/", Name: "a"}, {Kind: OriginUpload}} {
		if bundled.Same(other) || other.Same(bundled) {
			t.Errorf("bundled is the same as %+v", other)
		}
	}
}
