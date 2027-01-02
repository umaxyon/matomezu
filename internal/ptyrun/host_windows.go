//go:build windows

package ptyrun

import (
	"bytes"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode/utf16"
	"unicode/utf8"
	"unsafe"

	"golang.org/x/sys/windows"
)

// keyByKey は、疑似端末に書いた文が 1 字ずつのキーとして届くか（Windows の疑似端末は、貼り付けの括弧を外す）
const keyByKey = true

// MaxNotice は、一度に打つ起こす知らせの字数の上限（1 字ずつ届くので、長いと打つ間の利用者のキーを待たせる。超える知らせは、常駐が短い知らせに替える）
const MaxNotice = 600

// sizeEvery は、端末の大きさを見る間（Windows には、大きさが変わった合図が無い）
const sizeEvery = 250 * time.Millisecond

// conChild は、Windows の疑似端末（ConPTY）の中の AI のプログラム
type conChild struct {
	in, out *os.File
	pc      windows.Handle
	process windows.Handle
	once    sync.Once
}

// noCurrentDir は、在ると、名前だけで起動するプログラムを Windows が今のフォルダから探さない環境変数。
// 今のフォルダは利用者のプロジェクトなので、npm の包みが起動する node や、AI のプログラムが起動する matomezu の代わりに、そこに置かれた物が動かないようにする。
// 中の AI が動かすコマンドにも継がれる（Claude Code は、起動したときに自分で同じ物を入れる）
const noCurrentDir = "NoDefaultCurrentDirectoryInExePath"

func setNoCurrentDir() error {
	if _, set := os.LookupEnv(noCurrentDir); set {
		return nil
	}
	return os.Setenv(noCurrentDir, "1")
}

// Unwrapped は、args の AI のプログラムを、疑似端末で包まずに起動する物（起動の書き方は、疑似端末の中で起動するときと同じ。このプロセスの環境に noCurrentDir を入れる）
func Unwrapped(args []string) (*exec.Cmd, error) {
	if err := setNoCurrentDir(); err != nil {
		return nil, err
	}
	line, err := commandLine(args)
	if err != nil {
		return nil, err
	}
	words, err := windows.DecomposeCommandLine(line)
	if err != nil {
		return nil, err
	}
	return &exec.Cmd{Path: words[0], SysProcAttr: &syscall.SysProcAttr{CmdLine: line}}, nil
}

func startChild(args []string, cols, rows int) (child, error) {
	if err := setNoCurrentDir(); err != nil {
		return nil, err
	}
	line, err := commandLine(args)
	if err != nil {
		return nil, err
	}
	var inR, inW, outR, outW windows.Handle
	if err := windows.CreatePipe(&inR, &inW, nil, 0); err != nil {
		return nil, err
	}
	if err := windows.CreatePipe(&outR, &outW, nil, 0); err != nil {
		closeAll(inR, inW)
		return nil, err
	}
	var pc windows.Handle
	err = windows.CreatePseudoConsole(coord(cols, rows), inR, outW, 0, &pc)
	closeAll(inR, outW) // 疑似端末が自分の写しを持つ
	if err != nil {
		closeAll(inW, outR)
		return nil, err
	}
	c := &conChild{in: os.NewFile(uintptr(inW), "conpty-in"), out: os.NewFile(uintptr(outR), "conpty-out"), pc: pc}
	if c.process, err = startIn(pc, line); err != nil {
		c.close()
		return nil, err
	}
	return c, nil
}

