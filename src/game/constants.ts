import { WeaponDef, WeaponId, MedType } from './types';

export const MAP_SIZE = 480; // 480m x 480m island
export const HALF_MAP = MAP_SIZE / 2;
export const WATER_LEVEL = 0.0;
export const TOTAL_PLAYERS = 20;
export const GRAVITY = 25;
export const PLAYER_HEIGHT = 1.75;
export const PLAYER_CROUCH_HEIGHT = 1.18;
export const PLAYER_RADIUS = 0.42;

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  fists: {
    id: 'fists',
    name: '주먹',
    category: 'melee',
    damage: 24,
    headshotMult: 1.5,
    fireRate: 2.2,
    magSize: 0,
    reloadTime: 0,
    bulletSpeed: 40,
    spreadHip: 0.05,
    spreadAds: 0.05,
    recoilPitch: 0.01,
    recoilYaw: 0.01,
    range: 2.6,
    pellets: 1,
    auto: false,
    ammoType: 'none',
    scopeZoom: 1.1,
    rarity: 'common',
    color: '#9ca3af'
  },
  p92: {
    id: 'p92',
    name: 'P92',
    category: 'pistol',
    damage: 28,
    headshotMult: 2.0,
    fireRate: 5.5,
    magSize: 15,
    reloadTime: 1.5,
    bulletSpeed: 210,
    spreadHip: 0.028,
    spreadAds: 0.008,
    recoilPitch: 0.016,
    recoilYaw: 0.008,
    range: 95,
    pellets: 1,
    auto: false,
    ammoType: '9mm',
    scopeZoom: 1.3,
    rarity: 'common',
    color: '#cbd5e1'
  },
  ump45: {
    id: 'ump45',
    name: 'UMP45',
    category: 'smg',
    damage: 32,
    headshotMult: 1.85,
    fireRate: 10.2,
    magSize: 28,
    reloadTime: 2.0,
    bulletSpeed: 245,
    spreadHip: 0.026,
    spreadAds: 0.007,
    recoilPitch: 0.014,
    recoilYaw: 0.01,
    range: 135,
    pellets: 1,
    auto: true,
    ammoType: '9mm',
    scopeZoom: 1.45,
    rarity: 'uncommon',
    color: '#34d399'
  },
  s12k: {
    id: 's12k',
    name: 'S12K',
    category: 'shotgun',
    damage: 18,
    headshotMult: 1.5,
    fireRate: 2.4,
    magSize: 6,
    reloadTime: 2.4,
    bulletSpeed: 180,
    spreadHip: 0.078,
    spreadAds: 0.055,
    recoilPitch: 0.055,
    recoilYaw: 0.022,
    range: 42,
    pellets: 8,
    auto: false,
    ammoType: '12g',
    scopeZoom: 1.25,
    rarity: 'uncommon',
    color: '#fb923c'
  },
  m416: {
    id: 'm416',
    name: 'M416',
    category: 'ar',
    damage: 37,
    headshotMult: 2.1,
    fireRate: 10.5,
    magSize: 30,
    reloadTime: 2.1,
    bulletSpeed: 320,
    spreadHip: 0.032,
    spreadAds: 0.0045,
    recoilPitch: 0.018,
    recoilYaw: 0.01,
    range: 240,
    pellets: 1,
    auto: true,
    ammoType: '556',
    scopeZoom: 1.6,
    rarity: 'rare',
    color: '#38bdf8'
  },
  akm: {
    id: 'akm',
    name: 'AKM',
    category: 'ar',
    damage: 45,
    headshotMult: 2.15,
    fireRate: 8.6,
    magSize: 30,
    reloadTime: 2.35,
    bulletSpeed: 295,
    spreadHip: 0.038,
    spreadAds: 0.006,
    recoilPitch: 0.027,
    recoilYaw: 0.015,
    range: 230,
    pellets: 1,
    auto: true,
    ammoType: '762',
    scopeZoom: 1.6,
    rarity: 'rare',
    color: '#f59e0b'
  },
  kar98k: {
    id: 'kar98k',
    name: 'Kar98k',
    category: 'sniper',
    damage: 78,
    headshotMult: 2.5,
    fireRate: 0.82,
    magSize: 5,
    reloadTime: 2.9,
    bulletSpeed: 420,
    spreadHip: 0.06,
    spreadAds: 0.001,
    recoilPitch: 0.065,
    recoilYaw: 0.012,
    range: 380,
    pellets: 1,
    auto: false,
    ammoType: '762',
    scopeZoom: 3.6,
    rarity: 'epic',
    color: '#c084fc'
  },
  groza: {
    id: 'groza',
    name: 'GROZA',
    category: 'ar',
    damage: 47,
    headshotMult: 2.2,
    fireRate: 12.0,
    magSize: 30,
    reloadTime: 2.0,
    bulletSpeed: 330,
    spreadHip: 0.026,
    spreadAds: 0.004,
    recoilPitch: 0.019,
    recoilYaw: 0.01,
    range: 250,
    pellets: 1,
    auto: true,
    ammoType: '762',
    scopeZoom: 1.75,
    isAirdrop: true,
    rarity: 'mythic',
    color: '#ef4444'
  },
  awm: {
    id: 'awm',
    name: 'AWM',
    category: 'sniper',
    damage: 105,
    headshotMult: 2.6,
    fireRate: 0.68,
    magSize: 5,
    reloadTime: 3.1,
    bulletSpeed: 490,
    spreadHip: 0.065,
    spreadAds: 0.0005,
    recoilPitch: 0.08,
    recoilYaw: 0.014,
    range: 440,
    pellets: 1,
    auto: false,
    ammoType: '300',
    scopeZoom: 5.0,
    isAirdrop: true,
    rarity: 'mythic',
    color: '#ef4444'
  }
};

