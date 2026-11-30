package main

import (
	"bufio"
	_ "embed"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"io"
)

//go:embed index.html
var indexHTML []byte
var gameServer string

var (
	mu      sync.Mutex
	current net.Conn // connection to the game server, nil when no page is open
)

func serveIndex(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Write(indexHTML)
}

func serveSend(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "use POST", http.StatusMethodNotAllowed)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 1024))
	if err != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	line := strings.TrimRight(string(body), "\r\n")
	if line == "" || strings.ContainsAny(line, "\r\n") {
		http.Error(w, "bad command", http.StatusBadRequest)
		return
	}
	mu.Lock()
	defer mu.Unlock()
	if current == nil {
		http.Error(w, "not connected", http.StatusServiceUnavailable)
		return
	}
	if _, err := fmt.Fprintf(current, "%s\n", line); err != nil {
		http.Error(w, "write failed", http.StatusBadGateway)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func serveEvents(w http.ResponseWriter, r *http.Request) {
	conn, err := net.Dial("tcp", gameServer)
	if err != nil {
		http.Error(w, "cannot reach game server", http.StatusBadGateway)
		return
	}
	mu.Lock()
	current = conn
	mu.Unlock()
	defer func() {
		mu.Lock()
		current = nil
		mu.Unlock()
	}()
	defer conn.Close()
	go func() {
		<-r.Context().Done()
		conn.Close()
	}()
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming not supported", http.StatusInternalServerError)
		return
	}
	reader := bufio.NewReader(conn)
	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			return // il server ha chiuso, o la connessione è stata chiusa
		}
		fmt.Fprintf(w, "data: %s\n\n", strings.TrimRight(line, "\r\n"))
		flusher.Flush()
	}
}

func main() {
	server := flag.String("server", "localhost:4242", "Server address")
	listen := flag.String("listen", "localhost:8080", "Local page to load the GUI")
	flag.Parse()

	gameServer = *server
	http.HandleFunc("/events", serveEvents)
	http.HandleFunc("/", serveIndex)
	http.HandleFunc("/send", serveSend)
	fmt.Printf("game server: %s\nopen http://%s in your browser\n", *server, *listen)
	if err := http.ListenAndServe(*listen, nil); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}
