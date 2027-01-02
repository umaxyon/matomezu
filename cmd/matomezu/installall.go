package main

// 見つけた AI 全部に部品を入れる（名前なしの matomezu plugin install と、matomezu update の残り）。
// 1 つで失敗してもほかを続け、最後に AI ごとの結果を出す。一度入れた・外した・断った AI は記録（pluginrecord.go）に残し、update はそれを勝手に戻さない

import (
	"errors"
	"fmt"
	"io"
	"os"
	"slices"
	"strings"
)

// aiTarget は、部品を入れる先 1 つ（AI のプログラムか、部品を別に入れるそのデスクトップアプリ）
type aiTarget struct {
	name  string // 記録に書く名前
	title string // 利用者に見せる名前
	typed string // 1 つだけ入れるときに、matomezu plugin install に打つ名前
	later bool   // まだ対応を始めていないか（aiClient の later）
	sight func() (partSight, error)
	// put は、部品を入れるか新しくする。updating は、matomezu update が入っている物を新しくするときか（偽なら、要る設定を全部訊く）
	put func(updating bool) error
}

// partSight は、入れる先を見た様子
type partSight int

const (
	sightNoAI     partSight = iota // AI のプログラムが無い
	sightMissing                   // AI のプログラムは在り、部品は入っていない
	sightIn                        // 部品が入っている
	sightDisabled                  // 部品が入っていて、使わない設定になっている
	sightUnread                    // 入っているかを読めない
)

// installStep は、入れる先 1 つにする事
type installStep int

const (
	stepNothing  installStep = iota
	stepRefresh              // 入っている物を新しくする
	stepAdd                  // 初めて入れる
	stepDisabled             // 使わない設定のまま触らない
	stepUnread               // 読めないので触らず、失敗に数える
	stepLater                // 対応を始めていないので入れない
)

// stepFor は、様子 s の入れる先にする事を決める。recorded は、記録に名前があるか（あるのに入っていなければ、利用者が外したか断った）。updating は matomezu update か
func stepFor(s partSight, recorded, later, updating bool) installStep {
	switch s {
	case sightIn:
		return stepRefresh
	case sightDisabled:
		return stepDisabled
	case sightUnread:
		if later {
			return stepLater
		}
		return stepUnread
	case sightMissing:
		switch {
		case later:
			return stepLater
		case recorded && updating:
			return stepNothing
		}
		return stepAdd
	}
	return stepNothing
}

// notAllowed は、利用者の答えが要る物に、はいの答えが無かった（断られたか、訊けなかった）ので入れなかったこと
type notAllowed struct{ error }

func (e notAllowed) Unwrap() error { return e.error }

// wasNotAllowed は、err が、はいの答えが無かったことか
func wasNotAllowed(err error) bool {
	var e notAllowed
	return errors.As(err, &e)
}

// allInstaller は、見つけた AI 全部に入れるのに使う、OS への口（テストで差し替える）
type allInstaller struct {
	out      io.Writer
	updating bool
	canAsk   func() bool // 端末の利用者に訊けるか
	targets  []aiTarget
	windows  func() []string          // WSL から見える、Windows の側の AI の名前
	locked   func(func() error) error // プラグインの登録・更新の鍵を取って行う
	recorded func() (pluginRecord, error)
	record   func(names ...string) error
}

// installAll は、見つけた AI 全部に部品を入れる（updating なら、入っている物を新しくし、初めて見つけた AI に足す）
func installAll(updating bool) error {
	return allInstaller{
		out: os.Stdout, updating: updating, canAsk: byUser, targets: aiTargets(), windows: aisOnWindows,
		locked: withPluginLock, recorded: readPluginRecord, record: recordPlugins,
	}.run()
}

