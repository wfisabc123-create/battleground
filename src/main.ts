import './style.css';
import { BattlegroundEngine } from './game/engine';
import { OnlineTransport } from './game/network';
import { UIController } from './game/hud';
import { LobbyMessage } from './game/types';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;

const transport = new OnlineTransport();
let ui: UIController;

const engine = new BattlegroundEngine(canvas, transport, {
  onHudUpdate: () => {
    ui?.updateHud();
  },
  onMatchEnd: (winnerTeamId) => {
    ui?.showMatchResult(winnerTeamId);
  },
  onPointerLockChange: () => {
    ui?.updateHud(true);
  }
});

ui = new UIController(uiRoot, engine, transport);

transport.onPacket = (packet) => {
  if (packet.type === 'lobby_join' || packet.type === 'lobby_state' || packet.type === 'lobby_start') {
    ui.handleLobbyPacket(packet as LobbyMessage);
  } else {
    engine.handleNetPacket(packet);
  }
};
