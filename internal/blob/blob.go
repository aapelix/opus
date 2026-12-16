package blob

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"unsafe"
)

const Block = 1 << 16

type Ref struct {
	Name  string `json:"name"`
	Block int    `json:"block"`
}

type Miss struct{}

type page struct {
	b    []byte
	used uint64
}

type Pager struct {
	Read    func(r Ref, b []byte) bool
	spare   []byte
	slab    []byte
	missing []Ref
	misses  int
	pages   map[Ref]*page
	clock   uint64
}

func NewPager(keep int) *Pager {
	return &Pager{slab: make([]byte, keep*Block), pages: map[Ref]*page{}}
}

func (p *Pager) get(r Ref) []byte {
	x, ok := p.pages[r]
	if !ok {
		return nil
	}
	p.clock++
	x.used = p.clock
	return x.b
}

func (p *Pager) Put(r Ref, size int) []byte {
	p.clock++
	if x, ok := p.pages[r]; ok {
		x.used = p.clock
		return x.b
	}
	var x *page
	if n := len(p.pages) * Block; n < len(p.slab) {
		x = &page{b: p.slab[n : n+Block]}
	} else {
		var old Ref
		for k, v := range p.pages {
			if x == nil || v.used < x.used {
				old, x = k, v
			}
		}
		delete(p.pages, old)
	}
	x.b, x.used = x.b[:size], p.clock
	p.pages[r] = x
	return x.b
}

func (p *Pager) read(r Ref, size int) bool {
	if p.Read == nil {
		return false
	}
	if p.spare == nil {
		p.spare = make([]byte, Block)
	}
	if !p.Read(r, p.spare[:size]) {
		return false
	}
	p.Put(r, size)
	x := p.pages[r]
	x.b, p.spare = p.spare[:size], x.b[:Block]
	return true
}

func (p *Pager) Missing() []Ref {
	m := p.missing
	p.missing = nil
	return m
}

type Blob struct {
	b    []byte
	n    int
	name string
	p    *Pager
}

func Of(b []byte) *Blob { return &Blob{b: b, n: len(b)} }

func Paged(name string, hot []byte, size int, p *Pager) *Blob {
	return &Blob{b: hot, n: size, name: name, p: p}
}

func (x *Blob) Len() int       { return x.n }
func (x *Blob) Bytes() []byte  { return x.b }
func (x *Blob) IsPaged() bool  { return x.p != nil }
func (x *Blob) U32(at int) int { return int(binary.LittleEndian.Uint32(x.At(at, 4))) }

func (x *Blob) At(at, n int) []byte {
	if at+n <= len(x.b) {
		return x.b[at : at+n]
	}
	if x.p == nil || n < 0 || at+n > x.n {
		panic("blob: out of range")
	}
	if x.Want(at, n) {
		panic(Miss{})
	}
	if i := at / Block; i == (at+n-1)/Block && at >= len(x.b) {
		return x.p.get(Ref{x.name, i})[at%Block : at%Block+n]
	}
	out := make([]byte, 0, n)
	for n > 0 {
		var part []byte
		if at < len(x.b) {
			part = x.b[at:]
		} else {
			part = x.p.get(Ref{x.name, at / Block})[at%Block:]
		}
		part = part[:min(len(part), n)]
		out = append(out, part...)
		at += len(part)
		n -= len(part)
	}
	return out
}

func (x *Blob) Want(at, n int) (missing bool) {
	if x.p == nil || at+n <= len(x.b) || n <= 0 {
		return false
	}
	for i := max(at, len(x.b)) / Block; i <= (min(at+n, x.n)-1)/Block; i++ {
		r := Ref{x.name, i}
		if x.p.get(r) != nil || x.p.read(r, min(Block, x.n-i*Block)) {
			continue
		}
		missing = true
		x.p.misses++
		seen := false
		for _, m := range x.p.missing {
			seen = seen || m == r
		}
		if !seen {
			x.p.missing = append(x.p.missing, r)
		}
	}
	return missing
}

func (x *Blob) Try(f func()) {
	defer func() {
		if e := recover(); e != nil {
			if _, ok := e.(Miss); !ok {
				panic(e)
			}
		}
	}()
	f()
}

func (x *Blob) Pending() int {
	if x.p == nil {
		return 0
	}
	return len(x.p.missing)
}

func (x *Blob) Need(want func()) {
	if x.p == nil {
		return
	}
	before := x.p.misses
	want()
	if x.p.misses > before {
		panic(Miss{})
	}
}

func (x *Blob) Flush() {
	if x.p != nil && len(x.p.missing) > 0 {
		panic(Miss{})
	}
}

func (x *Blob) Uvarint(at int) (int, int) {
	n, k := binary.Uvarint(x.At(at, min(binary.MaxVarintLen32, x.n-at)))
	return int(n), at + k
}

func (x *Blob) Str(at int) (string, int) {
	n, at := x.Uvarint(at)
	if n == 0 {
		return "", at
	}
	s := x.At(at, n)
	return unsafe.String(unsafe.SliceData(s), len(s)), at + n
}

type Writer struct{ B []byte }

func (w *Writer) U32(v ...int) {
	for _, x := range v {
		w.B = binary.LittleEndian.AppendUint32(w.B, uint32(x))
	}
}

func (w *Writer) Uvarint(n int) { w.B = binary.AppendUvarint(w.B, uint64(n)) }

func (w *Writer) Str(s string) int {
	at := len(w.B)
	w.Uvarint(len(s))
	w.B = append(w.B, s...)
	return at
}

func (w *Writer) Reserve(n int) int {
	at := len(w.B)
	w.B = append(w.B, make([]byte, 4*n)...)
	return at
}

func (w *Writer) Put(at, v int) { binary.LittleEndian.PutUint32(w.B[at:], uint32(v)) }

func Write(path string, b []byte) error {
	tmp := filepath.Clean(path) + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}
