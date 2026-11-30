// Command gui is the graphical TAP client.
//
// It is a small bridge between a web page and a TAP game server:
//
//	browser ──HTTP──> this program ──TCP──> game server
//
// Every browser tab that opens /events gets its own TCP connection to the
// game server (its own "session"), so two tabs can play as two players.
//
//	GET  /         the page (index.html, embedded in the binary)
//	GET  /config   the default game server address (the -server flag)
//	GET  /events   opens a session: a stream (Server-Sent Events) with every
//	               line the game server sends
//	POST /send     writes one command line to the game server of a session
package main

import (
	"bufio"
	"crypto/rand"
	_ "embed"
	"encoding/hex"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

//go:embed index.html
var indexHTML []byte

// maxLine is the longest command line accepted, newline excluded.
const maxLine = 1023

var (
	defaultServer string // -server flag: proposed in the login form
	listenAddr    string // -listen flag: the only Host accepted
)

// session is one browser tab connected to one game server.
type session struct {
	mu   sync.Mutex // one writer at a time on conn
	conn net.Conn
}

var (
	sessionsMu sync.Mutex
	sessions   = make(map[string]*session)
)

func newSessionID() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		panic(err) // the system has no randomness: nothing sensible to do
	}
	return hex.EncodeToString(b)
}

func getSession(id string) *session {
	sessionsMu.Lock()
	defer sessionsMu.Unlock()
	return sessions[id]
}

// allowed rejects requests that do not come from our own page: another web
// site open in the browser could otherwise use this program to send commands
// or to open connections.
func allowed(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.Host)
	if err != nil {
		return false
	}
	local := host == "localhost" || host == "127.0.0.1" || host == "::1"
	if !local && r.Host != listenAddr {
		return false
	}
	origin := r.Header.Get("Origin")
	return origin == "" || origin == "http://"+r.Host
}

func serveIndex(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Write(indexHTML)
}

func serveConfig(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	fmt.Fprint(w, defaultServer)
}

// sseEvent writes one named Server-Sent Event.
func sseEvent(w http.ResponseWriter, f http.Flusher, name, data string) {
	fmt.Fprintf(w, "event: %s\ndata: %s\n\n", name, data)
	f.Flush()
}

func serveEvents(w http.ResponseWriter, r *http.Request) {
	if !allowed(r) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming not supported", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")

	addr := strings.TrimSpace(r.URL.Query().Get("server"))
	if addr == "" {
		addr = defaultServer
	}
	conn, err := net.DialTimeout("tcp", addr, 5*time.Second)
	if err != nil {
		// a normal reply, so the page can show why it failed
		sseEvent(w, flusher, "failure", "cannot reach "+addr+": "+err.Error())
		return
	}
	defer conn.Close()

	// when the tab is closed the request ends: close the game connection,
	// which also unblocks ReadString below
	go func() {
		<-r.Context().Done()
		conn.Close()
	}()

	id := newSessionID()
	sessionsMu.Lock()
	sessions[id] = &session{conn: conn}
	sessionsMu.Unlock()
	defer func() {
		sessionsMu.Lock()
		delete(sessions, id)
		sessionsMu.Unlock()
	}()

	sseEvent(w, flusher, "session", id)

	reader := bufio.NewReader(conn)
	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			return // game server closed, or tab closed
		}
		fmt.Fprintf(w, "data: %s\n\n", strings.TrimRight(line, "\r\n"))
		flusher.Flush()
	}
}

func serveSend(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "use POST", http.StatusMethodNotAllowed)
		return
	}
	if !allowed(r) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	s := getSession(r.URL.Query().Get("session"))
	if s == nil {
		http.Error(w, "not connected", http.StatusServiceUnavailable)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, maxLine+1))
	if err != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	line := string(body)
	if len(line) > maxLine {
		http.Error(w, "command too long", http.StatusRequestEntityTooLarge)
		return
	}
	if strings.TrimSpace(line) == "" || strings.ContainsAny(line, "\r\n") {
		http.Error(w, "bad command", http.StatusBadRequest)
		return
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if _, err := fmt.Fprintf(s.conn, "%s\n", line); err != nil {
		http.Error(w, "write failed", http.StatusBadGateway)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func main() {
	server := flag.String("server", "localhost:4242", "default game server address (host:port)")
	listen := flag.String("listen", "localhost:8080", "address of the local page")
	flag.Parse()
	defaultServer = *server
	listenAddr = *listen

	http.HandleFunc("/", serveIndex)
	http.HandleFunc("/config", serveConfig)
	http.HandleFunc("/events", serveEvents)
	http.HandleFunc("/send", serveSend)

	fmt.Printf("TAP GUI: open http://%s in your browser\n", listenAddr)
	if err := http.ListenAndServe(listenAddr, nil); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}