func (a allInstaller) run() error {
	record, unreadable := a.recorded()
	if unreadable != nil {
		unreadable = fmt.Errorf("%w, then run `matomezu plugin install` again", unreadable)
		if !a.updating {
			return unreadable
		}
		// 記録を読めない更新では、外した AI に入れてしまわないよう、全部を記録に在る物とみて、入っている物だけを新しくし、記録も書かない
		known := pluginRecord{}
		for _, t := range a.targets {
			known.Known = append(known.Known, t.name)
		}
		a.recorded = func() (pluginRecord, error) { return known, nil }
		a.record = func(...string) error { return nil }
		record = known
	}

	// ここで見るのは、見つけた AI を初めに伝えるため。する事は、入れる番が来てから鍵の中で決め直す
	var plan []aiTarget
	unread := map[string]error{} // 初めに読めなかった物。答えない AI をもう一度待たないよう、決め直さずに失敗にする
	var found, added, later []string
	for _, t := range a.targets {
		s, err := t.sight()
		step := stepFor(s, record.has(t.name), t.later, a.updating)
		if step == stepLater {
			later = append(later, t.title)
			continue
		}
		if s != sightNoAI {
			found = append(found, t.title)
		}
		if step == stepAdd {
			added = append(added, t.title)
		}
		if step == stepUnread {
			unread[t.name] = err
		}
		if step != stepNothing {
			plan = append(plan, t)
		}
	}

	if !a.updating {
		if len(found) == 0 {
			a.tellLater(later)
			if windows := a.windows(); len(windows) > 0 {
				return fmt.Errorf("no AI program was found in WSL. On Windows: %s. To add matomezu there, run `matomezu plugin install` in a Windows terminal", strings.Join(windows, ", "))
			}
			return fmt.Errorf("no AI program was found on this computer. matomezu works with %s", aiTitles(func(c aiClient) bool { return !c.later }))
		}
		fmt.Fprintf(a.out, "Found: %s\n", strings.Join(found, ", "))
		a.tellLater(later)
	} else if len(added) > 0 {
		// 記録の無い前の版で外した AI も、ここで戻ることがある
		fmt.Fprintf(a.out, "New on this computer: %s\nmatomezu is added to every AI it finds. To remove it from one: matomezu plugin remove <AI>\n", strings.Join(added, ", "))
	}

	var rows []installRow
	var failed []string
	for _, t := range plan {
		if !a.updating || slices.Contains(added, t.title) {
			fmt.Fprintln(a.out)
		}
		step, err := stepUnread, unread[t.name]
		if err == nil {
			step, err = a.putOne(t)
		} else {
			err = cannotTell(err)
		}
		row := installRow{title: t.title, state: rowInstalled}
		switch {
		case wasNotAllowed(err):
			fmt.Fprintf(a.out, "%s: skipped\n", t.title)
			row.state, row.next = rowSkipped, "To add it: matomezu plugin install "+t.typed
		case err != nil:
			fmt.Fprintf(a.out, "%s: failed: %v\n", t.title, err)
			row.state, row.next = rowFailed, "Try again: matomezu plugin install "+t.typed
			failed = append(failed, t.title)
		case step == stepDisabled:
			row.state, row.next = rowDisabled, "To use it: matomezu plugin enable "+t.typed
		case step == stepNothing:
			continue
		}
		rows = append(rows, row)
	}
	a.tellRows(rows)
	if len(failed) > 0 {
		return errors.Join(unreadable, fmt.Errorf("matomezu could not be installed in: %s (see above)", strings.Join(failed, ", ")))
	}
	return unreadable
}

func cannotTell(err error) error {
	return fmt.Errorf("could not tell whether matomezu is in it: %w", err)
}

// putOne は、入れる先 t にする事を鍵の中で決めて行い、記録に残す（ほかの AI の番や問いの間に、別の端末が外したり入れたりする）
func (a allInstaller) putOne(t aiTarget) (step installStep, err error) {
	err = a.locked(func() error {
		record, err := a.recorded()
		if err != nil {
			return err
		}
		s, err := t.sight()
		step = stepFor(s, record.has(t.name), t.later, a.updating)
		switch step {
		case stepRefresh, stepAdd:
			had := step == stepRefresh
			return recordPut(t.name, had, t.put(a.updating && had), a.canAsk, a.record)
		case stepDisabled:
			return a.record(t.name)
		case stepUnread:
			return cannotTell(err)
		}
		return nil
	})
	return step, err
}

func (a allInstaller) tellLater(titles []string) {
	if len(titles) > 0 && !a.updating {
		fmt.Fprintf(a.out, "Not supported yet: %s\n", strings.Join(titles, ", "))
	}
}

