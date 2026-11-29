import crypto from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { ModuleId, OnlinePresenceMember, RealtimeEvent, UserRecord } from '../src/shared/types.ts';
import { verifySessionToken } from './security.ts';

interface ConnectedClient {
  clientId: string;
  ws: WebSocket;
  user: UserRecord;
  activeModule: ModuleId;
  connectedAt: string;
}

export class RealtimeHub {
  private wss: WebSocketServer | null = null;
  private clients = new Map<string, ConnectedClient>();
  private lookupUser: (userId: string) => UserRecord | undefined;
  private getTimeoutMinutes: () => number;

  constructor(
    lookupUser: (userId: string) => UserRecord | undefined,
    getTimeoutMinutes: () => number
  ) {
    this.lookupUser = lookupUser;
    this.getTimeoutMinutes = getTimeoutMinutes;
  }

  attach(server: HttpServer): void {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (ws, req) => {
      const url = new URL(req.url || '/ws', 'http://localhost');
      const token = url.searchParams.get('token') || '';
      const session = verifySessionToken(token, this.getTimeoutMinutes());
      if (!session) {
        ws.close(4001, 'Unauthorized');
        return;
      }

      const user = this.lookupUser(session.userId);
      if (!user || !user.isActive) {
        ws.close(4003, 'User inactive');
        return;
      }

      const clientId = crypto.randomUUID();
      const client: ConnectedClient = {
        clientId,
        ws,
        user,
        activeModule: 'dashboard',
        connectedAt: new Date().toISOString(),
      };
      this.clients.set(clientId, client);
      this.broadcastPresence();

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as { type?: string; module?: ModuleId };
          if (msg.type === 'presence:module' && msg.module) {
            client.activeModule = msg.module;
            this.broadcastPresence();
          }
        } catch {
          // Ignore malformed client message
        }
      });

      ws.on('close', () => {
        this.clients.delete(clientId);
        this.broadcastPresence();
      });

      ws.on('error', () => {
        this.clients.delete(clientId);
        this.broadcastPresence();
      });
    });
  }

  getPresenceList(): OnlinePresenceMember[] {
    return Array.from(this.clients.values()).map((c) => ({
      clientId: c.clientId,
      userId: c.user.id,
      fullName: c.user.fullName,
      role: c.user.role,
      activeModule: c.activeModule,
      connectedAt: c.connectedAt,
    }));
  }

  broadcastPresence(): void {
    this.broadcast({
      type: 'presence:update',
      payload: this.getPresenceList(),
      timestamp: new Date().toISOString(),
    });
  }

  broadcast(event: RealtimeEvent): void {
    const serialized = JSON.stringify(event);
    for (const client of this.clients.values()) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(serialized);
      }
    }
  }
}
