*This project has been created as part of the 42 curriculum by lurossi, lmezzaba*

# TAP — The Answer Protocol

## Description

TAP is a small multiplayer text adventure built around a line-based TCP
protocol (RFC 42TAP). Players connect to a shared world, walk between rooms,
pick up and equip items, talk to characters, accept quests, fight monsters,
form groups and chat.

The project contains four programs, all written in Go 1.18 with the standard
library only:

| Program | Path | What it does |
| --- | --- | --- |
| `server` | `cmd/server` | the game server: holds the world, accepts TCP clients, runs every command |
| `client` | `cmd/CLI` | a terminal client: type commands, read the answers |
| `gui` | `cmd/gui` | a graphical client: a small local web server plus a page that runs in the browser |
| `worldcheck` | `cmd/worldcheck.go` | loads a world file and prints a summary or the list of errors |

The world (rooms, items, characters, quests) is not hard-coded: it is read at
startup from a JSON file (`world.json` by default), validated, and built into
the server's runtime structures.

## Instructions

### Requirements

- Go 1.18 or newer
- `make`
- a web browser, for the graphical client

### Build

```sh
make            # builds server, client and gui
make re         # rebuilds everything from scratch
make clean      # removes the binaries
make lint       # go vet + gofmt check
make fmt        # formats the code
```

### Run the server

```sh
./server [-port 4242] [-host ""] [-world world.json] [-log server.log] [-seed 0]
# or
make run-server ARGS="-port 4242"
```

| Flag | Default | Meaning |
| --- | --- | --- |
| `-port` | `4242` | TCP port to listen on |
| `-host` | `""` (all interfaces) | address to listen on |
| `-world` | `world.json` | world file to load |
| `-log` | `server.log` | log file (one JSON object per line) |
| `-seed` | `0` | seed for the random generator; `0` = a different seed every run |

`Ctrl+C` (SIGINT) or SIGTERM shuts the server down cleanly: it stops
accepting clients, closes every connection and waits for them to finish.

### Run the terminal client

```sh
./client        # or: make run-client
```

It asks for the server IP, the port and the player name, then sends every line
you type and prints every line the server sends.

### Run the graphical client

```sh
./gui [-server localhost:4242] [-listen localhost:8080]
# or
make run-client-gui SERVER_ADDR=10.12.3.4:4242
```

Then open `http://localhost:8080` in a browser. The login screen asks for the
server address (pre-filled with `-server`) and the player name.

Every player starts the `gui` program **on their own computer**: the program is
the client, and the page only talks to it. Only the game server runs on a
remote machine.

### Test with netcat

```sh
nc localhost 4242
OK hello proto=1
CONNECT alice
OK connected
LOOK
OK {"room":{"id":"loc.square","name":"Village Square",...},...}
```

### Check a world file

```sh
go run ./cmd/worldcheck.go -world world.json
```

## The protocol

Every message is one line of UTF-8 text ending with `\n`, at most 1024 bytes.
The client sends commands; the server answers each command with exactly one
line, in the same order:

- `OK` or `OK <data>`: the command succeeded. `<data>` is either `key=value`
  or a JSON value.
- `ERR <code> <REASON>`: the command failed.

The server can also send, at any time, event lines that do not answer a
command: `EVT <scope> <type> <details>`.

The first line of every connection is the greeting `OK hello proto=1`. Until
`CONNECT` succeeds, every other command answers `ERR 403 NOT_AUTHENTICATED`.

### Commands

| Command | Answer on success |
| --- | --- |
| `CONNECT <name>` | `OK connected` |
| `QUIT` | `OK bye`, then the server closes the connection |
| `LOOK` | `OK {"room":{"id","name","description","exits"},"players","items","item_counts","npcs"}` |
| `MOVE <direction>` | `OK room=<room id>` |
| `WHO` | `OK players=<n>` |
| `CHAT GLOBAL\|ROOM\|GROUP <message>` | `OK` (the message comes back as an event) |
| `GROUP CREATE` | `OK group=<id>` |
| `GROUP INVITE <player>` | `OK` |
| `GROUP JOIN <id>` | `OK group=<id>` |
| `GROUP LEAVE` | `OK` |
| `TAKE <item>` | `OK taken=<item id>` |
| `DROP <item>` | `OK dropped=<item id>` |
| `INVENTORY` | `OK [<item id>, ...]` (one entry per item) |
| `EQUIP <item>` | `OK equipped=<item id>` |
| `UNEQUIP <item>` | `OK unequipped=<item id>` |
| `EQUIPMENT` | `OK [<item id>, ...]` |
| `USE <item>` | `OK hp=<new hp>` |
| `STATUS` | `OK {"hp","max_hp","status","attack","defense","speed","luck","equipment","target"}` |
| `TALK <npc>` | `OK <sentence>` |
| `QUEST <npc>` | `OK {"quest_id","description","reward","status","progress"}` |
| `QUESTS` | `OK [{"quest_id","status","progress"}, ...]` |
| `ABANDON_QUEST <quest id>` | `OK` |
| `ATTACK [npc]` | `OK {"attacker_hp","target_hp","damage","status"}` |
| `DEFEND` | same as `ATTACK` |
| `FLEE` | same as `ATTACK` |