// startIn は、疑似端末 pc の中で、コマンド行 line のプロセスを起動する
func startIn(pc windows.Handle, line string) (windows.Handle, error) {
	attrs, err := windows.NewProcThreadAttributeList(1)
	if err != nil {
		return 0, err
	}
	defer attrs.Delete()
	// この属性は、ハンドルの置き場でなく、ハンドルそのものを渡す
	if err := attrs.Update(windows.PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, *(*unsafe.Pointer)(unsafe.Pointer(&pc)), unsafe.Sizeof(pc)); err != nil {
		return 0, err
	}
	si := windows.StartupInfoEx{ProcThreadAttributeList: attrs.List()}
	si.Cb = uint32(unsafe.Sizeof(si))
	si.Flags = windows.STARTF_USESTDHANDLES // 空のまま渡し、matomezu run の標準の入出力を継がせない
	text, err := windows.UTF16PtrFromString(line)
	if err != nil {
		return 0, err
	}
	var pi windows.ProcessInformation
	if err := windows.CreateProcess(nil, text, nil, nil, false, windows.EXTENDED_STARTUPINFO_PRESENT, nil, nil, &si.StartupInfo, &pi); err != nil {
		return 0, err
	}
	closeAll(pi.Thread)
	return pi.Process, nil
}

// commandLine は、args を起動するコマンド行。npm の包み（.cmd・.bat）は、cmd.exe に渡す。
// cmd.exe は行を改行で終えるので、改行を含む引数があれば、包みの中のプログラムを起動する（npmShimCommand）
func commandLine(args []string) (string, error) {
	exe, err := exec.LookPath(args[0])
	if err != nil {
		return "", err
	}
	switch strings.ToLower(filepath.Ext(exe)) {
	case ".cmd", ".bat":
		if strings.ContainsAny(strings.Join(args[1:], ""), "\r\n") {
			program, err := npmShimCommand(exe, nodeItself)
			if err != nil {
				return "", err
			}
			return windows.ComposeCommandLine(append(program, args[1:]...)), nil
		}
		quote := `\"`
		if strings.ContainsAny(strings.Join(append([]string{exe}, args[1:]...), ""), "&|<>^()") {
			quote = `""`
		}
		words := []string{quoteForCmd(exe, quote)}
		for _, arg := range args[1:] {
			if !plainForCmd.MatchString(arg) {
				arg = quoteForCmd(arg, quote)
			}
			words = append(words, arg)
		}
		// 名前だけで起動すると、Windows は今のフォルダ（利用者のプロジェクト）の cmd.exe を先に見つける
		system, err := windows.GetSystemDirectory()
		if err != nil {
			return "", err
		}
		// 利用者の設定によらず、% の書き換え（quoteForCmd）を効かせ、! は解かせない
		return windows.EscapeArg(filepath.Join(system, "cmd.exe")) + ` /d /e:on /v:off /s /c "` + strings.Join(words, " ") + `"`, nil
	}
	return windows.ComposeCommandLine(append([]string{exe}, args[1:]...)), nil
}

// plainForCmd は、cmd.exe にそのまま渡せる引数
var plainForCmd = regexp.MustCompile(`^[A-Za-z0-9_./:\\@+-]*[A-Za-z0-9_./:@+-]$`)

