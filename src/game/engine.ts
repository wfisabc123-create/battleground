import * as THREE from 'three';
import {
  ActorState,
  AirdropState,
  AmmoType,
  CompactActorNet,
  GunfirePing,
  KillFeedEntry,
  LootItem,
  MatchConfig,
  MedType,
  NetEventPacket,
  NetPacket,
  PlaneState,
  RemoteInputPacket,
  SnapshotPacket,
  ThrowableType,
  WeaponId,
  ZoneState
} from './types';
import {
  ARMOR_MAX_DURABILITY,
  ARMOR_REDUCTION,
  BOT_NAMES,
  GRAVITY,
  HALF_MAP,
  MAP_SIZE,
  MED_CONFIG,
  PLAYER_CROUCH_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  TOTAL_PLAYERS,
  WATER_LEVEL,
  WEAPONS,
  ZONE_PHASES
} from './constants';
import { createRng, getTerrainHeight, WorldCollision } from './terrain';
import { buildWorld, WorldHandles } from './world';
import { CharacterRig } from './character';
import { VFXManager } from './vfx';
import { computeBotInput } from './ai';
import { sound } from './audio';
import { OnlineTransport } from './network';

interface ActiveThrowable {
  id: number;
  ownerId: string;
  teamId: number;
  type: ThrowableType;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse: number;
  mesh: THREE.Mesh;
}

export interface LocalFeedback {
  hitMarkerTimer: number;
  hitMarkerHeadshot: boolean;
  hitMarkerDamage: number;
  damageFlashTimer: number;
  damageAngle: number; // radians relative to player yaw
  killBannerTimer: number;
  killBannerText: string;
  killBannerSub: string;
  announcementText: string;
  announcementTimer: number;
  screenShake: number;
}

export interface EngineCallbacks {
  onHudUpdate: () => void;
  onMatchEnd: (winnerTeamId: number | null) => void;
  onPointerLockChange: (locked: boolean) => void;
}

export class BattlegroundEngine {
  public canvas: HTMLCanvasElement;
  public renderer: THREE.WebGLRenderer;
  public scene: THREE.Scene;
  public cameraP1: THREE.PerspectiveCamera;
  public cameraP2: THREE.PerspectiveCamera;

  public collision = new WorldCollision();
  public world: WorldHandles | null = null;
  public vfx: VFXManager | null = null;
  public transport: OnlineTransport;

  public mode: 'lobby' | 'playing' = 'lobby';
  public config: MatchConfig | null = null;
  public actors: ActorState[] = [];
  public rigs = new Map<string, CharacterRig>();
  public loot: LootItem[] = [];
  public airdrops: AirdropState[] = [];
  public throwables: ActiveThrowable[] = [];
  public killFeed: KillFeedEntry[] = [];
  public gunfirePings: GunfirePing[] = [];

  public plane: PlaneState = {
    active: false,
    x: 0,
    y: 120,
    z: 0,
    yaw: 0,
    startX: -220,
    startZ: -120,
    endX: 220,
    endZ: 120,
    progress: 0,
    isAirdropPlane: false
  };

  public zone: ZoneState = {
    phase: 0,
    state: 'waiting',
    timer: 30,
    currentX: 0,
    currentZ: 0,
    currentRadius: 230,
    nextX: 0,
    nextZ: 0,
    nextRadius: 145,
    startX: 0,
    startZ: 0,
    startRadius: 230,
    shrinkDuration: 35,
    shrinkElapsed: 0,
    dps: 1.5
  };

  public matchTime = 0;
  public matchEnded = false;
  public winnerTeamId: number | null = null;
  public aliveCount = TOTAL_PLAYERS;
  public fullMapOpen = false;
  public paused = false;

  public feedbackP1: LocalFeedback = this.createEmptyFeedback();
  public feedbackP2: LocalFeedback = this.createEmptyFeedback();

  // Lobby showcase rig
  private lobbyRig: CharacterRig | null = null;
  private lobbySkin = 0;

  // Input state
  private keys = new Set<string>();
  private mouseDownLeft = false;
  private mouseDownRight = false;
  public pointerLocked = false;

  // One-shot input triggers (consumed per tick)
  private pendingJumpP1 = false;
  private pendingReloadP1 = false;
  private pendingInteractP1 = false;
  private pendingDropP1 = false;
  private pendingSwitchP1: -1 | 0 | 1 | 2 = -1;
  private pendingMedP1: MedType | null = null;
  private pendingThrowP1: ThrowableType | null = null;

  private pendingJumpP2 = false;
  private pendingReloadP2 = false;
  private pendingInteractP2 = false;
  private pendingDropP2 = false;
  private pendingSwitchP2: -1 | 0 | 1 | 2 = -1;
  private pendingMedP2: MedType | null = null;
  private pendingThrowP2: ThrowableType | null = null;

  // Networking state
  private remoteInput: RemoteInputPacket | null = null;
  private netTickAccum = 0;
  private netSeq = 0;
  private pickedLootSinceSnap: number[] = [];
  private newLootSinceSnap: LootItem[] = [];
  private nextLootId = 1;
  private nextKillId = 1;
  private nextAirdropId = 1;
  private nextThrowId = 1;
  private airdropTimer = 46;
  private footstepAccumP1 = 0;
  private footstepAccumP2 = 0;

