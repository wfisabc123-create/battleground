export type PlayMode = 'solo' | 'online2p' | 'split2p';
export type TeamRelation = 'same' | 'versus';
export type GraphicsQuality = 'high' | 'medium';

export type WeaponId =
  | 'fists'
  | 'p92'
  | 'ump45'
  | 's12k'
  | 'm416'
  | 'akm'
  | 'kar98k'
  | 'groza'
  | 'awm';

export type AmmoType = 'none' | '9mm' | '556' | '762' | '12g' | '300';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  category: 'melee' | 'pistol' | 'smg' | 'shotgun' | 'ar' | 'sniper';
  damage: number;
  headshotMult: number;
  fireRate: number; // shots per second
  magSize: number;
  reloadTime: number; // seconds
  bulletSpeed: number; // m/s
  spreadHip: number; // radians
  spreadAds: number; // radians
  recoilPitch: number;
  recoilYaw: number;
  range: number;
  pellets: number;
  auto: boolean;
  ammoType: AmmoType;
  scopeZoom: number; // default ADS fov multiplier (higher = more zoom)
  isAirdrop?: boolean;
  rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'mythic';
  color: string;
}

export type LootCategory = 'weapon' | 'ammo' | 'helmet' | 'vest' | 'med' | 'scope' | 'throwable';

export type MedType = 'bandage' | 'firstaid' | 'medkit' | 'drink';
export type ThrowableType = 'frag' | 'smoke';

export interface LootItem {
  id: number;
  x: number;
  y: number;
  z: number;
  category: LootCategory;
  subType: string; // WeaponId | AmmoType | '1'|'2'|'3' | MedType | '2'|'4'|'8' | ThrowableType
  amount: number;
  label: string;
  rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'mythic';
  pickedUp: boolean;
}

export type ActorPhase = 'plane' | 'skydive' | 'parachute' | 'ground' | 'dbno' | 'dead';

export interface WeaponSlot {
  weaponId: WeaponId;
  ammoInMag: number;
}

export interface ActorState {
  id: string;
  name: string;
  isBot: boolean;
  isLocalP1?: boolean;
  isLocalP2?: boolean;
  isRemoteP2?: boolean;
  teamId: number;
  skinId: number;
  phase: ActorPhase;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  boost: number; // 0..100
  helmetLevel: 0 | 1 | 2 | 3;
  helmetDurability: number;
  vestLevel: 0 | 1 | 2 | 3;
  vestDurability: number;
  scopeLevel: 1 | 2 | 4 | 8; // 1 = Red Dot
  weapons: [WeaponSlot | null, WeaponSlot | null, WeaponSlot | null]; // Primary 1, Primary 2, Sidearm
  activeSlot: 0 | 1 | 2;
  ammo: Record<AmmoType, number>;
  meds: Record<MedType, number>;
  throwables: Record<ThrowableType, number>;
  crouching: boolean;
  sprinting: boolean;
  aiming: boolean;
  grounded: boolean;
  reloading: boolean;
  reloadTimer: number;
  reloadDuration: number;
  healingType: MedType | null;
  healTimer: number;
  healDuration: number;
  fireCooldown: number;
  kills: number;
  damageDealt: number;
  headshots: number;
  shotsFired: number;
  shotsHit: number;
  aliveTime: number;
  placement: number;
  dbnoTimer: number; // seconds left while knocked
  reviveProgress: number; // 0..1
  revivingTargetId: string | null;
  lastDamagedBy: string | null;
  lastWeaponHit: WeaponId | null;
  walkCycle: number;
  muzzleFlashTimer: number;
  hitFlashTimer: number;
  // AI fields
  aiState?: 'drop' | 'loot' | 'zone' | 'combat' | 'heal' | 'revive' | 'airdrop';
  aiTargetX?: number;
  aiTargetZ?: number;
  aiTargetId?: string | null;
  aiDecisionTimer?: number;
  aiDropTime?: number;
  aiStrafeDir?: number;
  aiStrafeTimer?: number;
  aiBurstTimer?: number;
}

