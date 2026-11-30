GO      := go
SERVER  := server
CLIENT  := client
GUI     := gui
# sorgenti: se uno cambia, il binario viene ricompilato
SOURCES := $(shell find cmd internal -name '*.go' 2>/dev/null) go.mod

# argomenti per run-server, es: make run-server ARGS="-port 5000 -seed 42"
ARGS    ?=

# indirizzo del server per la GUI e porta della pagina, es:
# make run-client-gui SERVER_ADDR=10.12.3.4:4242
SERVER_ADDR ?= localhost:4242
GUI_LISTEN  ?= localhost:8080

all: $(SERVER) $(CLIENT) $(GUI)

$(SERVER): $(SOURCES)
	$(GO) build -o $(SERVER) ./cmd/server

$(CLIENT): $(SOURCES)
	$(GO) build -o $(CLIENT) ./cmd/CLI

# la pagina e' dentro il binario (go:embed): se cambia, ricompila
$(GUI): $(SOURCES) cmd/gui/index.html
	$(GO) build -o $(GUI) ./cmd/gui

# scarica le dipendenze del go.mod (per ora nessuna)
install:
	$(GO) mod download

run-server: $(SERVER)
	./$(SERVER) $(ARGS)

run-client: $(CLIENT)
	./$(CLIENT)

run-client-gui: $(GUI)
	./$(GUI) -server $(SERVER_ADDR) -listen $(GUI_LISTEN)

# go vet + controllo formattazione: fallisce se gofmt trova file da sistemare
lint:
	$(GO) vet ./...
	@out=$$(gofmt -l .); \
	if [ -n "$$out" ]; then \
		echo "file da formattare (make fmt):"; echo "$$out"; exit 1; \
	fi

# formatta tutto il codice
fmt:
	gofmt -w .

clean:
	rm -f $(SERVER) $(CLIENT) $(GUI)

re: clean all

.PHONY: all install run-server run-client run-client-gui lint fmt clean re