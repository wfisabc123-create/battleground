import { ActorState, AirdropState, LootItem, PlaneState, ZoneState } from './types';
import { POIS, WEAPONS } from './constants';
import { WorldCollision } from './terrain';
import { SmokeCloud } from './vfx';

export interface BotActions {
  forward: number;
  right: number;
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
  useMed: 'bandage' | 'firstaid' | 'medkit' | 'drink' | null;
}

export function computeBotInput(
  bot: ActorState,
  dt: number,
  allActors: ActorState[],
  loot: LootItem[],
  zone: ZoneState,
  plane: PlaneState,
  airdrops: AirdropState[],
  collision: WorldCollision,
  smokes: SmokeCloud[]
): BotActions {
  const out: BotActions = {
    forward: 0,
    right: 0,
    yaw: bot.yaw,
    pitch: 0,
    sprint: false,
    crouch: false,
    jump: false,
    fire: false,
    aim: false,
    reload: false,
    interact: false,
    drop: false,
    useMed: null
  };

  if (bot.phase === 'dead') return out;

  // 1. Plane phase: jump at predetermined drop progress
  if (bot.phase === 'plane') {
    const dropAt = bot.aiDropTime ?? 0.35;
    if (plane.progress >= dropAt) {
      out.drop = true;
    }
    return out;
  }

  // 2. Skydive / Parachute: glide toward assigned POI
  if (bot.phase === 'skydive' || bot.phase === 'parachute') {
    if (bot.aiTargetX === undefined || bot.aiTargetZ === undefined) {
      const poi = POIS[Math.floor(Math.random() * POIS.length)];
      bot.aiTargetX = poi.x + (Math.random() - 0.5) * 36;
      bot.aiTargetZ = poi.z + (Math.random() - 0.5) * 36;
    }
    const dx = bot.aiTargetX - bot.x;
    const dz = bot.aiTargetZ - bot.z;
    const dist = Math.hypot(dx, dz);
    out.yaw = Math.atan2(dx, dz);
    out.forward = dist > 8 ? 1 : 0.25;
    out.sprint = dist > 20;
    return out;
  }

  // 3. DBNO: crawl slowly toward teammate or safe zone
  if (bot.phase === 'dbno') {
    const dx = zone.nextX - bot.x;
    const dz = zone.nextZ - bot.z;
    out.yaw = Math.atan2(dx, dz);
    out.forward = 0.6;
    return out;
  }

  // Helper: does bot have a real gun?
  const primary = bot.weapons[0];
  const secondary = bot.weapons[1];
  const activeSlot = bot.weapons[bot.activeSlot];
  const hasGun = !!(primary || secondary || bot.weapons[2]);
  const activeDef = activeSlot ? WEAPONS[activeSlot.weaponId] : WEAPONS.fists;

  // Switch to best gun with ammo
  if (!activeSlot || activeSlot.weaponId === 'fists' || (activeSlot.ammoInMag === 0 && bot.ammo[activeDef.ammoType] === 0)) {
    for (let s = 0; s < 3; s++) {
      const sl = bot.weapons[s as 0 | 1 | 2];
      if (sl && sl.weaponId !== 'fists') {
        const d = WEAPONS[sl.weaponId];
        if (sl.ammoInMag > 0 || bot.ammo[d.ammoType] > 0) {
          bot.activeSlot = s as 0 | 1 | 2;
          break;
        }
      }
    }
  }

  // Reload if mag empty
  const curSlot = bot.weapons[bot.activeSlot];
  if (curSlot && curSlot.weaponId !== 'fists') {
    const def = WEAPONS[curSlot.weaponId];
    if (curSlot.ammoInMag === 0 && bot.ammo[def.ammoType] > 0 && !bot.reloading) {
      out.reload = true;
    }
  }

  // Check if knocked teammate needs revive!
  const knockedMate = allActors.find(
    (a) => a.id !== bot.id && a.teamId === bot.teamId && a.phase === 'dbno' && Math.hypot(a.x - bot.x, a.z - bot.z) < 35
  );
  if (knockedMate) {
    const dx = knockedMate.x - bot.x;
    const dz = knockedMate.z - bot.z;
    const dist = Math.hypot(dx, dz);
    out.yaw = Math.atan2(dx, dz);
    if (dist > 2.2) {
      out.forward = 1;
      out.sprint = true;
    } else {
      out.interact = true;
      out.crouch = true;
    }
    return out;
  }

  // Check distance to safe zone
  const distToNextZone = Math.hypot(bot.x - zone.nextX, bot.z - zone.nextZ);
  const outsideCurrent = Math.hypot(bot.x - zone.currentX, bot.z - zone.currentZ) > zone.currentRadius - 6;
  const urgentZone = outsideCurrent || (distToNextZone > zone.nextRadius * 0.88 && zone.timer < 18);

  // Heal if wounded and not currently healing
  if (bot.hp < 58 && !bot.healingType && !outsideCurrent) {
    if (bot.meds.medkit > 0) {
      out.useMed = 'medkit';
      out.crouch = true;
      return out;
    }
    if (bot.meds.firstaid > 0) {
      out.useMed = 'firstaid';
      out.crouch = true;
      return out;
    }
    if (bot.meds.bandage > 0) {
      out.useMed = 'bandage';
      out.crouch = true;
      return out;
    }
  }
  if (bot.healingType) {
    out.crouch = true;
    return out;
  }

  // Scan for closest visible enemy
  let targetEnemy: ActorState | null = null;
  let bestEnemyDist = hasGun ? 92 : 24;

  for (const other of allActors) {
    if (other.id === bot.id) continue;
    if (other.teamId === bot.teamId) continue;
    if (other.phase !== 'ground' && other.phase !== 'dbno') continue;

    const dx = other.x - bot.x;
    const dy = other.y + 1.2 - (bot.y + 1.45);
    const dz = other.z - bot.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > bestEnemyDist) continue;

    // Check if blocked by smoke cloud
    let inSmoke = false;
    for (const sc of smokes) {
      if (Math.hypot(other.x - sc.x, other.z - sc.z) < sc.radius + 1.0) {
        inSmoke = true;
        break;
      }
    }
    if (inSmoke && dist > 9) continue;

    // Line-of-sight check
    const invD = 1 / Math.max(0.01, dist);
    const hit = collision.raycastWorld(bot.x, bot.y + 1.48, bot.z, dx * invD, dy * invD, dz * invD, dist - 0.6);
    if (!hit) {
      bestEnemyDist = dist;
      targetEnemy = other;
    }
  }

  // 4. Combat State!
  if (targetEnemy && (!urgentZone || bestEnemyDist < 34)) {
    const dx = targetEnemy.x - bot.x;
    const dy = (targetEnemy.y + (targetEnemy.crouching ? 0.9 : 1.25)) - (bot.y + 1.45);
    const dz = targetEnemy.z - bot.z;
    const horizDist = Math.hypot(dx, dz);
    const targetYaw = Math.atan2(dx, dz);
    const targetPitch = Math.atan2(dy, Math.max(0.5, horizDist));

    // Smooth aim tracking with slight human-like imperfection
    const diffYaw = normalizeAngle(targetYaw - bot.yaw);
    out.yaw = bot.yaw + Math.sign(diffYaw) * Math.min(Math.abs(diffYaw), dt * 5.2);
    out.pitch = targetPitch;

    bot.aiStrafeTimer = (bot.aiStrafeTimer ?? 0) - dt;
    if (bot.aiStrafeTimer <= 0) {
      bot.aiStrafeTimer = 0.7 + Math.random() * 1.1;
      bot.aiStrafeDir = Math.random() < 0.5 ? -1 : 1;
    }

    const optimalDist = activeDef.category === 'shotgun' ? 14 : activeDef.category === 'sniper' ? 52 : 28;
    if (horizDist > optimalDist + 10) {
      out.forward = 0.85;
      out.right = (bot.aiStrafeDir ?? 1) * 0.45;
    } else if (horizDist < optimalDist * 0.45 && activeDef.category !== 'melee') {
      out.forward = -0.55;
      out.right = (bot.aiStrafeDir ?? 1) * 0.75;
    } else {
      out.right = (bot.aiStrafeDir ?? 1) * 0.8;
      if (horizDist > 34) out.crouch = true;
    }

    // Burst fire when aimed close enough
    if (Math.abs(diffYaw) < 0.22 && horizDist <= activeDef.range * 0.85) {
      out.aim = horizDist > 18;
      bot.aiBurstTimer = (bot.aiBurstTimer ?? 0.5) - dt;
      if (bot.aiBurstTimer > -0.35) {
        out.fire = true;
      } else if (bot.aiBurstTimer < -0.65) {
        bot.aiBurstTimer = 0.45 + Math.random() * 0.5;
      }
    }

    // Opportunistic loot grab if standing right over better gear
    if (!hasGun) out.interact = true;
    return out;
  }

  // 5. Urgent Zone Rotation
  if (urgentZone) {
    const tx = zone.nextX + Math.sin(bot.teamId * 2.1) * Math.min(18, zone.nextRadius * 0.4);
    const tz = zone.nextZ + Math.cos(bot.teamId * 1.7) * Math.min(18, zone.nextRadius * 0.4);
    const dx = tx - bot.x;
    const dz = tz - bot.z;
    out.yaw = rotateTowards(bot.yaw, Math.atan2(dx, dz), dt * 4.5);
    out.forward = 1;
    out.sprint = true;
    if (Math.random() < 0.015) out.jump = true;
    return out;
  }

  // 6. Looting nearby gear if under-equipped
  const needsLoot = !hasGun || bot.vestLevel < 2 || bot.helmetLevel < 2 || (bot.meds.firstaid === 0 && bot.meds.bandage < 2);
  if (needsLoot) {
    let bestLoot: LootItem | null = null;
    let bestD = 36;
    for (const item of loot) {
      if (item.pickedUp) continue;
      if (hasGun && item.category === 'weapon' && item.rarity === 'common') continue;
      if (item.category === 'helmet' && Number(item.subType) <= bot.helmetLevel) continue;
      if (item.category === 'vest' && Number(item.subType) <= bot.vestLevel) continue;
      const d = Math.hypot(item.x - bot.x, item.z - bot.z);
      if (d < bestD) {
        bestD = d;
        bestLoot = item;
      }
    }
    if (bestLoot) {
      const dx = bestLoot.x - bot.x;
      const dz = bestLoot.z - bot.z;
      out.yaw = rotateTowards(bot.yaw, Math.atan2(dx, dz), dt * 5.0);
      out.forward = bestD > 1.4 ? 1 : 0.3;
      out.sprint = bestD > 8;
      if (bestD < 2.6) out.interact = true;
      return out;
    }
  }

  // 7. Patrol / Move to nearby airdrop or tactical waypoint inside Safe Zone
  bot.aiDecisionTimer = (bot.aiDecisionTimer ?? 0) - dt;
  if (bot.aiDecisionTimer <= 0 || bot.aiTargetX === undefined || bot.aiTargetZ === undefined || Math.hypot(bot.aiTargetX - bot.x, bot.aiTargetZ - bot.z) < 5) {
    bot.aiDecisionTimer = 4.5 + Math.random() * 5.0;
    const nearDrop = airdrops.find((a) => a.landed && !a.looted && Math.hypot(a.x - bot.x, a.z - bot.z) < 75);
    if (nearDrop) {
      bot.aiTargetX = nearDrop.x;
      bot.aiTargetZ = nearDrop.z;
    } else {
      const angle = Math.random() * Math.PI * 2;
      const rad = Math.random() * Math.max(10, zone.nextRadius * 0.78);
      bot.aiTargetX = zone.nextX + Math.cos(angle) * rad;
      bot.aiTargetZ = zone.nextZ + Math.sin(angle) * rad;
    }
  }

  const dx = bot.aiTargetX - bot.x;
  const dz = bot.aiTargetZ - bot.z;
  out.yaw = rotateTowards(bot.yaw, Math.atan2(dx, dz), dt * 4.0);
  out.forward = 0.92;
  out.sprint = Math.hypot(dx, dz) > 22;
  return out;
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function rotateTowards(curr: number, target: number, maxStep: number): number {
  const diff = normalizeAngle(target - curr);
  return curr + Math.sign(diff) * Math.min(Math.abs(diff), maxStep);
}