export interface ZoneState {
  phase: number;
  state: 'waiting' | 'shrinking' | 'final';
  timer: number;
  currentX: number;
  currentZ: number;
  currentRadius: number;
  nextX: number;
  nextZ: number;
  nextRadius: number;
  startX: number;
  startZ: number;
  startRadius: number;
  shrinkDuration: number;
  shrinkElapsed: number;
  dps: number;
}

export interface AirdropState {
  id: number;
  x: number;
  y: number;
  z: number;
  landed: boolean;
  looted: boolean;
  items: LootItem[];
}

export interface PlaneState {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  progress: number; // 0..1
  isAirdropPlane: boolean;
}

export interface KillFeedEntry {
  id: number;
  killerName: string;
  killerId: string;
  victimName: string;
  victimId: string;
  weaponName: string;
  headshot: boolean;
  knocked: boolean;
  isZone: boolean;
  time: number;
}

export interface GunfirePing {
  x: number;
  z: number;
  time: number;
  actorId: string;
}

export interface MatchConfig {
  mode: PlayMode;
  teamRelation: TeamRelation;
  quality: GraphicsQuality;
  p1Name: string;
  p2Name: string;
  p1Skin: number;
  p2Skin: number;
  seed: number;
  isHost: boolean;
  roomCode?: string;
}

export interface RemoteInputPacket {
  type: 'input';
  seq: number;
  forward: number; // -1..1
  right: number; // -1..1
  yaw: number;
  pitch: number;
  sprint: boolean;
  crouch: boolean;
  jump: boolean;
  fire: boolean;
  aim: boolean;
  reload: boolean;
  interact: boolean;
  drop: boolean;
  switchSlot: -1 | 0 | 1 | 2;
  useMed: MedType | null;
  throwItem: ThrowableType | null;
}

export interface CompactActorNet {
  id: string;
  name: string;
  isBot: boolean;
  teamId: number;
  skinId: number;
  phase: ActorPhase;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  hp: number;
  boost: number;
  helmetLevel: 0 | 1 | 2 | 3;
  vestLevel: 0 | 1 | 2 | 3;
  scopeLevel: 1 | 2 | 4 | 8;
  activeSlot: 0 | 1 | 2;
  weapons: [WeaponSlot | null, WeaponSlot | null, WeaponSlot | null];
  ammo?: Record<AmmoType, number>;
  meds?: Record<MedType, number>;
  throwables?: Record<ThrowableType, number>;
  crouching: boolean;
  sprinting: boolean;
  aiming: boolean;
  reloading: boolean;
  reloadTimer: number;
  reloadDuration: number;
  healingType: MedType | null;
  healTimer: number;
  healDuration: number;
  kills: number;
  damageDealt: number;
  headshots: number;
  placement: number;
  dbnoTimer: number;
  reviveProgress: number;
  walkCycle: number;
}

export interface SnapshotPacket {
  type: 'snapshot';
  tick: number;
  matchTime: number;
  aliveCount: number;
  totalCount: number;
  matchEnded: boolean;
  winnerTeamId: number | null;
  plane: PlaneState;
  zone: ZoneState;
  airdrops: Array<{ id: number; x: number; y: number; z: number; landed: boolean; looted: boolean }>;
  actors: CompactActorNet[];
  pickedLootIds: number[];
  newLoot: LootItem[];
}

export interface NetEventPacket {
  type: 'event';
  kind: 'shot' | 'hit' | 'kill' | 'explosion' | 'smoke' | 'airdrop' | 'hitmarker';
  payload: any;
}

export interface LobbyMessage {
  type: 'lobby_join' | 'lobby_state' | 'lobby_start';
  p2Name?: string;
  p2Skin?: number;
  p1Name?: string;
  p1Skin?: number;
  teamRelation?: TeamRelation;
  seed?: number;
  ready?: boolean;
}

export type NetPacket = RemoteInputPacket | SnapshotPacket | NetEventPacket | LobbyMessage;