Command names are case-insensitive. Items, characters and quests can be named
by their id (`item.herbs`), and multi-word names are accepted.
`ATTACK` with no name continues the current fight. The `status` of a fight is
`combat`, `victory`, `defeated` or `fled`.

### Events

| Event | When |
| --- | --- |
| `EVT STATS players=<n>` | a player connects or leaves (sent to everyone) |
| `EVT ROOM PRESENCE ENTER\|LEAVE <player>` | a player enters or leaves your room |
| `EVT GLOBAL\|ROOM\|GROUP CHAT <player> <message>` | a chat message |
| `EVT ROOM COMBAT <sentence>` | something happens in a fight in your room |
| `EVT ROOM ITEM SPAWN <item id>` | an item appears in your room |
| `EVT ROOM ITEM DROP <player> <item id>` | a player drops an item, or loses a weapon on death |
| `EVT ROOM NPC DEATH\|SPAWN <npc id>` | a character dies or comes back |
| `EVT QUEST PROGRESS <quest id> <n>/<m>` | progress on one of your quests |
| `EVT GROUP INVITE <player> <group id>` | someone invited you to a group |

### Error codes

| Code | Reasons |
| --- | --- |
| 201 | `NAME_IN_USE` |
| 301 | `NO_EXIT` |
| 400 | `BAD_REQUEST` (wrong arguments, invalid UTF-8, line too long), `UNKNOWN_COMMAND` |
| 401 | `NOT_IN_GROUP` |
| 402 | `ALREADY_IN_GROUP` |
| 403 | `NOT_AUTHENTICATED` |
| 404 | `ITEM_NOT_FOUND`, `NPC_NOT_FOUND`, `PLAYER_NOT_FOUND`, `GROUP_INVITE_NOT_FOUND`, `ITEM_NOT_EQUIPPED`, ... |
| 405 | `NPC_NOT_HOSTILE` |
| 406 | `NO_QUEST_AVAILABLE` |
| 407 | `IN_COMBAT` (the command is not allowed during a fight) |
| 408 | `ITEM_NOT_EQUIPPABLE` |
| 409 | `ALREADY_CONNECTED` |
| 410 | `NOT_IN_COMBAT` |
| 411 | `ITEM_NOT_CONSUMABLE` |
| 412 | `HEALTH_ALREADY_AT_MAX` |
| 413 | `QUEST_LOCKED` (a required quest is not completed yet) |
| 429 | `TOO_MANY_REQUESTS`, `TOO_MANY_CONNECTIONS` |
| 500 | `INTERNAL_ERROR` |

Codes 407 and above are extensions of this implementation.

## Game rules

### Players

A new player starts in the world's `start_room` with 100 HP, attack 10,
defense 0, speed 10 and luck 0. The inventory holds up to 20 items.

### Items

Every item has a category and a `stat`:

| Category | Effect of `stat` |
| --- | --- |
| `Weapon` | added to attack |
| `Helmet`, `Chestplate` | added to defense |
| `Boots` | added to speed |
| `Ring` | added to luck (critical hit chance) |
| `Consumable` | HP restored by `USE`, never above the maximum |
| `Collectible` | no effect: used by quests |

One item per equipment slot. `EQUIP` replaces the item in that slot, which
goes back to the inventory.

### Combat

`ATTACK <npc>` starts a fight with an `Aggressive` character; each command is
one turn.

- **Initiative:** every turn, each side rolls `speed × random(0..1)`; the
  higher roll hits first. If the first hit kills, the other side does not hit.
- **Damage:** the player deals its attack; the character deals the damage of
  one of its actions, chosen at random. A critical hit (10% + luck) doubles the
  damage. Defense is subtracted from damage received, which is at least 1.
- **DEFEND:** the player does not attack and its defense is doubled for the
  turn.
- **FLEE:** succeeds if the player wins a speed roll; otherwise the character
  gets a free hit.
- **Death:** the equipped weapon is dropped in the room with a 50% chance,
  then the player respawns in `respawn_room` with 50 HP.
- **Moving** is not allowed during a fight.

Every player in the room sees each blow as `EVT ROOM COMBAT`. When a character
dies, the kill counts for the killer, or for every member of the killer's
group.

### Respawn of items and characters

The world refills itself lazily, when a player enters a room:

- items listed in the room come back after a 10-second cooldown, up to
  `max_items` instances per item type (default 5). The chance depends on the
  category (consumables often, weapons rarely) and decreases as the room fills
  up;
- a dead character comes back after at least 20 seconds, with a 30% chance
  on each visit.

### Groups

A group holds up to 4 players. `GROUP CREATE` makes one, `GROUP INVITE`
invites a player, and the invited player answers with `GROUP JOIN <id>`.
Group members share the `GROUP` chat and kill credit.

### Quests