// rowState は、最後に出す結果の言葉
type rowState string

const (
	rowInstalled rowState = "installed"
	rowSkipped   rowState = "skipped"
	rowFailed    rowState = "failed"
	rowDisabled  rowState = "disabled"
)

// installRow は、最後に出す、入れる先 1 つの結果（next は利用者が次に打つ物。無ければ空）
type installRow struct {
	title string
	state rowState
	next  string
}

// tellRows は結果を並べる。update では、利用者がする事のある物だけ
func (a allInstaller) tellRows(rows []installRow) {
	wide, installed := 0, false
	var shown []installRow
	for _, r := range rows {
		installed = installed || r.state == rowInstalled
		if a.updating && r.next == "" {
			continue
		}
		shown = append(shown, r)
		wide = max(wide, len(r.title))
	}
	if len(shown) > 0 {
		fmt.Fprintln(a.out, "\nResult")
		for _, r := range shown {
			fmt.Fprintln(a.out, strings.TrimRight(fmt.Sprintf("  %-*s  %-9s  %s", wide, r.title, r.state, r.next), " "))
		}
	}
	if installed && !a.updating {
		fmt.Fprintln(a.out, "Open a new session in each AI.")
	}
}

// recordPut は、入れる先 name に入れた結果 err を記録に残して返す。残すのは、入っている（had は、入れる前から入っていたか）か、利用者が断ったとき。
// 失敗と、訊けなかった物は残さない（次の update でもう一度試す）
func recordPut(name string, had bool, err error, canAsk func() bool, record func(names ...string) error) error {
	if err != nil && !had && (!wasNotAllowed(err) || !canAsk()) {
		return err
	}
	if failed := record(name); failed != nil {
		// 断られたことより、残せなかったことを伝える（次の update がまた訊く）
		if wasNotAllowed(err) {
			return failed
		}
		return errors.Join(err, failed)
	}
	return err
}

// aiTargets は、部品を入れる先の並び。入れる前後にアプリを終えてもらうことのあるデスクトップアプリは最後
func aiTargets() []aiTarget {
	var programs, apps []aiTarget
	for _, c := range aiClients {
		programs = append(programs, programTarget(c))
		if app := appOf(c); app != nil {
			apps = append(apps, appTarget(c, app))
		}
	}
	return append(programs, apps...)
}

func programTarget(c aiClient) aiTarget {
	t := aiTarget{name: c.name, title: c.title, typed: c.typed, later: c.later}
	if c.parts != nil {
		t.sight = func() (partSight, error) { return c.parts.sight(findProgram, c.command()) }
		// 部品を入れる道は 1 つで、訊く設定も無いので、新しくするときも同じ
		t.put = func(bool) error { return c.parts.put(c) }
		return t
	}
	t.sight = func() (partSight, error) {
		p := c.plugin()
		access, err := p.access(findProgram)
		if err != nil {
			return sightNoAI, nil
		}
		return sightOf(p.installed(access))
	}
	t.put = func(updating bool) error {
		p := c.plugin()
		access, err := p.access(findProgram)
		if err != nil {
			return err
		}
		return p.installBundled(access, updating)
	}
	return t
}

// sightOf は、AI のプログラムが答えた、入っている版・使う設定か・読めなかった訳から、様子を決める
func sightOf(installed string, enabled bool, err error) (partSight, error) {
	switch {
	case err != nil:
		return sightUnread, err
	case installed == "":
		return sightMissing, nil
	case !enabled:
		return sightDisabled, nil
	}
	return sightIn, nil
}

// appTargetName は、AI のプログラム c のデスクトップアプリの、記録に書く名前
func appTargetName(c aiClient) string { return c.name + "-app" }

func appTarget(c aiClient, app *aiApp) aiTarget {
	return aiTarget{
		name: appTargetName(c), title: strings.TrimPrefix(app.title, "the "), typed: c.typed, later: c.later,
		sight: func() (partSight, error) {
			switch {
			case app.installed():
				return sightIn, nil
			case app.exists():
				return sightMissing, nil
			}
			return sightNoAI, nil
		},
		put: func(updating bool) error {
			return app.put(os.Stdout, updating, "matomezu plugin install "+c.typed, askYes, askYes)
		},
	}
}
