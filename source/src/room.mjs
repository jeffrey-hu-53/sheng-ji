/* The connections of one table. Works with anything that has send, close and addEventListener, such as a WebRTC data channel. */
import { Table, newTable } from './table.mjs';
const SILENT = 12e3; // players say they are still there every 4 seconds

export class Room {
  constructor({ save, ask }) { Object.assign(this, { save, ask }); this.table = null; this.socks = new Map(); } // token -> { ws, seen, lost }
  open(state = newTable()) {
    this.table = new Table(state, { send: (token, m) => { try { this.socks.get(token)?.ws.send(JSON.stringify(m)); } catch { } }, save: this.save, ask: this.ask });
  }
  forget(token) { this.socks.delete(token); if (!this.socks.size) { clearInterval(this.sweep); this.sweep = null; } }
  connect(ws) {
    const say = m => { try { ws.send(JSON.stringify(m)); } catch { } }, end = m => { say(m); try { ws.close(1000); } catch { } };
    let token = null; const mine = () => token && this.socks.get(token)?.ws === ws;
    const gone = () => { if (mine()) { this.forget(token); this.table?.drop(token); } };
    ws.addEventListener('close', () => { gone(); try { ws.close(); } catch { } }); ws.addEventListener('error', gone);
    ws.addEventListener('message', e => {
      if (typeof e.data !== 'string' || e.data.length > 2000) return;
      const now = Date.now(), c = mine() ? this.socks.get(token) : null; if (c) { c.seen = now; if (c.lost) { c.lost = false; this.table.back(token); } }
      if (e.data === 'ping') { try { ws.send('pong'); } catch { } return; }
      let m; try { m = JSON.parse(e.data); } catch { return; } if (!m || typeof m !== 'object') return;
      if (!this.table) return end({ t: 'closed', why: 'missing' });
      if (m.t === 'join') {
        if (token || typeof m.token !== 'string' || !/^[\w-]{16,64}$/.test(m.token)) return;
        if (!this.table.person(m.token) && this.table.full()) return end({ t: 'closed', why: 'full' });
        const old = this.socks.get(m.token); token = m.token; this.socks.set(token, { ws, seen: now }); // the newest window wins
        if (old) try { old.ws.send(JSON.stringify({ t: 'closed', why: 'elsewhere' })); old.ws.close(1000); } catch { }
        this.table.join(token, m.name); this.sweep ||= setInterval(() => this.clean(), 3e3); return;
      }
      if (!c) return;
      const err = this.table.message(token, m); if (err) say({ t: 'error', text: err });
      if (m.t === 'leave') { end({ t: 'closed', why: 'left' }); this.forget(token); }
    });
  }
  clean() { // a phone that locks goes quiet without saying so, and may come back on the same connection
    const now = Date.now(); for (const [token, c] of [...this.socks]) if (!c.lost && now - c.seen > SILENT) { c.lost = true; this.table?.drop(token); }
  }
  close() { // the host stopped
    this.table?.stop(); clearInterval(this.sweep); for (const { ws } of this.socks.values()) try { ws.send(JSON.stringify({ t: 'closed', why: 'ended' })); setTimeout(() => ws.close(), 300); } catch { } this.socks.clear(); this.table = null;
  }
}
