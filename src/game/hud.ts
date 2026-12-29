import {
  ActorState,
  GraphicsQuality,
  LobbyMessage,
  MatchConfig,
  PlayMode,
  TeamRelation
} from './types';
import { CHARACTER_SKINS, HALF_MAP, MAP_SIZE, MED_CONFIG, POIS, TOTAL_PLAYERS, WEAPONS } from './constants';
import { BattlegroundEngine, LocalFeedback } from './engine';
import { NetStatus, OnlineTransport } from './network';
import { sound } from './audio';

export class UIController {
  private root: HTMLElement;
  private engine: BattlegroundEngine;
  private transport: OnlineTransport;

  // Lobby state
  private selectedMode: PlayMode = 'solo';
  private teamRelation: TeamRelation = 'same';
  private quality: GraphicsQuality = 'high';
  private p1Name = 'PLAYER_1';
  private p2Name = 'PLAYER_2';
  private p1Skin = 0;
  private p2Skin = 1;
  private onlineRole: 'host' | 'join' = 'host';
  private joinCodeInput = '';
  private netStatusText = '방을 만들거나 친구의 방 코드를 입력하세요';
  private netStatus: NetStatus = 'idle';
  private peerJoinedName = '';
  private peerJoinedSkin = 1;
  private hostTeamRelation: TeamRelation = 'same';
  private copiedTip = false;

  // Cached DOM references during gameplay for ultra-smooth 60fps HUD updates
  private hudBuiltForMode: string | null = null;
  private minimapCtx: CanvasRenderingContext2D | null = null;
  private fullmapCtx: CanvasRenderingContext2D | null = null;
  private lastHudTick = 0;

  constructor(root: HTMLElement, engine: BattlegroundEngine, transport: OnlineTransport) {
    this.root = root;
    this.engine = engine;
    this.transport = transport;

    // Auto-fill invite code from URL ?room=XXXXX
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
      this.selectedMode = 'online2p';
      this.onlineRole = 'join';
      this.joinCodeInput = roomParam.toUpperCase();
    }

    this.transport.onStatusChange = (status, detail) => {
      this.netStatus = status;
      this.netStatusText = detail || status;
      if (this.engine.mode === 'lobby') this.renderLobby();
    };

    this.transport.onConnected = () => {
      if (this.transport.isHost) {
        this.sendLobbyState();
      } else {
        this.transport.send({
          type: 'lobby_join',
          p2Name: this.p1Name,
          p2Skin: this.p1Skin
        });
      }
      if (this.engine.mode === 'lobby') this.renderLobby();
    };

    this.transport.onDisconnected = () => {
      this.peerJoinedName = '';
      if (this.engine.mode === 'lobby') this.renderLobby();
    };

