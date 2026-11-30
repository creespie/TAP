// protocol.js — talks RFC 42TAP through the Go bridge.
//
// Lines from the server arrive over Server-Sent Events (/events); commands go
// out with POST /send. TAP has no request ids, so replies are matched by order:
// every OK/ERR line answers the oldest command still waiting (a FIFO queue).
// EVT lines can arrive at any moment and never consume a reply.

const SEND_INTERVAL_MS = 120; // at most ~8 commands per second, for any server's rate limit

export class TapConnection {
  constructor(handlers) {
    this.h = handlers;      // { onLine, onEvent, onNotice, onClose, onSent }
    this.es = null;         // EventSource
    this.sid = null;        // bridge session id
    this.greeted = false;   // "OK hello proto=1" received
    this.pending = [];      // commands written, waiting for OK/ERR (FIFO)
    this.outbox = [];       // commands not written yet
    this.pumping = false;
    this.open_ = false;
  }

  // open connects to the game server at addr ("host:port", empty = default).
  // It resolves when the greeting arrives.
  open(addr) {
    this.close();
    return new Promise((resolve, reject) => {
      const url = "/events" + (addr ? "?server=" + encodeURIComponent(addr) : "");
      const es = new EventSource(url);
      this.es = es;
      this.greeted = false;
      let settled = false;
      const fail = (msg) => {
        if (!settled) { settled = true; reject(new Error(msg)); }
        this.shutdown(msg);
      };
      es.addEventListener("session", (e) => { this.sid = e.data; });
      es.addEventListener("bridge-error", (e) => fail(e.data));
      es.addEventListener("closed", (e) => fail(e.data));
      es.onmessage = (e) => {
        const line = e.data;
        if (!this.greeted && line.startsWith("OK hello")) {
          this.greeted = true;
          this.open_ = true;
          this.h.onLine?.("in", line);
          if (!settled) { settled = true; resolve(line); }
          return;
        }
        this.receive(line);
      };
      // EventSource reconnects by itself after an error: that would silently
      // open a new game session, so we close it and let the user decide.
      es.onerror = () => fail("connection to the bridge lost");
    });
  }

  get isOpen() { return this.open_; }

  close() {
    if (this.es) { this.es.close(); this.es = null; }
    this.open_ = false;
    this.sid = null;
    this.pending = [];
    this.outbox = [];
  }

  shutdown(reason) {
    const wasOpen = this.open_ || this.es;
    for (const p of [...this.pending, ...this.outbox]) p.resolve(errorReply(p, "900", "CONNECTION_FAILED"));
    this.close();
    if (wasOpen) this.h.onClose?.(reason);
  }

  // send queues one command and resolves with its parsed reply.
  send(text) {
    text = text.trim();
    return new Promise((resolve) => {
      const cmd = describeCommand(text);
      cmd.resolve = resolve;
      if (!this.open_ || !this.sid) { resolve(errorReply(cmd, "900", "CONNECTION_FAILED")); return; }
      this.outbox.push(cmd);
      this.pump();
    });
  }

  // isWaiting tells whether a command with this name is queued or unanswered.
  isWaiting(name) {
    return [...this.outbox, ...this.pending].some((c) => c.name === name);
  }

  // pump writes queued commands one by one. Each POST must finish before the
  // next starts, otherwise two requests could reach the bridge out of order
  // and the FIFO matching would break.
  async pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.outbox.length && this.sid) {
        const cmd = this.outbox.shift();
        this.pending.push(cmd);
        this.h.onSent?.(cmd.text);
        let ok = false;
        try {
          const res = await fetch("/send?sid=" + encodeURIComponent(this.sid), { method: "POST", body: cmd.text });
          ok = res.ok;
        } catch (_) { ok = false; }
        if (!ok) {
          const i = this.pending.indexOf(cmd);
          if (i >= 0) this.pending.splice(i, 1);
          cmd.resolve(errorReply(cmd, "901", "SEND_FAILED"));
        }
        await sleep(SEND_INTERVAL_MS);
      }
    } finally {
      this.pumping = false;
    }
  }

  receive(line) {
    if (line.startsWith("EVT ")) {
      this.h.onLine?.("evt", line);
      this.h.onEvent?.(parseEvent(line));
    } else if (line === "OK" || line.startsWith("OK ") || line.startsWith("ERR ")) {
      const cmd = this.pending.shift();
      this.h.onLine?.(line.startsWith("OK") ? "ok" : "err", line);
      const reply = parseReply(line, cmd);
      if (cmd) cmd.resolve(reply);
      else this.h.onNotice?.(line); // a reply nobody asked for
    } else {
      // not OK/ERR/EVT: outside the RFC grammar, show it but do not consume a reply
      this.h.onLine?.("notice", line);
      this.h.onNotice?.(line);
    }
  }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// describeCommand splits "group invite bob" into name GROUP, sub INVITE, arg "bob".
export function describeCommand(text) {
  const m = /^(\S+)\s*(.*)$/.exec(text) || ["", "", ""];
  const name = m[1].toUpperCase();
  let arg = m[2];
  let sub = "";
  if (name === "GROUP" || name === "CHAT") {
    const s = /^(\S+)\s*(.*)$/.exec(arg);
    if (s) { sub = s[1].toUpperCase(); arg = s[2]; }
  }
  return { text, name, sub, arg };
}

function errorReply(cmd, code, message) {
  return { ok: false, code, message, body: "", json: null, kv: {}, raw: `ERR ${code} ${message}`, cmd };
}

// parseReply turns "OK taken=item.herbs" or "OK {json}" or "ERR 404 X" into an object.
export function parseReply(line, cmd) {
  if (line.startsWith("ERR")) {
    const m = /^ERR\s+(\S+)\s*(.*)$/.exec(line) || [];
    return { ok: false, code: m[1] || "???", message: m[2] || "", body: "", json: null, kv: {}, raw: line, cmd };
  }
  const body = line.length > 2 ? line.slice(3) : "";
  return { ok: true, code: "", message: "", body, json: tryJSON(body), kv: parseKV(body), raw: line, cmd };
}

export function tryJSON(text) {
  const t = text.trim();
  if (!t.startsWith("{") && !t.startsWith("[")) return null;
  try { return JSON.parse(t); } catch (_) { return null; }
}

// parseKV reads "room=loc.bakery players=3" into { room: "loc.bakery", players: "3" }.
export function parseKV(text) {
  const out = {};
  for (const part of text.split(/\s+/)) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).toLowerCase()] = part.slice(i + 1);
  }
  return out;
}

// parseEvent splits "EVT ROOM CHAT bob hi  there" keeping the message spacing.
export function parseEvent(line) {
  const m = /^EVT\s+(\S+)\s+(\S+)(?:\s(.*))?$/.exec(line);
  if (!m) return { category: "", type: "", data: "", raw: line };
  return { category: m[1].toUpperCase(), type: m[2].toUpperCase(), data: m[3] || "", raw: line };
}

// splitFirst("bob hi there") -> ["bob", "hi there"]
export function splitFirst(text) {
  const m = /^(\S+)(?:\s(.*))?$/.exec(text || "");
  return m ? [m[1], m[2] || ""] : ["", ""];
}