  private rafId = 0;
  private lastTime = 0;
  private callbacks: EngineCallbacks;
  private tmpVecA = new THREE.Vector3();
  private tmpVecB = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, transport: OnlineTransport, callbacks: EngineCallbacks) {
    this.canvas = canvas;
    this.transport = transport;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.cameraP1 = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.15, 950);
    this.cameraP2 = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.15, 950);

    this.setupInputs();
    this.initLobbyScene();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private createEmptyFeedback(): LocalFeedback {
    return {
      hitMarkerTimer: 0,
      hitMarkerHeadshot: false,
      hitMarkerDamage: 0,
      damageFlashTimer: 0,
      damageAngle: 0,
      killBannerTimer: 0,
      killBannerText: '',
      killBannerSub: '',
      announcementText: '',
      announcementTimer: 0,
      screenShake: 0
    };
  }

  private setupInputs(): void {
    window.addEventListener('resize', () => {
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (this.mode === 'playing' && this.config?.mode !== 'split2p') {
        this.paused = !this.pointerLocked && !this.matchEnded && !this.fullMapOpen;
      }
      this.callbacks.onPointerLockChange(this.pointerLocked);
    });

    window.addEventListener('mousemove', (e) => {
      if (this.mode !== 'playing' || this.matchEnded) return;
      if (this.config?.mode === 'split2p') return;
      if (!this.pointerLocked) return;

      const actor = this.getLocalPrimaryActor();
      if (!actor || actor.phase === 'dead') return;

      const sens = actor.aiming ? 0.0014 / Math.sqrt(this.getEffectiveZoom(actor)) : 0.0022;
      actor.yaw -= e.movementX * sens;
      actor.pitch = Math.max(-1.15, Math.min(1.15, actor.pitch - e.movementY * sens));
    });

    window.addEventListener('mousedown', (e) => {
      if (this.mode !== 'playing' || this.matchEnded) return;
      sound.unlock();
      if (this.config?.mode === 'split2p') return;
      if (!this.pointerLocked && !this.fullMapOpen && !this.paused) {
        this.requestPointerLock();
      }
      if (!this.pointerLocked) return;
      if (e.button === 0) this.mouseDownLeft = true;
      if (e.button === 2) this.mouseDownRight = true;
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDownLeft = false;
      if (e.button === 2) this.mouseDownRight = false;
    });

    window.addEventListener('contextmenu', (e) => {
      if (this.mode === 'playing') e.preventDefault();
    });

    window.addEventListener('wheel', (e) => {
      if (this.mode !== 'playing' || !this.pointerLocked || this.config?.mode === 'split2p') return;
      const actor = this.getLocalPrimaryActor();
      if (!actor) return;
      const dir = e.deltaY > 0 ? 1 : -1;
      const next = ((actor.activeSlot + dir + 3) % 3) as 0 | 1 | 2;
      this.pendingSwitchP1 = next;
    });

    window.addEventListener('keydown', (e) => {
      if (this.mode !== 'playing') return;
      const code = e.code;
      this.keys.add(code);

      if (code === 'KeyM' || code === 'Tab') {
        e.preventDefault();
        this.fullMapOpen = !this.fullMapOpen;
        if (this.fullMapOpen && document.pointerLockElement) {
          document.exitPointerLock();
        }
        return;
      }

      if (this.config?.mode === 'split2p') {
        // P1 split-screen triggers
        if (code === 'KeyF') {
          this.pendingInteractP1 = true;
          this.pendingDropP1 = true;
        }
        if (code === 'KeyR') this.pendingReloadP1 = true;
        if (code === 'Digit1') this.pendingSwitchP1 = 0;
        if (code === 'Digit2') this.pendingSwitchP1 = 1;
        if (code === 'Digit3') this.pendingSwitchP1 = 2;
        if (code === 'KeyH') this.pendingMedP1 = 'firstaid';
        if (code === 'KeyB') this.pendingMedP1 = 'drink';
        if (code === 'KeyG') this.pendingThrowP1 = 'frag';
        if (code === 'KeyT') this.pendingThrowP1 = 'smoke';
        if (code === 'KeyV') this.pendingJumpP1 = true;

        // P2 split-screen triggers
        if (code === 'ShiftRight' || code === 'Slash') {
          this.pendingInteractP2 = true;
          this.pendingDropP2 = true;
        }
        if (code === 'Quote') this.pendingReloadP2 = true;
        if (code === 'Digit8') this.pendingSwitchP2 = 0;
        if (code === 'Digit9') this.pendingSwitchP2 = 1;
        if (code === 'Digit0') this.pendingSwitchP2 = 2;
        if (code === 'Semicolon') this.pendingMedP2 = 'firstaid';
        if (code === 'BracketRight') this.pendingMedP2 = 'drink';
        if (code === 'BracketLeft') this.pendingThrowP2 = 'frag';
        if (code === 'Backslash') this.pendingThrowP2 = 'smoke';
        if (code === 'ControlRight') this.pendingJumpP2 = true;
        return;
      }

      // Standard 1P / Online 2P controls
      if (code === 'Space') {
        this.pendingJumpP1 = true;
        this.pendingDropP1 = true;
      }
      if (code === 'KeyF') {
        this.pendingInteractP1 = true;
        this.pendingDropP1 = true;
      }
      if (code === 'KeyR') this.pendingReloadP1 = true;
      if (code === 'Digit1') this.pendingSwitchP1 = 0;
      if (code === 'Digit2') this.pendingSwitchP1 = 1;
      if (code === 'Digit3') this.pendingSwitchP1 = 2;
      if (code === 'Digit4') this.pendingMedP1 = 'firstaid';
      if (code === 'Digit5') this.pendingMedP1 = 'drink';
      if (code === 'Digit6') this.pendingMedP1 = 'bandage';
      if (code === 'KeyG') this.pendingThrowP1 = 'frag';
      if (code === 'KeyT') this.pendingThrowP1 = 'smoke';
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
  }

  public requestPointerLock(): void {
    if (this.config?.mode === 'split2p') return;
    this.fullMapOpen = false;
    this.paused = false;
    try {
      this.canvas.requestPointerLock();
    } catch {
      // ignore
    }
  }

  public initLobbyScene(): void {
    this.clearScene();
    this.mode = 'lobby';
    this.paused = false;
    this.fullMapOpen = false;
    this.world = buildWorld(this.scene, this.collision, 202601, 'high');
    this.vfx = new VFXManager(this.scene);
    // Dramatic golden rim light for lobby showcase soldier
    const sx = -26;
    const sz = -44;
    const sy = getTerrainHeight(sx, sz);
    const rim = new THREE.PointLight(0xffcf70, 5.5, 14);
    rim.position.set(sx - 2.2, sy + 2.6, sz - 1.8);
    this.scene.add(rim);
    this.setLobbySkin(this.lobbySkin);
  }

  public setLobbySkin(skinId: number): void {
    this.lobbySkin = skinId;
    if (this.mode !== 'lobby') return;
    if (this.lobbyRig) {
      this.scene.remove(this.lobbyRig.root);
    }
    this.lobbyRig = new CharacterRig(skinId);
    const sx = -26;
    const sz = -44;
    const sy = getTerrainHeight(sx, sz);
    const dummyActor = this.makeBlankActor('lobby', 'PLAYER', false, 1, skinId);
    dummyActor.phase = 'ground';
    dummyActor.x = sx;
    dummyActor.y = sy;
    dummyActor.z = sz;
    dummyActor.yaw = 0.32;
    dummyActor.helmetLevel = 3;
    dummyActor.vestLevel = 2;
    dummyActor.weapons[0] = { weaponId: 'm416', ammoInMag: 30 };
    this.lobbyRig.update(dummyActor, 0.016);
    this.scene.add(this.lobbyRig.root);
  }

  private clearScene(): void {
    if (this.vfx) {
      this.vfx.clearAll();
      this.vfx = null;
    }
    while (this.scene.children.length > 0) {
      this.scene.remove(this.scene.children[0]);
    }
    this.rigs.clear();
    this.throwables = [];
    this.actors = [];
    this.loot = [];
    this.airdrops = [];
    this.killFeed = [];
    this.gunfirePings = [];
    this.lobbyRig = null;
  }

  public startMatch(config: MatchConfig): void {
    sound.unlock();
    this.clearScene();
    this.config = config;
    this.mode = 'playing';
    this.matchTime = 0;
    this.matchEnded = false;
    this.winnerTeamId = null;
    this.fullMapOpen = false;
    this.paused = false;
    this.nextLootId = 1;
    this.nextKillId = 1;
    this.nextAirdropId = 1;
    this.nextThrowId = 1;
    this.airdropTimer = 42;
    this.feedbackP1 = this.createEmptyFeedback();
    this.feedbackP2 = this.createEmptyFeedback();
    this.remoteInput = null;
    this.pickedLootSinceSnap = [];
    this.newLootSinceSnap = [];

    // Quality adjustment
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, config.quality === 'high' ? 2 : 1.35));

    // Build deterministic 3D island
    this.world = buildWorld(this.scene, this.collision, config.seed, config.quality);
    this.vfx = new VFXManager(this.scene);

    const rng = createRng(config.seed + 77);

    // Setup Flight Path across island
    const flightAngle = rng() * Math.PI * 2;
    const offset = (rng() - 0.5) * 65;
    const perpX = -Math.sin(flightAngle) * offset;
    const perpZ = Math.cos(flightAngle) * offset;
    const dist = 250;
    this.plane = {
      active: true,
      startX: -Math.cos(flightAngle) * dist + perpX,
      startZ: -Math.sin(flightAngle) * dist + perpZ,
      endX: Math.cos(flightAngle) * dist + perpX,
      endZ: Math.sin(flightAngle) * dist + perpZ,
      x: 0,
      y: 118,
      z: 0,
      yaw: Math.atan2(Math.cos(flightAngle), Math.sin(flightAngle)),
      progress: 0,
      isAirdropPlane: false
    };
    this.plane.x = this.plane.startX;
    this.plane.z = this.plane.startZ;

    // Setup Initial Blue Zone
    const firstNextX = (rng() - 0.5) * 95;
    const firstNextZ = (rng() - 0.5) * 95;
    this.zone = {
      phase: 0,
      state: 'waiting',
      timer: ZONE_PHASES[0].waitTime,
      currentX: 0,
      currentZ: 0,
      currentRadius: 240,
      nextX: firstNextX,
      nextZ: firstNextZ,
      nextRadius: ZONE_PHASES[0].targetRadius,
      startX: 0,
      startZ: 0,
      startRadius: 240,
      shrinkDuration: ZONE_PHASES[0].shrinkTime,
      shrinkElapsed: 0,
      dps: ZONE_PHASES[0].dps
    };

    // Spawn Loot deterministically (both Host and Guest generate identical base loot from seed!)
    this.spawnInitialLoot(rng);
    this.vfx.syncLootMeshes(this.loot);

    // Spawn 20 Combatants
    this.spawnActors(config, rng);
    this.aliveCount = this.actors.length;

    this.showAnnouncement(
      config.mode === 'solo'
        ? '전투 시작! [F] 또는 [SPACE]를 눌러 낙하하세요'
        : config.teamRelation === 'same'
          ? '2인 같은 팀(DUO) 매치 시작! [F]로 낙하하세요'
          : '2인 라이벌 대결(VERSUS) 시작! [F]로 낙하하세요'
    );

    if (config.mode !== 'split2p') {
      setTimeout(() => this.requestPointerLock(), 80);
    }
  }

  private makeBlankActor(id: string, name: string, isBot: boolean, teamId: number, skinId: number): ActorState {
    return {
      id,
      name,
      isBot,
      teamId,
      skinId,
      phase: 'plane',
      x: this.plane.startX,
      y: this.plane.y - 4,
      z: this.plane.startZ,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: 0,
      pitch: 0,
      hp: 100,
      maxHp: 100,
      boost: 0,
      helmetLevel: 0,
      helmetDurability: 0,
      vestLevel: 0,
      vestDurability: 0,
      scopeLevel: 1,
      weapons: [null, null, { weaponId: 'p92', ammoInMag: 15 }],
      activeSlot: 2,
      ammo: { none: 0, '9mm': 30, '556': 0, '762': 0, '12g': 0, '300': 0 },
      meds: { bandage: 2, firstaid: 0, medkit: 0, drink: 1 },
      throwables: { frag: 1, smoke: 1 },
      crouching: false,
      sprinting: false,
      aiming: false,
      grounded: false,
      reloading: false,
      reloadTimer: 0,
      reloadDuration: 0,
      healingType: null,
      healTimer: 0,
      healDuration: 0,
      fireCooldown: 0,
      kills: 0,
      damageDealt: 0,
      headshots: 0,
      shotsFired: 0,
      shotsHit: 0,
      aliveTime: 0,
      placement: TOTAL_PLAYERS,
      dbnoTimer: 35,
      reviveProgress: 0,
      revivingTargetId: null,
      lastDamagedBy: null,
      lastWeaponHit: null,
      walkCycle: 0,
      muzzleFlashTimer: 0,
      hitFlashTimer: 0
    };
  }

  private spawnActors(config: MatchConfig, rng: () => number): void {
    const isDuo = config.mode !== 'solo' && config.teamRelation === 'same';

    // Player 1
    const p1 = this.makeBlankActor('p1', config.p1Name || 'PLAYER 1', false, 1, config.p1Skin);
    p1.isLocalP1 = config.isHost || config.mode !== 'online2p';
    this.actors.push(p1);

    // Player 2 (if 2P mode)
    if (config.mode === 'online2p' || config.mode === 'split2p') {
      const p2Team = isDuo ? 1 : 2;
      const p2 = this.makeBlankActor('p2', config.p2Name || 'PLAYER 2', false, p2Team, config.p2Skin);
      p2.isLocalP2 = config.mode === 'split2p' || !config.isHost;
      p2.isRemoteP2 = config.mode === 'online2p' && config.isHost;
      this.actors.push(p2);
    }

    // Fill remaining slots up to 20 with AI Bots
    const botCount = TOTAL_PLAYERS - this.actors.length;
    const shuffledNames = [...BOT_NAMES].sort(() => rng() - 0.5);
    let nextTeamId = isDuo ? 2 : this.actors.length + 1;

    for (let i = 0; i < botCount; i++) {
      const teamId = isDuo ? 2 + Math.floor(i / 2) : nextTeamId++;
      const bot = this.makeBlankActor(
        `bot_${i + 1}`,
        shuffledNames[i % shuffledNames.length],
        true,
        teamId,
        Math.floor(rng() * 5)
      );
      bot.aiDropTime = 0.14 + rng() * 0.66;
      this.actors.push(bot);
    }

    // Build 3D Character Rigs
    const localPrimary = this.getLocalPrimaryActor();
    for (const actor of this.actors) {
      const isTeammate =
        localPrimary &&
        actor.id !== localPrimary.id &&
        actor.teamId === localPrimary.teamId &&
        config.teamRelation === 'same' &&
        config.mode !== 'solo';

      const rig = new CharacterRig(actor.skinId, isTeammate ? actor.name : undefined);
      this.scene.add(rig.root);
      this.rigs.set(actor.id, rig);
    }
  }

  private spawnInitialLoot(rng: () => number): void {
    const addLoot = (
      x: number,
      y: number,
      z: number,
      category: LootItem['category'],
      subType: string,
      amount: number,
      label: string,
      rarity: LootItem['rarity']
    ) => {
      this.loot.push({
        id: this.nextLootId++,
        x,
        y,
        z,
        category,
        subType,
        amount,
        label,
        rarity,
        pickedUp: false
      });
    };

    const pickWeapon = (tier: 'high' | 'mid' | 'low'): WeaponId => {
      const r = rng();
      if (tier === 'high') {
        if (r < 0.30) return 'm416';
        if (r < 0.56) return 'akm';
        if (r < 0.74) return 'kar98k';
        if (r < 0.88) return 'ump45';
        return 's12k';
      }
      if (tier === 'mid') {
        if (r < 0.28) return 'ump45';
        if (r < 0.52) return 'm416';
        if (r < 0.72) return 'akm';
        if (r < 0.88) return 's12k';
        return 'kar98k';
      }
      if (r < 0.35) return 'ump45';
      if (r < 0.62) return 's12k';
      if (r < 0.85) return 'm416';
      return 'akm';
    };

    for (const sp of this.collision.lootSpawnPoints) {
      // Weapon + matching ammo cluster
      const wid = pickWeapon(sp.tier);
      const wdef = WEAPONS[wid];
      addLoot(sp.x, sp.y, sp.z, 'weapon', wid, wdef.magSize, wdef.name, wdef.rarity);
      if (wdef.ammoType !== 'none') {
        const ammoAmt = wdef.category === 'sniper' ? 15 : wdef.category === 'shotgun' ? 16 : 45;
        addLoot(
          sp.x + (rng() - 0.5) * 1.4,
          sp.y,
          sp.z + (rng() - 0.5) * 1.4,
          'ammo',
          wdef.ammoType,
          ammoAmt,
          `${wdef.ammoType.toUpperCase()} 탄약 x${ammoAmt}`,
          'common'
        );
      }

      // Secondary item: Armor / Med / Scope / Grenade
      const extra = rng();
      const ox = sp.x + (rng() - 0.5) * 2.2;
      const oz = sp.z + (rng() - 0.5) * 2.2;
      if (extra < 0.24) {
        const lv = sp.tier === 'high' ? (rng() < 0.35 ? 3 : 2) : rng() < 0.5 ? 2 : 1;
        addLoot(ox, sp.y, oz, 'helmet', String(lv), 1, `헬멧 Lv.${lv}`, lv === 3 ? 'epic' : lv === 2 ? 'rare' : 'uncommon');
      } else if (extra < 0.48) {
        const lv = sp.tier === 'high' ? (rng() < 0.35 ? 3 : 2) : rng() < 0.5 ? 2 : 1;
        addLoot(ox, sp.y, oz, 'vest', String(lv), 1, `방탄조끼 Lv.${lv}`, lv === 3 ? 'epic' : lv === 2 ? 'rare' : 'uncommon');
      } else if (extra < 0.72) {
        const mRoll = rng();
        if (mRoll < 0.42) addLoot(ox, sp.y, oz, 'med', 'firstaid', 1, '구급상자', 'rare');
        else if (mRoll < 0.74) addLoot(ox, sp.y, oz, 'med', 'drink', 1, '에너지 드링크', 'uncommon');
        else if (mRoll < 0.9) addLoot(ox, sp.y, oz, 'med', 'bandage', 3, '붕대 x3', 'common');
        else addLoot(ox, sp.y, oz, 'med', 'medkit', 1, '의료용 키트', 'epic');
      } else if (extra < 0.86) {
        const sc = sp.tier === 'high' && rng() < 0.4 ? '4' : '2';
        addLoot(ox, sp.y, oz, 'scope', sc, 1, `${sc}배율 스코프`, sc === '4' ? 'epic' : 'rare');
      } else {
        const th = rng() < 0.6 ? 'frag' : 'smoke';
        addLoot(ox, sp.y, oz, 'throwable', th, 1, th === 'frag' ? '수류탄' : '연막탄', 'uncommon');
      }
    }
  }

  public getLocalPrimaryActor(): ActorState | null {
    if (!this.config) return null;
    if (this.config.mode === 'online2p' && !this.config.isHost) {
      return this.actors.find((a) => a.id === 'p2') || null;
    }
    return this.actors.find((a) => a.id === 'p1') || null;
  }

  public getLocalSecondaryActor(): ActorState | null {
    if (this.config?.mode !== 'split2p') return null;
    return this.actors.find((a) => a.id === 'p2') || null;
  }

  public getSpectateTarget(forActor: ActorState): ActorState {
    if (forActor.phase !== 'dead') return forActor;
    // First prefer alive teammate
    const mate = this.actors.find((a) => a.id !== forActor.id && a.teamId === forActor.teamId && a.phase !== 'dead');
    if (mate) return mate;
    // Otherwise killer or any alive actor
    if (forActor.lastDamagedBy) {
      const killer = this.actors.find((a) => a.id === forActor.lastDamagedBy && a.phase !== 'dead');
      if (killer) return killer;
    }
    return this.actors.find((a) => a.phase !== 'dead') || forActor;
  }

  public getEffectiveZoom(actor: ActorState): number {
    const slot = actor.weapons[actor.activeSlot];
    const def = slot ? WEAPONS[slot.weaponId] : WEAPONS.fists;
    if (def.category === 'sniper') {
      return Math.max(def.scopeZoom, actor.scopeLevel);
    }
    if (def.category === 'ar') {
      return Math.max(def.scopeZoom, Math.min(4, actor.scopeLevel));
    }
    return def.scopeZoom;
  }

  public findNearestLootFor(actor: ActorState): LootItem | null {
    if (actor.phase !== 'ground') return null;
    let best: LootItem | null = null;
    let bestD = 3.1;
    for (const item of this.loot) {
      if (item.pickedUp) continue;
      const d = Math.hypot(item.x - actor.x, item.z - actor.z);
      if (d < bestD && Math.abs(item.y - actor.y) < 2.2) {
        bestD = d;
        best = item;
      }
    }
    return best;
  }

  public findRevivableTeammate(actor: ActorState): ActorState | null {
    if (actor.phase !== 'ground') return null;
    for (const other of this.actors) {
      if (other.id === actor.id || other.teamId !== actor.teamId || other.phase !== 'dbno') continue;
      if (Math.hypot(other.x - actor.x, other.z - actor.z) < 2.7) {
        return other;
      }
    }
    return null;
  }

  public showAnnouncement(text: string): void {
    this.feedbackP1.announcementText = text;
    this.feedbackP1.announcementTimer = 4.2;
    this.feedbackP2.announcementText = text;
    this.feedbackP2.announcementTimer = 4.2;
  }

  // Handle incoming network packets (Online 2P)
  public handleNetPacket(packet: NetPacket): void {
    if (this.mode !== 'playing' || !this.config) return;

    if (packet.type === 'input' && this.config.isHost) {
      this.remoteInput = packet;
      return;
    }

    if (packet.type === 'snapshot' && !this.config.isHost) {
      this.applySnapshot(packet);
      return;
    }

    if (packet.type === 'event' && !this.config.isHost) {
      this.applyRemoteEvent(packet);
    }
  }

  private applySnapshot(snap: SnapshotPacket): void {
    this.matchTime = snap.matchTime;
    this.aliveCount = snap.aliveCount;
    this.plane = snap.plane;
    this.zone = snap.zone;

    // Sync picked loot & newly spawned loot (death crates / airdrops)
    if (snap.pickedLootIds.length > 0) {
      const pickedSet = new Set(snap.pickedLootIds);
      for (const item of this.loot) {
        if (pickedSet.has(item.id)) item.pickedUp = true;
      }
    }
    for (const nl of snap.newLoot) {
      if (!this.loot.some((l) => l.id === nl.id)) {
        this.loot.push(nl);
      }
    }
    this.vfx?.syncLootMeshes(this.loot);

    // Sync airdrops
    this.airdrops = snap.airdrops.map((a) => ({ ...a, items: [] }));

    // Sync actors (keep local P2's smooth yaw/pitch!)
    const localP2 = this.getLocalPrimaryActor();
    for (const na of snap.actors) {
      const existing = this.actors.find((a) => a.id === na.id);
      if (!existing) continue;
      const isSelf = localP2 && existing.id === localP2.id;
      if (isSelf) {
        // Smooth reconcile position, preserve responsive local camera yaw/pitch
        existing.x += (na.x - existing.x) * 0.45;
        existing.y += (na.y - existing.y) * 0.45;
        existing.z += (na.z - existing.z) * 0.45;
        if (na.hp < existing.hp - 0.5) {
          sound.playDamageTaken();
          this.feedbackP1.damageFlashTimer = 0.4;
          this.feedbackP1.screenShake = Math.min(0.45, this.feedbackP1.screenShake + 0.14);
        }
      } else {
        existing.x += (na.x - existing.x) * 0.35;
        existing.y += (na.y - existing.y) * 0.35;
        existing.z += (na.z - existing.z) * 0.35;
        existing.yaw = na.yaw;
        existing.pitch = na.pitch;
      }
      existing.phase = na.phase;
      existing.hp = na.hp;
      existing.boost = na.boost;
      existing.helmetLevel = na.helmetLevel;
      existing.vestLevel = na.vestLevel;
      existing.scopeLevel = na.scopeLevel;
      existing.activeSlot = na.activeSlot;
      existing.weapons = na.weapons;
      if (na.ammo) existing.ammo = na.ammo;
      if (na.meds) existing.meds = na.meds;
      if (na.throwables) existing.throwables = na.throwables;
      existing.crouching = na.crouching;
      existing.sprinting = na.sprinting;
      existing.aiming = na.aiming;
      existing.reloading = na.reloading;
      existing.reloadTimer = na.reloadTimer;
      existing.reloadDuration = na.reloadDuration;
      existing.healingType = na.healingType;
      existing.healTimer = na.healTimer;
      existing.healDuration = na.healDuration;
      existing.kills = na.kills;
      existing.damageDealt = na.damageDealt;
      existing.headshots = na.headshots;
      existing.placement = na.placement;
      existing.dbnoTimer = na.dbnoTimer;
      existing.reviveProgress = na.reviveProgress;
      existing.walkCycle = na.walkCycle;
    }

    if (snap.matchEnded && !this.matchEnded) {
      this.matchEnded = true;
      this.winnerTeamId = snap.winnerTeamId;
      if (document.pointerLockElement) document.exitPointerLock();
      const me = this.getLocalPrimaryActor();
      if (me && me.teamId === snap.winnerTeamId) sound.playVictory();
      this.callbacks.onMatchEnd(this.winnerTeamId);
    }
  }

  private applyRemoteEvent(ev: NetEventPacket): void {
    const me = this.getLocalPrimaryActor();
    if (ev.kind === 'shot') {
      const p = ev.payload;
      const dist = me ? Math.hypot(p.fx - me.x, p.fz - me.z) : 0;
      sound.playGunshot(p.weaponId, dist);
      this.vfx?.spawnTracer(new THREE.Vector3(p.fx, p.fy, p.fz), new THREE.Vector3(p.tx, p.ty, p.tz));
      const shooter = this.actors.find((a) => a.id === p.actorId);
      if (shooter) shooter.muzzleFlashTimer = 0.06;
      this.gunfirePings.push({ x: p.fx, z: p.fz, time: this.matchTime, actorId: p.actorId });
    } else if (ev.kind === 'hit') {
      const p = ev.payload;
      this.vfx?.spawnImpact(p.x, p.y, p.z, p.type);
    } else if (ev.kind === 'hitmarker') {
      const p = ev.payload;
      if (me && p.shooterId === me.id) {
        sound.playHitMarker(p.headshot);
        this.feedbackP1.hitMarkerTimer = 0.25;
        this.feedbackP1.hitMarkerHeadshot = p.headshot;
        this.feedbackP1.hitMarkerDamage = Math.round(p.damage);
      }
    } else if (ev.kind === 'kill') {
      const entry = ev.payload as KillFeedEntry;
      this.killFeed.unshift(entry);
      if (this.killFeed.length > 6) this.killFeed.pop();
      if (me && entry.killerId === me.id) {
        this.feedbackP1.killBannerTimer = 2.6;
        this.feedbackP1.killBannerText = entry.knocked ? '기절시킴!' : `${me.kills} KILL!`;
        this.feedbackP1.killBannerSub = `${entry.victimName} (${entry.weaponName}${entry.headshot ? ' • HEADSHOT' : ''})`;
      }
    } else if (ev.kind === 'explosion') {
      const p = ev.payload;
      const dist = me ? Math.hypot(p.x - me.x, p.z - me.z) : 0;
      sound.playExplosion(dist);
      this.vfx?.spawnExplosion(p.x, p.y, p.z);
      if (dist < 28) this.feedbackP1.screenShake = Math.max(this.feedbackP1.screenShake, (1 - dist / 28) * 0.7);
    } else if (ev.kind === 'smoke') {
      const p = ev.payload;
      const dist = me ? Math.hypot(p.x - me.x, p.z - me.z) : 0;
      sound.playSmokeHiss(dist);
      this.vfx?.spawnSmokeCloud(p.x, p.y, p.z);
    } else if (ev.kind === 'airdrop') {
      this.showAnnouncement('보급 비행기 접근 중! 하늘에서 빨간 연기를 확인하세요');
    }
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    if (this.world) {
      this.world.waterUniforms.uTime.value += dt;
      this.world.clouds.rotation.y += dt * 0.003;
      if (this.world.beaconLight) {
        this.world.beaconLight.rotation.y += dt * 1.1;
      }
    }

    if (this.mode === 'lobby') {
      this.updateLobbyCamera(now * 0.001);
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
      this.renderer.render(this.scene, this.cameraP1);
      return;
    }

    // Playing Mode
    if (this.config) {
      if (this.config.isHost || this.config.mode !== 'online2p') {
        this.stepAuthoritative(dt);
      } else {
        this.stepOnlineGuest(dt);
      }
      this.updateFeedback(this.feedbackP1, dt);
      this.updateFeedback(this.feedbackP2, dt);

      // Update 3D Rigs & VFX
      for (const actor of this.actors) {
        if (actor.muzzleFlashTimer > 0) actor.muzzleFlashTimer -= dt;
        if (actor.hitFlashTimer > 0) actor.hitFlashTimer -= dt;
        const rig = this.rigs.get(actor.id);
        rig?.update(actor, dt);
      }
      this.vfx?.syncAirdrops(this.airdrops, dt);
      this.vfx?.update(dt, this.zone, this.plane);

      // Cleanup old gunfire pings
      while (this.gunfirePings.length > 0 && this.matchTime - this.gunfirePings[0].time > 2.2) {
        this.gunfirePings.shift();
      }

      this.renderGame(dt);
      this.callbacks.onHudUpdate();
    }
  };

  private updateLobbyCamera(t: number): void {
    const sx = -26;
    const sz = -44;
    const sy = getTerrainHeight(sx, sz);
    const orbit = Math.sin(t * 0.35) * 0.22;
    this.cameraP1.aspect = window.innerWidth / window.innerHeight;
    this.cameraP1.fov = 50;
    this.cameraP1.updateProjectionMatrix();
    this.cameraP1.position.set(sx + Math.sin(orbit + 0.35) * 3.8, sy + 1.55, sz + Math.cos(orbit + 0.35) * 3.8);
    this.cameraP1.lookAt(sx - 0.55, sy + 1.25, sz);
  }

  private updateFeedback(fb: LocalFeedback, dt: number): void {
    if (fb.hitMarkerTimer > 0) fb.hitMarkerTimer -= dt;
    if (fb.damageFlashTimer > 0) fb.damageFlashTimer -= dt;
    if (fb.killBannerTimer > 0) fb.killBannerTimer -= dt;
    if (fb.announcementTimer > 0) fb.announcementTimer -= dt;
    if (fb.screenShake > 0) fb.screenShake = Math.max(0, fb.screenShake - dt * 2.2);
  }

  private stepOnlineGuest(dt: number): void {
    const me = this.getLocalPrimaryActor();
    if (!me) return;

    this.netTickAccum += dt;
    if (this.netTickAccum >= 1 / 30) {
      this.netTickAccum = 0;
      const pkt: RemoteInputPacket = {
        type: 'input',
        seq: ++this.netSeq,
        forward: (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0),
        right: (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0),
        yaw: me.yaw,
        pitch: me.pitch,
        sprint: this.keys.has('ShiftLeft'),
        crouch: this.keys.has('KeyC') || this.keys.has('ControlLeft'),
        jump: this.pendingJumpP1,
        fire: this.mouseDownLeft && this.pointerLocked,
        aim: this.mouseDownRight && this.pointerLocked,
        reload: this.pendingReloadP1,
        interact: this.pendingInteractP1 || this.keys.has('KeyF'),
        drop: this.pendingDropP1,
        switchSlot: this.pendingSwitchP1,
        useMed: this.pendingMedP1,
        throwItem: this.pendingThrowP1
      };
      this.pendingJumpP1 = false;
      this.pendingReloadP1 = false;
      this.pendingInteractP1 = false;
      this.pendingDropP1 = false;
      this.pendingSwitchP1 = -1;
      this.pendingMedP1 = null;
      this.pendingThrowP1 = null;
      this.transport.send(pkt);
    }
  }

  private stepAuthoritative(dt: number): void {
    if (!this.matchEnded) {
      this.matchTime += dt;
    }

    // 1. Update Plane
    if (this.plane.active) {
      const planeSpeed = this.plane.isAirdropPlane ? 0.055 : 0.044;
      this.plane.progress += dt * planeSpeed;
      this.plane.x = this.plane.startX + (this.plane.endX - this.plane.startX) * this.plane.progress;
      this.plane.z = this.plane.startZ + (this.plane.endZ - this.plane.startZ) * this.plane.progress;

      // Auto-eject remaining passengers at end of flight
      if (!this.plane.isAirdropPlane && this.plane.progress >= 0.86) {
        for (const a of this.actors) {
          if (a.phase === 'plane') this.ejectFromPlane(a);
        }
      }
      if (this.plane.progress >= 1.0) {
        this.plane.active = false;
      }
    }

    // 2. Periodic Supply Airdrop
    if (!this.matchEnded && this.matchTime > 25) {
      this.airdropTimer -= dt;
      if (this.airdropTimer <= 0 && !this.plane.active && this.airdrops.length < 3) {
        this.airdropTimer = 62;
        this.spawnAirdrop();
      }
    }

    // Update descending airdrops
    for (const drop of this.airdrops) {
      if (!drop.landed) {
        drop.y -= 9.5 * dt;
        const groundY = getTerrainHeight(drop.x, drop.z);
        if (drop.y <= groundY) {
          drop.y = groundY;
          drop.landed = true;
          // Spill mythic loot around crate so players can loot cleanly with F!
          this.spawnAirdropLoot(drop);
        }
      }
    }

    // 3. Update Blue Zone
    this.updateZone(dt);

    // 4. Update Throwables
    this.updateThrowables(dt);

    // 5. Update All 20 Actors
    for (const actor of this.actors) {
      if (actor.phase === 'dead') continue;
      actor.aliveTime = this.matchTime;

      let inp: RemoteInputPacket;
      if (actor.id === 'p1') {
        inp = this.readLocalP1Input(actor, dt);
      } else if (actor.id === 'p2' && this.config?.mode === 'split2p') {
        inp = this.readLocalP2Input(actor, dt);
      } else if (actor.id === 'p2' && this.config?.mode === 'online2p') {
        inp = this.remoteInput || this.makeIdleInput(actor);
        if (this.remoteInput) {
          // Consume one-shot flags
          this.remoteInput = {
            ...this.remoteInput,
            jump: false,
            reload: false,
            drop: false,
            switchSlot: -1,
            useMed: null,
            throwItem: null
          };
        }
      } else {
        const botAct = computeBotInput(
          actor,
          dt,
          this.actors,
          this.loot,
          this.zone,
          this.plane,
          this.airdrops,
          this.collision,
          this.vfx?.smokeClouds || []
        );
        inp = {
          type: 'input',
          seq: 0,
          forward: botAct.forward,
          right: botAct.right,
          yaw: botAct.yaw,
          pitch: botAct.pitch,
          sprint: botAct.sprint,
          crouch: botAct.crouch,
          jump: botAct.jump,
          fire: botAct.fire,
          aim: botAct.aim,
          reload: botAct.reload,
          interact: botAct.interact,
          drop: botAct.drop,
          switchSlot: -1,
          useMed: botAct.useMed,
          throwItem: null
        };
      }

      this.simulateActor(actor, inp, dt);
    }

    // 6. Sync Loot Meshes & Check Victory
    this.vfx?.syncLootMeshes(this.loot);
    this.checkMatchStatus();

    // 7. Broadcast Snapshot to Online Guest (25Hz)
    if (this.config?.mode === 'online2p' && this.config.isHost && this.transport.isConnected()) {
      this.netTickAccum += dt;
      if (this.netTickAccum >= 1 / 25) {
        this.netTickAccum = 0;
        this.sendSnapshot();
      }
    }
  }

  private makeIdleInput(actor: ActorState): RemoteInputPacket {
    return {
      type: 'input',
      seq: 0,
      forward: 0,
      right: 0,
      yaw: actor.yaw,
      pitch: actor.pitch,
      sprint: false,
      crouch: false,
      jump: false,
      fire: false,
      aim: false,
      reload: false,
      interact: false,
      drop: false,
      switchSlot: -1,
      useMed: null,
      throwItem: null
    };
  }

  private readLocalP1Input(actor: ActorState, dt: number): RemoteInputPacket {
    const isSplit = this.config?.mode === 'split2p';
    let yaw = actor.yaw;
    let pitch = actor.pitch;
    let fire = false;
    let aim = false;

    if (isSplit) {
      const turnSpeed = 2.4;
      if (this.keys.has('KeyQ')) yaw += turnSpeed * dt;
      if (this.keys.has('KeyE')) yaw -= turnSpeed * dt;
      fire = this.keys.has('Space');
      aim = this.keys.has('ShiftLeft');
      // Subtle split-screen aim-assist toward enemies in view cone
      const assisted = this.applySplitAimAssist(actor, yaw, pitch);
      yaw = assisted.yaw;
      pitch = assisted.pitch;
    } else {
      fire = this.mouseDownLeft && this.pointerLocked;
      aim = this.mouseDownRight && this.pointerLocked;
    }

    const pkt: RemoteInputPacket = {
      type: 'input',
      seq: 0,
      forward: (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0),
      right: (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0),
      yaw,
      pitch,
      sprint: !isSplit ? this.keys.has('ShiftLeft') : this.keys.has('KeyZ'),
      crouch: this.keys.has('KeyC') || (!isSplit && this.keys.has('ControlLeft')),
      jump: this.pendingJumpP1,
      fire,
      aim,
      reload: this.pendingReloadP1,
      interact: this.pendingInteractP1 || this.keys.has('KeyF'),
      drop: this.pendingDropP1,
      switchSlot: this.pendingSwitchP1,
      useMed: this.pendingMedP1,
      throwItem: this.pendingThrowP1
    };

    this.pendingJumpP1 = false;
    this.pendingReloadP1 = false;
    this.pendingInteractP1 = false;
    this.pendingDropP1 = false;
    this.pendingSwitchP1 = -1;
    this.pendingMedP1 = null;
    this.pendingThrowP1 = null;
    return pkt;
  }

  private readLocalP2Input(actor: ActorState, dt: number): RemoteInputPacket {
    let yaw = actor.yaw;
    let pitch = actor.pitch;
    const turnSpeed = 2.4;
    if (this.keys.has('Comma')) yaw += turnSpeed * dt;
    if (this.keys.has('Period')) yaw -= turnSpeed * dt;

    const assisted = this.applySplitAimAssist(actor, yaw, pitch);
    yaw = assisted.yaw;
    pitch = assisted.pitch;

    const pkt: RemoteInputPacket = {
      type: 'input',
      seq: 0,
      forward: (this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('ArrowDown') ? 1 : 0),
      right: (this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('ArrowLeft') ? 1 : 0),
      yaw,
      pitch,
      sprint: this.keys.has('KeyN'),
      crouch: this.keys.has('KeyK'),
      jump: this.pendingJumpP2,
      fire: this.keys.has('Enter') || this.keys.has('Numpad0'),
      aim: this.keys.has('KeyL'),
      reload: this.pendingReloadP2,
      interact: this.pendingInteractP2 || this.keys.has('ShiftRight') || this.keys.has('Slash'),
      drop: this.pendingDropP2,
      switchSlot: this.pendingSwitchP2,
      useMed: this.pendingMedP2,
      throwItem: this.pendingThrowP2
    };

    this.pendingJumpP2 = false;
    this.pendingReloadP2 = false;
    this.pendingInteractP2 = false;
    this.pendingDropP2 = false;
    this.pendingSwitchP2 = -1;
    this.pendingMedP2 = null;
    this.pendingThrowP2 = null;
    return pkt;
  }

  private applySplitAimAssist(actor: ActorState, yaw: number, pitch: number): { yaw: number; pitch: number } {
    if (actor.phase !== 'ground') return { yaw, pitch };
    let bestYaw = yaw;
    let bestPitch = 0;
    let bestAngle = 0.34; // ~20 deg cone

    for (const other of this.actors) {
      if (other.id === actor.id || other.teamId === actor.teamId) continue;
      if (other.phase !== 'ground' && other.phase !== 'dbno') continue;
      const dx = other.x - actor.x;
      const dz = other.z - actor.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 78) continue;
      const targetYaw = Math.atan2(dx, dz);
      let diff = targetYaw - yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < bestAngle) {
        bestAngle = Math.abs(diff);
        bestYaw = yaw + diff * 0.22;
        const dy = other.y + 1.2 - (actor.y + 1.45);
        bestPitch = Math.atan2(dy, Math.max(1, dist));
      }
    }
    return { yaw: bestYaw, pitch: bestPitch };
  }

  private ejectFromPlane(actor: ActorState): void {
    if (actor.phase !== 'plane') return;
    actor.phase = 'skydive';
    actor.x = this.plane.x + (Math.random() - 0.5) * 4;
    actor.y = this.plane.y - 4;
    actor.z = this.plane.z + (Math.random() - 0.5) * 4;
    actor.vy = -12;
  }

  private simulateActor(actor: ActorState, inp: RemoteInputPacket, dt: number): void {
    actor.yaw = inp.yaw;
    actor.pitch = Math.max(-1.15, Math.min(1.15, inp.pitch));

    // Phase: Plane
    if (actor.phase === 'plane') {
      actor.x = this.plane.x;
      actor.y = this.plane.y - 4;
      actor.z = this.plane.z;
      if (inp.drop && this.plane.progress > 0.06) {
        this.ejectFromPlane(actor);
      }
      return;
    }

    // Phase: Skydive & Parachute
    if (actor.phase === 'skydive' || actor.phase === 'parachute') {
      const groundY = Math.max(WATER_LEVEL, getTerrainHeight(actor.x, actor.z));
      const alt = actor.y - groundY;

      if (actor.phase === 'skydive' && (alt < 36 || inp.jump)) {
        actor.phase = 'parachute';
        if (!actor.isBot) sound.playParachuteOpen();
      }

      const sinY = Math.sin(actor.yaw);
      const cosY = Math.cos(actor.yaw);
      const horizSpeed = actor.phase === 'skydive' ? 24 : 13.5;
      const moveX = (sinY * inp.forward - cosY * inp.right) * horizSpeed;
      const moveZ = (cosY * inp.forward + sinY * inp.right) * horizSpeed;

      actor.vx = moveX;
      actor.vz = moveZ;
      actor.vy = actor.phase === 'skydive' ? (inp.forward > 0.5 ? -29 : -20) : -7.5;

      actor.x = Math.max(-HALF_MAP + 14, Math.min(HALF_MAP - 14, actor.x + actor.vx * dt));
      actor.z = Math.max(-HALF_MAP + 14, Math.min(HALF_MAP - 14, actor.z + actor.vz * dt));
      actor.y += actor.vy * dt;

      if (actor.y <= groundY + 0.1) {
        actor.y = groundY;
        actor.vy = 0;
        actor.phase = 'ground';
        actor.grounded = true;
      }
      return;
    }

    // Phase: DBNO (Knocked Down)
    if (actor.phase === 'dbno') {
      actor.dbnoTimer -= dt;
      actor.hp = Math.max(1, (actor.dbnoTimer / 35) * 100);
      if (actor.dbnoTimer <= 0) {
        this.killActor(actor, actor.lastDamagedBy, actor.lastWeaponHit || 'fists', false, false);
        return;
      }
      // Slow crawl
      const sinY = Math.sin(actor.yaw);
      const cosY = Math.cos(actor.yaw);
      const crawlSpd = 1.65;
      const mx = (sinY * inp.forward - cosY * inp.right) * crawlSpd;
      const mz = (cosY * inp.forward + sinY * inp.right) * crawlSpd;
      const res = this.collision.resolveMovement(actor.x + mx * dt, actor.y, actor.z + mz * dt, PLAYER_RADIUS, 0.7);
      actor.x = res.x;
      actor.z = res.z;
      actor.y = res.floorY;
      actor.walkCycle += Math.hypot(mx, mz) * dt * 2.5;
      return;
    }

    // Phase: Ground
    if (actor.fireCooldown > 0) actor.fireCooldown -= dt;

    // Weapon slot switching
    if (inp.switchSlot !== -1 && inp.switchSlot !== actor.activeSlot) {
      actor.activeSlot = inp.switchSlot;
      actor.reloading = false;
      actor.reloadTimer = 0;
    }

    // Boost regeneration
    if (actor.boost > 0) {
      actor.boost = Math.max(0, actor.boost - dt * 1.45);
      if (actor.hp < actor.maxHp) {
        actor.hp = Math.min(actor.maxHp, actor.hp + dt * 2.2);
      }
    }

    // Blue Zone Damage
    const distZone = Math.hypot(actor.x - this.zone.currentX, actor.z - this.zone.currentZ);
    if (distZone > this.zone.currentRadius) {
      const dmg = this.zone.dps * dt;
      actor.hp -= dmg;
      if (actor.hp <= 0) {
        this.applyDamage(actor, 999, null, 'fists', false, true);
        return;
      }
    }

    // Healing logic
    if (inp.useMed && !actor.healingType) {
      this.startHealing(actor, inp.useMed);
    }
    if (actor.healingType) {
      const movingFast = Math.hypot(inp.forward, inp.right) > 0.45 && inp.sprint;
      if (movingFast || inp.fire) {
        actor.healingType = null;
        actor.healTimer = 0;
      } else {
        actor.healTimer -= dt;
        if (actor.healTimer <= 0) {
          this.completeHealing(actor);
        }
      }
    }

    // Reloading logic
    if (inp.reload && !actor.reloading) {
      this.startReload(actor);
    }
    if (actor.reloading) {
      actor.reloadTimer -= dt;
      if (actor.reloadTimer <= 0) {
        this.finishReload(actor);
      }
    }

    // Movement & Physics
    actor.crouching = inp.crouch;
    actor.aiming = inp.aim && !actor.reloading && !actor.healingType;
    const isMoving = Math.abs(inp.forward) > 0.05 || Math.abs(inp.right) > 0.05;
    actor.sprinting = inp.sprint && inp.forward > 0.4 && !actor.crouching && !actor.aiming && !actor.healingType;

    let moveSpeed = 6.2;
    if (actor.sprinting) moveSpeed = 8.8 * (actor.boost > 40 ? 1.07 : 1.0);
    else if (actor.crouching) moveSpeed = 3.4;
    else if (actor.aiming || actor.healingType) moveSpeed = 3.2;

    // Normalize horizontal input
    let fi = inp.forward;
    let ri = inp.right;
    const len = Math.hypot(fi, ri);
    if (len > 1) {
      fi /= len;
      ri /= len;
    }

    const sinY = Math.sin(actor.yaw);
    const cosY = Math.cos(actor.yaw);
    actor.vx = (sinY * fi - cosY * ri) * moveSpeed;
    actor.vz = (cosY * fi + sinY * ri) * moveSpeed;

    if (inp.jump && actor.grounded && !actor.crouching) {
      actor.vy = 8.4;
      actor.grounded = false;
    }
    actor.vy -= GRAVITY * dt;

    const colHeight = actor.crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_HEIGHT;
    const res = this.collision.resolveMovement(
      actor.x + actor.vx * dt,
      actor.y,
      actor.z + actor.vz * dt,
      PLAYER_RADIUS,
      colHeight
    );
    actor.x = res.x;
    actor.z = res.z;
    actor.y += actor.vy * dt;

    if (actor.y <= res.floorY) {
      actor.y = res.floorY;
      actor.vy = 0;
      actor.grounded = true;
    } else {
      actor.grounded = false;
    }

    // Walk cycle & footsteps
    if (isMoving && actor.grounded) {
      const spd = Math.hypot(actor.vx, actor.vz);
      actor.walkCycle += spd * dt * 1.45;
      if (actor.id === 'p1') {
        this.footstepAccumP1 += spd * dt;
        if (this.footstepAccumP1 > 2.3) {
          this.footstepAccumP1 = 0;
          sound.playFootstep(actor.sprinting);
        }
      } else if (actor.id === 'p2' && this.config?.mode === 'split2p') {
        this.footstepAccumP2 += spd * dt;
        if (this.footstepAccumP2 > 2.3) {
          this.footstepAccumP2 = 0;
          sound.playFootstep(actor.sprinting);
        }
      }
    }

    // Auto-pickup ammo when walking directly over it
    for (const item of this.loot) {
      if (item.pickedUp || item.category !== 'ammo') continue;
      if (Math.hypot(item.x - actor.x, item.z - actor.z) < 1.35 && Math.abs(item.y - actor.y) < 1.8) {
        this.pickupLoot(actor, item);
      }
    }

    // Interact: Revive Teammate OR Pickup Loot
    const revTarget = this.findRevivableTeammate(actor);
    if (inp.interact && revTarget) {
      actor.revivingTargetId = revTarget.id;
      revTarget.reviveProgress = Math.min(1, revTarget.reviveProgress + dt / 3.8);
      if (revTarget.reviveProgress >= 1) {
        revTarget.phase = 'ground';
        revTarget.hp = 45;
        revTarget.dbnoTimer = 35;
        revTarget.reviveProgress = 0;
        actor.revivingTargetId = null;
        if (!actor.isBot) sound.playHealComplete();
      }
      return;
    } else {
      if (actor.revivingTargetId) {
        const old = this.actors.find((a) => a.id === actor.revivingTargetId);
        if (old) old.reviveProgress = 0;
        actor.revivingTargetId = null;
      }
      if (inp.interact) {
        const nearLoot = this.findNearestLootFor(actor);
        if (nearLoot) {
          this.pickupLoot(actor, nearLoot);
        }
      }
    }

    // Throw Grenade / Smoke
    if (inp.throwItem) {
      this.throwGrenade(actor, inp.throwItem);
    }

    // Shooting
    if (inp.fire && actor.fireCooldown <= 0 && !actor.reloading && !actor.healingType) {
      this.fireWeapon(actor);
    }
  }

  private startHealing(actor: ActorState, type: MedType): void {
    // Fallback to any available med if requested med is 0
    let chosen: MedType | null = actor.meds[type] > 0 ? type : null;
    if (!chosen && type === 'firstaid') {
      if (actor.meds.medkit > 0) chosen = 'medkit';
      else if (actor.meds.bandage > 0) chosen = 'bandage';
    }
    if (!chosen) return;
    if (chosen !== 'drink' && actor.hp >= actor.maxHp - 1) return;
    const cfg = MED_CONFIG[chosen];
    actor.healingType = chosen;
    actor.healDuration = cfg.duration;
    actor.healTimer = cfg.duration;
  }

  private completeHealing(actor: ActorState): void {
    if (!actor.healingType) return;
    const type = actor.healingType;
    actor.healingType = null;
    actor.healTimer = 0;
    if (actor.meds[type] <= 0) return;
    actor.meds[type]--;
    const cfg = MED_CONFIG[type];
    if (cfg.healTo) actor.hp = Math.max(actor.hp, cfg.healTo);
    if (cfg.healAdd) actor.hp = Math.min(actor.maxHp, actor.hp + cfg.healAdd);
    if (cfg.boostAdd) actor.boost = Math.min(100, actor.boost + cfg.boostAdd);
    if (!actor.isBot) sound.playHealComplete();
  }

  private startReload(actor: ActorState): void {
    const slot = actor.weapons[actor.activeSlot];
    if (!slot || slot.weaponId === 'fists') return;
    const def = WEAPONS[slot.weaponId];
    if (slot.ammoInMag >= def.magSize) return;
    if (actor.ammo[def.ammoType] <= 0) return;
    actor.reloading = true;
    actor.reloadDuration = def.reloadTime;
    actor.reloadTimer = def.reloadTime;
    if (!actor.isBot) sound.playReload();
  }

  private finishReload(actor: ActorState): void {
    actor.reloading = false;
    actor.reloadTimer = 0;
    const slot = actor.weapons[actor.activeSlot];
    if (!slot || slot.weaponId === 'fists') return;
    const def = WEAPONS[slot.weaponId];
    const need = def.magSize - slot.ammoInMag;
    const avail = actor.ammo[def.ammoType];
    const load = Math.min(need, avail);
    slot.ammoInMag += load;
    actor.ammo[def.ammoType] -= load;
  }

  private pickupLoot(actor: ActorState, item: LootItem): void {
    if (item.pickedUp) return;

    if (item.category === 'weapon') {
      const wid = item.subType as WeaponId;
      const def = WEAPONS[wid];
      if (def.category === 'pistol') {
        actor.weapons[2] = { weaponId: wid, ammoInMag: def.magSize };
      } else if (!actor.weapons[0]) {
        actor.weapons[0] = { weaponId: wid, ammoInMag: def.magSize };
        actor.activeSlot = 0;
      } else if (!actor.weapons[1]) {
        actor.weapons[1] = { weaponId: wid, ammoInMag: def.magSize };
        actor.activeSlot = 1;
      } else {
        // Replace active primary slot (or slot 0)
        const targetIdx: 0 | 1 = actor.activeSlot === 1 ? 1 : 0;
        actor.weapons[targetIdx] = { weaponId: wid, ammoInMag: def.magSize };
        actor.activeSlot = targetIdx;
      }
      // Bonus starting reserve ammo
      if (def.ammoType !== 'none') {
        actor.ammo[def.ammoType] += def.category === 'sniper' ? 10 : 25;
      }
    } else if (item.category === 'ammo') {
      actor.ammo[item.subType as AmmoType] += item.amount;
    } else if (item.category === 'helmet') {
      const lv = Number(item.subType) as 1 | 2 | 3;
      if (lv > actor.helmetLevel || actor.helmetDurability < ARMOR_MAX_DURABILITY[lv] * 0.7) {
        actor.helmetLevel = lv;
        actor.helmetDurability = ARMOR_MAX_DURABILITY[lv];
      } else {
        return;
      }
    } else if (item.category === 'vest') {
      const lv = Number(item.subType) as 1 | 2 | 3;
      if (lv > actor.vestLevel || actor.vestDurability < ARMOR_MAX_DURABILITY[lv] * 0.7) {
        actor.vestLevel = lv;
        actor.vestDurability = ARMOR_MAX_DURABILITY[lv];
      } else {
        return;
      }
    } else if (item.category === 'med') {
      actor.meds[item.subType as MedType] += item.amount;
    } else if (item.category === 'scope') {
      const sc = Number(item.subType) as 2 | 4 | 8;
      if (sc > actor.scopeLevel) {
        actor.scopeLevel = sc;
      } else {
        return;
      }
    } else if (item.category === 'throwable') {
      actor.throwables[item.subType as ThrowableType] += item.amount;
    }

    item.pickedUp = true;
    this.pickedLootSinceSnap.push(item.id);
    if (!actor.isBot) sound.playLoot();
  }

  private throwGrenade(actor: ActorState, type: ThrowableType): void {
    if (actor.throwables[type] <= 0) return;
    actor.throwables[type]--;

    const sinY = Math.sin(actor.yaw);
    const cosY = Math.cos(actor.yaw);
    const cosP = Math.cos(actor.pitch);
    const sinP = Math.sin(actor.pitch);

    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 8, 8),
      new THREE.MeshStandardMaterial({ color: type === 'frag' ? 0x365314 : 0x94a3b8, roughness: 0.5 })
    );
    const sx = actor.x + sinY * 0.6;
    const sy = actor.y + 1.45;
    const sz = actor.z + cosY * 0.6;
    mesh.position.set(sx, sy, sz);
    this.scene.add(mesh);

    const spd = 22;
    this.throwables.push({
      id: this.nextThrowId++,
      ownerId: actor.id,
      teamId: actor.teamId,
      type,
      x: sx,
      y: sy,
      z: sz,
      vx: sinY * cosP * spd,
      vy: sinP * spd + 6.5,
      vz: cosY * cosP * spd,
      fuse: type === 'frag' ? 2.5 : 1.7,
      mesh
    });
  }

  private updateThrowables(dt: number): void {
    for (let i = this.throwables.length - 1; i >= 0; i--) {
      const th = this.throwables[i];
      th.fuse -= dt;
      th.vy -= GRAVITY * 0.85 * dt;
      th.x += th.vx * dt;
      th.y += th.vy * dt;
      th.z += th.vz * dt;

      const gh = getTerrainHeight(th.x, th.z) + 0.14;
      if (th.y < gh) {
        th.y = gh;
        th.vy = Math.abs(th.vy) * 0.35;
        th.vx *= 0.62;
        th.vz *= 0.62;
      }
      th.mesh.position.set(th.x, th.y, th.z);

      if (th.fuse <= 0) {
        this.scene.remove(th.mesh);
        this.throwables.splice(i, 1);

        if (th.type === 'frag') {
          this.vfx?.spawnExplosion(th.x, th.y, th.z);
          this.playSpatialSound('explosion', th.x, th.z);
          this.broadcastEvent('explosion', { x: th.x, y: th.y, z: th.z });

          // Shake nearby players & apply blast damage
          for (const a of this.actors) {
            if (a.phase !== 'ground' && a.phase !== 'dbno') continue;
            const d = Math.hypot(a.x - th.x, a.z - th.z);
            if (d < 26) {
              if (a.id === 'p1') this.feedbackP1.screenShake = Math.max(this.feedbackP1.screenShake, (1 - d / 26) * 0.75);
              if (a.id === 'p2' && this.config?.mode === 'split2p') {
                this.feedbackP2.screenShake = Math.max(this.feedbackP2.screenShake, (1 - d / 26) * 0.75);
              }
            }
            if (d < 12.5) {
              const dmg = (1 - d / 12.5) * 125;
              const owner = this.actors.find((o) => o.id === th.ownerId) || null;
              if (!owner || a.teamId !== owner.teamId || a.id === owner.id) {
                this.applyDamage(a, dmg, owner, 'fists', false, false);
              }
            }
          }
        } else {
          this.vfx?.spawnSmokeCloud(th.x, th.y, th.z);
          this.playSpatialSound('smoke', th.x, th.z);
          this.broadcastEvent('smoke', { x: th.x, y: th.y, z: th.z });
        }
      }
    }
  }

  private fireWeapon(actor: ActorState): void {
    const slot = actor.weapons[actor.activeSlot];
    const wid: WeaponId = slot ? slot.weaponId : 'fists';
    const def = WEAPONS[wid];

    if (slot && wid !== 'fists') {
      if (slot.ammoInMag <= 0) {
        this.startReload(actor);
        return;
      }
      slot.ammoInMag--;
    }

    actor.fireCooldown = 1 / def.fireRate;
    actor.muzzleFlashTimer = 0.065;
    actor.shotsFired++;

    // Sound & Gunfire Ping on Minimap/Compass
    this.playSpatialSound('shot', actor.x, actor.z, wid);
    if (wid !== 'fists') {
      this.gunfirePings.push({ x: actor.x, z: actor.z, time: this.matchTime, actorId: actor.id });
    }

    // Origin at eye/muzzle height
    const eyeY = actor.y + (actor.crouching ? 1.05 : 1.48);
    const ox = actor.x + Math.sin(actor.yaw) * 0.45;
    const oy = eyeY;
    const oz = actor.z + Math.cos(actor.yaw) * 0.45;

    // For local human players in 3rd-person TPS, converge aim from muzzle onto exact crosshair ray target!
    let baseYaw = actor.yaw;
    let basePitch = actor.pitch;
    if (!actor.isBot && (actor.id === 'p1' || (actor.id === 'p2' && this.config?.mode === 'split2p'))) {
      const cam = actor.id === 'p2' && this.config?.mode === 'split2p' ? this.cameraP2 : this.cameraP1;
      const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
      const camPos = cam.position;
      const camHit = this.collision.raycastWorld(camPos.x, camPos.y, camPos.z, camDir.x, camDir.y, camDir.z, def.range);
      let aimDist = camHit ? camHit.dist : def.range;
      // Also check actors along camera center ray so aiming directly at an enemy head locks onto it accurately
      for (const target of this.actors) {
        if (target.id === actor.id || target.teamId === actor.teamId) continue;
        if (target.phase !== 'ground' && target.phase !== 'dbno') continue;
        const hitA = this.rayHitActor(camPos.x, camPos.y, camPos.z, camDir.x, camDir.y, camDir.z, target, aimDist);
        if (hitA && hitA.dist < aimDist) aimDist = hitA.dist;
      }
      aimDist = Math.max(4.0, aimDist);
      const tx = camPos.x + camDir.x * aimDist;
      const ty = camPos.y + camDir.y * aimDist;
      const tz = camPos.z + camDir.z * aimDist;
      const toX = tx - ox;
      const toY = ty - oy;
      const toZ = tz - oz;
      const horiz = Math.hypot(toX, toZ);
      if (horiz > 0.2) {
        baseYaw = Math.atan2(toX, toZ);
        basePitch = Math.atan2(toY, horiz);
      }
    }

    const baseSpread = actor.aiming ? def.spreadAds : def.spreadHip;
    const movePenalty = Math.hypot(actor.vx, actor.vz) > 1.2 ? 0.012 : 0;
    const botPenalty = actor.isBot ? 0.036 : 0;
    const spread = baseSpread + movePenalty + botPenalty;

    for (let p = 0; p < def.pellets; p++) {
      const syaw = baseYaw + (Math.random() - 0.5) * spread * 2;
      const spitch = basePitch + (Math.random() - 0.5) * spread * 2;
      const cosP = Math.cos(spitch);
      const dx = Math.sin(syaw) * cosP;
      const dy = Math.sin(spitch);
      const dz = Math.cos(syaw) * cosP;

      // 1. World raycast
      const worldHit = this.collision.raycastWorld(ox, oy, oz, dx, dy, dz, def.range);
      let maxDist = worldHit ? worldHit.dist : def.range;

      // 2. Actor hitboxes (Head sphere + Body cylinder/box)
      let hitActor: ActorState | null = null;
      let hitHead = false;
      let hitDist = maxDist;

      for (const target of this.actors) {
        if (target.id === actor.id) continue;
        if (target.teamId === actor.teamId) continue; // No friendly fire
        if (target.phase !== 'ground' && target.phase !== 'dbno') continue;

        const res = this.rayHitActor(ox, oy, oz, dx, dy, dz, target, hitDist);
        if (res && res.dist < hitDist) {
          hitDist = res.dist;
          hitActor = target;
          hitHead = res.isHead;
        }
      }

      const endX = ox + dx * hitDist;
      const endY = oy + dy * hitDist;
      const endZ = oz + dz * hitDist;

      // Tracer
      if (wid !== 'fists') {
        const rig = this.rigs.get(actor.id);
        const startPos = rig ? rig.getMuzzleWorldPosition(this.tmpVecA) : this.tmpVecA.set(ox, oy - 0.1, oz);
        this.tmpVecB.set(endX, endY, endZ);
        this.vfx?.spawnTracer(startPos, this.tmpVecB, def.isAirdrop ? 0xff6b6b : 0xffe082);
        if (p === 0) {
          this.broadcastEvent('shot', {
            actorId: actor.id,
            weaponId: wid,
            fx: startPos.x,
            fy: startPos.y,
            fz: startPos.z,
            tx: endX,
            ty: endY,
            tz: endZ
          });
        }
      }

      if (hitActor) {
        actor.shotsHit++;
        const rawDmg = def.damage * (hitHead ? def.headshotMult : 1.0);
        this.applyDamage(hitActor, rawDmg, actor, wid, hitHead, false);
        this.vfx?.spawnImpact(endX, endY, endZ, 'blood');
        this.broadcastEvent('hit', { x: endX, y: endY, z: endZ, type: 'blood' });
      } else if (worldHit) {
        const impType = worldHit.material === 'metal' ? 'spark' : 'dust';
        this.vfx?.spawnImpact(worldHit.x, worldHit.y, worldHit.z, impType);
        if (p === 0) {
          this.broadcastEvent('hit', { x: worldHit.x, y: worldHit.y, z: worldHit.z, type: impType });
        }
      }
    }

    // Apply Recoil to human shooter
    if (!actor.isBot) {
      actor.pitch = Math.min(1.15, actor.pitch + def.recoilPitch * (actor.aiming ? 0.72 : 1.0));
      actor.yaw += (Math.random() - 0.5) * def.recoilYaw;
    }

    // Auto-reload if mag empty
    if (slot && wid !== 'fists' && slot.ammoInMag === 0 && actor.ammo[def.ammoType] > 0) {
      this.startReload(actor);
    }
  }

  private rayHitActor(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    target: ActorState,
    maxDist: number
  ): { dist: number; isHead: boolean } | null {
    const h = target.phase === 'dbno' ? 0.65 : target.crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_HEIGHT;
    const rad = target.phase === 'dbno' ? 0.52 : 0.44;

    // 2D horizontal distance of ray to actor vertical axis
    const fx = target.x - ox;
    const fz = target.z - oz;
    const horizLenSq = dx * dx + dz * dz;
    let tClosest = horizLenSq > 0.00001 ? (fx * dx + fz * dz) / horizLenSq : 0;
    if (tClosest < 0.1 || tClosest > maxDist) return null;

    // Closest 3D point on ray to vertical axis
    const rx = ox + dx * tClosest;
    const ry = oy + dy * tClosest;
    const rz = oz + dz * tClosest;
    const perpDist = Math.hypot(rx - target.x, rz - target.z);

    if (perpDist > rad) return null;
    if (ry < target.y - 0.05 || ry > target.y + h + 0.12) return null;

    const isHead = target.phase === 'ground' && ry >= target.y + h - 0.34 && perpDist <= 0.28;
    return { dist: Math.max(0.1, tClosest - rad * 0.5), isHead };
  }

  private applyDamage(
    victim: ActorState,
    rawDamage: number,
    attacker: ActorState | null,
    weaponId: WeaponId,
    isHeadshot: boolean,
    isZone: boolean
  ): void {
    if (victim.phase === 'dead') return;

    let dmg = rawDamage;
    if (!isZone) {
      if (isHeadshot && victim.helmetLevel > 0) {
        const red = ARMOR_REDUCTION[victim.helmetLevel];
        victim.helmetDurability -= dmg * 0.45;
        dmg *= 1 - red;
        if (victim.helmetDurability <= 0) {
          victim.helmetLevel = 0;
          victim.helmetDurability = 0;
        }
      } else if (!isHeadshot && victim.vestLevel > 0) {
        const red = ARMOR_REDUCTION[victim.vestLevel];
        victim.vestDurability -= dmg * 0.4;
        dmg *= 1 - red;
        if (victim.vestDurability <= 0) {
          victim.vestLevel = 0;
          victim.vestDurability = 0;
        }
      }
    }

    victim.hp -= dmg;
    victim.hitFlashTimer = 0.12;
    if (attacker) {
      victim.lastDamagedBy = attacker.id;
      victim.lastWeaponHit = weaponId;
      attacker.damageDealt += dmg;
      if (isHeadshot) attacker.headshots++;

      // Hitmarker feedback for local players
      if (attacker.id === 'p1') {
        sound.playHitMarker(isHeadshot);
        this.feedbackP1.hitMarkerTimer = 0.24;
        this.feedbackP1.hitMarkerHeadshot = isHeadshot;
        this.feedbackP1.hitMarkerDamage = Math.round(dmg);
      } else if (attacker.id === 'p2' && this.config?.mode === 'split2p') {
        sound.playHitMarker(isHeadshot);
        this.feedbackP2.hitMarkerTimer = 0.24;
        this.feedbackP2.hitMarkerHeadshot = isHeadshot;
        this.feedbackP2.hitMarkerDamage = Math.round(dmg);
      } else if (attacker.id === 'p2' && this.config?.mode === 'online2p') {
        this.broadcastEvent('hitmarker', { shooterId: 'p2', headshot: isHeadshot, damage: dmg });
      }
    }

    // Damage direction flash for local victims
    if (!isZone && (victim.id === 'p1' || (victim.id === 'p2' && this.config?.mode === 'split2p'))) {
      sound.playDamageTaken();
      const fb = victim.id === 'p1' ? this.feedbackP1 : this.feedbackP2;
      fb.damageFlashTimer = 0.42;
      fb.screenShake = Math.min(0.45, fb.screenShake + 0.15);
      if (attacker) {
        const toAttacker = Math.atan2(attacker.x - victim.x, attacker.z - victim.z);
        fb.damageAngle = toAttacker - victim.yaw;
      }
    }

    if (victim.hp <= 0) {
      // Check if Duo teammate is still alive & upright -> DBNO (Knocked Down)!
      const hasAliveTeammate = this.actors.some(
        (a) => a.id !== victim.id && a.teamId === victim.teamId && a.phase === 'ground'
      );
      if (victim.phase === 'ground' && hasAliveTeammate) {
        victim.phase = 'dbno';
        victim.hp = 100;
        victim.dbnoTimer = 35;
        victim.reviveProgress = 0;
        victim.healingType = null;
        this.pushKillFeed(attacker, victim, weaponId, isHeadshot, true, isZone);
      } else {
        this.killActor(victim, attacker?.id || null, weaponId, isHeadshot, isZone);
      }
    }
  }

  private killActor(
    victim: ActorState,
    killerId: string | null,
    weaponId: WeaponId,
    isHeadshot: boolean,
    isZone: boolean
  ): void {
    if (victim.phase === 'dead') return;
    victim.phase = 'dead';
    victim.hp = 0;
    victim.placement = this.aliveCount;

    const killer = killerId ? this.actors.find((a) => a.id === killerId) || null : null;
    if (killer && killer.id !== victim.id) {
      killer.kills++;
    }

    this.pushKillFeed(killer, victim, weaponId, isHeadshot, false, isZone);

    // Drop Death Crate loot!
    this.spawnDeathLoot(victim);

    // If all teammates on victim's team are now DBNO, finish them all!
    const teamAliveGround = this.actors.some(
      (a) => a.teamId === victim.teamId && a.phase !== 'dead' && a.phase !== 'dbno'
    );
    if (!teamAliveGround) {
      for (const mate of this.actors) {
        if (mate.teamId === victim.teamId && mate.phase === 'dbno') {
          this.killActor(mate, killerId, weaponId, false, isZone);
        }
      }
    }
  }

  private pushKillFeed(
    killer: ActorState | null,
    victim: ActorState,
    weaponId: WeaponId,
    headshot: boolean,
    knocked: boolean,
    isZone: boolean
  ): void {
    const entry: KillFeedEntry = {
      id: this.nextKillId++,
      killerName: isZone ? '자기장' : killer ? killer.name : '추락/폭발',
      killerId: killer?.id || '',
      victimName: victim.name,
      victimId: victim.id,
      weaponName: isZone ? 'BLUE ZONE' : WEAPONS[weaponId]?.name || '수류탄',
      headshot,
      knocked,
      isZone,
      time: this.matchTime
    };
    this.killFeed.unshift(entry);
    if (this.killFeed.length > 6) this.killFeed.pop();
    this.broadcastEvent('kill', entry);

    // Kill banner for local players
    if (killer && (killer.id === 'p1' || (killer.id === 'p2' && this.config?.mode === 'split2p'))) {
      const fb = killer.id === 'p1' ? this.feedbackP1 : this.feedbackP2;
      fb.killBannerTimer = 2.6;
      fb.killBannerText = knocked ? '기절시킴!' : `${killer.kills} KILL!`;
      fb.killBannerSub = `${victim.name} (${entry.weaponName}${headshot ? ' • HEADSHOT' : ''})`;
    }
  }

  private spawnDeathLoot(victim: ActorState): void {
    const y = getTerrainHeight(victim.x, victim.z) + 0.15;
    const primary = victim.weapons[0] || victim.weapons[1];
    const dropped: LootItem[] = [];
    if (primary && primary.weaponId !== 'fists') {
      const def = WEAPONS[primary.weaponId];
      dropped.push({
        id: this.nextLootId++,
        x: victim.x + 0.4,
        y,
        z: victim.z,
        category: 'weapon',
        subType: primary.weaponId,
        amount: def.magSize,
        label: def.name,
        rarity: def.rarity,
        pickedUp: false
      });
    }
    dropped.push({
      id: this.nextLootId++,
      x: victim.x - 0.5,
      y,
      z: victim.z + 0.3,
      category: 'med',
      subType: 'firstaid',
      amount: 1,
      label: '구급상자',
      rarity: 'rare',
      pickedUp: false
    });
    for (const item of dropped) {
      this.loot.push(item);
      this.newLootSinceSnap.push(item);
    }
  }

  private spawnAirdrop(): void {
    const angle = Math.random() * Math.PI * 2;
    const r = Math.random() * Math.max(15, this.zone.nextRadius * 0.65);
    const dx = this.zone.nextX + Math.cos(angle) * r;
    const dz = this.zone.nextZ + Math.sin(angle) * r;

    // Fly airdrop plane across drop point
    const pAngle = Math.random() * Math.PI * 2;
    this.plane = {
      active: true,
      startX: dx - Math.cos(pAngle) * 230,
      startZ: dz - Math.sin(pAngle) * 230,
      endX: dx + Math.cos(pAngle) * 230,
      endZ: dz + Math.sin(pAngle) * 230,
      x: dx - Math.cos(pAngle) * 230,
      y: 105,
      z: dz - Math.sin(pAngle) * 230,
      yaw: Math.atan2(Math.cos(pAngle), Math.sin(pAngle)),
      progress: 0,
      isAirdropPlane: true
    };

    const drop: AirdropState = {
      id: this.nextAirdropId++,
      x: dx,
      y: 96,
      z: dz,
      landed: false,
      looted: false,
      items: []
    };
    this.airdrops.push(drop);
    this.showAnnouncement('보급상자 투하! 붉은 연기에서 AWM / GROZA를 획득하세요!');
    this.broadcastEvent('airdrop', { x: dx, z: dz });
  }

  private spawnAirdropLoot(drop: AirdropState): void {
    const gun: WeaponId = Math.random() < 0.5 ? 'awm' : 'groza';
    const def = WEAPONS[gun];
    const items: LootItem[] = [
      {
        id: this.nextLootId++,
        x: drop.x + 1.4,
        y: drop.y + 0.15,
        z: drop.z,
        category: 'weapon',
        subType: gun,
        amount: def.magSize,
        label: `★ ${def.name} (보급)`,
        rarity: 'mythic',
        pickedUp: false
      },
      {
        id: this.nextLootId++,
        x: drop.x - 1.4,
        y: drop.y + 0.15,
        z: drop.z,
        category: 'helmet',
        subType: '3',
        amount: 1,
        label: '스페츠나츠 헬멧 Lv.3',
        rarity: 'mythic',
        pickedUp: false
      },
      {
        id: this.nextLootId++,
        x: drop.x,
        y: drop.y + 0.15,
        z: drop.z + 1.4,
        category: 'vest',
        subType: '3',
        amount: 1,
        label: '군용 방탄조끼 Lv.3',
        rarity: 'mythic',
        pickedUp: false
      },
      {
        id: this.nextLootId++,
        x: drop.x,
        y: drop.y + 0.15,
        z: drop.z - 1.4,
        category: 'scope',
        subType: '8',
        amount: 1,
        label: '8배율 저격 스코프',
        rarity: 'mythic',
        pickedUp: false
      },
      {
        id: this.nextLootId++,
        x: drop.x + 1.0,
        y: drop.y + 0.15,
        z: drop.z + 1.0,
        category: 'med',
        subType: 'medkit',
        amount: 1,
        label: '의료용 키트',
        rarity: 'epic',
        pickedUp: false
      }
    ];
    for (const it of items) {
      this.loot.push(it);
      this.newLootSinceSnap.push(it);
    }
  }

  private updateZone(dt: number): void {
    const z = this.zone;
    if (z.state === 'waiting') {
      z.timer -= dt;
      if (z.timer <= 0) {
        z.state = 'shrinking';
        z.startX = z.currentX;
        z.startZ = z.currentZ;
        z.startRadius = z.currentRadius;
        z.shrinkElapsed = 0;
        const pDef = ZONE_PHASES[Math.min(z.phase, ZONE_PHASES.length - 1)];
        z.shrinkDuration = pDef.shrinkTime;
        z.timer = pDef.shrinkTime;
        this.showAnnouncement(`자기장 ${z.phase + 1}단계 축소 시작! 안전구역으로 이동하세요!`);
      }
    } else if (z.state === 'shrinking') {
      z.shrinkElapsed += dt;
      z.timer = Math.max(0, z.shrinkDuration - z.shrinkElapsed);
      const t = Math.min(1, z.shrinkElapsed / Math.max(0.1, z.shrinkDuration));
      z.currentX = z.startX + (z.nextX - z.startX) * t;
      z.currentZ = z.startZ + (z.nextZ - z.startZ) * t;
      z.currentRadius = z.startRadius + (z.nextRadius - z.startRadius) * t;

      if (t >= 1) {
        z.phase++;
        if (z.phase >= ZONE_PHASES.length) {
          z.state = 'final';
          z.timer = 0;
        } else {
          const nextDef = ZONE_PHASES[z.phase];
          z.state = 'waiting';
          z.timer = nextDef.waitTime;
          z.dps = nextDef.dps;
          const maxOff = Math.max(0, z.currentRadius - nextDef.targetRadius) * 0.55;
          const ang = Math.random() * Math.PI * 2;
          z.nextX = z.currentX + Math.cos(ang) * maxOff;
          z.nextZ = z.currentZ + Math.sin(ang) * maxOff;
          z.nextRadius = nextDef.targetRadius;
        }
      }
    }
  }

  private checkMatchStatus(): void {
    if (this.matchEnded) return;
    const aliveActors = this.actors.filter((a) => a.phase !== 'dead');
    this.aliveCount = aliveActors.length;

    const aliveTeams = new Set<number>();
    for (const a of aliveActors) aliveTeams.add(a.teamId);

    if (aliveTeams.size <= 1) {
      this.matchEnded = true;
      this.winnerTeamId = aliveTeams.size === 1 ? Array.from(aliveTeams)[0] : null;
      for (const a of aliveActors) {
        a.placement = 1;
      }
      if (document.pointerLockElement) document.exitPointerLock();

      const localP1 = this.getLocalPrimaryActor();
      if (localP1 && localP1.teamId === this.winnerTeamId) {
        sound.playVictory();
      }
      this.sendSnapshot();
      this.callbacks.onMatchEnd(this.winnerTeamId);
    }
  }

  private playSpatialSound(kind: 'shot' | 'explosion' | 'smoke', x: number, z: number, weaponId?: WeaponId): void {
    const p1 = this.getLocalPrimaryActor();
    const p2 = this.getLocalSecondaryActor();
    let dist = 999;
    if (p1) dist = Math.min(dist, Math.hypot(x - p1.x, z - p1.z));
    if (p2) dist = Math.min(dist, Math.hypot(x - p2.x, z - p2.z));
    if (kind === 'shot' && weaponId) sound.playGunshot(weaponId, dist);
    else if (kind === 'explosion') sound.playExplosion(dist);
    else if (kind === 'smoke') sound.playSmokeHiss(dist);
  }

  private broadcastEvent(kind: NetEventPacket['kind'], payload: any): void {
    if (this.config?.mode === 'online2p' && this.config.isHost && this.transport.isConnected()) {
      this.transport.send({ type: 'event', kind, payload });
    }
  }

  private sendSnapshot(): void {
    if (this.config?.mode !== 'online2p' || !this.config.isHost || !this.transport.isConnected()) return;
    const compactActors: CompactActorNet[] = this.actors.map((a) => ({
      id: a.id,
      name: a.name,
      isBot: a.isBot,
      teamId: a.teamId,
      skinId: a.skinId,
      phase: a.phase,
      x: Math.round(a.x * 100) / 100,
      y: Math.round(a.y * 100) / 100,
      z: Math.round(a.z * 100) / 100,
      yaw: Math.round(a.yaw * 1000) / 1000,
      pitch: Math.round(a.pitch * 1000) / 1000,
      hp: Math.round(a.hp * 10) / 10,
      boost: Math.round(a.boost),
      helmetLevel: a.helmetLevel,
      vestLevel: a.vestLevel,
      scopeLevel: a.scopeLevel,
      activeSlot: a.activeSlot,
      weapons: a.weapons,
      ammo: a.id === 'p2' ? a.ammo : undefined,
      meds: a.id === 'p2' ? a.meds : undefined,
      throwables: a.id === 'p2' ? a.throwables : undefined,
      crouching: a.crouching,
      sprinting: a.sprinting,
      aiming: a.aiming,
      reloading: a.reloading,
      reloadTimer: a.reloadTimer,
      reloadDuration: a.reloadDuration,
      healingType: a.healingType,
      healTimer: a.healTimer,
      healDuration: a.healDuration,
      kills: a.kills,
      damageDealt: Math.round(a.damageDealt),
      headshots: a.headshots,
      placement: a.placement,
      dbnoTimer: Math.round(a.dbnoTimer * 10) / 10,
      reviveProgress: a.reviveProgress,
      walkCycle: a.walkCycle
    }));

    const snap: SnapshotPacket = {
      type: 'snapshot',
      tick: ++this.netSeq,
      matchTime: this.matchTime,
      aliveCount: this.aliveCount,
      totalCount: TOTAL_PLAYERS,
      matchEnded: this.matchEnded,
      winnerTeamId: this.winnerTeamId,
      plane: this.plane,
      zone: this.zone,
      airdrops: this.airdrops.map((d) => ({ id: d.id, x: d.x, y: d.y, z: d.z, landed: d.landed, looted: d.looted })),
      actors: compactActors,
      pickedLootIds: this.pickedLootSinceSnap,
      newLoot: this.newLootSinceSnap
    };
    this.pickedLootSinceSnap = [];
    this.newLootSinceSnap = [];
    this.transport.send(snap);
  }

  private renderGame(dt: number): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const p1 = this.getLocalPrimaryActor();
    if (!p1) return;

    // Keep shadow frustum centered near player 1 for razor-sharp shadows everywhere!
    if (this.world) {
      const target = this.getSpectateTarget(p1);
      this.world.sunLight.target.position.set(target.x, target.y, target.z);
      this.world.sunLight.position.set(target.x + 110, target.y + 115, target.z - 125);
    }

    if (this.config?.mode === 'split2p') {
      const p2 = this.getLocalSecondaryActor();
      const halfW = Math.floor(w / 2);
      this.renderer.setScissorTest(true);

      // Left Viewport: P1
      this.updateActorCamera(this.cameraP1, this.getSpectateTarget(p1), this.feedbackP1, halfW / h, dt);
      this.renderer.setViewport(0, 0, halfW, h);
      this.renderer.setScissor(0, 0, halfW, h);
      this.renderer.render(this.scene, this.cameraP1);

      // Right Viewport: P2
      if (p2) {
        this.updateActorCamera(this.cameraP2, this.getSpectateTarget(p2), this.feedbackP2, (w - halfW) / h, dt);
        this.renderer.setViewport(halfW, 0, w - halfW, h);
        this.renderer.setScissor(halfW, 0, w - halfW, h);
        this.renderer.render(this.scene, this.cameraP2);
      }
      this.renderer.setScissorTest(false);
    } else {
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
      this.updateActorCamera(this.cameraP1, this.getSpectateTarget(p1), this.feedbackP1, w / h, dt);
      this.renderer.render(this.scene, this.cameraP1);
    }
  }

  private updateActorCamera(
    cam: THREE.PerspectiveCamera,
    actor: ActorState,
    fb: LocalFeedback,
    aspect: number,
    dt: number
  ): void {
    cam.aspect = aspect;

    // Target FOV based on ADS/scope
    let targetFov = 68;
    if (actor.phase === 'plane') targetFov = 72;
    else if (actor.phase === 'skydive') targetFov = 78;
    else if (actor.aiming && actor.phase === 'ground') {
      const zoom = this.getEffectiveZoom(actor);
      targetFov = Math.max(12, 68 / zoom);
    } else if (actor.sprinting) {
      targetFov = 74;
    }

    cam.fov += (targetFov - cam.fov) * Math.min(1, dt * 14);
    cam.updateProjectionMatrix();

    // Hide character mesh when using high-magnification sniper scope
    const rig = this.rigs.get(actor.id);
    const usingSniperScope = actor.aiming && this.getEffectiveZoom(actor) >= 2.8 && actor.phase === 'ground';
    if (rig && actor.phase !== 'plane') {
      rig.root.visible = !usingSniperScope;
    }

    const shakeX = fb.screenShake > 0 ? (Math.random() - 0.5) * fb.screenShake : 0;
    const shakeY = fb.screenShake > 0 ? (Math.random() - 0.5) * fb.screenShake : 0;

    if (actor.phase === 'plane') {
      const sinY = Math.sin(this.plane.yaw);
      const cosY = Math.cos(this.plane.yaw);
      cam.position.set(this.plane.x - sinY * 32, this.plane.y + 12, this.plane.z - cosY * 32);
      cam.lookAt(this.plane.x + sinY * 18, this.plane.y - 4, this.plane.z + cosY * 18);
      return;
    }

    const sinY = Math.sin(actor.yaw);
    const cosY = Math.cos(actor.yaw);
    const cosP = Math.cos(actor.pitch);
    const sinP = Math.sin(actor.pitch);

    const eyeY = actor.y + (actor.phase === 'dbno' ? 0.65 : actor.crouching ? 1.15 : 1.56);

    if (usingSniperScope) {
      cam.position.set(actor.x + sinY * 0.35 + shakeX * 0.2, eyeY + shakeY * 0.2, actor.z + cosY * 0.35);
      cam.lookAt(
        cam.position.x + sinY * cosP * 60,
        cam.position.y + sinP * 60,
        cam.position.z + cosY * cosP * 60
      );
      return;
    }

    // Over-the-shoulder Third-Person Camera
    const dist =
      actor.phase === 'skydive'
        ? 7.5
        : actor.phase === 'parachute'
          ? 8.5
          : actor.aiming
            ? 1.85
            : 4.1;
    const shoulder = actor.phase === 'ground' ? (actor.aiming ? 0.55 : 0.62) : 0;
    const rightX = -cosY;
    const rightZ = sinY;

    const pivotX = actor.x + rightX * shoulder;
    const pivotY = eyeY + (actor.phase === 'parachute' ? 1.2 : 0.12);
    const pivotZ = actor.z + rightZ * shoulder;

    const dirX = -sinY * cosP;
    const dirY = -sinP;
    const dirZ = -cosY * cosP;

    // Camera wall collision check so camera never clips inside buildings
    let safeDist = dist;
    if (actor.phase === 'ground' || actor.phase === 'dbno') {
      const hit = this.collision.raycastWorld(pivotX, pivotY, pivotZ, dirX, dirY, dirZ, dist);
      if (hit) safeDist = Math.max(0.65, hit.dist - 0.35);
    }

    let camX = pivotX + dirX * safeDist + shakeX;
    let camY = pivotY + dirY * safeDist + shakeY;
    let camZ = pivotZ + dirZ * safeDist;

    const groundAtCam = getTerrainHeight(camX, camZ) + 0.35;
    if (camY < groundAtCam) camY = groundAtCam;

    cam.position.set(camX, camY, camZ);
    cam.lookAt(
      pivotX + sinY * cosP * 55,
      pivotY + sinP * 55,
      pivotZ + cosY * cosP * 55
    );
  }
}
