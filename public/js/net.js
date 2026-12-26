// Talks to the game server. If the server can't be reached the game still works alone,
// and joins the crew again as soon as the connection comes back.
export class Net {
  constructor(on) { this.on = on; this.ws = null; this.online = false; this.offset = 0; this.id = 0; this.wait = 1000; this.closed = true; }
  join(getHello) { this.hello = getHello; this.closed = false; this.open(); }
  open() {
    if ('solo' in document.body.dataset) return; // the one-file version has no server
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    let ws;
    try { const u = new URL('ws', location.href.split(/[?#]/)[0]); u.protocol = u.protocol.replace('http', 'ws'); ws = this.ws = new WebSocket(u); } catch { return; }
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', ...this.hello() }));
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'hi') { this.online = true; this.wait = 1000; this.id = m.id; this.offset = m.now - Date.now(); }
      if (m.t === 'full') this.closed = true;
      this.on[m.t]?.(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      const was = this.online; this.online = false; this.ws = null; if (was) this.on.lost?.();
      if (!this.closed) { setTimeout(() => { if (!this.closed && !this.ws) this.open(); }, this.wait); this.wait = Math.min(15000, this.wait * 1.7); }
    };
    ws.onerror = () => {};
  }
  send(m) { if (this.online && this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  now() { return Date.now() + this.offset; }
}
