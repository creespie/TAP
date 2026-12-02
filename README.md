*This project has been created as part of the 42 curriculum by lurossi, lmezzaba.*
 
# TAP — The Answer Protocol
 
A small shared-world, retro text adventure (a MUD) written in **Go**: one TCP game
server, one command-line client and one graphical client, all speaking the
line-based protocol defined in **RFC 42TAP**.
 
---
 
## Table of contents
 
1. [Description](#description)
2. [Instructions](#instructions)
3. [Building and Running](#building-and-running)
4. [Architecture](#architecture)
5. [Protocol Implementation](#protocol-implementation)
6. [Combat System](#combat-system)
7. [Quest System](#quest-system)
8. [World Design](#world-design)
9. [Server Logging](#server-logging)
10. [Testing](#testing)
11. [Group Contributions](#group-contributions)
12. [Resources](#resources)
---
 
## Description
 
Before loot boxes, players met in shared worlds made only of text. TAP rebuilds
that idea: several players connect to the same server, walk through a map of
rooms, chat, form groups, pick up and drop items, talk to NPCs, fight monsters
and complete quests, all in real time.
 
The project contains:
 
| Component | Path | What it does |
|-----------|------|--------------|
| **Server** | `cmd/server`, `internal/` | TCP server implementing every command and event of RFC 42TAP, plus combat, quests, item respawn and structured logging. |
| **CLI client** | `cmd/CLI` | Terminal client: sends raw protocol commands and prints every server line as it arrives. |
| **GUI client** | `cmd/gui` | Web-based graphical client: a small Go program that bridges a browser page to the game server. |
| **World data** | `world.json` | Static world: 37 rooms, 35 NPCs, 41 item types, 14 quests. |
| **World checker** | `cmd/worldcheck.go` | Debug tool that loads `world.json` and prints and checks every room and item instance. |
 
Main features:
 
- the complete RFC 42TAP command set: `CONNECT`, `LOOK`, `MOVE`, `CHAT`, `TAKE`,
  `DROP`, `INVENTORY`, `TALK`, `ATTACK`, `STATUS`, `QUEST`, `QUESTS`, `WHO`,
  `GROUP` (`CREATE`/`INVITE`/`JOIN`/`LEAVE`) and `QUIT`, with the RFC events
  (`ROOM`, `GLOBAL`, `GROUP`, `STATS`)
- extra commands: `DEFEND`, `FLEE`, `USE`, `EQUIP`, `UNEQUIP`, `EQUIPMENT` and
  `ABANDON_QUEST`
- unique item instances: an item taken from a room disappears from it, and a
  dropped item can be picked up by anyone
- items can be referenced by id (`item.herbs`), by short id (`herbs`) or by
  display name (`Healing Herbs`), and multi-word names are supported
- turn-based combat with speed-based initiative, critical hits, equipment and
  respawn
- fetch and kill quests with prerequisites (quest chains) and item rewards
- items and NPCs that respawn over time
- JSON structured logs with flood and connection-abuse detection
No persistence: the world is rebuilt from `world.json` every time the server
starts.
 
---
 
## Instructions
 
### Requirements
 
- **Go 1.18 or newer** (the code uses generics; it is tested with Go 1.24)
- **GNU make**
- for the GUI: any modern web browser
The project has **no external dependencies**: it uses only the Go standard
library.
 
### Quick start
 
```sh
make                 # build server, client and gui
make run-server      # terminal 1: start the server on port 4242
make run-client      # terminal 2: CLI client (asks for IP, port and username)
make run-client-gui  # terminal 3: GUI bridge, then open http://localhost:8080
```
 
In the CLI, answer `localhost`, `4242` and a username, then type commands such
as `LOOK`, `MOVE north`, `TAKE Loaf of Bread`, `CHAT GLOBAL hello` or `QUIT`.
 
---
 
## Building and Running
 
The build tool is a **Makefile** that wraps the standard `go` toolchain. The Go
module is named `tap` (`go.mod`).
 
### Make targets
 
| Target | Description |
|--------|-------------|
| `make` / `make all` | Builds `./server`, `./client` and `./gui`. A binary is rebuilt only when a `.go` file, `go.mod` or the GUI page changes. |
| `make install` | Downloads the module dependencies (`go mod download`). There are none today, so this only checks the module. |
| `make run-server` | Builds and starts the server. Extra flags go in `ARGS`. |
| `make run-client` | Builds and starts the CLI client. |
| `make run-client-gui` | Builds and starts the GUI bridge. |
| `make lint` | Runs `go vet ./...` and fails if `gofmt -l .` reports any file. |
| `make fmt` | Formats all the code with `gofmt -w .`. |
| `make clean` | Removes the three binaries. |
| `make re` | `clean`, then `all`. |
 
### Server
 
```sh
make run-server ARGS="-port 5000 -seed 42"
# or directly
./server -port 4242 -host "" -world world.json -seed 0 -log server.log
```
 
| Flag | Default | Meaning |
|------|---------|---------|
| `-port` | `4242` | TCP port to listen on |
| `-host` | `""` | address to bind (empty = all interfaces) |
| `-world` | `world.json` | world file to load |
| `-seed` | `0` | seed for every random roll; `0` uses the current time. A fixed seed makes combat and respawns reproducible. |
| `-log` | `server.log` | log file (appended); logs also go to stdout. `-log ""` logs to stdout only. |
 
The server refuses to start if the world file is invalid, and prints every
problem found. `Ctrl+C` (SIGINT) or SIGTERM closes every connection and stops
the server cleanly.
 
### CLI client
 
```sh
make run-client
```
 
The client asks interactively for the server IP (or `localhost`), the port and
a username, then:
 
- prints every line from the server as soon as it arrives, prefixed with `<`.
  A background goroutine reads from the server, so events show up even while
  you are typing.
- sends each line you type to the server unchanged.
**Command interface choice:** we chose option (1) of the subject: commands are
typed **in RFC syntax** (`MOVE north`, `CHAT ROOM hi`, `TAKE Healing Herbs`).
The CLI is a thin, transparent client. It is also our debugging tool, because
what you type is exactly what the server receives. `QUIT` waits up to one
second for `OK bye`, then exits.
 
### GUI client
 
```sh
make run-client-gui                                        # bridge on localhost:8080, game server localhost:4242
make run-client-gui SERVER_ADDR=10.12.3.4:4242 GUI_LISTEN=localhost:9000
```
 
Then open the printed address (default <http://localhost:8080>). In the login
form, enter the game server address (pre-filled with `SERVER_ADDR`) and a
player name. **Every browser tab is a separate player**, which makes it easy to
test multiplayer on one machine.
 
---
 
## Architecture
 
```
cmd/
  server/main.go        listener, one goroutine per connection, line reader, shutdown
  CLI/main.go           terminal client
  gui/main.go           HTTP <-> TCP bridge for the GUI
  gui/index.html        the GUI page (HTML + CSS + JavaScript), embedded in the binary
  worldcheck.go         world loading debug tool
internal/
  transport/            dispatcher (reqDispacher.go) and connection registry
  handlers/             one function per command, event broadcasting, combat, quests, respawn
  world/                runtime structs, JSON loader and validator, game constants
  log/                  asynchronous JSON logger and abuse detection
world.json              static world data
```
 
### Dispatcher
 
All parsing happens in one place, `transport.DispatchRequest`. It:
 
1. splits the line into fields; the command name is upper-cased, so commands
   are case-insensitive
2. lets only `CONNECT` through before authentication; any other command gets
   `ERR 403 NOT_AUTHENTICATED`
3. checks the number of arguments of each command (wrong count:
   `ERR 400 BAD_REQUEST`)
4. calls the matching handler in `internal/handlers`
A single `switch` keeps the whole command table readable in one file. The
handlers only contain game logic and never parse text.
 
### Concurrency model
 
- **One goroutine per TCP connection** reads lines with a 1024-byte
  `bufio.Reader`. A line split across TCP packets is buffered until its `\n`.
  Several lines in one packet are handled one by one, in order.
- **One global mutex (`World.Mu`)** protects the whole world. Every command
  runs entirely under the lock, so a command is atomic: two players can never
  take the same item, and an NPC cannot die twice. Commands are tiny (map
  lookups), so the lock is held for microseconds and a single lock is simpler
  and safer than fine-grained locking.
- **One outbox per player:** each player has a buffered channel (64 lines) and
  a dedicated writer goroutine that writes to the socket. Handlers never write
  to a player's socket themselves. They put the line in the outbox with a
  non-blocking send, so a slow or dead client can never block the server or a
  broadcast. If the outbox is full, the line is dropped for that client only.
  If a write fails, the writer closes the connection, and the reader goroutine
  then cleans up the player.
- **Disconnects:** when a connection ends (`QUIT`, closed socket, network
  error), the player is first removed from the world, its room and its group,
  and only then are `EVT ROOM PRESENCE LEAVE`, `EVT GROUP LEAVE` and
  `EVT STATS` broadcast. Nobody ever receives an event about a player who is
  still half-registered.
- **Logging** is asynchronous: log lines go into a channel and a single
  goroutine writes them, so disk I/O never happens while the world lock is held.
### GUI design
 
A browser page cannot open a raw TCP socket, so the GUI has two parts:
 
```
browser page ──HTTP──> gui (Go bridge) ──TCP──> game server
```
 
- `GET /events` opens a game connection and streams every server line to the
  page with **Server-Sent Events**.
- `POST /send` writes one command line to that connection.
- The bridge never interprets the protocol: it only forwards whole lines.
  Requests whose `Host`/`Origin` are not the bridge itself are refused, so
  another website cannot drive it.
The page is plain HTML/CSS/JavaScript with no framework, embedded in the Go
binary with `go:embed`. We chose a web GUI because the subject explicitly
allows "web-based" toolkits. It needs no GUI library, is portable to every
42 machine, and makes it easy to open several players side by side. The page
renders all server text with `textContent`, never `innerHTML`, so nothing the
server sends can inject HTML.
 
The GUI provides:
 
- a room panel (name, description, exits as `MOVE` buttons, items with `Take`,
  NPCs with `Talk` / `Quest` / `Attack`, players in the room)
- an inventory with `Equip` / `Drop` buttons
- a character sheet (`STATUS`), with `Attack` / `Defend` / `Flee` during combat
- a chat view separated from the game log, with Global / Room / Group tabs
- group, quest and `Quit` panels
- a free command line for every other command
- the number of players online (`EVT STATS` / `WHO`)
After every `TAKE`, `DROP`, move or room event it automatically re-sends `LOOK`
and `INVENTORY`, so the room view always matches the server.
 
Responses are matched to commands in order: the server answers commands in the
order it receives them. The page sends commands through a queue (at most about
4 per second) and pairs each `OK`/`ERR` line with the oldest command still
waiting. `EVT` lines are handled separately.
 
---
 
## Protocol Implementation
 
The server implements RFC 42TAP: TCP, UTF-8, one message per line ended by
`\n` (a trailing `\r` is also accepted), greeting `OK hello proto=1`, then
`CONNECT <username>`. Every command and event of the RFC is supported.
This section lists **everything that differs from the RFC or that the RFC
leaves open**, with the reason.
 
### Clarifications of underspecified points
 
| Topic | Our choice | Reason |
|-------|-----------|--------|
| Username | one token, valid UTF-8, no control characters, unique among connected players (`ERR 201 NAME_IN_USE`) | spaces would break `EVT ... <name> <message>` parsing |
| Commands before `CONNECT` | `ERR 403 NOT_AUTHENTICATED` | RFC state machine: commands only in the AUTHENTICATED state |
| Second `CONNECT` on the same connection | `ERR 409 ALREADY_CONNECTED` | one identity per connection |
| Empty line | silently ignored | nothing to answer |
| `WHO` | `OK players=<n>` (RFC §5.2.2) | we follow the RFC rather than the JSON example of the subject; players in the room come from `LOOK` |
| `TALK` | `OK <dialogue line>` in plain text (RFC §5.4.4); the NPC's lines rotate on each `TALK` | follows the RFC example |
| `MOVE` directions | case-insensitive; besides compass points, the world uses `up` / `down` | stairs and cellars |
| Group ids | positive integers (`OK group=36`) | short and easy to type in `GROUP JOIN` |
| `CHAT` scope | case-insensitive (`GLOBAL`, `ROOM`, `GROUP`); the message keeps its spacing; the sender also receives its own `EVT ... CHAT` | the client shows chat only from events |
 
### Extensions to existing replies (extra fields; clients that ignore them still work)
 
- **`LOOK`**: adds `"item_counts": {"item.bread": 2}`. `"items"` lists each
  item **type** once, and `item_counts` gives how many instances lie in the
  room. Several identical instances can exist (for example 3 Healing Herbs).
- **`STATUS`**: besides `hp`, `max_hp`, `status` (`"healthy"` or `"combat"`),
  it adds `attack`, `defense`, `speed`, `luck` (including equipment bonuses),
  `equipment` (slot → item id) and `target` (the NPC being fought).
- **`ATTACK`**: the RFC JSON (`attacker_hp`, `target_hp`, `damage`, `status`),
  where `status` is `"combat"`, `"victory"`, `"defeated"` or (for `FLEE`)
  `"fled"`.
- **`QUEST`**: quests are accepted automatically, so `status` is `"active"`
  (with `"progress": "x/y"`) or `"completed"`, never `"available"`. See
  [Quest System](#quest-system).
### Additional commands
 
| Command | Reply | Description |
|---------|-------|-------------|
| `ATTACK` (no argument) | as `ATTACK` | keeps fighting the current target |
| `DEFEND` | combat JSON | skip your attack, double your defense for this turn |
| `FLEE` | combat JSON, `status` `"fled"` or `"combat"` | try to escape the fight |
| `USE <item>` | `OK hp=<n>` | consume a `Consumable` item to heal |
| `EQUIP <item>` | `OK equipped=<id>` | move an item from the inventory to its slot (the previous item goes back to the inventory) |
| `UNEQUIP <item>` | `OK unequipped=<id>` | move an equipped item back to the inventory |
| `EQUIPMENT` | `OK ["item.id", ...]` | list the equipped items |
| `ABANDON_QUEST <quest_id>` | `OK` | drop an active quest and lose its progress |
 
### Group events
 
| Event | Sent to |
|-------|---------|
| `EVT GROUP INVITE <inviter> <group_id>` | the invited player |
| `EVT GROUP JOIN <player>` | every member of the group |
| `EVT GROUP LEAVE <player>` | the remaining members (also when a member disconnects) |
| `EVT GROUP CHAT <player> <message>` | every member of the group |
 
An invite stays valid until it is used. A player can hold several invites.
Joining a group that has become empty fails with `GROUP_WAS_DISBANDED`.
 
### Additional events
 
All of them follow the RFC ABNF `EVT SP event-type SP event-data`. A client
that does not know them can simply ignore them.
 
| Event | Sent to | Meaning |
|-------|---------|---------|
| `EVT ROOM COMBAT <text>` | room | one line of combat narration (hits, criticals, defeats) |
| `EVT ROOM NPC DEATH <npc_id>` | room | an NPC was killed |
| `EVT ROOM NPC SPAWN <npc_id>` | room | a dead NPC came back |
| `EVT ROOM ITEM SPAWN <item_id>` | room | a new item instance appeared |
| `EVT ROOM ITEM DROP <player> <item_id>` | room | a defeated player dropped their weapon |
| `EVT QUEST PROGRESS <quest_id> <n>/<m>` | the player (and their group) | a kill counted for a quest |
 
### Error codes
 
RFC codes are used with their RFC meaning: `201 NAME_IN_USE`, `301 NO_EXIT`,
`401 NOT_IN_GROUP`, `402 ALREADY_IN_GROUP`, `404 ITEM_NOT_FOUND`,
`404 ITEM_NOT_IN_INVENTORY`, `404 NPC_NOT_FOUND`, `405 NPC_NOT_HOSTILE` and
`406 NO_QUEST_AVAILABLE`. Codes `900`/`901` are client-side codes and are never
sent by the server.
 
Additional codes, chosen inside the RFC classes (4xx = the command failed but
the session continues; 5xx = server problem):
 
| Code | Message | When |
|------|---------|------|
| 400 | `BAD_REQUEST` | malformed line: wrong number of arguments, line over 1024 bytes, invalid UTF-8, control characters in a chat message, unknown `CHAT` scope or `GROUP` subcommand |
| 400 | `UNKNOWN_COMMAND` | command name not recognised |
| 403 | `NOT_AUTHENTICATED` | command other than `CONNECT` before authentication |
| 404 | `PLAYER_NOT_FOUND` | `GROUP INVITE` to a player who is not online |
| 404 | `GROUP_INVITE_NOT_FOUND` | `GROUP JOIN` without a valid invite |
| 404 | `GROUP_WAS_DISBANDED` | the invited group is now empty |
| 404 | `ITEM_NOT_EQUIPPED` | `UNEQUIP` of an item that is not equipped |
| 404 | `QUEST_NOT_FOUND` | `ABANDON_QUEST` of a quest the player does not have |
| 407 | `IN_COMBAT` | `MOVE`, or `ATTACK` on a different NPC, during a fight |
| 408 | `ITEM_NOT_EQUIPPABLE` | `EQUIP` of a consumable or collectible |
| 409 | `ALREADY_CONNECTED` | second `CONNECT` on the same connection |
| 410 | `NOT_IN_COMBAT` | `DEFEND` / `FLEE` outside a fight |
| 411 | `ITEM_NOT_CONSUMABLE` | `USE` of a non-consumable item |
| 412 | `HEALTH_ALREADY_AT_MAX` | `USE` with full HP |
| 412 | `QUEST_LOCKED` | `QUEST` whose prerequisite quests are not completed |
| 412 | `QUEST_ALREADY_COMPLETED` | `ABANDON_QUEST` of a completed quest |
| 429 | `TOO_MANY_REQUESTS` | more than 100 commands in one second on one connection |
| 429 | `TOO_MANY_CONNECTIONS` | more than 10 simultaneous connections from one IP; sent instead of the greeting, then the connection is closed |
| 500 | `INTERNAL_ERROR` | a reply could not be encoded (should never happen) |
 
### Resource limits (RFC §9.4)
 
| Limit | Value |
|-------|-------|
| line length | 1024 bytes including `\n`; longer lines are discarded and answered `ERR 400 BAD_REQUEST` |
| commands per connection (chat included) | 100 per second |
| simultaneous connections per IP | 10 |
| messages waiting for one client | 64 lines |
 
### Item references and multi-word names
 
`TAKE`, `DROP`, `USE`, `EQUIP` and `UNEQUIP` accept everything after the
command name as the item, case-insensitively, as:
 
- the canonical id (`item.herbs`)
- the id without its prefix (`herbs`)
- the display name (`Healing Herbs`, `healing herbs`)
`TALK`, `ATTACK` and `QUEST` accept NPCs the same way (`npc.baker`, `baker`,
`Baker`, `River Troll`). Replies always contain the canonical id, for example
`TAKE Loaf of Bread` → `OK taken=item.bread`.
 
---
 
## Combat System
 
### Stats
 
| Stat | Player base | Raised by |
|------|-------------|-----------|
| HP | 100 (max 100) | `USE` of consumables |
| Attack | 10 | weapon (`stat` of the item) |
| Defense | 0 | helmet + chestplate |
| Speed | 10 | boots |
| Luck | 0 | ring |
 
Each NPC has its own HP (from 12 for the Cave Bat to 240 for the Fallen King),
its own speed and a list of attacks, each with a damage value and a sentence
(for example the River Troll: 11 or 19 damage). Only NPCs with the
`Aggressive` behaviour can be attacked; the others answer
`ERR 405 NPC_NOT_HOSTILE`.
 
### Turns and initiative
 
Combat is **turn-based and player-driven**: each `ATTACK`, `DEFEND` or `FLEE`
is one turn, so nothing happens while the player thinks.
 
On every `ATTACK` turn, initiative is rolled again:
 
```
player goes first  if  player.speed × rand[0,1)  >  npc.speed × rand[0,1)
```
 
The first fighter hits, and the other hits back if still alive. Fast players
usually strike first, but a slow player still has a chance. Initiative is
rerolled each turn so that one roll never decides the whole fight.
 
### Damage
 
```
player → NPC : damage = attack,           ×2 on a critical (chance 10% + luck%)
NPC → player : damage = random attack,    ×2 on a critical (chance 10%),  − player defense
every hit deals at least 1 damage
```
 
The formula is simple to compute and to explain: weapons raise your damage,
armour lowers the damage you take, and luck raises your critical chance.
 
### States and extra commands
 
- **Entering combat:** the first `ATTACK <npc>` sets the NPC as your target and
  `STATUS` shows `"status": "combat"`. While in combat you cannot `MOVE`
  (`ERR 407 IN_COMBAT`) or attack another NPC. `ATTACK` with no argument
  attacks the current target.
- **`DEFEND`:** you skip your attack and the NPC hits you against **doubled
  defense**. It is useful once you wear armour, to wait for a better moment
  (for example to `USE` a healing item).
- **`FLEE`:** a speed roll like initiative. On success the combat ends
  (`"status": "fled"`). On failure the NPC gets a free hit.
- **`USE <consumable>`:** heals by the item's `stat`, up to max HP. It is not a
  turn, so a player can heal during a fight but must spend items to do it.
- **Several players** can fight the same NPC; its HP is shared. When it dies,
  every player fighting it leaves combat.
- **Ending combat:** the NPC dies (`"victory"`), the player dies
  (`"defeated"`) or the player flees (`"fled"`).
### Death and respawn
 
When a player reaches 0 HP:
 
1. the room receives `EVT ROOM COMBAT <name> has been defeated`
2. with a 50% chance the equipped weapon falls on the floor of that room
   (`EVT ROOM ITEM DROP`), so death has a cost and another player can pick the
   weapon up
3. combat ends and the player respawns in the safe room (`loc.square`, which
   has no hostile NPC) with **50 HP** (reduced health), with the usual
   `PRESENCE` events
A killed NPC stays dead for at least 20 seconds. After that, each time a player
enters its room there is a 30% chance that it comes back with full HP
(`EVT ROOM NPC SPAWN`). An NPC that is not killed keeps its damage, so players
can wear down a strong boss over several attempts.
 
### Logging
 
Every hit, critical, defeat, respawn and weapon drop is logged
(`world_combat`, `world_item_dropped_on_death`, `world_npc_respawned`) and
broadcast to the players in the room.
 
---
 
## Quest System
 
### Definition
 
Each quest is defined in `world.json` and is given by exactly one
`QuestGiver` NPC:
 
```json
"q.rats": {
  "name": "Rats in the Cellar",
  "description": "Kill the Giant Rat in the tavern cellar, then return to the Innkeeper.",
  "type": "kill",            // "fetch" or "kill"
  "target": "npc.giant_rat", // item id (fetch) or npc id (kill)
  "count": 1,
  "reward": "item.iron_helm",
  "requires": []             // quests that must be completed first
}
```
 
### Progression
 
All interaction goes through `QUEST <npc>`, so the RFC command set is enough
to play:
 
1. **First `QUEST <npc>`: accept.** If every quest in `requires` is completed,
   the quest becomes active and the reply shows its description, reward and
   progress (`"status": "active", "progress": "0/3"`). Otherwise the reply is
   `ERR 412 QUEST_LOCKED`.
2. **Tracking.**
   - **fetch:** progress is the number of target items currently in your
     inventory, so it goes up and down as you take and drop them.
   - **kill:** each kill of the target NPC while the quest is active counts
     one. If you are in a group, **every member** with the same active quest
     gets the kill, wherever they are, and receives
     `EVT QUEST PROGRESS <quest> n/m`.
3. **`QUEST <npc>` again: validation.** The server checks the objective. If it
   is not reached yet, it replies with the current progress. If it is reached:
   - for fetch quests, the required items are removed from the inventory
     (delivered)
   - a **new instance** of the reward item is added to the inventory
   - the quest is marked `completed`
4. After that, `QUEST <npc>` answers `ERR 406 NO_QUEST_AVAILABLE`: quests are
   not repeatable.
Completion is **manual**: you must go back to the quest giver. This makes
quests feel like errands, and it lets the player choose when to hand items in.
 
`QUESTS` lists every active quest (with progress) and every completed one.
`ABANDON_QUEST <quest_id>` removes an active quest and resets its progress, so
it can be accepted again later. A completed quest cannot be abandoned
(`ERR 412 QUEST_ALREADY_COMPLETED`).
 
### Rewards and chains
 
Rewards are equipment and consumables that are never placed in the world
(`"obtainable": false`), so quests are the only way to get them. The 14 quests
form a progression:
 
| Quest | Giver | Type | Objective | Reward | Requires |
|-------|-------|------|-----------|--------|----------|
| `q.herbs` | Merchant | fetch | 2 Healing Herbs | Leather Armor | — |
| `q.wheat` | Baker | fetch | 3 Bundles of Wheat | Honey Cake | — |
| `q.rats` | Innkeeper | kill | Giant Rat | Iron Helm | — |
| `q.boar` | Farmer | kill | Wild Boar | Hunting Bow | — |
| `q.fish` | Fisherman | fetch | 3 Silver Trout | Pearl Ring | — |
| `q.wolf` | Hunter | kill | Alpha Wolf | Swift Boots | — |
| `q.red_goblin` | Blacksmith | kill | Red Goblin | Iron Sword | — |
| `q.glowcaps` | Alchemist | fetch | 3 Glowcap Mushrooms | Silver Ring | — |
| `q.restless_dead` | Priest | kill | Restless Skeleton | Blessed Mace | — |
| `q.silk` | Swamp Witch | fetch | 2 Spider Silk | Shadow Boots | `q.glowcaps` |
| `q.ore` | Miner | fetch | 3 Iron Ore | Chainmail | — |
| `q.golem` | Dwarf Prospector | kill | Stone Golem | Dwarven Plate | `q.ore` |
| `q.chief` | Old Soldier | kill | Goblin Chieftain | Steel Sword | `q.red_goblin` |
| `q.king` | Ghostly Herald | kill | Fallen King | Ring of the Fallen King | `q.chief`, `q.golem`, `q.restless_dead` |
 
The loader rejects a world where a quest points to an unknown item, NPC or
quest, where a kill target is not `Aggressive`, or where requirements form a
cycle (a quest that could never be started).
 
Quest accept, progress, check, completion and abandon are all logged
(`quest_accepted`, `quest_progress`, `quest_checked`, `quest_completed`,
`quest_abandoned`).
 
---
 
## World Design
 
The world lives in `world.json` (JSON was chosen because Go reads it with the
standard library). The loader rejects unknown keys, so a typo in the file is an
error instead of a silent zero value. It also checks that every exit, item,
NPC and quest reference exists, that each NPC is placed in only one room, and
that **every room can be reached from the start room**. The server does not
start if any check fails.
 
### Map
 
The world has 37 rooms. North is up, and `*` marks a room with a `down` exit
(Tavern → Tavern Cellar, Graveyard → Crypt, Mine Entrance → Mine Shafts →
Deep Mine). Every exit has a matching exit back.
 
```
                            Graveyard*
                              │
                            Chapel ────── Bakery ────── Forge
                              │             │             │
              Windmill      Tavern* ───── SQUARE ────── Market ────── Alchemist
                │                           │
Orchard ───── Farm ──────── Meadow ────── Gate
                              │             │
Lake ──────── Clearing ──── Forest ────── Road ──────── Goblin Cave ─ Tunnels ───── Chief's Hall
                │             │             │
              Wolf Den      Thicket       Bridge ────── Foothills >>
                                            │
                            Witch Hut ─── Swamp
                                            │
                                          Bog
 
>> east of the Bridge:
 
                                          Throne Room
                                            │
              Mine Entr.*   Watchtower    Courtyard
                │             │             │
Bridge ────── Foothills ─── Windy Pass ── Castle Gate
```
 
- **Start and respawn room:** Village Square (`loc.square`), the hub of the
  village, with no enemies.
- **Loops** (so the map is never a line and a full circuit is possible):
  - Square → Bakery → Forge → Market → Square
  - Square → Tavern → Chapel → Bakery → Square
  - Gate → Meadow → Forest → Road → Gate
- **Optional branches:** 14 dead-end rooms such as the Cellar, the Crypt, the
  Windmill, the Lake, the Wolf Den, the Goblin tunnels, the Witch's Hut, the
  Deep Mine and the Throne Room. They hold the quest targets, the bosses and
  the best loot.
- **Difficulty grows with distance:** the village is safe or easy (Giant Rat,
  Skeleton). The forest and farmland have medium enemies (Boar, Wolf,
  Goblins). The swamp, the mine and the castle hold the strongest ones (River
  Troll, Stone Golem, Skeleton Knight, Fallen King).
### NPC roles
 
35 NPCs with three behaviours:
 
| Role | Count | Behaviour |
|------|-------|-----------|
| **Passive (dialogue)** | 4 | Town Crier, Old Drunk, Village Guard, Miller: rotating dialogue lines with hints about the world. |
| **QuestGiver** | 14 | Baker, Merchant, Innkeeper, Blacksmith, Priest, Hunter, Witch, Dwarf, …: dialogue plus one quest each (`QUEST <npc>`). |
| **Aggressive (enemy)** | 17 | from the Cave Bat (12 HP) to the Fallen King (240 HP, 3 attacks); can be attacked, fight back and respawn. |
 
### Items
 
41 item types in 7 categories:
 
| Category | Examples | Use |
|----------|----------|-----|
| Consumable | Healing Herbs, Loaf of Bread, Silver Trout, Honey Cake | `USE` heals `stat` HP |
| Weapon | Rusty Dagger, Soldier's Spear, Runeblade, Steel Sword | `EQUIP`: +`stat` attack |
| Helmet / Chestplate | Leather Cap, Knight's Helm, Chainmail, Dwarven Plate | `EQUIP`: +`stat` defense |
| Boots | Leather Boots, Swift Boots, Shadow Boots | `EQUIP`: +`stat` speed |
| Ring | Lucky Ring, Pearl Ring, Ring of the Fallen King | `EQUIP`: +`stat` luck |
| Collectible | Wheat, Iron Ore, Spider Silk, Wolf Fang, Goblin Totem | quest objectives and trophies |
 
**Distribution:** 27 types are placed in rooms (`"obtainable": true`): food
near the village and in the wild, collectibles where their quest says, good
weapons in dangerous rooms (Silver Dagger in the Crypt, Runeblade in the Throne
Room). The other 14 types are quest rewards only.
 
**Unique instances and respawn:** every item in the world is a separate
instance with its own number. `TAKE` moves that instance from the room to the
inventory and `DROP` moves it back, so an item can never be duplicated. To
keep the world playable with many players, each room slowly regenerates the
item types it starts with. When a player enters a room (at most once every
10 seconds per room), each native item type below the room's `max_items` cap
spawns a new instance with probability:
 
```
base / (1 + already_created / 20), never below 2%
base = 60% consumables, 4% weapons, 20% other
```
 
Food comes back often, weapons rarely, and every item becomes rarer the more
copies have been created.
 
### Checking the world
 
```sh
go run ./cmd -world world.json
```
 
This prints every room with its exits, NPCs and item instances, and checks that
every item instance is unique.
 
---
 
## Server Logging
 
### Format
 
One **JSON object per line** (JSON Lines), easy to read with `jq`, `grep` or any
log collector:
 
```json
{"time":"2026-11-30T14:24:51.379115+01:00","level":"INFO","msg":"command","conn_id":2,"player":"alice","cmd":"TAKE","params":"Loaf of Bread"}
{"time":"2026-11-30T14:24:51.379142+01:00","level":"INFO","msg":"response","player":"alice","line":"OK taken=item.bread"}
{"time":"2026-11-30T14:24:51.379160+01:00","level":"INFO","msg":"world_item_taken","player":"alice","item":"item.bread","room":"loc.bakery"}
```
 
Every line has `time` (RFC 3339 with nanoseconds), `level` and `msg` (the event
type), followed by event-specific fields.
 
### Levels
 
| Level | Used for |
|-------|----------|
| `INFO` | normal activity: connections, commands, responses, world changes, quests |
| `WARN` | error responses sent to clients and suspected abuse |
| `ERROR` | server failures: world file invalid, cannot listen, accept failed |
 
### Event types
 
| `msg` | Fields | Logged when |
|-------|--------|-------------|
| `world_loaded`, `server_listening`, `server_shutting_down` | rooms, items, npcs, quests, seed / addr | startup and shutdown |
| `client_connected` / `client_disconnected` | conn_id, addr (IP:port) | TCP connection opened / closed |
| `client_logged` | username, addr | successful `CONNECT` |
| `command` | conn_id, player, cmd, params | every command received (params truncated to 300 bytes) |
| `response` / `response_error` | player, (code), line | every `OK` / `ERR` sent to a client |
| `world_player_moved` | player, from, to | movement and respawn |
| `world_item_taken`, `world_item_dropped`, `world_item_equipped`, `world_item_unequipped`, `world_item_consumed`, `world_item_spawned`, `world_item_dropped_on_death` | player, item, room | every item movement |
| `world_npc_talk`, `world_npc_respawned` | player / npc, room | NPC interactions |
| `world_combat` | room, event | every combat action and result |
| `quest_accepted`, `quest_progress`, `quest_checked`, `quest_completed`, `quest_abandoned` | player, quest, progress | quest life cycle |
| `command_flood` | conn_id, player, limit_per_sec | first time a connection exceeds 100 commands/s in a second |
| `rapid_connections` | ip, limit | a connection is refused because its IP already has 10 open |
| `message_too_long`, `invalid_utf8` | conn_id | malformed input |
| `world_load_failed`, `listen_failed`, `accept_failed` | err | errors |
 
### Output and performance
 
- Logs are written to **stdout** and appended to **`server.log`** (path set
  with `-log`; `-log ""` for stdout only).
- Logging is **asynchronous**: `logger.Info/Warn/Error` only format the line
  and put it in a 65,536-line channel. One goroutine writes the lines. The
  game never waits for the disk. If the channel is ever full, the line is
  dropped rather than slowing the server down.
### Monitoring and abuse detection
 
```sh
tail -f server.log | jq -c .                                          # live, readable
jq -c 'select(.level != "INFO")' server.log                           # warnings and errors only
jq -c 'select(.msg == "command_flood" or .msg == "rapid_connections")' server.log
jq -r 'select(.msg == "command") | .player' server.log | sort | uniq -c | sort -rn   # most active players
jq -c 'select(.msg | startswith("quest_"))' server.log                # quest activity
jq -c 'select(.msg == "client_connected") | .addr' server.log         # who connects from where
```
 
Abuse protection:
 
- **command flooding:** more than 100 commands in one second on a connection
  are answered `ERR 429 TOO_MANY_REQUESTS` and not executed. A
  `command_flood` warning is logged once per burst.
- **rapid connections:** an IP can hold at most 10 connections at once. Extra
  connections receive `ERR 429 TOO_MANY_CONNECTIONS` and are closed, and a
  `rapid_connections` warning is logged.
- **malformed input:** oversized lines and invalid UTF-8 are rejected and
  logged.
---
 
## Testing
 
### Automatic checks
 
```sh
make lint                          # go vet + gofmt
go run ./cmd -world world.json     # world file validation
go build -race -o server_race ./cmd/server && ./server_race   # play with the race detector on
```
 
### Multiplayer
 
1. `make run-server ARGS="-seed 42"` (a fixed seed makes rolls reproducible).
2. Open two CLI clients (`make run-client`) and two GUI tabs
   (`make run-client-gui`, then open the page twice) with four different names.
3. Check:
   - each login sends `EVT STATS players=<n>` to everyone, and `WHO` returns
     the same number
   - a second login with an existing name gets `ERR 201 NAME_IN_USE`
   - `CHAT GLOBAL hi` reaches everyone, `CHAT ROOM hi` only players in the same
     room, and `CHAT GROUP hi` only group members (or `ERR 401 NOT_IN_GROUP`)
   - `MOVE north`: players in the old room get `EVT ROOM PRESENCE LEAVE`,
     players in the new room get `ENTER`
   - item uniqueness: in the Bakery, A does `TAKE Loaf of Bread`, B does
     `LOOK` (the bread is gone), A does `DROP bread`, B does `TAKE item.bread`
   - groups: A `GROUP CREATE`, A `GROUP INVITE B` (B gets `EVT GROUP INVITE`),
     B `GROUP JOIN <id>` (A gets `EVT GROUP JOIN`)
   - abrupt disconnect: close a client with `Ctrl+C`. The others receive
     `EVT ROOM PRESENCE LEAVE`, `EVT GROUP LEAVE` and `EVT STATS`, and the
     server keeps running.
   - responsiveness: while one client is typing, events from the others still
     appear immediately (CLI and GUI)
### Protocol robustness with `nc`
 
```sh
nc localhost 4242                                   # interactive raw session
printf 'CONNECT bob\nLOOK\nWHO\n' | nc -q1 localhost 4242            # several commands in one packet
(printf 'CONN'; sleep 1; printf 'ECT carl\nLO'; sleep 1; printf 'OK\n') | nc -q1 localhost 4242   # one command split over packets
head -c 3000 /dev/zero | tr '\0' x | nc -q1 localhost 4242           # line too long -> ERR 400
printf 'CONNECT dan\nCHAT GLOBAL \xff\n' | nc -q1 localhost 4242     # invalid UTF-8 -> ERR 400
printf 'LOOK\n' | nc -q1 localhost 4242                              # before CONNECT -> ERR 403
yes WHO | head -300 | sed '1i CONNECT eve' | nc -q1 localhost 4242   # flood -> ERR 429 + command_flood in the log
```
 
### Combat
 
1. From the Square: `MOVE west`, `MOVE down` (Tavern Cellar).
2. `ATTACK giant rat`: watch `EVT ROOM COMBAT` lines and the JSON reply.
   `STATUS` now shows `"status": "combat"`, and `MOVE up` answers
   `ERR 407 IN_COMBAT`.
3. Repeat `ATTACK` until `"status": "victory"`. Then `LOOK` (the rat is gone).
   After 20 s, leave and come back a few times: it respawns
   (`EVT ROOM NPC SPAWN`).
4. Try `DEFEND` and `FLEE` against the Restless Skeleton in the Graveyard.
5. **Death:** go to the Stone Bridge (`MOVE south` ×3 from the Square) and
   `ATTACK River Troll` until `"defeated"`. You reappear in the Village Square
   with 50 HP (`STATUS`), and your weapon may lie on the bridge.
6. `TAKE Healing Herbs` in the Meadow, then `USE herbs`: HP goes up.
7. `ATTACK baker` answers `ERR 405 NPC_NOT_HOSTILE`.
### Quests
 
1. **Kill quest + group credit:** A and B form a group and both
   `QUEST innkeeper` in the Tavern. A kills the Giant Rat in the cellar: both
   receive `EVT QUEST PROGRESS q.rats 1/1`. Both do `QUEST innkeeper` again:
   `"status": "completed"`, and `INVENTORY` contains `item.iron_helm`.
   `QUEST innkeeper` once more answers `ERR 406 NO_QUEST_AVAILABLE`.
2. **Fetch quest:** `QUEST merchant` (Market), get 2 Healing Herbs in the
   Meadow (`QUESTS` shows `1/2`, then `2/2`), `QUEST merchant`: the herbs are
   removed and you receive Leather Armor (`EQUIP leather armor`, then `STATUS`
   shows defense 3).
3. **Prerequisites:** `QUEST witch` (Witch's Hut, west of the Misty Swamp) before
   completing `q.glowcaps` answers `ERR 412 QUEST_LOCKED`.
4. **Abandon:** `ABANDON_QUEST q.wheat` on an active quest gives `OK` and
   `QUESTS` no longer lists it. On a completed quest it gives
   `ERR 412 QUEST_ALREADY_COMPLETED`.
5. Check the log: `jq -c 'select(.msg | startswith("quest_"))' server.log`.
---
 
## Group Contributions
 
| Member | Responsibilities | Main files |
|--------|------------------|------------|
| **Ludovico Rossi** (`lurossi`) | Server core: TCP listener and connection handling, world structs, command dispatcher, all command handlers (LOOK, MOVE, CHAT, WHO, GROUP, TAKE/DROP, INVENTORY, TALK, STATUS, QUEST/QUESTS, ATTACK/DEFEND/FLEE, EQUIP/USE), per-player outbox, item and NPC respawn; world design (`world.json`); Makefile; GUI client (bridge and page). | `cmd/server`, `internal/handlers`, `internal/transport`, `internal/world`, `world.json`, `cmd/gui`, `Makefile` |
| **Lorenzo Mezzabarba** (`<login2>`) | First version of the world loader and reference validation; request parsing; CLI client; structured logging and abuse detection (rate limiting, connection limits); GUI prototype (v2). | `internal/world/loader.go`, `cmd/CLI`, `internal/log`, `cmd/server/main.go` |
 
Both members reviewed each other's code, tested multiplayer sessions together
and wrote this README.
 
---
 
## Resources
 
### References
 
- **RFC 42TAP** — *The Answer Protocol*, the protocol specification attached to the subject
- [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) — key words for requirement levels (MUST, SHOULD, …)
- [RFC 5234](https://www.rfc-editor.org/rfc/rfc5234) — ABNF, the grammar notation used by RFC 42TAP
- [RFC 793](https://www.rfc-editor.org/rfc/rfc793) / [RFC 9293](https://www.rfc-editor.org/rfc/rfc9293) — TCP, including why messages can be split or merged
- [RFC 3629](https://www.rfc-editor.org/rfc/rfc3629) — UTF-8
- [Go documentation](https://go.dev/doc/) and the standard library packages
  [`net`](https://pkg.go.dev/net), [`bufio`](https://pkg.go.dev/bufio),
  [`encoding/json`](https://pkg.go.dev/encoding/json),
  [`sync`](https://pkg.go.dev/sync), [`net/http`](https://pkg.go.dev/net/http),
  [`embed`](https://pkg.go.dev/embed)
- [Effective Go](https://go.dev/doc/effective_go) and
  [Go Concurrency Patterns](https://go.dev/blog/pipelines) — goroutines, channels, cleanup
- [The Go Memory Model / Data Race Detector](https://go.dev/doc/articles/race_detector)
- [MDN — Server-Sent Events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events) — used by the GUI bridge
- [JSON Lines](https://jsonlines.org/) and [jq manual](https://jqlang.github.io/jq/manual/) — log format and monitoring
- [Multi-user dungeon (Wikipedia)](https://en.wikipedia.org/wiki/Multi-user_dungeon) — history and classic MUD mechanics
### Use of AI
 
> **TODO (team): rewrite this section with what you actually did.** The
> subject requires an honest description of which tasks and which parts of
> the project used AI. Example structure:
 
- **Tasks:** e.g. explaining parts of the RFC and of TCP stream handling,
  reviewing code for race conditions and protocol mistakes, suggesting test
  cases, drafting and proofreading this README.
- **Parts of the project:** e.g. `<files or features where AI suggestions were used>`.
- **What we did not delegate:** e.g. architecture choices, game design (combat
  formulas, quests, world map) and the final code. Every AI suggestion was
  reviewed, tested with the server running and discussed between us before
  being kept; we can explain every line of the project.
 