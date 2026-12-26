// Talks to the game server. It tries a WebSocket first. Many website proxies block those unless they are
// specially set up, so if that fails it uses ordinary web requests instead ("live" stream in, small posts out).
// If the server can't be reached at all the game still works alone, and rejoins as soon as it can.
class Stream {
  constructor(url) {
    this.url = url; this.queue = []; this.open = true; this.es = new EventSource(url);
    this.es.addEventListener('key', (e) => { this.key = e.data; this.onopen?.(); });
    this.es.onmessage = (e) => this.onmessage?.(e);
    this.es.onerror = () => this.close(); // Net does the reconnecting
  }
  send(text) {
    if (!this.open) return;
    const move = text.startsWith('{"t":"s"'); if (move) this.queue = this.queue.filter((q) => !q.startsWith('{"t":"s"')); // only the newest position matters
    this.queue.push(text); this.flush();
  }
  async flush() {
    if (this.busy || !this.open || !this.queue.length) return;
    this.busy = true; const body = '[' + this.queue.splice(0, 20).join(',') + ']';
    try { const r = await fetch(this.url + '?k=' + this.key, { method: 'POST', body, headers: { 'content-type': 'application/json' } }); if (!r.ok) throw 0; } catch { this.close(); }
    this.busy = false; this.flush();
  }
  close() { if (!this.open) return; this.open = false; this.es.close(); setTimeout(() => this.onclose?.(), 0); }
}

export class Net {
  constructor(on) { this.on = on; this.ws = null; this.online = false; this.offset = 0; this.id = 0; this.wait = 1000; this.closed = true; this.plain = false; this.fails = 0; }
  join(getHello) { this.hello = getHello; this.closed = false; this.wait = 1000; this.fails = 0; this.open(); }
  open() {
    if ('solo' in document.body.dataset) return; // the one-file version has no server
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    clearTimeout(this.again);
    const base = location.href.split(/[?#]/)[0]; let ws;
    try {
      if (this.plain) ws = new Stream(new URL('live', base).href);
      else { const u = new URL('ws', base); u.protocol = u.protocol.replace('http', 'ws'); ws = new WebSocket(u); }
    } catch { this.plain = !this.plain; return this.retry(); }
    this.ws = ws; let welcomed = false;
    const giveUp = setTimeout(() => { if (!welcomed) { ws.close(); ended(); } }, 6000); // some proxies hang instead of refusing
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', ...this.hello() }));
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'hi') { welcomed = true; clearTimeout(giveUp); this.online = true; this.wait = 1000; this.fails = 0; this.id = m.id; this.offset = m.now - Date.now(); }
      if (m.t === 'full') { this.closed = true; clearTimeout(giveUp); }
      this.on[m.t]?.(m);
    };
    const ended = () => {
      clearTimeout(giveUp); if (this.ws !== ws) return;
      this.ws = null; const was = this.online; this.online = false; if (was) this.on.lost?.();
      if (this.closed) return;
      if (!welcomed) { this.plain = !this.plain; if (++this.fails === 2) this.on.cant?.(); }
      this.retry(!welcomed && this.fails === 1 ? 50 : 0);
    };
    ws.onclose = ended; ws.onerror = () => {};
  }
  retry(ms) { this.again = setTimeout(() => { if (!this.closed && !this.ws) this.open(); }, ms || this.wait); if (!ms) this.wait = Math.min(15000, this.wait * 1.7); }
  send(m) { if (this.online && this.ws) { const s = JSON.stringify(m); if (this.ws instanceof Stream || this.ws.readyState === 1) this.ws.send(s); } }
  now() { return Date.now() + this.offset; }
}
