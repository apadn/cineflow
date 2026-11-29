import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from './api';

const LiveCtx = createContext(null);

export function LiveProvider({ children }) {
  const [system, setSystem] = useState(null);
  const [stats, setStats] = useState(null);
  const [queue, setQueue] = useState({ running: [], waiting: [], paused: false, concurrency: 2 });
  const [watcher, setWatcher] = useState({ running: false, dirs: [] });
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState(null);
  const [logs, setLogs] = useState([]);
  const esRef = useRef(null);

  const refresh = useCallback(async () => {
    try {
      const [sys, st, w] = await Promise.all([
        api.get('/api/system/status').catch(() => null),
        api.get('/api/tasks/stats').catch(() => null),
        api.get('/api/watcher').catch(() => null),
      ]);
      if (sys) setSystem(sys);
      if (st) {
        setStats(st);
        if (st.queue) setQueue(st.queue);
      }
      if (w) setWatcher(w);
    } catch {
      /* offline */
    }
  }, []);

  useEffect(() => {
    refresh();
    let reconnectTimer = null;
    const connect = () => {
      const es = new EventSource('/api/events');
      esRef.current = es;
      es.onopen = () => setConnected(true);
      es.onerror = () => {
        setConnected(false);
        es.close();
        reconnectTimer = setTimeout(connect, 4000);
      };
      es.addEventListener('task', (e) => {
        const data = JSON.parse(e.data);
        setLastEvent({ type: 'task', payload: data, at: Date.now() });
        if (['done', 'failed', 'review'].includes(data.status)) {
          api.get('/api/tasks/stats').then(setStats).catch(() => {});
        }
      });
      es.addEventListener('stats', (e) => setStats(JSON.parse(e.data)));
      es.addEventListener('queue', (e) => setQueue(JSON.parse(e.data)));
      es.addEventListener('watcher', (e) => setWatcher(JSON.parse(e.data)));
      es.addEventListener('task:deleted', () => setLastEvent({ type: 'task:deleted', at: Date.now() }));
      es.addEventListener('tasks:cleared', () => setLastEvent({ type: 'tasks:cleared', at: Date.now() }));
      es.addEventListener('log', (e) => {
        const item = JSON.parse(e.data);
        setLogs((prev) => [...prev.slice(-399), item]);
      });
    };
    connect();
    const poll = setInterval(() => {
      api.get('/api/tasks/stats').then(setStats).catch(() => {});
    }, 15000);
    return () => {
      clearInterval(poll);
      clearTimeout(reconnectTimer);
      esRef.current?.close();
    };
  }, [refresh]);

  return (
    <LiveCtx.Provider value={{ system, stats, queue, watcher, connected, lastEvent, refresh, logs, setLogs }}>
      {children}
    </LiveCtx.Provider>
  );
}

export function useLive() {
  const ctx = useContext(LiveCtx);
  if (!ctx) throw new Error('useLive 必须在 LiveProvider 内使用');
  return ctx;
}