// quoteForCmd は、cmd.exe が中の記号を解かず、起動されるプログラムに s のまま届く書き方（s は改行を含まない）。
// s の中の " は quote と書く。cmd.exe が解く記号が行にあるときの quote は ""（cmd.exe は自分の行と、包みの中の %* とで 2 度読み、どちらでも引用の中に居続ける。node などはこれを " と読む）。
// 記号が無ければ \"（cmd.exe の引用は終わるが、"" を " と読まないプログラムにも届く）。
// % は、続く %cd:~,% が空に変わって % だけが残る書き方にして、環境変数の名前を作らせない
func quoteForCmd(s, quote string) string {
	var b strings.Builder
	b.WriteByte('"')
	slashes := 0
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case '\\':
			slashes++
		case '"':
			b.WriteString(strings.Repeat(`\`, slashes) + quote) // " の前の \ は、2 つで 1 つと読まれる
			slashes = 0
			continue
		case '%':
			b.WriteString("%%cd:~,")
			slashes = 0
		default:
			slashes = 0
		}
		b.WriteByte(s[i])
	}
	b.WriteString(strings.Repeat(`\`, slashes) + `"`)
	return b.String()
}

func coord(cols, rows int) windows.Coord {
	if cols <= 0 || rows <= 0 {
		cols, rows = 80, 24
	}
	return windows.Coord{X: int16(min(cols, 32767)), Y: int16(min(rows, 32767))}
}

func closeAll(hs ...windows.Handle) {
	for _, h := range hs {
		_ = windows.CloseHandle(h)
	}
}

// ownResize は、大きさを変えた疑似端末が書く、端末の大きさを変える列（利用者の端末は自分で変わっているので、書かない）
var ownResize = regexp.MustCompile(`\x1b\[8;[0-9]+;[0-9]+t`)

func (c *conChild) Read(b []byte) (int, error) {
	for {
		n, err := c.out.Read(b)
		if n > 0 && bytes.Contains(b[:n], []byte("\x1b[8;")) {
			n = copy(b, ownResize.ReplaceAll(b[:n], nil))
		}
		if n > 0 || err != nil {
			return n, err
		}
	}
}

func (c *conChild) Write(b []byte) (int, error) { return c.in.Write(b) }

func (c *conChild) resize(cols, rows int) {
	if cols > 0 && rows > 0 {
		_ = windows.ResizePseudoConsole(c.pc, coord(cols, rows))
	}
}

func (c *conChild) wait() (int, error) {
	if _, err := windows.WaitForSingleObject(c.process, windows.INFINITE); err != nil {
		return 1, err
	}
	var code uint32
	if err := windows.GetExitCodeProcess(c.process, &code); err != nil {
		return 1, err
	}
	return int(code), nil
}

func (c *conChild) stop(s os.Signal) {
	if s == os.Kill {
		_ = windows.TerminateProcess(c.process, 1)
		return
	}
	c.ended() // 疑似端末を閉じると、中のプロセスに端末を閉じた合図が届く
}

// ended は、疑似端末を閉じる（閉じるまで出力は終わらない。版によっては出力を読み切るまで戻らないので、待たない）
func (c *conChild) ended() {
	c.once.Do(func() { go windows.ClosePseudoConsole(c.pc) })
}

func (c *conChild) close() {
	c.ended()
	_ = c.in.Close()
	_ = c.out.Close()
}

// winConsole は、利用者の端末。文字は UTF-16 で読み書きする（Go の標準の入力は、頭の Ctrl+Z を入力の終わりと読む）
type winConsole struct {
	in, out windows.Handle
	start   sync.Once
	chunks  chan []byte
	failed  error    // chunks を閉じた訳
	units   []uint16 // 読んだうち、2 つで 1 字になる字の前半
	rest    []byte   // 読んで、まだ渡していないバイト
	tail    []byte   // 書くよう頼まれたうち、途中で切れた字の頭
}

func openConsole() (console, error) {
	c := &winConsole{in: windows.Handle(os.Stdin.Fd()), out: windows.Handle(os.Stdout.Fd())}
	var mode uint32
	if windows.GetConsoleMode(c.in, &mode) != nil || windows.GetConsoleMode(c.out, &mode) != nil {
		return nil, errNoTerminal
	}
	return c, nil
}

func (c *winConsole) Read(b []byte) (int, error) {
	c.start.Do(func() {
		c.chunks = make(chan []byte)
		go c.read()
	})
	for len(c.rest) == 0 {
		var ok bool
		if c.rest, ok = wholeKeys(c.chunks); !ok {
			return 0, c.failed
		}
	}
	n := copy(b, c.rest)
	c.rest = c.rest[n:]
	return n, nil
}

// read は、端末から読んだ物を chunks に渡し続ける
func (c *winConsole) read() {
	defer close(c.chunks)
	buf := make([]uint16, 2048)
	for {
		var n uint32
		if err := windows.ReadConsole(c.in, &buf[0], uint32(len(buf)), &n, nil); err != nil {
			c.failed = err
			return
		}
		units := append(c.units, buf[:n]...)
		c.units = nil
		if last := len(units) - 1; last >= 0 && units[last] >= 0xd800 && units[last] < 0xdc00 {
			c.units, units = []uint16{units[last]}, units[:last]
		}
		if len(units) > 0 {
			c.chunks <- []byte(string(utf16.Decode(units)))
		}
	}
}

func (c *winConsole) Write(b []byte) (int, error) {
	all := append(c.tail, b...)
	c.tail = nil
	for i := 1; i < utf8.UTFMax && i <= len(all); i++ {
		if utf8.RuneStart(all[len(all)-i]) {
			if !utf8.FullRune(all[len(all)-i:]) {
				c.tail = append([]byte(nil), all[len(all)-i:]...)
				all = all[:len(all)-i]
			}
			break
		}
	}
	units := utf16.Encode([]rune(string(all)))
	for len(units) > 0 {
		var n uint32
		if err := windows.WriteConsole(c.out, &units[0], uint32(min(len(units), 8192)), &n, nil); err != nil {
			return 0, err
		}
		units = units[n:]
	}
	return len(b), nil
}

func (c *winConsole) raw() (func(), error) {
	var in, out uint32
	if err := windows.GetConsoleMode(c.in, &in); err != nil {
		return nil, err
	}
	if err := windows.GetConsoleMode(c.out, &out); err != nil {
		return nil, err
	}
	rawIn := in&^(windows.ENABLE_ECHO_INPUT|windows.ENABLE_LINE_INPUT|windows.ENABLE_PROCESSED_INPUT|windows.ENABLE_WINDOW_INPUT|windows.ENABLE_MOUSE_INPUT) |
		windows.ENABLE_VIRTUAL_TERMINAL_INPUT
	if err := windows.SetConsoleMode(c.in, rawIn); err != nil {
		return nil, err
	}
	rawOut := out | windows.ENABLE_PROCESSED_OUTPUT | windows.ENABLE_VIRTUAL_TERMINAL_PROCESSING | windows.DISABLE_NEWLINE_AUTO_RETURN
	if err := windows.SetConsoleMode(c.out, rawOut); err != nil {
		_ = windows.SetConsoleMode(c.in, in)
		return nil, err
	}
	return func() {
		// 中の疑似端末と AI のプログラムが頼んだキー・フォーカス・貼り付け・マウスの形を、途中で終わっても戻す
		_, _ = c.Write([]byte("\x1b[?9001l\x1b[?1004l\x1b[?2004l\x1b[?1003l\x1b[?1006l\x1b[?25h"))
		_ = windows.SetConsoleMode(c.in, in)
		_ = windows.SetConsoleMode(c.out, out)
	}, nil
}

func (c *winConsole) size() (cols, rows int) {
	var info windows.ConsoleScreenBufferInfo
	if windows.GetConsoleScreenBufferInfo(c.out, &info) != nil {
		return 0, 0
	}
	return int(info.Window.Right-info.Window.Left) + 1, int(info.Window.Bottom-info.Window.Top) + 1
}

func (c *winConsole) resized(f func()) func() {
	done := make(chan struct{})
	go func() {
		cols, rows := c.size()
		tick := time.NewTicker(sizeEvery)
		defer tick.Stop()
		for {
			select {
			case <-done:
				return
			case <-tick.C:
				if x, y := c.size(); x > 0 && (x != cols || y != rows) {
					cols, rows = x, y
					f()
				}
			}
		}
	}()
	return func() { close(done) }
}

// onStop は、端末を閉じた・止めるよう頼まれたときに f を呼ぶ。止める関数を返す。
// Ctrl+Break（os.Interrupt）は、matomezu run だけが終わらないよう、受けて捨てる
func onStop(f func(os.Signal)) func() {
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGTERM, os.Interrupt)
	go func() {
		for s := range stop {
			if s != os.Interrupt {
				f(s)
			}
		}
	}()
	return func() { signal.Stop(stop) }
}

// running は、プロセス id pid のプロセスが動いているか
func running(pid int) bool {
	h, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(pid))
	if err != nil {
		return err == windows.ERROR_ACCESS_DENIED
	}
	defer closeAll(h)
	got, err := windows.WaitForSingleObject(h, 0)
	return err == nil && got == uint32(windows.WAIT_TIMEOUT)
}
