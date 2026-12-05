import { Server, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { PRESETS, rulesSummary } from '@skyline/rules';
import cors from 'cors';
import express from 'express';
import http from 'node:http';
import { bearer, verifyPlayerToken } from './auth.js';
import { config } from './config.js';
import { outbox } from './outbox.js';
import { SkylineLobby } from './rooms/SkylineLobby.js';
import { TableRoom } from './rooms/TableRoom.js';
import { voiceEnabled, voiceToken } from './voice.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', true);
  app.use(cors({ origin: config.clientOrigins.length ? config.clientOrigins : true }));
  app.use(express.json({ limit: '32kb' }));

  app.get('/health', async (_req, res) => {
    res.json({ ok: true, rooms: (await matchMaker.query({})).length, outboxPending: await outbox.pending().catch(() => null), voice: voiceEnabled() });
  });

  app.get('/api/presets', (_req, res) => {
    res.json(Object.fromEntries(Object.entries(PRESETS).map(([k, p]) => [k, { ...p, summary: rulesSummary(p.rules) }])));
  });

  /** LiveKit token for lobby or table voice. Body: { room: "lobby" | "table:<roomId>" }. */
  app.post('/api/voice-token', async (req, res) => {
    try {
      const player = await verifyPlayerToken(bearer(req.header('authorization')));
      res.json(await voiceToken(player, String(req.body?.room ?? '')));
    } catch (err: any) {
      res.status(err.status ?? 401).json({ error: err.message });
    }
  });

  const server = http.createServer(app);
  const gameServer = new Server({ transport: new WebSocketTransport({ server, pingInterval: 5000, pingMaxRetries: 4 }) });
  gameServer.define('lobby', SkylineLobby);
  gameServer.define('table', TableRoom).enableRealtimeListing();
  gameServer.define('quick', TableRoom).filterBy(['quickLadder']).enableRealtimeListing();
  return { app, server, gameServer };
}
