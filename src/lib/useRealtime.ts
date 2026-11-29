import { useEffect, useRef, useState } from 'react';
import type { ModuleId, OnlinePresenceMember, RealtimeEvent } from '../shared/types.ts';
import { getAuthToken } from './api.ts';

export function useRealtime(
  isAuthenticated: boolean,
  activeModule: ModuleId,
  onEvent: (event: RealtimeEvent) => void
) {
  const [connected, setConnected] = useState(false);
  const [presence, setPresence] = useState<OnlinePresenceMember[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!isAuthenticated) {
      wsRef.current?.close();
      wsRef.current = null;
      setConnected(false);
      setPresence([]);
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let retryMs = 1000;

    const connect = () => {
      if (cancelled) return;
      const token = getAuthToken();
      if (!token) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        setConnected(true);
        retryMs = 1000;
        ws.send(JSON.stringify({ type: 'presence:module', module: activeModule }));
      };

      ws.onmessage = (msgEvent) => {
        try {
          const event = JSON.parse(msgEvent.data) as RealtimeEvent;
          if (event.type === 'presence:update' && Array.isArray(event.payload)) {
            setPresence(event.payload as OnlinePresenceMember[]);
          } else {
            onEventRef.current(event);
          }
        } catch {
          // Ignore malformed message
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        setConnected(false);
        reconnectTimer = setTimeout(() => {
          retryMs = Math.min(retryMs * 1.5, 10000);
          connect();
        }, retryMs);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'presence:module', module: activeModule }));
    }
  }, [activeModule]);

  return { connected, presence };
}
