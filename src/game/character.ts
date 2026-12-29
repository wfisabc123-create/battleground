import * as THREE from 'three';
import { ActorState, WeaponId } from './types';
import { CHARACTER_SKINS } from './constants';

export class CharacterRig {
  public root: THREE.Group;
  private bodyPivot: THREE.Group;
  private torso: THREE.Group;
  private headGroup: THREE.Group;
  private leftLeg: THREE.Group;
  private rightLeg: THREE.Group;
  private leftArm: THREE.Group;
  private rightArm: THREE.Group;
  private gunPivot: THREE.Group;
  private muzzleFlash: THREE.Mesh;
  private parachuteGroup: THREE.Group;

  // Dynamic equipment meshes
  private helmets: THREE.Object3D[] = [];
  private vests: THREE.Object3D[] = [];
  private weaponMeshes: Partial<Record<WeaponId, THREE.Group>> = {};
  private currentWeaponId: WeaponId = 'fists';
  private currentHelmet = -1;
  private currentVest = -1;
  private teammateBadge: THREE.Sprite | null = null;
  private hitMaterials: THREE.MeshStandardMaterial[] = [];

  constructor(skinId: number, showTeammateLabel?: string) {
    const skin = CHARACTER_SKINS[skinId % CHARACTER_SKINS.length];
    this.root = new THREE.Group();
    this.bodyPivot = new THREE.Group();
    this.root.add(this.bodyPivot);

    const shirtMat = new THREE.MeshStandardMaterial({ color: skin.shirt, roughness: 0.78 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: skin.pants, roughness: 0.85 });
    const skinMat = new THREE.MeshStandardMaterial({ color: skin.skinTone, roughness: 0.72 });
    const gearMat = new THREE.MeshStandardMaterial({ color: skin.gear, roughness: 0.65, metalness: 0.25 });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.82 });
    const accentMat = new THREE.MeshStandardMaterial({ color: skin.accent, roughness: 0.55 });
    this.hitMaterials = [shirtMat, pantsMat, gearMat];

    // Legs
    const makeLeg = (side: number) => {
      const g = new THREE.Group();
      g.position.set(side * 0.14, 0.82, 0);
      const upper = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.46, 0.2), pantsMat);
      upper.position.y = -0.22;
      upper.castShadow = true;
      g.add(upper);
      const lower = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.32, 0.18), pantsMat);
      lower.position.y = -0.56;
      lower.castShadow = true;
      g.add(lower);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.16, 0.27), bootMat);
      boot.position.set(0, -0.74, 0.04);
      boot.castShadow = true;
      g.add(boot);
      return g;
    };
    this.leftLeg = makeLeg(-1);
    this.rightLeg = makeLeg(1);
    this.bodyPivot.add(this.leftLeg, this.rightLeg);

    // Torso
    this.torso = new THREE.Group();
    this.torso.position.y = 0.85;
    this.bodyPivot.add(this.torso);

    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.26), shirtMat);
    chest.position.y = 0.28;
    chest.castShadow = true;
    chest.receiveShadow = true;
    this.torso.add(chest);

    // Tactical belt & accent stripe
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.09, 0.28), gearMat);
    belt.position.y = 0.05;
    this.torso.add(belt);

    const armband = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.05, 0.27), accentMat);
    armband.position.y = 0.42;
    this.torso.add(armband);

    // Tactical Backpack
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.18), gearMat);
    pack.position.set(0, 0.3, -0.21);
    pack.castShadow = true;
    this.torso.add(pack);

    // Vests Lv1, Lv2, Lv3
    const v1 = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.4, 0.31),
      new THREE.MeshStandardMaterial({ color: 0x5c6854, roughness: 0.78 })
    );
    v1.position.y = 0.28;
    const v2 = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.45, 0.33),
      new THREE.MeshStandardMaterial({ color: 0x3b444f, roughness: 0.68, metalness: 0.2 })
    );
    v2.position.y = 0.28;
    const v3 = new THREE.Group();
    const v3Plate = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.48, 0.35),
      new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.5, metalness: 0.45 })
    );
    v3Plate.position.y = 0.28;
    const v3Collar = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.1, 0.34),
      new THREE.MeshStandardMaterial({ color: 0x2c323b, roughness: 0.55, metalness: 0.4 })
    );
    v3Collar.position.y = 0.52;
    v3.add(v3Plate, v3Collar);

    this.vests = [v1, v2, v3];
    this.vests.forEach((v) => {
      v.visible = false;
      this.torso.add(v);
    });

    // Head
    this.headGroup = new THREE.Group();
    this.headGroup.position.y = 0.6;
    this.torso.add(this.headGroup);

    const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.27, 0.25), skinMat);
    headMesh.position.y = 0.14;
    headMesh.castShadow = true;
    this.headGroup.add(headMesh);

    // Hair cap + tactical sunglasses
    const hair = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.08, 0.26),
      new THREE.MeshStandardMaterial({ color: 0x231f1d, roughness: 0.9 })
    );
    hair.position.set(0, 0.26, -0.01);
    this.headGroup.add(hair);

    const shades = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.06, 0.04),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.15, metalness: 0.8 })
    );
    shades.position.set(0, 0.17, 0.125);
    this.headGroup.add(shades);

    // Helmets Lv1, Lv2, Lv3 (Iconic PUBG Spetsnaz Helmet!)
    const h1 = new THREE.Mesh(
      new THREE.SphereGeometry(0.185, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0x4b5c43, roughness: 0.65 })
    );
    h1.position.y = 0.18;

    const h2 = new THREE.Mesh(
      new THREE.SphereGeometry(0.195, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0x2f3b32, roughness: 0.55, metalness: 0.25 })
    );
    h2.scale.set(1.02, 0.94, 1.08);
    h2.position.y = 0.19;

    const h3 = new THREE.Group();
    const h3Dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.205, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0x1c2026, roughness: 0.4, metalness: 0.65 })
    );
    h3Dome.position.y = 0.19;
    const h3Visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.16, 0.14),
      new THREE.MeshStandardMaterial({ color: 0x272c35, roughness: 0.38, metalness: 0.72 })
    );
    h3Visor.position.set(0, 0.15, 0.13);
    const h3Slit = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.032, 0.02),
      new THREE.MeshStandardMaterial({ color: 0x090b0f, roughness: 0.1, metalness: 0.9 })
    );
    h3Slit.position.set(0, 0.16, 0.205);
    h3.add(h3Dome, h3Visor, h3Slit);

    this.helmets = [h1, h2, h3];
    this.helmets.forEach((h) => {
      h.visible = false;
      this.headGroup.add(h);
    });

    // Arms
    const makeArm = (side: number) => {
      const g = new THREE.Group();
      g.position.set(side * 0.3, 0.49, 0);
      const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.44, 0.16), shirtMat);
      sleeve.position.y = -0.18;
      sleeve.castShadow = true;
      g.add(sleeve);
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.12), skinMat);
      hand.position.y = -0.44;
      g.add(hand);
      return g;
    };
    this.leftArm = makeArm(-1);
    this.rightArm = makeArm(1);
    this.torso.add(this.leftArm, this.rightArm);

    // Gun Pivot attached to right arm
    this.gunPivot = new THREE.Group();
    this.gunPivot.position.set(-0.04, -0.44, 0.16);
    this.rightArm.add(this.gunPivot);

    this.buildWeaponModels();

    // Muzzle Flash
    const flashGeo = new THREE.OctahedronGeometry(0.16, 0);
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.92 });
    this.muzzleFlash = new THREE.Mesh(flashGeo, flashMat);
    this.muzzleFlash.visible = false;
    this.gunPivot.add(this.muzzleFlash);

    // Parachute Canopy & Strings
    this.parachuteGroup = new THREE.Group();
    this.parachuteGroup.visible = false;
    const canopyMat = new THREE.MeshStandardMaterial({
      color: skin.accent,
      roughness: 0.72,
      side: THREE.DoubleSide
    });
    const canopyStripeMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.72,
      side: THREE.DoubleSide
    });
    const canopyGeo = new THREE.CylinderGeometry(2.3, 2.3, 4.4, 14, 1, true, -Math.PI * 0.32, Math.PI * 0.64);
    canopyGeo.rotateZ(Math.PI / 2);
    const canopy = new THREE.Mesh(canopyGeo, canopyMat);
    canopy.position.y = 3.8;
    canopy.castShadow = true;
    this.parachuteGroup.add(canopy);

    const stripe = new THREE.Mesh(
      new THREE.CylinderGeometry(2.32, 2.32, 1.3, 14, 1, true, -Math.PI * 0.32, Math.PI * 0.64).rotateZ(Math.PI / 2),
      canopyStripeMat
    );
    stripe.position.y = 3.8;
    this.parachuteGroup.add(stripe);

    const lineMat = new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.75 });
    const corners: Array<[number, number]> = [
      [-2.0, -1.3], [-2.0, 1.3], [2.0, -1.3], [2.0, 1.3]
    ];
    for (const [cx, cz] of corners) {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 1.35, 0),
        new THREE.Vector3(cx, 4.9, cz)
      ]);
      this.parachuteGroup.add(new THREE.Line(geo, lineMat));
    }
    this.root.add(this.parachuteGroup);

    // Teammate Floating Marker (Only for ally!)
    if (showTeammateLabel) {
      this.teammateBadge = this.createTeammateSprite(showTeammateLabel);
      this.teammateBadge.position.set(0, 2.38, 0);
      this.root.add(this.teammateBadge);
    }
  }

  private createTeammateSprite(name: string): THREE.Sprite {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 72;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgba(14, 165, 233, 0.85)';
    ctx.beginPath();
    ctx.roundRect(24, 8, 208, 42, 10);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`★ ${name}`, 128, 29);
    // Down arrow
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(118, 54);
    ctx.lineTo(138, 54);
    ctx.lineTo(128, 68);
    ctx.closePath();
    ctx.fill();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(1.7, 0.48, 1);
    return sp;
  }

  private buildWeaponModels(): void {
    const gunDark = new THREE.MeshStandardMaterial({ color: 0x20242a, roughness: 0.42, metalness: 0.72 });
    const gunMid = new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.48, metalness: 0.6 });
    const woodGun = new THREE.MeshStandardMaterial({ color: 0x7c4a26, roughness: 0.72 });
    const greenGun = new THREE.MeshStandardMaterial({ color: 0x3d5438, roughness: 0.52, metalness: 0.4 });

    const makeGun = (
      id: WeaponId,
      bodyLen: number,
      barrelLen: number,
      stockMat: THREE.Material,
      hasScope: boolean,
      hasCurvedMag: boolean,
      bodyColorMat: THREE.Material = gunDark
    ) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, bodyLen), bodyColorMat);
      body.position.set(0, 0, bodyLen * 0.25);
      g.add(body);

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, barrelLen, 8), gunMid);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.015, bodyLen * 0.75 + barrelLen * 0.42);
      g.add(barrel);

      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.1, 0.24), stockMat);
      stock.position.set(0, -0.015, -0.14);
      g.add(stock);

      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 0.08), gunMid);
      mag.position.set(0, -0.11, bodyLen * 0.35);
      if (hasCurvedMag) mag.rotation.x = 0.28;
      g.add(mag);

      if (hasScope) {
        const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.26, 8), gunDark);
        scope.rotation.x = Math.PI / 2;
        scope.position.set(0, 0.095, bodyLen * 0.2);
        g.add(scope);
      }

      g.visible = false;
      this.gunPivot.add(g);
      this.weaponMeshes[id] = g;
    };

    makeGun('p92', 0.22, 0.1, gunDark, false, false);
    makeGun('ump45', 0.36, 0.16, gunDark, false, false, gunMid);
    makeGun('s12k', 0.48, 0.26, gunDark, false, false);
    makeGun('m416', 0.46, 0.28, gunMid, true, false);
    makeGun('akm', 0.48, 0.28, woodGun, false, true);
    makeGun('groza', 0.42, 0.22, gunDark, true, true, gunMid);
    makeGun('kar98k', 0.56, 0.42, woodGun, true, false, woodGun);
    makeGun('awm', 0.58, 0.48, greenGun, true, false, greenGun);
  }

  public getMuzzleWorldPosition(target: THREE.Vector3): THREE.Vector3 {
    this.muzzleFlash.getWorldPosition(target);
    return target;
  }

  public update(actor: ActorState, dt: number): void {
    this.root.position.set(actor.x, actor.y, actor.z);
    this.root.rotation.y = actor.yaw;

    // Visibility
    if (actor.phase === 'plane') {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;

    // Update equipment visibility
    if (this.currentHelmet !== actor.helmetLevel) {
      this.currentHelmet = actor.helmetLevel;
      this.helmets.forEach((h, i) => (h.visible = actor.helmetLevel === i + 1));
    }
    if (this.currentVest !== actor.vestLevel) {
      this.currentVest = actor.vestLevel;
      this.vests.forEach((v, i) => (v.visible = actor.vestLevel === i + 1));
    }

    const activeSlot = actor.weapons[actor.activeSlot];
    const wid: WeaponId = activeSlot ? activeSlot.weaponId : 'fists';
    if (this.currentWeaponId !== wid) {
      this.currentWeaponId = wid;
      Object.entries(this.weaponMeshes).forEach(([k, mesh]) => {
        if (mesh) mesh.visible = k === wid;
      });
      const zOff = wid === 'awm' || wid === 'kar98k' ? 0.96 : wid === 'p92' ? 0.38 : 0.72;
      this.muzzleFlash.position.set(0, 0.02, zOff);
    }

    // Muzzle flash
    this.muzzleFlash.visible = actor.muzzleFlashTimer > 0 && wid !== 'fists';
    if (this.muzzleFlash.visible) {
      this.muzzleFlash.rotation.z += dt * 40;
      const s = 0.8 + Math.random() * 0.7;
      this.muzzleFlash.scale.set(s, s, s * 1.4);
    }

    // Hit emissive flash
    const flash = actor.hitFlashTimer > 0 ? 0.45 : 0;
    for (const m of this.hitMaterials) {
      m.emissive.setRGB(flash, flash * 0.15, flash * 0.15);
    }

    // Parachute visibility
    this.parachuteGroup.visible = actor.phase === 'parachute';
    if (actor.phase === 'parachute') {
      this.parachuteGroup.rotation.z = Math.sin(performance.now() * 0.0025) * 0.07;
    }

    // Pose animations by phase
    if (actor.phase === 'dead') {
      this.bodyPivot.rotation.set(-Math.PI / 2, 0, 0);
      this.bodyPivot.position.set(0, 0.18, 0);
      this.leftLeg.rotation.set(0, 0, 0.15);
      this.rightLeg.rotation.set(0, 0, -0.15);
      this.leftArm.rotation.set(0, 0, 0.45);
      this.rightArm.rotation.set(0, 0, -0.45);
      return;
    }

    if (actor.phase === 'dbno') {
      // Knocked down crawling pose
      this.bodyPivot.rotation.set(Math.PI / 2.2, 0, 0);
      this.bodyPivot.position.set(0, 0.32, 0);
      const crawl = Math.sin(actor.walkCycle * 1.2) * 0.35;
      this.leftArm.rotation.set(-1.1 + crawl, 0, 0.25);
      this.rightArm.rotation.set(-1.1 - crawl, 0, -0.25);
      this.leftLeg.rotation.set(-crawl * 0.4, 0, 0);
      this.rightLeg.rotation.set(crawl * 0.4, 0, 0);
      return;
    }

    if (actor.phase === 'skydive') {
      this.bodyPivot.rotation.set(1.22, 0, 0);
      this.bodyPivot.position.set(0, 0.9, 0);
      this.leftArm.rotation.set(-0.4, 0, 0.9);
      this.rightArm.rotation.set(-0.4, 0, -0.9);
      this.leftLeg.rotation.set(0.3, 0, 0.22);
      this.rightLeg.rotation.set(0.3, 0, -0.22);
      return;
    }

    if (actor.phase === 'parachute') {
      this.bodyPivot.rotation.set(0.12, 0, 0);
      this.bodyPivot.position.set(0, 0.1, 0);
      this.leftArm.rotation.set(-2.55, 0, 0.35);
      this.rightArm.rotation.set(-2.55, 0, -0.35);
      this.leftLeg.rotation.set(0.2, 0, 0.08);
      this.rightLeg.rotation.set(-0.15, 0, -0.08);
      return;
    }

    // Ground locomotion & aiming
    this.bodyPivot.rotation.set(0, 0, 0);
    const crouchDrop = actor.crouching ? -0.34 : 0;
    const speed = Math.hypot(actor.vx, actor.vz);
    const bob = speed > 0.3 ? Math.abs(Math.sin(actor.walkCycle * 2)) * 0.045 : 0;
    this.bodyPivot.position.set(0, crouchDrop + bob, 0);

    const legAmp = Math.min(1, speed / 5.5) * (actor.crouching ? 0.45 : 0.78);
    const swing = Math.sin(actor.walkCycle) * legAmp;
    this.leftLeg.rotation.set(swing + (actor.crouching ? -0.45 : 0), 0, 0);
    this.rightLeg.rotation.set(-swing + (actor.crouching ? -0.45 : 0), 0, 0);

    // Head looks slightly up/down with pitch
    this.headGroup.rotation.x = Math.max(-0.5, Math.min(0.5, -actor.pitch * 0.65));

    // Arms hold weapon forward
    if (wid !== 'fists') {
      const aimLift = actor.aiming ? -1.48 : -1.25;
      const pitchOff = Math.max(-0.6, Math.min(0.6, -actor.pitch * 0.85));
      this.rightArm.rotation.set(aimLift + pitchOff, -0.1, 0);
      this.leftArm.rotation.set(aimLift + 0.12 + pitchOff, 0.48, 0.1);
      this.gunPivot.rotation.set(Math.PI / 2, 0, 0);
    } else {
      this.rightArm.rotation.set(-swing * 0.7, 0, 0);
      this.leftArm.rotation.set(swing * 0.7, 0, 0);
    }
  }
}
