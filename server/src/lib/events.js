const clients = new Set();
let seq = 0;

/** 注册一个 SSE 客户端 */
export function addClient(res) {
  const client = { id: ++seq, res };
  clients.add(client);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  return () => clients.delete(client);
}

export function clientCount() {
  return clients.size;
}

export function broadcast(type, payload) {
  const chunk = `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const c of clients) {
    try {
      c.res.write(chunk);
    } catch {
      clients.delete(c);
    }
  }
}

export function heartbeat() {
  for (const c of clients) {
    try {
      c.res.write(': ping\n\n');
    } catch {
      clients.delete(c);
    }
  }
}

setInterval(heartbeat, 25000).unref?.();
