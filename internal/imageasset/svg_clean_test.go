package imageasset

import "testing"

func TestCleanSVG(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ name, in, want string }{
		{"script", `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="1"/></svg>`,
			`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><rect width="1"></rect></svg>`},
		{"event attributes", `<svg xmlns="http://www.w3.org/2000/svg" onload="x()"><circle r="2" onclick="y()"/></svg>`,
			`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><circle r="2"></circle></svg>`},
		{"foreignObject and its contents", `<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject></svg>`,
			`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"></svg>`},
		{"animation that rewrites href", `<svg xmlns="http://www.w3.org/2000/svg"><a><animate attributeName="href" to="javascript:x()"/></a></svg>`,
			`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"></svg>`},
		{"outside href", `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="http://x/a.svg#b"/><use href="#c"/></svg>`,
			`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><use></use><use href="#c"></use></svg>`},
		{"image element", `<svg xmlns="http://www.w3.org/2000/svg"><image href="http://x/a.png"/></svg>`,
			`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"></svg>`},
		{"url to outside in an attribute", `<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(http://x/#g)" stroke="url(#g)"/></svg>`,
			`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><rect stroke="url(#g)"></rect></svg>`},
		{"style attribute loading from outside", `<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url('http://x/a')"/><rect style="fill:red"/></svg>`,
			`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><rect></rect><rect style="fill:red"></rect></svg>`},
		{"text, comments and doctype", `<!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg"><!-- c --><text x="1">a &amp; url(b)</text></svg>`,
			`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><text x="1">a &amp; url(b)</text></svg>`},
	} {
		out, _, _, ok := CleanSVG([]byte(c.in))
		if !ok || string(out) != c.want {
			t.Errorf("%s:\n got %s (%v)\nwant %s", c.name, out, ok, c.want)
		}
	}
}

// 外へ読みに行く CSS は、エスケープや、文字列で場所を渡す関数で書いても残さない。中だけを指す物とふつうのエスケープは残す
func TestSafeCSS(t *testing.T) {
	t.Parallel()
	for _, v := range []string{
		"fill:url(http://x/a)", "@import 'a.css'", `fill:u\72l(http://x/a)`, `fill:\000075 rl(http://x/a)`, `fill:\U\R\L(http://x/a)`,
		`@\69mport 'a.css'`, "@\\69\r\nmport 'a.css'", `background:image-set("http://x/a" 1x)`, `background:-webkit-image-set("http://x/a" 1x)`,
		`background:image\2dset("http://x/a" 1x)`, `background:image("http://x/a")`, `fill:src("http://x/a")`, `fill:url("'#a")`, `fill:url(\"#a)`,
	} {
		if safeCSS(v) {
			t.Errorf("kept: %s", v)
		}
	}
	for _, v := range []string{
		"fill:url(#a)", `fill:URL( "#a" )`, "fill:url('#a');stroke:url(#b)", `.\31 0{fill:red}`, `.w-1\/2{width:50%}`,
		`font-family:"\6e38\30b4"`, `content:"\201c"`, "font-family:a\\", "@font-face{src:local(a)}",
	} {
		if !safeCSS(v) {
			t.Errorf("dropped: %s", v)
		}
	}
}

// style の中が、コメント・CDATA・落とす要素・残す要素で分かれていても、つないだ形で確かめる
func TestCleanSVGStyleInPieces(t *testing.T) {
	t.Parallel()
	svg := func(style string) []byte {
		return []byte(`<svg xmlns="http://www.w3.org/2000/svg"><style>` + style + `</style></svg>`)
	}
	for _, style := range []string{
		"@im<!-- -->port 'a.css';", "@im<![CDATA[port 'a.css';]]>", "@im<?a b?>port 'a.css';", "@im<script/>port 'a.css';",
		"@im<g/>port 'a.css';", "@im<style>a</style>port 'a.css';", `a{fill:u\7<!-- -->2l(http://x/a)}`,
	} {
		if out, _, _, ok := CleanSVG(svg(style)); ok {
			t.Errorf("%s: kept as %s", style, out)
		}
	}
	want := `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><style>a{fill:url(#b)}</style></svg>`
	if out, _, _, ok := CleanSVG(svg("a{fill:u<!-- -->rl(#b)}")); !ok || string(out) != want {
		t.Errorf("got %s (%v)\nwant %s", out, ok, want)
	}
}
