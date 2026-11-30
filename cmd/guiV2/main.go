// Command gui is the graphical TAP client.
//
// A web page cannot open a raw TCP socket, so this program is a small bridge:
// it serves the page (index.html, style.css, js/) to the browser and, for every open browser tab,
// keeps one TCP connection to the game server.
//
//	browser --GET /events (SSE)--> bridge --TCP--> game server   (server lines to the page)
//	browser --POST /send-------->  bridge --TCP--> game server   (commands to the server)
//
// Every tab gets its own session id, so several tabs are several players:
// handy to test multiplayer on one machine. The bridge never interprets the
// protocol: it only forwards whole lines in both directions.
package main

import (
	"bufio"
	"context"
	"crypto/rand"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"
)

// The page files are compiled into the binary.
//
//go:embed index.html style.css js
var pageFiles embed.FS

const (
	maxLineLength = 1024             // RFC 42TAP 9.4: recommended line limit
	maxSessions   = 32               // open tabs at the same time
	dialTimeout   = 5 * time.Second  // time to reach the game server
	writeTimeout  = 5 * time.Second  // time to write one command
	pingInterval  = 15 * time.Second // SSE comment that keeps the stream alive
)

// session is one browser tab connected to the game server.
type session struct {
	conn net.Conn
	mu   sync.Mutex // one writer at a time: two commands never mix their bytes
}

// bridge holds the configuration and the open sessions.
type bridge struct {
	defaultServer string
	listenHost    string

	mu       sync.Mutex
	sessions map[string]*session
}

func newBridge(defaultServer, listen string) *bridge {
	host, _, err := net.SplitHostPort(listen)
	if err != nil {
		host = listen
	}
	return &bridge{
		defaultServer: defaultServer,
		listenHost:    host,
		sessions:      make(map[string]*session),
	}
}

// add registers conn under a new random id. It fails when too many tabs are open.
func (b *bridge) add(conn net.Conn) (string, error) {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	id := hex.EncodeToString(buf)
	b.mu.Lock()
	defer b.mu.Unlock()
	if len(b.sessions) >= maxSessions {
		return "", errors.New("too many open sessions")
	}
	b.sessions[id] = &session{conn: conn}
	return id, nil
}

func (b *bridge) get(id string) *session {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.sessions[id]
}

func (b *bridge) remove(id string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	delete(b.sessions, id)
}

// closeAll closes every game connection, so every /events handler returns.
func (b *bridge) closeAll() {
	b.mu.Lock()
	defer b.mu.Unlock()
	for _, s := range b.sessions {
		s.conn.Close()
	}
}

// allowed rejects requests made by other web sites (Origin check) and by
// DNS-rebinding pages (Host check). Without it, any page open in the browser
// could use the bridge to talk to the game server in the player's name.
func (b *bridge) allowed(r *http.Request) bool {
	if origin := r.Header.Get("Origin"); origin != "" {
		u, err := url.Parse(origin)
		if err != nil || u.Host != r.Host {
			return false
		}
	}
	switch b.listenHost {
	case "", "0.0.0.0", "::": // listening on every interface: the user chose so
		return true
	}
	host, _, err := net.SplitHostPort(r.Host)
	if err != nil {
		host = r.Host
	}
	host = strings.Trim(host, "[]")
	return host == b.listenHost || host == "localhost" || host == "127.0.0.1" || host == "::1"
}

// serveConfig tells the page which game server is used by default.
func (b *bridge) serveConfig(w http.ResponseWriter, r *http.Request) {
	if !b.allowed(r) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]string{"server": b.defaultServer})
}

// sseEvent writes one named Server-Sent Event and flushes it.
func sseEvent(w io.Writer, f http.Flusher, name, data string) {
	if name != "" {
		fmt.Fprintf(w, "event: %s\n", name)
	}
	fmt.Fprintf(w, "data: %s\n\n", data)
	f.Flush()
}

