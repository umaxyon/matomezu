//go:build windows

package ptyrun

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
)

// shimHead は、npm の包み（cmd-shim が書く .cmd）の初めの行
const shimHead = "@ECHO off\nGOTO start\n:find_dp0\nSET dp0=%~dp0\nEXIT /b\n:start\nSETLOCAL\nCALL :find_dp0\n"

// npm の包みの全文（<program> は中のプログラムの場所）。似ているだけの包みを、書いてある事を落として起動しないよう、全文が同じ物だけを読む。
// node への引数や環境変数を書いた包みは、この形にならない
var (
	// nodeShims は、中のプログラムを node で動かす包み（cmd-shim 5.0.0〜9.0.1 と 9.0.2 の形）
	nodeShims = []string{
		shimHead + "\nIF EXIST \"%dp0%\\node.exe\" (\n  SET \"_prog=%dp0%\\node.exe\"\n) ELSE (\n  SET \"_prog=node\"\n  SET PATHEXT=%PATHEXT:;.JS;=;%\n)\n\n" +
			"endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & \"%_prog%\"  \"%dp0%\\<program>\" %*\n",
		shimHead + "\nIF EXIST \"%dp0%\\node.exe\" (\n  SET \"_prog=%dp0%\\node.exe\"\n) ELSE (\n  SET \"_prog=node\"\n)\n\n" +
			"endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & set PATHEXT=%PATHEXT:;.JS;=;% & \"%_prog%\"  \"%dp0%\\<program>\" %*\n",
	}
	// exeShim は、中のプログラムを直に動かす包み
	exeShim = shimHead + "\"%dp0%\\<program>\"   %*\n"
)

// plainPlace は、cmd.exe が書いたとおりに読む、引用の中の場所
var plainPlace = regexp.MustCompile(`^[^"%\x00-\x1f]+$`)

// npmShimCommand は、npm の包み wrapper が起動する物（実行ファイルと、node で動かすならそのファイル）。
// ほかの包みと、中のプログラムが決まらない包みは error。
// 包みは node を探すとき PATHEXT から .JS を外す（node.js という名のファイルを選ばないため）。ここでは .exe だけを選ぶので、PATHEXT は変えない
func npmShimCommand(wrapper string) ([]string, error) {
	b, err := os.ReadFile(wrapper)
	if err != nil {
		return nil, err
	}
	text := strings.ReplaceAll(string(b), "\r\n", "\n")
	dir := filepath.Dir(wrapper)
	if place, ok := shimProgram(text, exeShim); ok && isExe(place) {
		program := filepath.Join(dir, place)
		return []string{program}, needFile(wrapper, program)
	}
	for _, shim := range nodeShims {
		place, ok := shimProgram(text, shim)
		if !ok {
			continue
		}
		program := filepath.Join(dir, place)
		if err := needFile(wrapper, program); err != nil {
			return nil, err
		}
		node := filepath.Join(dir, "node.exe")
		if !isFile(node) {
			// 今のフォルダの node は選ばれない（exec.ErrDot）
			if node, err = exec.LookPath("node"); err != nil || !isExe(node) {
				return nil, fmt.Errorf("%s needs node.exe, which was not found on PATH, so the AI was not started", wrapper)
			}
		}
		return []string{node, program}, nil
	}
	return nil, errors.New(wrapper + " is a batch file, and Windows cuts its arguments at the first line break, so the AI was not started. " +
		"Start it without line breaks and paste the text after it opens, or install a version of this AI that is an .exe.")
}

// shimProgram は、包みの全文 text が形 shim なら、中のプログラムの場所（包みのフォルダから）
func shimProgram(text, shim string) (string, bool) {
	before, after, _ := strings.Cut(shim, "<program>")
	rest, ok := strings.CutPrefix(text, before)
	if !ok {
		return "", false
	}
	place, ok := strings.CutSuffix(rest, after)
	return place, ok && plainPlace.MatchString(place)
}

func isExe(path string) bool { return strings.EqualFold(filepath.Ext(path), ".exe") }

func isFile(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular()
}

func needFile(wrapper, program string) error {
	if !isFile(program) {
		return fmt.Errorf("%s starts %s, which was not found, so the AI was not started", wrapper, program)
	}
	return nil
}