export const MED_CONFIG: Record<MedType, { name: string; duration: number; healTo?: number; healAdd?: number; boostAdd?: number }> = {
  bandage: { name: '붕대', duration: 1.8, healAdd: 18 },
  firstaid: { name: '구급상자', duration: 3.2, healTo: 75 },
  medkit: { name: '의료용 키트', duration: 4.4, healTo: 100 },
  drink: { name: '에너지 드링크', duration: 2.0, boostAdd: 45 }
};

export const ARMOR_REDUCTION = [0, 0.28, 0.42, 0.56];
export const ARMOR_MAX_DURABILITY = [0, 110, 165, 240];

export interface ZonePhaseDef {
  waitTime: number;
  shrinkTime: number;
  targetRadius: number;
  dps: number;
}

export const ZONE_PHASES: ZonePhaseDef[] = [
  { waitTime: 28, shrinkTime: 35, targetRadius: 145, dps: 1.5 },
  { waitTime: 22, shrinkTime: 32, targetRadius: 86, dps: 3.2 },
  { waitTime: 18, shrinkTime: 28, targetRadius: 44, dps: 6.0 },
  { waitTime: 14, shrinkTime: 24, targetRadius: 16, dps: 10.5 },
  { waitTime: 10, shrinkTime: 20, targetRadius: 0, dps: 18.0 }
];

export interface PoiDef {
  name: string;
  enName: string;
  x: number;
  z: number;
  radius: number;
  tier: 'high' | 'mid' | 'low';
}

export const POIS: PoiDef[] = [
  { name: '포친키', enName: 'POCHINKI', x: 0, z: -12, radius: 52, tier: 'high' },
  { name: '밀리터리 베이스', enName: 'MILITARY BASE', x: 18, z: 122, radius: 58, tier: 'high' },
  { name: '컨테이너 야드', enName: 'GEORGOPOL', x: -115, z: -85, radius: 52, tier: 'high' },
  { name: '학교 & 폐허', enName: 'RUINS', x: 108, z: -88, radius: 46, tier: 'mid' },
  { name: '벌목장 숲', enName: 'WOODLANDS', x: -102, z: 76, radius: 48, tier: 'mid' },
  { name: '등대 해변', enName: 'LIGHTHOUSE', x: 132, z: 42, radius: 38, tier: 'mid' }
];

export interface CharacterSkin {
  id: number;
  name: string;
  shirt: number;
  pants: number;
  accent: number;
  skinTone: number;
  gear: number;
}

export const CHARACTER_SKINS: CharacterSkin[] = [
  { id: 0, name: '택티컬 올리브', shirt: 0x4b5842, pants: 0x33392e, accent: 0xd99b26, skinTone: 0xd9a782, gear: 0x2a2f26 },
  { id: 1, name: '미드나잇 스펙옵스', shirt: 0x1e2430, pants: 0x151820, accent: 0x38bdf8, skinTone: 0xd2a17c, gear: 0x111318 },
  { id: 2, name: '데저트 스톰', shirt: 0xa68d68, pants: 0x6b5a42, accent: 0xf59e0b, skinTone: 0xc9936d, gear: 0x4d4030 },
  { id: 3, name: '아틱 고스트', shirt: 0xcbd5e1, pants: 0x64748b, accent: 0x0ea5e9, skinTone: 0xe2b798, gear: 0x475569 },
  { id: 4, name: '크림슨 스트라이커', shirt: 0x7f1d1d, pants: 0x262626, accent: 0xfbbf24, skinTone: 0xd7a37e, gear: 0x1c1917 }
];

export const BOT_NAMES: string[] = [
  'GhostRecon', 'Viper_KR', 'Kestrel99', 'ShadowWolf', 'DeltaSix',
  'Reaper_X', 'FalconEye', 'NovaStrike', 'IronClad', 'SniperJin',
  'Maverick07', 'StormHawk', 'CobraKai', 'NightOwl', 'TacticalMin',
  'ApexHunter', 'BlazeFury', 'RavenOps', 'Titan_Zero', 'FrostBite',
  'Spectre_V', 'VenomFang', 'PulseFire', 'Raptor_KR'
];

export const RARITY_COLORS: Record<string, string> = {
  common: '#cbd5e1',
  uncommon: '#34d399',
  rare: '#38bdf8',
  epic: '#c084fc',
  mythic: '#ef4444'
};
