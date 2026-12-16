//go:build wasip1

package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json/v2"
	"net/http"
	"runtime"
	"runtime/debug"
	"runtime/metrics"
	"unsafe"

	"sana/internal/app"
	"sana/internal/blob"
	"sana/internal/web"
)

const keep = 128

type setup struct {
	Version string         `json:"version"`
	Sizes   map[string]int `json:"sizes"`
}

type request struct {
	Method string `json:"method"`
	URL    string `json:"url"`
	Body   string `json:"body"`
}

type response struct {
	Status  int               `json:"status"`
	Headers map[string]string `json:"headers"`
	Missing []blob.Ref        `json:"missing"`
}

type recorder struct {
	status int
	header http.Header
	body   bytes.Buffer
}

func (r *recorder) Header() http.Header { return r.header }
func (r *recorder) WriteHeader(s int) {
	if r.status == 0 {
		r.status = s
	}
}

func (r *recorder) Write(b []byte) (int, error) {
	r.WriteHeader(http.StatusOK)
	return r.body.Write(b)
}

var (
	in, out []byte
	files   = map[string][]byte{}
	pager   = blob.NewPager(keep)
	handler http.Handler
	cleaned uint64
)

func main() {}

//go:wasmimport host read
func read(name unsafe.Pointer, length, block uint32, b unsafe.Pointer, size uint32) uint32

func address(b []byte) uint32 { return uint32(uintptr(unsafe.Pointer(unsafe.SliceData(b)))) }

//go:wasmexport input
func input(n uint32) uint32 {
	if cap(in) < int(n) {
		in = make([]byte, n)
	}
	in = in[:n]
	return address(in)
}

//go:wasmexport file
func file(i, size uint32) uint32 {
	b := make([]byte, size)
	files[app.HotFiles[i]] = b
	return address(b)
}

//go:wasmexport block
func block(n, size uint32) uint32 {
	return address(pager.Put(blob.Ref{Name: string(in), Block: int(n)}, int(size)))
}

//go:wasmexport start
func start() uint32 {
	var s setup
	if err := json.Unmarshal(in, &s); err != nil {
		panic(err)
	}
	pager.Read = func(r blob.Ref, b []byte) bool {
		return read(unsafe.Pointer(unsafe.StringData(r.Name)), uint32(len(r.Name)), uint32(r.Block), unsafe.Pointer(unsafe.SliceData(b)), uint32(len(b))) == 1
	}
	a, err := app.Paged(files, s.Sizes, pager)
	if err != nil {
		panic(err)
	}
	delete(files, "words.gob")
	handler = web.Handler(a, s.Version)
	debug.SetGCPercent(15)
	tidy()
	return 0
}

var allocs = []metrics.Sample{{Name: "/gc/heap/allocs:bytes"}}

func allocated() uint64 {
	metrics.Read(allocs)
	return allocs[0].Value.Uint64()
}

//go:wasmexport used
func used() uint32 { return uint32((allocated() - cleaned) >> 10) }

//go:wasmexport tidy
func tidy() {
	runtime.GC()
	cleaned = allocated()
}

func serve(q request) (r *recorder, missing []blob.Ref) {
	defer func() {
		switch x := recover().(type) {
		case nil:
		case blob.Miss:
			missing = pager.Missing()
		default:
			panic(x)
		}
	}()
	r = &recorder{header: http.Header{}}
	h, err := http.NewRequest(q.Method, q.URL, bytes.NewReader([]byte(q.Body)))
	if err != nil {
		r.WriteHeader(http.StatusBadRequest)
		return r, nil
	}
	h.RequestURI = h.URL.RequestURI()
	handler.ServeHTTP(r, h)
	return r, nil
}

//go:wasmexport handle
func handle() uint32 {
	var q request
	if err := json.Unmarshal(in, &q); err != nil {
		panic(err)
	}
	r, missing := serve(q)
	v := response{Missing: missing}
	if missing == nil {
		v.Status, v.Headers = r.status, map[string]string{}
		for k, h := range r.header {
			v.Headers[k] = h[0]
		}
	}
	head, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	out = binary.LittleEndian.AppendUint32(out[:0], uint32(len(head)))
	out = binary.LittleEndian.AppendUint32(out, 0)
	out = append(out, head...)
	if missing == nil {
		binary.LittleEndian.PutUint32(out[4:], uint32(r.body.Len()))
		out = append(out, r.body.Bytes()...)
	}
	return address(out)
}