// serveEvents opens the game connection of a tab and streams every line the
// server sends. The first event ("session") gives the page its session id;
// "bridge-error" and "closed" tell the page why the stream ended.
func (b *bridge) serveEvents(w http.ResponseWriter, r *http.Request) {
	if !b.allowed(r) {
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
	w.WriteHeader(http.StatusOK)

	addr := r.URL.Query().Get("server")
	if addr == "" {
		addr = b.defaultServer
	}
	if _, _, err := net.SplitHostPort(addr); err != nil {
		sseEvent(w, flusher, "bridge-error", "invalid server address, use host:port")
		return
	}
	conn, err := net.DialTimeout("tcp", addr, dialTimeout)
	if err != nil {
		sseEvent(w, flusher, "bridge-error", "cannot reach game server "+addr)
		return
	}
	defer conn.Close()

	id, err := b.add(conn)
	if err != nil {
		sseEvent(w, flusher, "bridge-error", err.Error())
		return
	}
	defer b.remove(id)
	sseEvent(w, flusher, "session", id)

	// Reader goroutine: game server lines go into a channel, so the loop
	// below can also send keep-alive pings and notice a closed tab.
	lines := make(chan string, 64)
	go func() {
		defer close(lines)
		reader := bufio.NewReader(conn)
		for {
			line, err := reader.ReadString('\n')
			if line = strings.TrimRight(line, "\r\n"); line != "" {
				lines <- line
			}
			if err != nil {
				return
			}
		}
	}()

	ping := time.NewTicker(pingInterval)
	defer ping.Stop()
	for {
		select {
		case line, open := <-lines:
			if !open {
				sseEvent(w, flusher, "closed", "the game server closed the connection")
				return
			}
			sseEvent(w, flusher, "", line)
		case <-ping.C:
			fmt.Fprint(w, ": ping\n\n")
			flusher.Flush()
		case <-r.Context().Done(): // tab closed or reloaded
			conn.Close() // unblocks the reader goroutine
			for range lines {
			}
			return
		}
	}
}

// serveSend writes one command line, taken from the request body, on the
// game connection of the session given in ?sid=.
func (b *bridge) serveSend(w http.ResponseWriter, r *http.Request) {
	if !b.allowed(r) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "use POST", http.StatusMethodNotAllowed)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, maxLineLength+1))
	if err != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	if len(body) > maxLineLength {
		http.Error(w, "command too long", http.StatusRequestEntityTooLarge)
		return
	}
	line := strings.TrimRight(string(body), "\r\n")
	// a newline inside the body would smuggle a second command
	if strings.TrimSpace(line) == "" || strings.ContainsAny(line, "\r\n") {
		http.Error(w, "bad command", http.StatusBadRequest)
		return
	}
	s := b.get(r.URL.Query().Get("sid"))
	if s == nil {
		http.Error(w, "unknown session", http.StatusNotFound)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	_ = s.conn.SetWriteDeadline(time.Now().Add(writeTimeout))
	if _, err := io.WriteString(s.conn, line+"\n"); err != nil {
		http.Error(w, "write failed", http.StatusBadGateway)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// noCache makes the browser reload the page files after a rebuild.
func noCache(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		next.ServeHTTP(w, r)
	})
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

func run() error {
	server := flag.String("server", "localhost:4242", "default game server address (host:port)")
	listen := flag.String("listen", "localhost:8080", "address of the local web page")
	flag.Parse()

	b := newBridge(*server, *listen)

	mux := http.NewServeMux()
	mux.Handle("/", noCache(http.FileServer(http.FS(pageFiles))))
	mux.HandleFunc("/config", b.serveConfig)
	mux.HandleFunc("/events", b.serveEvents)
	mux.HandleFunc("/send", b.serveSend)

	srv := &http.Server{Addr: *listen, Handler: mux, ReadHeaderTimeout: 10 * time.Second}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		b.closeAll() // end the SSE streams, otherwise Shutdown would wait for them
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdownCtx)
	}()

	fmt.Printf("TAP GUI\n  game server: %s\n  open http://%s in your browser\n", *server, *listen)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}