A character with the `QuestGiver` behaviour gives one quest. `QUEST <npc>`
accepts it the first time; later, it shows the progress, or completes it when
the goal is reached.

- **fetch:** bring `count` items of a type. On completion they are removed
  from the inventory.
- **kill:** kill `count` times a character, after accepting the quest.

A quest can list other quests in `requires`. It can only be accepted once all
of them are completed (`ERR 413 QUEST_LOCKED` otherwise). Completed quests
cannot be abandoned.

### Limits

- at most 5 commands per second per connection (`ERR 429 TOO_MANY_REQUESTS`);
- at most 10 connections per IP address (`ERR 429 TOO_MANY_CONNECTIONS`);
- lines longer than 1024 bytes are discarded with `ERR 400 BAD_REQUEST`.

## World file

```json
{
  "start_room": "loc.square",
  "respawn_room": "loc.square",
  "rooms": {
    "loc.square": {
      "name": "Village Square", "description": "...",
      "width": 10, "height": 10,
      "exits": { "north": "loc.bakery" },
      "items": ["item.herbs"],
      "npcs": ["npc.guard"],
      "max_items": 4
    }
  },
  "items": {
    "item.herbs": { "name": "Healing Herbs", "description": "...",
                    "category": "Consumable", "stat": 15, "obtainable": true }
  },
  "npcs": {
    "npc.goblin": { "name": "Goblin", "description": "...",
                    "behaviour": "Aggressive", "hp": 20, "speed": 6,
                    "dialogs": ["Grr!"],
                    "actions": [{ "damage": 3, "sentence": "The Goblin scratches." }],
                    "quest": "" }
  },
  "quests": {
    "q.goblin": { "name": "...", "description": "...", "type": "kill",
                  "target": "npc.goblin", "count": 1, "reward": "item.sword",
                  "requires": ["q.herbs"] }
  }
}
```

- `behaviour` is `Aggressive`, `Passive` or `QuestGiver`.
- `max_items` and `requires` are optional.
- Unknown keys are an error, so a typo is found at startup instead of becoming
  a silent zero value.
- The loader checks every reference (exits, items, characters, quests,
  rewards, requirements), circular quest requirements, and that every room is
  reachable from `start_room`. All errors are reported together.

The included world has 37 rooms, 41 items, 35 characters and 14 quests: a
village, farmland, a forest, goblin caves, a swamp, a mine and a ruined castle
whose final boss is meant to be fought in a group.

## Technical choices

- **One goroutine per connection.** It reads lines (`bufio.Reader.ReadSlice`
  with a 1024-byte buffer), validates them and dispatches the command.
- **One lock for the world.** The dispatcher takes `World.Mu` once per command,
  so a command sees and changes the world atomically.
- **Non-blocking output.** Every player has an outbox channel and a writer
  goroutine. Sending never blocks the world: if a client stops reading and its
  outbox is full, messages to it are dropped instead of freezing everybody.
- **Clean disconnection.** When a connection ends, for any reason, the player
  is removed from the world, its room and group are told, and the connection
  is closed after its last messages are written.
- **Graceful shutdown.** A registry of open connections with a `WaitGroup`
  lets the server close everything and wait on SIGINT/SIGTERM.
- **GUI bridge.** The browser cannot open TCP connections, so `gui` opens one
  per browser tab. Server lines reach the page through Server-Sent Events
  (`GET /events`); commands go back through `POST /send`. A random session id
  links the two. Commands are queued and paced in the page, so the answers
  always match their commands and the rate limit is never hit.

## Logging

The server writes one JSON object per line to the log file, with `time`,
`level`, `msg` and key/value pairs: connections and disconnections, every
command and its result, world events (spawns, drops, deaths), quest progress,
rate-limit hits and errors.

```json
{"time":"2026-11-30T17:04:13+01:00","level":"INFO","msg":"world_loaded","rooms":37,"items":41,"npcs":35,"quests":14}
```

## Resources

- RFC 42TAP, the protocol specification provided with the subject
- [The Go Programming Language Specification](https://go.dev/ref/spec) and the
  standard library documentation: [`net`](https://pkg.go.dev/net),
  [`bufio`](https://pkg.go.dev/bufio), [`net/http`](https://pkg.go.dev/net/http),
  [`encoding/json`](https://pkg.go.dev/encoding/json), [`sync`](https://pkg.go.dev/sync)
- [Effective Go](https://go.dev/doc/effective_go)
- [MDN: Using server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)
- [MDN: Fetch API](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API)

### Use of AI

We used Claude (Anthropic) as a tutor and reviewer during the project:

- **Explanations:** TCP and sockets, goroutines, mutexes, channels, `defer`,
  `net/http`, Server-Sent Events, and how the parts of the GUI connect.
- **Design discussions:** combat rules, respawn, groups and quests. The final
  choices were ours.
- **Code review:** we wrote most of the server and asked for reviews; the AI
  pointed out bugs (scope errors, deadlock and leak risks, protocol mistakes)
  and we fixed them.
- **Generated parts:** a first draft of this README. We read, tested and adapted everything  before committing it.