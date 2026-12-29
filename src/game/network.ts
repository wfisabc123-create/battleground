import Peer, { DataConnection } from 'peerjs';
import { NetPacket } from './types';

export type NetStatus = 'idle' | 'hosting' | 'connecting' | 'connected' | 'error';

export class OnlineTransport {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private bc: BroadcastChannel | null = null;
  private usingBroadcast = false;
  public isHost = false;
  public roomCode = '';
  public status: NetStatus = 'idle';

  public onStatusChange?: (status: NetStatus, detail?: string) => void;
  public onConnected?: () => void;
  public onDisconnected?: () => void;
  public onPacket?: (packet: NetPacket) => void;

  private setStatus(s: NetStatus, detail?: string): void {
    this.status = s;
    this.onStatusChange?.(s, detail);
  }

  public generateRoomCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 5; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  public hostRoom(code?: string): string {
    this.disconnect();
    this.isHost = true;
    this.roomCode = (code || this.generateRoomCode()).toUpperCase();
    const peerId = `bgerangel20-${this.roomCode}`;
    this.setStatus('hosting', `방 코드 ${this.roomCode} 대기 중...`);

    // Local same-browser tab fallback channel
    if (typeof BroadcastChannel !== 'undefined') {
      this.bc = new BroadcastChannel(peerId);
      this.bc.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg || msg._from === 'host') return;
        if (msg._ctrl === 'hello') {
          this.usingBroadcast = true;
          this.bc?.postMessage({ _from: 'host', _ctrl: 'welcome' });
          this.setStatus('connected', '2P 연결됨 (로컬 탭)');
          this.onConnected?.();
          return;
        }
        if (msg._ctrl === 'bye') {
          this.usingBroadcast = false;
          this.setStatus('hosting', '상대 연결 끊김 — 재접속 대기 중');
          this.onDisconnected?.();
          return;
        }
        if (msg.packet) {
          this.onPacket?.(msg.packet as NetPacket);
        }
      };
    }

    try {
      this.peer = new Peer(peerId, {
        debug: 0,
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' }
          ]
        }
      });

      this.peer.on('open', () => {
        if (this.status === 'hosting') {
          this.setStatus('hosting', `방 코드 ${this.roomCode} — 친구 대기 중`);
        }
      });

      this.peer.on('connection', (connection) => {
        if (this.conn && this.conn.open) {
          connection.close();
          return;
        }
        this.conn = connection;
        this.usingBroadcast = false;
        this.bindConnection(connection);
      });

      this.peer.on('error', (err) => {
        if (!this.usingBroadcast) {
          this.setStatus('hosting', `방 코드 ${this.roomCode} (P2P 대기: ${err.type})`);
        }
      });
    } catch {
      // BroadcastChannel still active
    }

    return this.roomCode;
  }

  public joinRoom(code: string): void {
    this.disconnect();
    this.isHost = false;
    this.roomCode = code.trim().toUpperCase();
    if (!this.roomCode) {
      this.setStatus('error', '방 코드를 입력하세요.');
      return;
    }
    const hostPeerId = `bgerangel20-${this.roomCode}`;
    this.setStatus('connecting', `${this.roomCode} 방에 연결 중...`);

    let connected = false;

    // 1. Try instant same-browser BroadcastChannel first
    if (typeof BroadcastChannel !== 'undefined') {
      this.bc = new BroadcastChannel(hostPeerId);
      this.bc.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg || msg._from === 'guest') return;
        if (msg._ctrl === 'welcome') {
          connected = true;
          this.usingBroadcast = true;
          this.setStatus('connected', '호스트에 연결됨 (로컬 탭)');
          this.onConnected?.();
          return;
        }
        if (msg._ctrl === 'bye') {
          this.setStatus('error', '호스트가 방을 닫았습니다.');
          this.onDisconnected?.();
          return;
        }
        if (msg.packet) {
          this.onPacket?.(msg.packet as NetPacket);
        }
      };
      this.bc.postMessage({ _from: 'guest', _ctrl: 'hello' });
    }

    // 2. Simultaneously initiate PeerJS WebRTC connection (for cross-device internet play)
    setTimeout(() => {
      if (connected) return;
      try {
        this.peer = new Peer({
          debug: 0,
          config: {
            iceServers: [
              { urls: 'stun:stun.l.google.com:19302' },
              { urls: 'stun:stun1.l.google.com:19302' }
            ]
          }
        });

        this.peer.on('open', () => {
          if (connected || !this.peer) return;
          const connection = this.peer.connect(hostPeerId, { reliable: false });
          this.conn = connection;
          this.bindConnection(connection);
        });

        this.peer.on('error', (err) => {
          if (!connected) {
            this.setStatus('error', `연결 실패 (${err.type}) — 방 코드를 확인하세요`);
          }
        });
      } catch {
        if (!connected) {
          this.setStatus('error', '네트워크 연결에 실패했습니다.');
        }
      }
    }, 280);
  }

  private bindConnection(connection: DataConnection): void {
    connection.on('open', () => {
      this.setStatus('connected', '온라인 P2P 연결 완료!');
      this.onConnected?.();
    });
    connection.on('data', (data) => {
      if (data && typeof data === 'object') {
        this.onPacket?.(data as NetPacket);
      }
    });
    connection.on('close', () => {
      this.conn = null;
      this.setStatus(this.isHost ? 'hosting' : 'error', '연결이 종료되었습니다.');
      this.onDisconnected?.();
    });
    connection.on('error', () => {
      this.setStatus('error', '통신 오류가 발생했습니다.');
    });
  }

  public send(packet: NetPacket): void {
    if (this.usingBroadcast && this.bc) {
      this.bc.postMessage({ _from: this.isHost ? 'host' : 'guest', packet });
      return;
    }
    if (this.conn && this.conn.open) {
      try {
        this.conn.send(packet);
      } catch {
        // ignore transient drop
      }
    }
  }

  public isConnected(): boolean {
    return this.status === 'connected';
  }

  public disconnect(): void {
    if (this.bc) {
      try {
        this.bc.postMessage({ _from: this.isHost ? 'host' : 'guest', _ctrl: 'bye' });
        this.bc.close();
      } catch {
        // ignore
      }
      this.bc = null;
    }
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // ignore
      }
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.usingBroadcast = false;
    this.status = 'idle';
  }
}
