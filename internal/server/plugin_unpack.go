package server

// 入れる元の zip と tgz を、作業用のフォルダに広げる。どちらも同じ守りを通す: フォルダとふつうのファイルだけを広げ
// （シンボリックリンク・ハードリンクなどは広げない）、写さない物（plugin.Skipped）は広げず、広げる先の外を指す物は断り、
// 広げた大きさとファイルの数に上限を置く（大きさは書きながら数える。zip の書く大きさは信じない）

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/internal/plugin"
)

// maxUnpacked は、広げた大きさの上限
const maxUnpacked = maxStagedZip * 4

// maxUnpackedFiles は、広げるファイルとフォルダの数の上限
const maxUnpackedFiles = 20000

var errTooLargeUnpacked = errors.New("it is too large when unpacked")

// unpacker は、広げる先 dst と上限と、ここまで広げた大きさと数
type unpacker struct {
	dst                string
	maxBytes, maxFiles int64
	bytes, count       int64
}

func newUnpacker(dst string) *unpacker {
	return &unpacker{dst: dst, maxBytes: maxUnpacked, maxFiles: maxUnpackedFiles}
}

// place は、包みの中の名前 name の物を 1 つ広げる。dir ならフォルダ、regular ならふつうのファイル（中身は open）。ほかは広げない
func (u *unpacker) place(name string, dir, regular bool, open func() (io.ReadCloser, error)) error {
	name = strings.ReplaceAll(name, `\`, "/")
	clean := path.Clean("/" + name)[1:]
	if clean == "" {
		return nil
	}
	if path.IsAbs(name) || clean != strings.TrimSuffix(strings.TrimPrefix(name, "./"), "/") || slices.Contains(strings.Split(clean, "/"), "..") {
		return fmt.Errorf("it has a path outside its folder: %q", name)
	}
	if slices.ContainsFunc(strings.Split(clean, "/"), plugin.Skipped) || (!dir && !regular) {
		return nil
	}
	if u.count++; u.count > u.maxFiles {
		return fmt.Errorf("it has more than %d files", u.maxFiles)
	}
	to := filepath.Join(u.dst, filepath.FromSlash(clean))
	if dir {
		return os.MkdirAll(to, 0o755)
	}
	if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
		return err
	}
	in, err := open()
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(to, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	n, err := io.Copy(out, io.LimitReader(in, u.maxBytes-u.bytes+1))
	u.bytes += n
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err == nil && u.bytes > u.maxBytes {
		err = errTooLargeUnpacked
	}
	return err
}

// unzipProject は、zip を dst に広げ、開発者プロジェクトのフォルダを返す
func unzipProject(body []byte, dst string) (string, error) {
	return newUnpacker(dst).zip(body)
}

// untgzProject は、tgz（npm のパッケージなど）を dst に広げ、開発者プロジェクトのフォルダを返す
func untgzProject(body []byte, dst string) (string, error) {
	return newUnpacker(dst).tgz(body)
}

func (u *unpacker) zip(body []byte) (string, error) {
	r, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
	if err != nil {
		return "", fmt.Errorf("not a zip: %w", err)
	}
	for _, f := range r.File {
		mode := f.Mode()
		if err := u.place(f.Name, mode.IsDir(), mode.IsRegular(), f.Open); err != nil {
			return "", fmt.Errorf("the zip: %w", err)
		}
	}
	return projectRoot(u.dst)
}

func (u *unpacker) tgz(body []byte) (string, error) {
	z, err := gzip.NewReader(bytes.NewReader(body))
	if err != nil {
		return "", fmt.Errorf("not a tgz: %w", err)
	}
	defer z.Close()
	r := tar.NewReader(z)
	for {
		h, err := r.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return "", fmt.Errorf("not a tgz: %w", err)
		}
		open := func() (io.ReadCloser, error) { return io.NopCloser(r), nil }
		if err := u.place(h.Name, h.Typeflag == tar.TypeDir, h.Typeflag == tar.TypeReg, open); err != nil {
			return "", fmt.Errorf("the tgz: %w", err)
		}
	}
	return projectRoot(u.dst)
}
