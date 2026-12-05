const env = import.meta.env;
const loc = window.location;

/** Game server WebSocket URL. Defaults to the same host on port 2567 (local dev). */
export const SERVER_WS: string = env.VITE_SERVER_URL || `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.hostname}:2567`;
export const SERVER_HTTP: string = SERVER_WS.replace(/^ws/, 'http');
/** Launcher API base. Defaults to the dev launcher on port 4000. */
export const LAUNCHER_API: string = env.VITE_LAUNCHER_API || `${loc.protocol}//${loc.hostname}:4000`;
/** Show a name box when there is no launcher token (dev launcher only). */
export const DEV_LOGIN: boolean = env.VITE_DEV_LOGIN === '1' || (env.DEV && env.VITE_DEV_LOGIN !== '0');
export const GAME_ID = 'skyline-syndicate';