    this.renderLobby();
  }

  public handleLobbyPacket(msg: LobbyMessage): void {
    if (msg.type === 'lobby_join' && this.transport.isHost) {
      this.peerJoinedName = msg.p2Name || 'PLAYER_2';
      this.peerJoinedSkin = msg.p2Skin ?? 1;
      this.sendLobbyState();
      if (this.engine.mode === 'lobby') this.renderLobby();
    } else if (msg.type === 'lobby_state' && !this.transport.isHost) {
      this.peerJoinedName = msg.p1Name || 'HOST';
      this.peerJoinedSkin = msg.p1Skin ?? 0;
      if (msg.teamRelation) this.hostTeamRelation = msg.teamRelation;
      if (this.engine.mode === 'lobby') this.renderLobby();
    } else if (msg.type === 'lobby_start' && !this.transport.isHost) {
      const cfg: MatchConfig = {
        mode: 'online2p',
        teamRelation: msg.teamRelation || 'same',
        quality: this.quality,
        p1Name: msg.p1Name || 'HOST',
        p2Name: this.p1Name || 'PLAYER_2',
        p1Skin: msg.p1Skin ?? 0,
        p2Skin: this.p1Skin,
        seed: msg.seed || 12345,
        isHost: false,
        roomCode: this.transport.roomCode
      };
      this.hudBuiltForMode = null;
      this.engine.startMatch(cfg);
      this.updateHud(true);
    }
  }

  private sendLobbyState(): void {
    this.transport.send({
      type: 'lobby_state',
      p1Name: this.p1Name,
      p1Skin: this.p1Skin,
      teamRelation: this.teamRelation
    });
  }

  public renderLobby(): void {
    this.hudBuiltForMode = null;
    const isOnline = this.selectedMode === 'online2p';
    const isSplit = this.selectedMode === 'split2p';

    const canStart =
      this.selectedMode === 'solo' ||
      this.selectedMode === 'split2p' ||
      (isOnline && this.onlineRole === 'host' && this.transport.isConnected());

    const startLabel =
      isOnline && this.onlineRole === 'join'
        ? this.transport.isConnected()
          ? '호스트가 시작하기를 대기 중...'
          : '방에 먼저 참가하세요'
        : isOnline && !this.transport.isConnected()
          ? '친구 접속 대기 중 (방 만들기 클릭)'
          : '전투 시작 — DROP IN';

    const dotClass =
      this.netStatus === 'connected' ? 'ok' : this.netStatus === 'hosting' || this.netStatus === 'connecting' ? 'wait' : this.netStatus === 'error' ? 'err' : '';

    const skinButtons = CHARACTER_SKINS.map(
      (sk) => `
      <button class="skin-chip ${this.p1Skin === sk.id ? 'active' : ''}" data-skin="${sk.id}"
        style="background: linear-gradient(135deg, #${sk.shirt.toString(16).padStart(6, '0')}, #${sk.gear.toString(16).padStart(6, '0')});">
        ${sk.name.split(' ')[0]}
      </button>`
    ).join('');

    this.root.innerHTML = `
      <div class="lobby-wrap">
        <div class="lobby-panel">
          <div class="lobby-brand">
            <div class="lobby-title">BATTLE<span>GROUND</span></div>
            <div class="lobby-badge">20인 배틀로얄 • AI 자동충원</div>
          </div>
          <div class="lobby-sub">ERANGEL-20 ISLAND — 3D 택티컬 서바이벌</div>

          <div class="mode-tabs">
            <button class="mode-tab ${this.selectedMode === 'solo' ? 'active' : ''}" data-mode="solo">
              <strong>솔로 플레이</strong>
              <small>1인 + AI 19명</small>
            </button>
            <button class="mode-tab ${this.selectedMode === 'online2p' ? 'active' : ''}" data-mode="online2p">
              <strong>온라인 2인</strong>
              <small>초대코드 멀티</small>
            </button>
            <button class="mode-tab ${this.selectedMode === 'split2p' ? 'active' : ''}" data-mode="split2p">
              <strong>로컬 2인</strong>
              <small>한 화면 분할</small>
            </button>
          </div>

          ${
            !isOnline || this.onlineRole === 'host'
              ? this.selectedMode !== 'solo'
                ? `
            <div class="form-section">
              <span class="form-label">2인 팀 설정 (총 20명)</span>
              <div class="team-toggle">
                <button class="toggle-btn ${this.teamRelation === 'same' ? 'active-ally' : ''}" data-team="same">
                  ★ 같은 팀 (듀오 협동 • 소생 가능)
                </button>
                <button class="toggle-btn ${this.teamRelation === 'versus' ? 'active-versus' : ''}" data-team="versus">
                  ⚔ 다른 팀 (라이벌 대결)
                </button>
              </div>
            </div>`
                : ''
              : `
            <div class="form-section">
              <span class="form-label">호스트 팀 설정</span>
              <div style="font-size:13px; color:#93c5fd; font-weight:700;">
                ${this.hostTeamRelation === 'same' ? '★ 같은 팀 (듀오 협동 • 2인 1팀 vs AI 18명)' : '⚔ 다른 팀 (라이벌 개인전 • 20명 전원 경쟁)'}
              </div>
            </div>`
          }

          ${
            isOnline
              ? `
            <div class="online-box">
              <div class="team-toggle" style="margin-bottom:10px;">
                <button class="toggle-btn ${this.onlineRole === 'host' ? 'active-gold' : ''}" data-role="host">방 만들기 (HOST)</button>
                <button class="toggle-btn ${this.onlineRole === 'join' ? 'active-gold' : ''}" data-role="join">방 참가하기 (JOIN)</button>
              </div>
              ${
                this.onlineRole === 'host'
                  ? `
                <div class="input-row">
                  <button class="small-btn" id="btn-create-room" style="flex:1; background:rgba(242,169,0,0.22); border-color:var(--gold);">
                    ${this.transport.roomCode ? '새 방 코드 생성' : '방 생성하기'}
                  </button>
                </div>
                ${
                  this.transport.roomCode
                    ? `
                  <div class="room-code-display">
                    <div>
                      <div style="font-size:10px; color:#94a3b8;">초대 코드</div>
                      <div class="room-code-val">${this.transport.roomCode}</div>
                    </div>
                    <button class="small-btn" id="btn-copy-link">${this.copiedTip ? '복사됨 ✓' : '초대 링크 복사'}</button>
                  </div>`
                    : ''
                }
                ${this.peerJoinedName ? `<div style="margin-top:8px; font-size:12.5px; color:#4ade80; font-weight:700;">✓ 2P 참가 완료: ${this.escapeHtml(this.peerJoinedName)}</div>` : ''}
              `
                  : `
                <div class="input-row">
                  <input class="tactical-input" id="input-room-code" placeholder="방 코드 5자리 (예: AB34K)" value="${this.escapeHtml(this.joinCodeInput)}" maxlength="8" style="text-transform:uppercase; letter-spacing:2px;" />
                  <button class="small-btn" id="btn-join-room" style="background:rgba(56,189,248,0.25); border-color:#38bdf8;">접속</button>
                </div>
              `
              }
              <div class="net-status"><span class="net-dot ${dotClass}"></span><span>${this.escapeHtml(this.netStatusText)}</span></div>
            </div>`
              : ''
          }

          <div class="form-section">
            <span class="form-label">${isSplit ? '플레이어 닉네임 (P1 / P2)' : '닉네임'}</span>
            <div class="input-row">
              <input class="tactical-input" id="input-p1-name" value="${this.escapeHtml(this.p1Name)}" maxlength="14" placeholder="닉네임" />
              ${
                isSplit
                  ? `<input class="tactical-input" id="input-p2-name" value="${this.escapeHtml(this.p2Name)}" maxlength="14" placeholder="P2 닉네임" />`
                  : ''
              }
            </div>
          </div>

          <div class="form-section">
            <span class="form-label">전투복 스킨</span>
            <div class="skin-row">${skinButtons}</div>
          </div>

          <div class="form-section">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <div style="flex:1;">
                <span class="form-label">그래픽 품질</span>
                <div class="team-toggle">
                  <button class="toggle-btn ${this.quality === 'high' ? 'active-gold' : ''}" data-quality="high">높음 (HIGH)</button>
                  <button class="toggle-btn ${this.quality === 'medium' ? 'active-gold' : ''}" data-quality="medium">보통 (MED)</button>
                </div>
              </div>
              <div style="padding-top:18px;">
                <button class="small-btn" id="btn-mute" style="height:36px;">${sound.isMuted() ? '🔇 음소거' : '🔊 사운드 ON'}</button>
              </div>
            </div>
          </div>

          <button class="play-btn" id="btn-start-game" ${canStart ? '' : 'disabled'}>${startLabel}</button>
        </div>

        <div class="lobby-right-info">
          <h4>조작 안내 (${isSplit ? '로컬 2인 분할화면' : '솔로 / 온라인 2인'})</h4>
          ${
            isSplit
              ? `
            <div class="key-line"><span>P1 이동 / 회전</span><span><kbd>WASD</kbd> <kbd>Q/E</kbd></span></div>
            <div class="key-line"><span>P1 사격 / 파밍·낙하</span><span><kbd>SPACE</kbd> <kbd>F</kbd></span></div>
            <div class="key-line"><span>P1 재장전 / 회복 / 수류탄</span><span><kbd>R</kbd> <kbd>H</kbd> <kbd>G</kbd></span></div>
            <div class="key-line" style="margin-top:6px;"><span>P2 이동 / 회전</span><span><kbd>↑↓←→</kbd> <kbd>, / .</kbd></span></div>
            <div class="key-line"><span>P2 사격 / 파밍·낙하</span><span><kbd>ENTER</kbd> <kbd>R-SHIFT</kbd></span></div>
            <div class="key-line"><span>P2 재장전 / 회복 / 수류탄</span><span><kbd>'</kbd> <kbd>;</kbd> <kbd>[</kbd></span></div>
          `
              : `
            <div class="key-line"><span>이동 / 전력질주 / 앉기</span><span><kbd>WASD</kbd> <kbd>SHIFT</kbd> <kbd>C</kbd></span></div>
            <div class="key-line"><span>사격 / 조준(스코프)</span><span><kbd>좌클릭</kbd> <kbd>우클릭</kbd></span></div>
            <div class="key-line"><span>낙하 / 파밍 / 팀원 소생</span><span><kbd>F</kbd></span></div>
            <div class="key-line"><span>재장전 / 무기 교체</span><span><kbd>R</kbd> <kbd>1 2 3</kbd></span></div>
            <div class="key-line"><span>구급상자 / 드링크 / 붕대</span><span><kbd>4</kbd> <kbd>5</kbd> <kbd>6</kbd></span></div>
            <div class="key-line"><span>수류탄 / 연막탄 / 지도</span><span><kbd>G</kbd> <kbd>T</kbd> <kbd>M</kbd></span></div>
          `
          }
        </div>
      </div>
    `;

    // Wire events
    this.root.querySelectorAll('[data-mode]').forEach((el) => {
      el.addEventListener('click', () => {
        sound.unlock();
        const m = (el as HTMLElement).dataset.mode as PlayMode;
        if (m !== this.selectedMode) {
          this.transport.disconnect();
          this.peerJoinedName = '';
          this.selectedMode = m;
          this.renderLobby();
        }
      });
    });

    this.root.querySelectorAll('[data-team]').forEach((el) => {
      el.addEventListener('click', () => {
        this.teamRelation = (el as HTMLElement).dataset.team as TeamRelation;
        if (this.transport.isHost && this.transport.isConnected()) {
          this.sendLobbyState();
        }
        this.renderLobby();
      });
    });

    this.root.querySelectorAll('[data-role]').forEach((el) => {
      el.addEventListener('click', () => {
        this.transport.disconnect();
        this.peerJoinedName = '';
        this.onlineRole = (el as HTMLElement).dataset.role as 'host' | 'join';
        this.renderLobby();
      });
    });

    this.root.querySelectorAll('[data-skin]').forEach((el) => {
      el.addEventListener('click', () => {
        this.p1Skin = Number((el as HTMLElement).dataset.skin);
        this.engine.setLobbySkin(this.p1Skin);
        if (this.transport.isConnected()) {
          if (this.transport.isHost) this.sendLobbyState();
          else this.transport.send({ type: 'lobby_join', p2Name: this.p1Name, p2Skin: this.p1Skin });
        }
        this.renderLobby();
      });
    });

    this.root.querySelectorAll('[data-quality]').forEach((el) => {
      el.addEventListener('click', () => {
        this.quality = (el as HTMLElement).dataset.quality as GraphicsQuality;
        this.renderLobby();
      });
    });

    const p1Inp = this.root.querySelector('#input-p1-name') as HTMLInputElement | null;
    p1Inp?.addEventListener('input', () => {
      this.p1Name = p1Inp.value.trim() || 'PLAYER_1';
    });
    const p2Inp = this.root.querySelector('#input-p2-name') as HTMLInputElement | null;
    p2Inp?.addEventListener('input', () => {
      this.p2Name = p2Inp.value.trim() || 'PLAYER_2';
    });

    const roomInp = this.root.querySelector('#input-room-code') as HTMLInputElement | null;
    roomInp?.addEventListener('input', () => {
      this.joinCodeInput = roomInp.value.toUpperCase();
    });

    this.root.querySelector('#btn-create-room')?.addEventListener('click', () => {
      sound.unlock();
      this.copiedTip = false;
      this.transport.hostRoom();
      this.renderLobby();
    });

    this.root.querySelector('#btn-copy-link')?.addEventListener('click', () => {
      const url = `${window.location.origin}${window.location.pathname}?room=${this.transport.roomCode}`;
      navigator.clipboard?.writeText(url).catch(() => {});
      this.copiedTip = true;
      this.renderLobby();
      setTimeout(() => {
        this.copiedTip = false;
        if (this.engine.mode === 'lobby') this.renderLobby();
      }, 1800);
    });

    this.root.querySelector('#btn-join-room')?.addEventListener('click', () => {
      sound.unlock();
      this.transport.joinRoom(this.joinCodeInput);
    });

    this.root.querySelector('#btn-mute')?.addEventListener('click', () => {
      sound.unlock();
      sound.setMuted(!sound.isMuted());
      this.renderLobby();
    });

    this.root.querySelector('#btn-start-game')?.addEventListener('click', () => {
      sound.unlock();
      const seed = Math.floor(Math.random() * 900000) + 100000;
      if (this.selectedMode === 'online2p' && this.onlineRole === 'host') {
        this.transport.send({
          type: 'lobby_start',
          p1Name: this.p1Name,
          p1Skin: this.p1Skin,
          teamRelation: this.teamRelation,
          seed
        });
      }
      const cfg: MatchConfig = {
        mode: this.selectedMode,
        teamRelation: this.teamRelation,
        quality: this.quality,
        p1Name: this.p1Name,
        p2Name: this.selectedMode === 'online2p' ? this.peerJoinedName || 'PLAYER_2' : this.p2Name,
        p1Skin: this.p1Skin,
        p2Skin: this.selectedMode === 'online2p' ? this.peerJoinedSkin : (this.p1Skin + 1) % CHARACTER_SKINS.length,
        seed,
        isHost: true,
        roomCode: this.transport.roomCode
      };
      this.hudBuiltForMode = null;
      this.engine.startMatch(cfg);
      this.updateHud(true);
    });
  }

  public updateHud(force = false): void {
    if (this.engine.mode !== 'playing' || !this.engine.config) return;
    const now = performance.now();
    if (!force && now - this.lastHudTick < 42) return; // ~24Hz crisp DOM updates
    this.lastHudTick = now;

    if (this.engine.matchEnded) return;

    if (this.engine.config.mode === 'split2p') {
      this.renderSplitHud();
    } else {
      this.renderStandardHud();
    }
  }

  private renderStandardHud(): void {
    const p1 = this.engine.getLocalPrimaryActor();
    if (!p1) return;
    const viewActor = this.engine.getSpectateTarget(p1);
    const fb = this.engine.feedbackP1;

    if (this.hudBuiltForMode !== 'standard') {
      this.hudBuiltForMode = 'standard';
      this.root.innerHTML = `
        <div class="hud-layer" id="hud-main">
          <div id="hud-scope" class="scope-overlay" style="display:none;">
            <div class="scope-h"></div>
            <div class="scope-v"></div>
            <div class="scope-dot"></div>
            <div class="scope-tag" id="hud-scope-tag">4X</div>
          </div>
          <div id="hud-dmg-vig" class="damage-vignette" style="display:none;"></div>
          <div id="hud-zone-vig" class="zone-vignette" style="display:none;"></div>

          <div class="compass-bar">
            <div class="compass-center-pin"></div>
            <div class="compass-track" id="hud-compass"></div>
          </div>

          <div class="team-hud" id="hud-team"></div>

          <div class="top-right-stats">
            <div class="stat-pill"><span class="num" id="hud-alive">20</span><span class="lbl">생존</span></div>
            <div class="stat-pill kills"><span class="num" id="hud-kills">0</span><span class="lbl">킬</span></div>
          </div>
          <div class="kill-feed" id="hud-killfeed"></div>

          <div class="announcement-banner" id="hud-announce" style="display:none;"></div>
          <div class="kill-banner" id="hud-killbanner" style="display:none;">
            <div class="kill-banner-big" id="hud-kb-big"></div>
            <div class="kill-banner-sub" id="hud-kb-sub"></div>
          </div>

          <div class="crosshair" id="hud-crosshair">
            <div class="ch-line ch-top"></div>
            <div class="ch-line ch-bot"></div>
            <div class="ch-line ch-left"></div>
            <div class="ch-line ch-right"></div>
            <div class="ch-line ch-dot"></div>
          </div>

          <div class="hit-marker" id="hud-hitmarker" style="display:none;">
            <div class="hm-dmg" id="hud-hm-dmg"></div>
            <div class="hm-bar" style="transform:translate(-50%,-50%) rotate(45deg) translateX(7px);"></div>
            <div class="hm-bar" style="transform:translate(-50%,-50%) rotate(-45deg) translateX(7px);"></div>
            <div class="hm-bar" style="transform:translate(-50%,-50%) rotate(135deg) translateX(7px);"></div>
            <div class="hm-bar" style="transform:translate(-50%,-50%) rotate(-135deg) translateX(7px);"></div>
          </div>

          <div class="interact-prompt" id="hud-prompt" style="display:none;"></div>
          <div class="progress-pill" id="hud-progress" style="display:none;">
            <div class="progress-pill-lbl" id="hud-prog-lbl"></div>
            <div class="progress-pill-bar"><div class="progress-pill-fill" id="hud-prog-fill"></div></div>
          </div>

          <div class="bottom-hud">
            <div class="weapon-slots" id="hud-weapons"></div>
            <div class="vitals-row">
              <div class="gear-badges" id="hud-gear"></div>
              <div class="hp-wrap">
                <div class="boost-bar"><div class="boost-fill" id="hud-boost" style="width:0%"></div></div>
                <div class="hp-bar">
                  <div class="hp-fill" id="hud-hp" style="width:100%"></div>
                  <div class="hp-num" id="hud-hp-num">100</div>
                </div>
              </div>
              <div class="consumables-row" id="hud-items"></div>
            </div>
          </div>

          <div class="minimap-box">
            <canvas class="minimap-canvas" id="hud-minimap" width="192" height="192"></canvas>
            <div class="minimap-footer">
              <span class="zone-timer" id="hud-zone-timer">00:30</span>
              <span style="color:#94a3b8;">[M] 전체지도</span>
            </div>
          </div>
        </div>

        <div class="fullmap-overlay" id="hud-fullmap-wrap" style="display:none;">
          <canvas class="fullmap-canvas" id="hud-fullmap" width="512" height="512"></canvas>
          <div style="margin-top:12px; font-size:13px; color:#cbd5e1;">[M] 또는 [TAB]을 눌러 지도를 닫고 화면을 클릭해 전투를 재개하세요</div>
        </div>

        <div class="modal-backdrop" id="hud-pause" style="display:none;">
          <div class="modal-card">
            <div style="font-family:'Chakra Petch'; font-size:26px; font-weight:700; color:var(--gold-bright); margin-bottom:6px;">일시정지 / 커서 해제</div>
            <p style="font-size:13px; color:#94a3b8; margin-bottom:18px;">화면으로 돌아가려면 아래 버튼을 클릭하세요.</p>
            <div class="btn-row" style="margin-bottom:10px;">
              <button class="play-btn" id="btn-resume-game" style="margin:0;">전투 재개</button>
            </div>
            <div class="btn-row">
              <button class="secondary-btn" id="btn-pause-mute">사운드 토글</button>
              <button class="secondary-btn" id="btn-back-lobby">로비로 나가기</button>
            </div>
          </div>
        </div>
      `;

      const mm = this.root.querySelector('#hud-minimap') as HTMLCanvasElement;
      this.minimapCtx = mm.getContext('2d');
      const fm = this.root.querySelector('#hud-fullmap') as HTMLCanvasElement;
      this.fullmapCtx = fm.getContext('2d');

      this.root.querySelector('#btn-resume-game')?.addEventListener('click', () => {
        this.engine.requestPointerLock();
      });
      this.root.querySelector('#btn-pause-mute')?.addEventListener('click', () => {
        sound.setMuted(!sound.isMuted());
      });
      this.root.querySelector('#btn-back-lobby')?.addEventListener('click', () => {
        this.transport.disconnect();
        this.engine.initLobbyScene();
        this.renderLobby();
      });
    }

    // Update top counters
    this.setText('#hud-alive', String(this.engine.aliveCount));
    this.setText('#hud-kills', String(p1.kills));

    // Scope & Crosshair
    const usingScope = viewActor.aiming && this.engine.getEffectiveZoom(viewActor) >= 2.8 && viewActor.phase === 'ground';
    this.setDisplay('#hud-scope', usingScope);
    if (usingScope) {
      this.setText('#hud-scope-tag', `${Math.round(this.engine.getEffectiveZoom(viewActor))}X`);
    }
    const showCrosshair = viewActor.phase === 'ground' && !usingScope;
    this.setDisplay('#hud-crosshair', showCrosshair);
    if (showCrosshair) {
      const ch = this.root.querySelector('#hud-crosshair') as HTMLElement;
      const spreadPx = viewActor.aiming ? 24 : Math.hypot(viewActor.vx, viewActor.vz) > 2 ? 44 : 34;
      ch.style.width = `${spreadPx}px`;
      ch.style.height = `${spreadPx}px`;
    }

    // Hit Marker
    const hmEl = this.root.querySelector('#hud-hitmarker') as HTMLElement;
    if (fb.hitMarkerTimer > 0) {
      hmEl.style.display = 'block';
      hmEl.className = fb.hitMarkerHeadshot ? 'hit-marker headshot' : 'hit-marker';
      this.setText('#hud-hm-dmg', fb.hitMarkerHeadshot ? `HEAD ${fb.hitMarkerDamage}` : `${fb.hitMarkerDamage}`);
    } else {
      hmEl.style.display = 'none';
    }

    // Vignettes
    this.setDisplay('#hud-dmg-vig', fb.damageFlashTimer > 0);
    const outOfZone =
      viewActor.phase === 'ground' &&
      Math.hypot(viewActor.x - this.engine.zone.currentX, viewActor.z - this.engine.zone.currentZ) > this.engine.zone.currentRadius;
    this.setDisplay('#hud-zone-vig', outOfZone);

    // Announcement & Kill Banner
    const annEl = this.root.querySelector('#hud-announce') as HTMLElement;
    if (fb.announcementTimer > 0) {
      annEl.style.display = 'block';
      annEl.textContent = fb.announcementText;
    } else {
      annEl.style.display = 'none';
    }

    const kbEl = this.root.querySelector('#hud-killbanner') as HTMLElement;
    if (fb.killBannerTimer > 0) {
      kbEl.style.display = 'block';
      this.setText('#hud-kb-big', fb.killBannerText);
      this.setText('#hud-kb-sub', fb.killBannerSub);
    } else {
      kbEl.style.display = 'none';
    }

    // Compass
    this.updateCompass('#hud-compass', viewActor);

    // Team / Spectate Status
    const teamEl = this.root.querySelector('#hud-team') as HTMLElement;
    let teamHtml = '';
    if (p1.phase === 'dead') {
      teamHtml += `<div class="team-card rival"><div class="team-card-head"><span>관전 중</span><span>${this.escapeHtml(viewActor.name)}</span></div></div>`;
    }
    const otherHumans = this.engine.actors.filter((a) => !a.isBot && a.id !== p1.id);
    for (const oh of otherHumans) {
      const sameTeam = oh.teamId === p1.teamId;
      const dist = Math.round(Math.hypot(oh.x - p1.x, oh.z - p1.z));
      const statusTxt = oh.phase === 'dead' ? '사망' : oh.phase === 'dbno' ? '기절! 소생 필요' : sameTeam ? `${dist}m` : '라이벌';
      teamHtml += `
        <div class="team-card ${sameTeam ? '' : 'rival'}">
          <div class="team-card-head">
            <span>${sameTeam ? '★ ' : '⚔ '}${this.escapeHtml(oh.name)}</span>
            <span style="color:${oh.phase === 'dbno' ? '#f87171' : '#94a3b8'};">${statusTxt}</span>
          </div>
          ${
            sameTeam
              ? `<div class="mini-hp-track"><div class="mini-hp-fill ${oh.phase === 'dbno' ? 'dbno' : ''}" style="width:${Math.max(0, oh.hp)}%"></div></div>`
              : ''
          }
        </div>`;
    }
    teamEl.innerHTML = teamHtml;

    // Kill Feed
    const kfEl = this.root.querySelector('#hud-killfeed') as HTMLElement;
    kfEl.innerHTML = this.engine.killFeed
      .slice(0, 5)
      .map(
        (k) => `
      <div class="kill-item ${k.knocked ? 'knock' : ''}">
        <span style="color:${k.killerId === p1.id ? '#fbbf24' : '#e2e8f0'}; font-weight:700;">${this.escapeHtml(k.killerName)}</span>
        <span class="wep">${this.escapeHtml(k.weaponName)}</span>
        ${k.headshot ? '<span class="hs">⌖</span>' : ''}
        <span style="color:#f87171;">${this.escapeHtml(k.victimName)}</span>
        ${k.knocked ? '<span style="color:#fb923c; font-size:10px;">기절</span>' : ''}
      </div>`
      )
      .join('');

    // Interaction Prompt
    const promptEl = this.root.querySelector('#hud-prompt') as HTMLElement;
    if (p1.phase === 'plane') {
      promptEl.style.display = 'flex';
      promptEl.innerHTML = `<kbd>F</kbd> 또는 <kbd>SPACE</kbd> 낙하하기`;
    } else if (p1.phase === 'skydive') {
      const alt = Math.max(0, Math.round(p1.y));
      promptEl.style.display = 'flex';
      promptEl.innerHTML = `고도 <strong>${alt}m</strong> — <kbd>SPACE</kbd> 낙하산 펼치기`;
    } else if (p1.phase === 'dbno') {
      promptEl.style.display = 'flex';
      promptEl.innerHTML = `<span style="color:#f87171;">기절 상태! 출혈 ${Math.ceil(p1.dbnoTimer)}초 — 팀원의 소생을 기다리세요</span>`;
    } else if (p1.phase === 'ground') {
      const revTarget = this.engine.findRevivableTeammate(p1);
      const nearLoot = this.engine.findNearestLootFor(p1);
      if (revTarget) {
        promptEl.style.display = 'flex';
        promptEl.innerHTML = `<kbd>F</kbd> 길게 눌러 <strong>${this.escapeHtml(revTarget.name)}</strong> 소생`;
      } else if (nearLoot) {
        promptEl.style.display = 'flex';
        promptEl.innerHTML = `<kbd>F</kbd> <strong>${this.escapeHtml(nearLoot.label)}</strong> 줍기`;
      } else {
        promptEl.style.display = 'none';
      }
    } else {
      promptEl.style.display = 'none';
    }

    // Progress Bar (Reload / Heal / Revive)
    const progEl = this.root.querySelector('#hud-progress') as HTMLElement;
    const revTarget = this.engine.findRevivableTeammate(p1);
    if (revTarget && revTarget.reviveProgress > 0.01) {
      progEl.style.display = 'block';
      this.setText('#hud-prog-lbl', `팀원 소생 중... ${Math.round(revTarget.reviveProgress * 100)}%`);
      (this.root.querySelector('#hud-prog-fill') as HTMLElement).style.width = `${revTarget.reviveProgress * 100}%`;
    } else if (p1.healingType) {
      const pct = Math.max(0, Math.min(100, (1 - p1.healTimer / Math.max(0.1, p1.healDuration)) * 100));
      progEl.style.display = 'block';
      this.setText('#hud-prog-lbl', `${MED_CONFIG[p1.healingType].name} 사용 중... ${p1.healTimer.toFixed(1)}s`);
      (this.root.querySelector('#hud-prog-fill') as HTMLElement).style.width = `${pct}%`;
    } else if (p1.reloading) {
      const pct = Math.max(0, Math.min(100, (1 - p1.reloadTimer / Math.max(0.1, p1.reloadDuration)) * 100));
      progEl.style.display = 'block';
      this.setText('#hud-prog-lbl', `재장전 중... ${p1.reloadTimer.toFixed(1)}s`);
      (this.root.querySelector('#hud-prog-fill') as HTMLElement).style.width = `${pct}%`;
    } else {
      progEl.style.display = 'none';
    }

    // Weapons & Vitals
    const wepEl = this.root.querySelector('#hud-weapons') as HTMLElement;
    wepEl.innerHTML = [0, 1, 2]
      .map((idx) => {
        const sl = viewActor.weapons[idx as 0 | 1 | 2];
        const def = sl ? WEAPONS[sl.weaponId] : null;
        const reserve = def ? viewActor.ammo[def.ammoType] : 0;
        return `
        <div class="weapon-slot ${viewActor.activeSlot === idx ? 'active' : ''}">
          <div class="weapon-slot-top"><span>[${idx + 1}]</span><span>${def ? def.category.toUpperCase() : 'EMPTY'}</span></div>
          <div class="weapon-slot-name">${def ? def.name : '비어 있음'}</div>
          <div class="weapon-slot-ammo">${sl && def && def.magSize > 0 ? `${sl.ammoInMag} / ${reserve}` : '—'}</div>
        </div>`;
      })
      .join('');

    const gearEl = this.root.querySelector('#hud-gear') as HTMLElement;
    gearEl.innerHTML = `
      <div class="gear-badge lv${viewActor.helmetLevel}">헬멧 ${viewActor.helmetLevel ? 'Lv' + viewActor.helmetLevel : '-'}</div>
      <div class="gear-badge lv${viewActor.vestLevel}">조끼 ${viewActor.vestLevel ? 'Lv' + viewActor.vestLevel : '-'}</div>
      <div class="gear-badge ${viewActor.scopeLevel > 1 ? 'lv2' : ''}">${viewActor.scopeLevel}X</div>
    `;

    const hpFill = this.root.querySelector('#hud-hp') as HTMLElement;
    hpFill.style.width = `${Math.max(0, Math.min(100, viewActor.hp))}%`;
    hpFill.className = viewActor.hp < 30 ? 'hp-fill low' : 'hp-fill';
    this.setText('#hud-hp-num', String(Math.ceil(viewActor.hp)));
    (this.root.querySelector('#hud-boost') as HTMLElement).style.width = `${Math.max(0, Math.min(100, viewActor.boost))}%`;

    const itemsEl = this.root.querySelector('#hud-items') as HTMLElement;
    itemsEl.innerHTML = `
      <div class="item-chip"><kbd>4</kbd>구급 ${viewActor.meds.firstaid + viewActor.meds.medkit}</div>
      <div class="item-chip"><kbd>5</kbd>드링크 ${viewActor.meds.drink}</div>
      <div class="item-chip"><kbd>G</kbd>수류탄 ${viewActor.throwables.frag}</div>
      <div class="item-chip"><kbd>T</kbd>연막 ${viewActor.throwables.smoke}</div>
    `;

    // Zone Timer
    const zt = this.root.querySelector('#hud-zone-timer') as HTMLElement;
    const sec = Math.ceil(this.engine.zone.timer);
    const mmStr = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    zt.className = this.engine.zone.state === 'shrinking' ? 'zone-timer shrinking' : 'zone-timer';
    zt.textContent =
      this.engine.zone.state === 'shrinking' ? `자기장 축소 ${mmStr}` : this.engine.zone.state === 'final' ? '최종 구역' : `축소 대기 ${mmStr}`;

    // Draw Minimap & Full Map
    if (this.minimapCtx) this.drawMap(this.minimapCtx, 192, viewActor, false);
    this.setDisplay('#hud-fullmap-wrap', this.engine.fullMapOpen);
    if (this.engine.fullMapOpen && this.fullmapCtx) {
      this.drawMap(this.fullmapCtx, 512, viewActor, true);
    }

    // Pause Modal
    this.setDisplay('#hud-pause', this.engine.paused && !this.engine.fullMapOpen && !this.engine.matchEnded);
  }

  private renderSplitHud(): void {
    const p1 = this.engine.getLocalPrimaryActor();
    const p2 = this.engine.getLocalSecondaryActor();
    if (!p1 || !p2) return;

    if (this.hudBuiltForMode !== 'split') {
      this.hudBuiltForMode = 'split';
      this.root.innerHTML = `
        <div class="split-divider"></div>
        <div class="split-pane left" id="sp-left"></div>
        <div class="split-pane right" id="sp-right"></div>

        <div style="position:fixed; top:12px; left:50%; transform:translateX(-50%); z-index:15; display:flex; gap:8px;">
          <div class="stat-pill"><span class="num" id="sp-alive">20</span><span class="lbl">생존</span></div>
          <div class="stat-pill"><span class="num" id="sp-zone" style="font-size:13px; background:#0ea5e9; color:#fff;">00:30</span><span class="lbl">자기장</span></div>
          <button class="small-btn interactive" id="sp-btn-lobby" style="height:34px;">로비</button>
        </div>

        <div class="minimap-box" style="left:50%; right:auto; transform:translateX(-50%); bottom:12px; width:148px; z-index:15;">
          <canvas class="minimap-canvas" id="sp-minimap" width="144" height="144" style="width:144px; height:144px;"></canvas>
        </div>
      `;
      const mm = this.root.querySelector('#sp-minimap') as HTMLCanvasElement;
      this.minimapCtx = mm.getContext('2d');
      this.root.querySelector('#sp-btn-lobby')?.addEventListener('click', () => {
        this.engine.initLobbyScene();
        this.renderLobby();
      });
    }

    this.setText('#sp-alive', String(this.engine.aliveCount));
    const sec = Math.ceil(this.engine.zone.timer);
    this.setText('#sp-zone', `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);

    this.renderSplitPane(
      this.root.querySelector('#sp-left') as HTMLElement,
      p1,
      this.engine.feedbackP1,
      'WASD 이동 | Q/E 회전 | SPACE 사격 | F 낙하/파밍 | R 장전 | H 회복'
    );
    this.renderSplitPane(
      this.root.querySelector('#sp-right') as HTMLElement,
      p2,
      this.engine.feedbackP2,
      '방향키 이동 | ,/. 회전 | ENTER 사격 | R-SHIFT 낙하/파밍 | \' 장전 | ; 회복'
    );

    if (this.minimapCtx) {
      this.drawMap(this.minimapCtx, 144, p1, false, p2);
    }
  }

  private renderSplitPane(container: HTMLElement, actor: ActorState, fb: LocalFeedback, hint: string): void {
    const slot = actor.weapons[actor.activeSlot];
    const def = slot ? WEAPONS[slot.weaponId] : WEAPONS.fists;
    const reserve = actor.ammo[def.ammoType];
    const nearLoot = this.engine.findNearestLootFor(actor);
    const revTarget = this.engine.findRevivableTeammate(actor);

    let prompt = '';
    if (actor.phase === 'plane') prompt = '낙하 키를 눌러 뛰어내리세요!';
    else if (actor.phase === 'dbno') prompt = `기절! 출혈 ${Math.ceil(actor.dbnoTimer)}s`;
    else if (revTarget) prompt = `${revTarget.name} 소생 (파밍키 길게)`;
    else if (nearLoot) prompt = `파밍: ${nearLoot.label}`;

    container.innerHTML = `
      ${fb.damageFlashTimer > 0 ? '<div class="damage-vignette"></div>' : ''}
      <div class="split-tag">${this.escapeHtml(actor.name)} • ${actor.kills} KILL</div>
      <div class="split-controls-hint">${hint}</div>

      ${
        actor.phase === 'ground'
          ? `<div class="crosshair"><div class="ch-line ch-top"></div><div class="ch-line ch-bot"></div><div class="ch-line ch-left"></div><div class="ch-line ch-right"></div><div class="ch-line ch-dot"></div></div>`
          : ''
      }
      ${
        fb.hitMarkerTimer > 0
          ? `<div class="hit-marker ${fb.hitMarkerHeadshot ? 'headshot' : ''}"><div class="hm-dmg">${fb.hitMarkerDamage}</div></div>`
          : ''
      }
      ${prompt ? `<div class="interact-prompt" style="font-size:12px;">${this.escapeHtml(prompt)}</div>` : ''}

      <div class="bottom-hud" style="bottom:14px; width:88%;">
        <div class="vitals-row" style="width:100%; justify-content:space-between; padding:6px 10px;">
          <div>
            <div style="font-family:'Chakra Petch'; font-size:14px; font-weight:700; color:var(--gold-bright);">
              ${def.name} ${slot && def.magSize > 0 ? `${slot.ammoInMag}/${reserve}` : ''}
            </div>
            <div style="font-size:10.5px; color:#94a3b8;">
              헬멧 Lv${actor.helmetLevel} • 조끼 Lv${actor.vestLevel} • 구급 ${actor.meds.firstaid + actor.meds.medkit}
            </div>
          </div>
          <div style="width:130px;">
            <div class="hp-bar"><div class="hp-fill ${actor.hp < 30 ? 'low' : ''}" style="width:${Math.max(0, actor.hp)}%"></div><div class="hp-num">${Math.ceil(actor.hp)}</div></div>
          </div>
        </div>
      </div>
    `;
  }

  private updateCompass(selector: string, actor: ActorState): void {
    const el = this.root.querySelector(selector) as HTMLElement | null;
    if (!el) return;
    // Convert yaw (0 = +Z South, PI = -Z North) to standard 0..360 compass bearing
    const headingDeg = (((180 - (actor.yaw * 180) / Math.PI) % 360) + 360) % 360;
    const marks: Array<{ deg: number; label: string; cardinal?: boolean }> = [
      { deg: 0, label: 'N', cardinal: true },
      { deg: 45, label: 'NE' },
      { deg: 90, label: 'E', cardinal: true },
      { deg: 135, label: 'SE' },
      { deg: 180, label: 'S', cardinal: true },
      { deg: 225, label: 'SW' },
      { deg: 270, label: 'W', cardinal: true },
      { deg: 315, label: 'NW' }
    ];

    let html = '';
    for (const m of marks) {
      let diff = m.deg - headingDeg;
      while (diff > 180) diff -= 360;
      while (diff < -180) diff += 360;
      if (Math.abs(diff) <= 80) {
        const leftPct = 50 + (diff / 80) * 50;
        html += `<div class="compass-tick ${m.cardinal ? 'cardinal' : ''}" style="left:${leftPct}%">${m.label}</div>`;
      }
    }

    // Nearby gunfire direction markers in red
    for (const ping of this.engine.gunfirePings) {
      if (ping.actorId === actor.id) continue;
      const dist = Math.hypot(ping.x - actor.x, ping.z - actor.z);
      if (dist > 140) continue;
      const pingYaw = Math.atan2(ping.x - actor.x, ping.z - actor.z);
      const pingDeg = (((180 - (pingYaw * 180) / Math.PI) % 360) + 360) % 360;
      let diff = pingDeg - headingDeg;
      while (diff > 180) diff -= 360;
      while (diff < -180) diff += 360;
      if (Math.abs(diff) <= 78) {
        const leftPct = 50 + (diff / 80) * 50;
        html += `<div class="compass-tick" style="left:${leftPct}%; color:#ef4444; top:14px;">▲</div>`;
      }
    }
    el.innerHTML = html;
  }

  private drawMap(
    ctx: CanvasRenderingContext2D,
    size: number,
    primary: ActorState,
    isFull: boolean,
    secondary?: ActorState
  ): void {
    ctx.clearRect(0, 0, size, size);
    if (this.engine.world?.minimapCanvas) {
      ctx.drawImage(this.engine.world.minimapCanvas, 0, 0, size, size);
    }

    const toPx = (wx: number, wz: number): [number, number] => [
      ((wx + HALF_MAP) / MAP_SIZE) * size,
      ((wz + HALF_MAP) / MAP_SIZE) * size
    ];
    const scaleR = (r: number) => (r / MAP_SIZE) * size;

    // Flight Path
    if (this.engine.plane.active) {
      const [sx, sz] = toPx(this.engine.plane.startX, this.engine.plane.startZ);
      const [ex, ez] = toPx(this.engine.plane.endX, this.engine.plane.endZ);
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx, sz);
      ctx.lineTo(ex, ez);
      ctx.stroke();
      const [px, pz] = toPx(this.engine.plane.x, this.engine.plane.z);
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(px, pz, isFull ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Blue Zone Circle
    const [bx, bz] = toPx(this.engine.zone.currentX, this.engine.zone.currentZ);
    const br = scaleR(this.engine.zone.currentRadius);
    ctx.save();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = isFull ? 2.5 : 2;
    ctx.beginPath();
    ctx.arc(bx, bz, Math.max(1, br), 0, Math.PI * 2);
    ctx.stroke();

    // Next White Safe Zone Circle
    if (this.engine.zone.state !== 'final') {
      const [nx, nz] = toPx(this.engine.zone.nextX, this.engine.zone.nextZ);
      const nr = scaleR(this.engine.zone.nextRadius);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = isFull ? 2 : 1.3;
      ctx.beginPath();
      ctx.arc(nx, nz, Math.max(1, nr), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // POI Labels on Full Map
    if (isFull) {
      ctx.save();
      ctx.font = 'bold 12px "Noto Sans KR", sans-serif';
      ctx.textAlign = 'center';
      for (const poi of POIS) {
        const [px, pz] = toPx(poi.x, poi.z);
        ctx.fillStyle = 'rgba(0,0,0,0.68)';
        ctx.fillText(poi.name, px + 1, pz + 1);
        ctx.fillStyle = '#fde68a';
        ctx.fillText(poi.name, px, pz);
      }
      ctx.restore();
    }

    // Airdrops
    for (const drop of this.engine.airdrops) {
      const [dx, dz] = toPx(drop.x, drop.z);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(dx - 3.5, dz - 3.5, 7, 7);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.strokeRect(dx - 3.5, dz - 3.5, 7, 7);
    }

    // Gunfire Flashes
    for (const ping of this.engine.gunfirePings) {
      if (ping.actorId === primary.id) continue;
      const [gx, gz] = toPx(ping.x, ping.z);
      ctx.fillStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.beginPath();
      ctx.arc(gx, gz, isFull ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw Teammates (Blue Dot)
    for (const actor of this.engine.actors) {
      if (actor.phase === 'dead' || actor.id === primary.id) continue;
      if (actor.teamId === primary.teamId) {
        const [tx, tz] = toPx(actor.x, actor.z);
        ctx.fillStyle = actor.phase === 'dbno' ? '#f97316' : '#38bdf8';
        ctx.beginPath();
        ctx.arc(tx, tz, isFull ? 5.5 : 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Draw Secondary Player in Split-screen Versus Mode (Red/Purple dot)
    if (secondary && secondary.teamId !== primary.teamId && secondary.phase !== 'dead') {
      const [sx, sz] = toPx(secondary.x, secondary.z);
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(sx, sz, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Draw Primary Player + View Cone
    const [px, pz] = toPx(primary.x, primary.z);
    ctx.save();
    ctx.translate(px, pz);
    // Canvas +Y is South (+Z in world), +X is East (+X in world)
    const dirAngle = Math.atan2(Math.cos(primary.yaw), Math.sin(primary.yaw));
    ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, isFull ? 26 : 18, dirAngle - 0.5, dirAngle + 0.5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(0, 0, isFull ? 5.5 : 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  public showMatchResult(winnerTeamId: number | null): void {
    const p1 = this.engine.getLocalPrimaryActor();
    const p2 = this.engine.getLocalSecondaryActor();
    if (!p1) return;

    const p1Won = winnerTeamId !== null && p1.teamId === winnerTeamId;
    const p2Won = p2 && winnerTeamId !== null && p2.teamId === winnerTeamId;
    const anyWon = p1Won || p2Won;

    const headline =
      this.engine.config?.mode === 'split2p' && this.engine.config.teamRelation === 'versus'
        ? p1Won
          ? `🏆 ${p1.name} 승리! 오늘 저녁은 치킨이닭!`
          : p2Won
            ? `🏆 ${p2?.name} 승리! 오늘 저녁은 치킨이닭!`
            : '매치 종료 — AI 팀 우승'
        : anyWon
          ? '🏆 이겼닭! 오늘 저녁은 치킨이닭!'
          : '아쉽습니다! 다음 전투에서 승리하세요';

    const survMin = Math.floor(p1.aliveTime / 60);
    const survSec = Math.floor(p1.aliveTime % 60);

    const p2StatsHtml = p2
      ? `
      <div style="margin-bottom:16px; padding:10px; background:rgba(255,255,255,0.04); border-radius:6px; font-size:12.5px; color:#cbd5e1;">
        <strong>${this.escapeHtml(p2.name)}</strong> — 순위 #${p2.placement}/${TOTAL_PLAYERS} • 킬 ${p2.kills} • 피해량 ${Math.round(p2.damageDealt)}
      </div>`
      : '';

    const canRematch = this.engine.config?.isHost || this.engine.config?.mode !== 'online2p';

    const overlay = document.createElement('div');
    overlay.className = 'modal-backdrop';
    overlay.innerHTML = `
      <div class="modal-card">
        <div class="result-rank">#${p1Won ? 1 : p1.placement} <span style="font-size:20px; color:#94a3b8;">/ ${TOTAL_PLAYERS}</span></div>
        <div class="result-headline">${this.escapeHtml(headline)}</div>
        <div class="result-grid">
          <div class="result-stat"><span>처치 (KILLS)</span><strong>${p1.kills}</strong></div>
          <div class="result-stat"><span>가한 피해량</span><strong>${Math.round(p1.damageDealt)}</strong></div>
          <div class="result-stat"><span>헤드샷 명중</span><strong>${p1.headshots}</strong></div>
          <div class="result-stat"><span>생존 시간</span><strong>${survMin}분 ${survSec}초</strong></div>
        </div>
        ${p2StatsHtml}
        <div class="btn-row">
          ${canRematch ? `<button class="play-btn" id="btn-rematch" style="flex:1.3; margin:0;">다시 플레이</button>` : ''}
          <button class="secondary-btn" id="btn-result-lobby">로비로 돌아가기</button>
        </div>
      </div>
    `;
    this.root.appendChild(overlay);

    overlay.querySelector('#btn-rematch')?.addEventListener('click', () => {
      if (!this.engine.config) return;
      const newCfg: MatchConfig = {
        ...this.engine.config,
        seed: Math.floor(Math.random() * 900000) + 100000
      };
      if (newCfg.mode === 'online2p' && newCfg.isHost && this.transport.isConnected()) {
        this.transport.send({
          type: 'lobby_start',
          p1Name: newCfg.p1Name,
          p1Skin: newCfg.p1Skin,
          teamRelation: newCfg.teamRelation,
          seed: newCfg.seed
        });
      }
      this.hudBuiltForMode = null;
      this.engine.startMatch(newCfg);
      this.updateHud(true);
    });

    overlay.querySelector('#btn-result-lobby')?.addEventListener('click', () => {
      this.transport.disconnect();
      this.engine.initLobbyScene();
      this.renderLobby();
    });
  }

  private setText(selector: string, val: string): void {
    const el = this.root.querySelector(selector);
    if (el && el.textContent !== val) el.textContent = val;
  }

  private setDisplay(selector: string, visible: boolean): void {
    const el = this.root.querySelector(selector) as HTMLElement | null;
    if (el) el.style.display = visible ? 'block' : 'none';
  }

  private escapeHtml(str: string): string {
    return str.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
  }
}
