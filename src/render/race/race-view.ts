import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { Scene } from '@babylonjs/core/scene';
import { type Quat, type Vec3, add, approach, approachVec, clamp, fromRotationVector, length, lerp, lookRotation, mul, normalize, rotate, scale, slerp, standRotation, sub, vec } from '../../sim/math';
import { COUNTDOWN, type Entrant, LOOK_ROUND, type Race, type RaceEvent } from '../../sim/race/race';
import { MISS, RACER, isFalling, speedOf } from '../../sim/race/racer';
import type { Skin } from '../../sim/race/skins';
import { isSharpScreen } from '../engine';
import type { Detail } from './detail';
import { EQUIPMENT_COLOURS } from './equipment-colours';
import { EquipmentView } from './equipment-view';
import { Kit } from './kit';
import { RacerModel } from './racer-model';
import { PLACES } from './places';
import type { Scenery } from './scenery';
import { RacePaints } from './shaders';

const FOV = 0.98;
/** Lengths of trail, and how often a new one is added, in seconds. */
const TRAIL = { pieces: 22, every: 0.028 };
const SPARKS = 90;
/** What nobody needs to see to race. */
const EXTRAS = ['race-crowd', 'race-airship', 'race-dust'];
/** Whatever is likely to be behind everything else is drawn last, so that nothing is painted twice. */
const LAST = ['race-land', 'race-sea', 'race-sky'];

/** Where somebody was at the last step, to draw them smoothly between steps. */
interface Before {
  travelled: number;
  x: number;
  height: number;
  nose: number;
}

interface Drawn {
  entrant: Entrant;
  model: RacerModel;
  shadow: Mesh;
  before: Before;
  lean: number;
  thrust: number;
  trail: Vec3[];
  position: Vec3;
  sideways: Vec3;
  /** How long the spin it is in was to begin with, in seconds. */
  spinFrom: number;
  shield: Mesh | null;
}

interface Spark {
  position: Vec3;
  velocity: Vec3;
  left: number;
}

/** The same turn, but never more than half way round, which is as much as one rotation can hold. */
const turnOf = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));
const toVector = (v: Vec3): Vector3 => new Vector3(v.x, v.y, v.z);
const beforeOf = ({ racer }: Entrant): Before => ({ travelled: racer.travelled, x: racer.x, height: racer.height, nose: racer.nose });

/** Draws one race: its own place, with its own sky, land and track. */
export class RaceView {
  private readonly scene: Scene;
  private readonly camera: TargetCamera;
  private readonly paints: RacePaints;
  private readonly effects: DefaultRenderingPipeline | null;
  private readonly drawn: Drawn[];
  private readonly trails: Mesh;
  private readonly trailPlaces: Float32Array;
  private readonly dust: ShaderMaterial;
  private readonly lamps: { mesh: Mesh; lit: boolean }[];
  private readonly sparkMesh: Mesh;
  private readonly sparkPlaces = new Float32Array(SPARKS * 4 * 3);
  private readonly sparks: Spark[] = [];
  private readonly scenery: Scenery;
  private readonly equipment: EquipmentView | null;
  /** Light between somebody and whoever is pulling them in. */
  private readonly beams: { mesh: Mesh; places: Float32Array } | null;
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private time = 0;
  private trailIn = 0;
  private shake = 0;
  /** How much of the push from a launch the camera still has to catch up with. */
  private kick = 0;
  private eye: Vec3 = vec();
  private look: Quat | null = null;
  private fov = FOV;
  /** Metres to the side of the player's own line that the camera has fallen behind. */
  private lag = 0;
  /** How far the view is tipped up or down to see round a loop. */
  private tip = 0;
  private swing = 0;
  private sinceEnd = 0;

  constructor(private readonly engine: Engine, private readonly race: Race, skin: Skin, detail: Detail) {
    const place = PLACES[race.def.place];
    this.scene = new Scene(engine);
    this.scene.skipPointerMovePicking = true;
    this.scene.autoClear = true;
    this.scene.clearColor = new Color4(0.3, 0.15, 0.2, 1);
    this.camera = new TargetCamera('race', Vector3.Zero(), this.scene);
    this.camera.rotationQuaternion = Quaternion.Identity();
    this.camera.minZ = 0.6;
    this.camera.maxZ = 9000;
    this.camera.fov = FOV;
    this.paints = new RacePaints(this.scene, place.mood, place.sun);

    const sky = CreateSphere('race-sky', { diameter: 2, segments: 12 }, this.scene);
    sky.material = this.paints.sky();
    sky.alwaysSelectAsActiveMesh = true;
    this.scenery = place.build(this.scene, race, this.paints);
    const { lights, meshes } = this.scenery;
    // They are all round the pilot, all the time.
    for (const mesh of meshes) mesh.alwaysSelectAsActiveMesh = true;
    this.lamps = lights.map((at) => {
      const kit = new Kit();
      kit.loft({ position: vec(), right: vec(1, 0, 0), up: vec(0, 1, 0), forward: vec(0, 0, 1) }, 0, [[-0.6, 1, 1, 0], [-0.2, 1.8, 1.6, 0], [0.4, 1.8, 1.6, 0]], '#ffffff', 1);
      const mesh = kit.build('race-lamp', this.scene);
      mesh.position = toVector(at);
      mesh.material = this.paints.solid();
      return { mesh, lit: false };
    });
    for (const lamp of this.lamps) this.tint(lamp.mesh, '#2a1216', 0.2);

    const shadow = this.paints.glow('shadow', 0.62);
    const shine = this.paints.solid(0.75);
    this.drawn = race.entrants.map((entrant) => {
      const blob = new Kit();
      blob.face([vec(-4.4, 0, -6.4), vec(4.4, 0, -6.4), vec(4.4, 0, 6.4), vec(-4.4, 0, 6.4)], '#000000', 1, [-1, -1, 1, -1, 1, 1, -1, 1]);
      const under = blob.build('racer-shadow', this.scene);
      under.hasVertexAlpha = true;
      under.rotationQuaternion = Quaternion.Identity();
      under.material = shadow;
      return {
        entrant, model: new RacerModel(this.scene, this.paints, shine, this.paints.skin(entrant.isPlayer ? skin : { pattern: 'plain', colours: [entrant.colour, entrant.colour, entrant.colour] }), entrant.colour, entrant.trim), shadow: under, before: beforeOf(entrant),
        lean: 0, thrust: 0, trail: [], position: vec(), sideways: vec(1, 0, 0), spinFrom: 1, shield: null,
      };
    });
    [this.trails, this.trailPlaces] = this.buildTrails();
    this.equipment = race.def.crates ? new EquipmentView(this.scene, this.paints, race) : null;
    this.beams = race.chase ? this.buildBeams(race.chase.quarry === race.player ? '#ff4d3a' : '#5affd8') : null;
    this.dust = this.buildDust();
    this.sparkMesh = this.buildSparks();

    const order = new Map(this.scene.meshes.map((mesh) => [mesh.uniqueId, LAST.indexOf(mesh.name)]));
    this.scene.setRenderingOrder(0, (a, b) => (order.get(a.getMesh().uniqueId) ?? -1) - (order.get(b.getMesh().uniqueId) ?? -1));
    if (detail === 'least') {
      for (const mesh of this.scene.meshes) if (EXTRAS.includes(mesh.name)) mesh.setEnabled(false);
      this.effects = null;
      return;
    }
    this.effects = new DefaultRenderingPipeline('race-effects', true, this.scene, [this.camera]);
    this.effects.samples = detail === 'phone' ? 1 : isSharpScreen() ? 2 : 4;
    this.effects.bloomEnabled = true;
    this.effects.bloomThreshold = 0.78;
    this.effects.bloomWeight = 0.42;
    this.effects.bloomKernel = detail === 'phone' ? 32 : 64;
    this.effects.bloomScale = detail === 'phone' ? 0.25 : 0.5;
    this.effects.imageProcessing.vignetteEnabled = true;
    this.effects.imageProcessing.vignetteWeight = 1.4;
    this.effects.imageProcessing.vignetteColor = new Color4(0, 0, 0, 0);
    this.effects.imageProcessing.contrast = 1.14;
  }

  get ready(): boolean {
    return this.scene.meshes.every((m) => !m.material || m.isReady(true));
  }

  dispose(): void {
    this.effects?.dispose();
    this.scene.dispose();
    this.engine.wipeCaches(true);
  }

  /** Remembers where everybody is, just before they move. */
  remember(): void {
    for (const d of this.drawn) d.before = beforeOf(d.entrant);
  }

  react(event: RaceEvent): void {
    if (event.type === 'light' || event.type === 'go') {
      this.lamps.forEach((lamp, i) => {
        const lit = event.type === 'go' || i < 4 - event.left;
        if (lit) this.tint(lamp.mesh, event.type === 'go' ? '#59ff8a' : '#ff3b30', 1);
        lamp.lit = lit;
      });
    }
    if (event.type === 'wall') {
      const d = this.drawn.find((o) => o.entrant === event.entrant)!;
      this.throwSparks(d, Math.min(26, 6 + event.hard * 0.4));
      if (event.entrant.isPlayer) this.shake = Math.max(this.shake, clamp(event.hard / 60, 0.25, 1));
    }
    if (event.type === 'landed' && event.entrant.isPlayer) this.shake = Math.max(this.shake, clamp(event.hard / 40, 0.1, 0.8));
    if (event.type === 'launch') {
      this.throwSparks(this.drawn.find((o) => o.entrant === event.entrant)!, 8 + event.good * 10, true);
      if (event.entrant.isPlayer) this.kick = event.good;
    }
    if (event.type === 'hit' || event.type === 'blocked') {
      const d = this.drawn.find((o) => o.entrant === event.entrant)!;
      if (event.type === 'hit') d.spinFrom = event.entrant.racer.spun;
      this.throwSparks(d, 14, true);
      if (event.entrant.isPlayer) this.shake = Math.max(this.shake, event.type === 'hit' && event.with !== 'emp' ? 0.9 : 0.4);
    }
    if (event.type === 'blast') {
      const spot = this.race.track.at(event.at);
      const at = add(add(spot.position, scale(spot.right, event.x)), scale(spot.up, event.height));
      this.equipment?.burst(at, event.big ? '#d8ff9a' : '#ffb35c', event.big ? 105 : 9, event.big ? 1.1 : 0.45);
      if (event.big) this.equipment?.burst(at, '#ffffff', 46, 0.6);
      const near = 1 - clamp(length(sub(at, this.eye)) / 420, 0, 1);
      if (event.big) this.shake = Math.max(this.shake, near);
    }
    if (event.type === 'out') {
      const d = this.drawn.find((o) => o.entrant === event.entrant)!;
      this.throwSparks(d, 30, true);
      this.equipment?.burst(d.position, '#ffb35c', 16, 0.7);
      d.model.root.setEnabled(false);
      d.shadow.isVisible = false;
      d.shield?.setEnabled(false);
      d.trail = [];
    }
    if (event.type === 'gripped' && event.entrant !== this.race.player) this.shake = Math.max(this.shake, 0.35);
    if (event.type === 'used' && event.kind === 'emp') this.equipment?.burst(this.drawn.find((o) => o.entrant === event.entrant)!.position, EQUIPMENT_COLOURS.emp, 150, 0.7);
    if (event.type === 'lost') {
      if (event.into !== 'gap') this.throwSparks(this.drawn.find((o) => o.entrant === event.entrant)!, 26, true);
      if (event.entrant.isPlayer) this.shake = event.into === 'gap' ? 0.3 : 1;
    }
    if (event.type === 'returned') {
      // It is somewhere else now, and did not fly there.
      const d = this.drawn.find((o) => o.entrant === event.entrant)!;
      d.before = beforeOf(d.entrant);
      d.trail = [];
      d.lean = 0;
      if (event.entrant.isPlayer) [this.look, this.lag, this.swing] = [null, 0, 0];
    }
    if (event.type === 'bump') this.shake = Math.max(this.shake, 0.35);
    if (event.type === 'finished' && event.entrant.isPlayer) this.sinceEnd = 0.001;
  }

  /** `blend` is how far between the last step and the next. */
  render(blend: number, seconds: number): void {
    this.time += seconds;
    const { race } = this;
    for (const d of this.drawn) if (!d.entrant.out) this.place(d, blend, seconds);
    this.follow(this.drawn.find((d) => d.entrant === race.player)!, blend, seconds);
    this.equipment?.update(seconds, 1 / 60, blend);
    this.updateTrails(seconds);
    this.updateBeams();
    this.updateSparks(seconds);
    this.scenery.tick(this.calm ? 0 : this.time);
    this.paints.update(this.camera.position, this.time);
    this.scene.render();
  }

  private tint(mesh: Mesh, hex: string, glow: number): void {
    const { r, g, b } = Color3.FromHexString(hex);
    const count = mesh.getTotalVertices();
    mesh.setVerticesData(VertexBuffer.ColorKind, new Float32Array(Array.from({ length: count }, () => [r, g, b, glow]).flat()));
  }

  private place(d: Drawn, blend: number, seconds: number): void {
    const { racer } = d.entrant;
    const mix = (key: keyof Before): number => d.before[key] + (racer[key] - d.before[key]) * blend;
    const spot = this.race.track.at(mix('travelled'));
    const bob = this.calm ? 0 : Math.sin(this.time * 2.1 + d.entrant.skill * 90) * 0.12;
    // Whole turns, that slow down as it gets hold of itself.
    const spin = racer.spun > 0 ? (clamp(racer.spun / d.spinFrom, 0, 1) ** 2) * Math.PI * 2 * (d.spinFrom > 0.9 ? 2 : 1) : 0;
    const [x, height, nose] = [mix('x'), mix('height') + bob, mix('nose')];
    d.position = add(add(spot.position, scale(spot.right, x)), scale(spot.up, height));
    d.lean = approach(d.lean, -racer.turn * (racer.braking ? 0.78 : 0.52) - racer.nose * 0.3, 0.12, seconds);
    d.sideways = spot.right;
    const pitch = clamp(-racer.climb * 0.012, -0.24, 0.24) - (racer.boosting ? 0.035 : 0) + (racer.braking ? 0.05 : 0);
    const stand = standRotation(spot.forward, spot.up);
    // Out of control, and over it goes.
    const tumble = isFalling(racer) ? (MISS.costs - racer.lost) * (racer.x > 0 ? -1 : 1) * 2.6 : 0;
    const q = mul(mul(stand, fromRotationVector(vec(0, turnOf(nose + spin), 0))), mul(fromRotationVector(vec(pitch + Math.abs(tumble) * 0.4, 0, 0)), fromRotationVector(vec(0, 0, d.lean + tumble))));
    this.dress(d, stand);
    d.model.root.position = toVector(d.position);
    d.model.root.rotationQuaternion!.copyFromFloats(q.x, q.y, q.z, q.w);
    const speed = speedOf(racer) / RACER.top;
    d.thrust = approach(d.thrust, this.race.clock < 0 ? 0.25 + 0.3 * Math.max(0, Math.sin(this.time * 5 + d.entrant.skill * 70)) : racer.boosting || racer.pushed > 0 ? 1.9 : racer.braking ? 0.3 : 0.4 + speed * 0.6, 0.08, seconds);
    d.model.setThrust(d.thrust, Math.sin(this.time * 47) * Math.sin(this.time * 31));
    d.shadow.position = toVector(add(add(spot.position, scale(spot.right, x)), scale(spot.up, 0.16)));
    const s = mul(stand, fromRotationVector(vec(0, nose, 0)));
    d.shadow.rotationQuaternion!.copyFromFloats(s.x, s.y, s.z, s.w);
    // It shows where the racer would come down, so there is none when that is not on the track.
    d.shadow.scaling.setAll(Math.abs(x) > spot.half ? 0 : clamp(1.1 - height * 0.012, 0.7, 1.1));
  }

  /** Shows a shield round somebody, or hides them in a cloak. */
  private dress(d: Drawn, stand: Quat): void {
    const { equipment } = this;
    if (!equipment) return;
    const { shield, cloak, isPlayer } = d.entrant;
    // It flickers when it is about to give out.
    const there = (left: number): boolean => left > 1.2 || (left > 0 && Math.sin(this.time * 34) > 0);
    d.model.hide(there(cloak) ? equipment.bubble(EQUIPMENT_COLOURS.cloak, isPlayer ? 0.8 : 0.14) : null);
    d.shadow.isVisible = cloak <= 0 || isPlayer;
    if (there(shield)) {
      d.shield ??= equipment.ballOf(EQUIPMENT_COLOURS.shield, 0.75);
      d.shield.rotationQuaternion ??= Quaternion.Identity();
      d.shield.rotationQuaternion.copyFromFloats(stand.x, stand.y, stand.z, stand.w);
      d.shield.position = toVector(d.position);
      d.shield.scaling.set(5, 3, 7.4);
    }
    d.shield?.setEnabled(there(shield));
  }

  /** Follows close behind the player, a little late, so that turning and speed can be seen as well as felt. */
  private follow(me: Drawn, blend: number, seconds: number): void {
    const { race } = this;
    const { racer } = me.entrant;
    const travelled = me.before.travelled + (racer.travelled - me.before.travelled) * blend;
    const spot = race.track.at(travelled);
    const speed = speedOf(racer) / RACER.top;
    const rush = clamp(speed - 0.4, 0, 1);
    this.swing = approach(this.swing, racer.nose * 0.62, 0.11, seconds);
    this.lag = approach(this.lag, racer.across * 0.05, 0.12, seconds);

    const wanted = mul(standRotation(spot.forward, spot.up), mul(fromRotationVector(vec(0, this.swing, 0)), fromRotationVector(vec(0, 0, me.lean * 0.16))));
    this.look = this.look ? slerp(wanted, this.look, Math.exp(-seconds / 0.075)) : wanted;
    const turnedBy = (v: Vec3): Vec3 => rotate(this.look!, v);
    // On top of the racer where the track drops away, so that it never blocks the way ahead.
    this.kick = Math.max(0, this.kick - seconds * 1.6);
    const back = 12.6 - rush * 1.4 + (this.calm ? 0 : this.kick * 3.4);
    const behind = add(me.position, turnedBy(vec(-this.lag, 4.3, -back)));
    let eye = behind;
    // In a loop, the way ahead is up.
    this.tip = approach(this.tip, race.track.def.holds ? clamp(race.track.at(travelled + 40).dip * -34, -0.42, 0.2) : 0, 0.25, seconds);
    let look = mul(this.look, fromRotationVector(vec(0.1 + this.tip, 0, 0)));
    let fov = FOV + (this.calm ? 0.06 : 0.3) * rush + (racer.boosting && !this.calm ? 0.1 : 0);

    const waiting = -race.clock - COUNTDOWN;
    if (waiting > 0) {
      // Swings down from above the grid, past everybody, to behind the player.
      const t = clamp(1 - waiting / LOOK_ROUND, 0, 1);
      const ease = t * t * (3 - 2 * t);
      const front = race.track.at(-6);
      const high = add(add(front.position, scale(front.right, 11 - ease * 14)), vec(0, 9 + ease * 9, 0));
      eye = lerp(high, behind, ease ** 1.6);
      look = slerp(lookRotation(sub(add(me.position, scale(spot.forward, 26)), high)), look, ease ** 2.2);
      fov = FOV;
    } else if (this.sinceEnd > 0) {
      // Drops back and to the side to watch them go.
      this.sinceEnd += seconds;
      const t = clamp(this.sinceEnd / 2.4, 0, 1);
      const ease = t * t * (3 - 2 * t);
      const angle = ease * 2.4 + (this.calm ? 0 : this.sinceEnd * 0.12);
      eye = add(me.position, turnedBy(vec(Math.sin(angle) * 15, 4.3 + ease * 1.5, -Math.cos(angle) * 15)));
      look = slerp(look, lookRotation(sub(add(me.position, vec(0, 1, 0)), eye)), ease);
      fov = FOV + 0.3 * rush * (1 - ease);
    }
    if (isFalling(racer)) {
      // Stays where it was, and watches it go.
      eye = this.eye;
      look = this.look = slerp(lookRotation(sub(me.position, eye)), this.look, Math.exp(-seconds / 0.12));
      fov = FOV;
    }
    this.shake = Math.max(0, this.shake - seconds * 2.2);
    if (!this.calm) {
      const jolt = this.shake ** 2 * 0.9 + (racer.boosting ? 0.045 : 0) + rush * 0.014 + (racer.scrape > 0 ? 0.05 : 0);
      eye = add(eye, turnedBy(vec(Math.sin(this.time * 71) * jolt, Math.sin(this.time * 83 + 1) * jolt, 0)));
    }
    this.eye = eye;
    this.fov = approach(this.fov, fov, 0.16, seconds);
    this.camera.fov = this.fov;
    this.camera.position = toVector(this.eye);
    this.camera.rotationQuaternion!.copyFromFloats(look.x, look.y, look.z, look.w);
    const way = scale(spot.forward, 1);
    this.dust.setVector3('going', toVector(way));
    this.dust.setVector3('aside', toVector(spot.right));
    this.dust.setFloat('stretch', 0.05 + speed * (racer.boosting ? 4.2 : 2.4));
    this.dust.setFloat('strength', this.calm ? 0.12 : clamp(speed * 0.4 - 0.08, 0, 0.42));
  }

  private buildTrails(): [Mesh, Float32Array] {
    const { pieces } = TRAIL;
    const kit = new Kit();
    const none = vec();
    // One face for each piece of each of the two trails of each racer. They are moved every frame.
    for (const { entrant } of this.drawn) for (const _ of [-1, 1]) for (let i = 0; i < pieces - 1; i++) {
      kit.face([none, none, none, none], entrant.trim, 1, [-1, 0, 1, 0, 1, 1, -1, 1]);
    }
    const mesh = kit.build('race-trails', this.scene);
    const places = new Float32Array(mesh.getTotalVertices() * 3);
    mesh.setVerticesData(VertexBuffer.PositionKind, places, true);
    // They fade towards the end.
    const colours = mesh.getVerticesData(VertexBuffer.ColorKind)!;
    for (let v = 0; v < colours.length / 4; v++) {
      const piece = Math.floor(v / 4) % (pieces - 1);
      const end = v % 4 > 1 ? 1 : 0;
      colours[v * 4 + 3] = (1 - (piece + end) / (pieces - 1)) ** 1.6;
    }
    mesh.setVerticesData(VertexBuffer.ColorKind, colours);
    mesh.hasVertexAlpha = true;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.material = this.paints.glow('trail', 0.5);
    return [mesh, places];
  }

  private updateTrails(seconds: number): void {
    this.trailIn -= seconds;
    const add_ = this.trailIn <= 0;
    if (add_) this.trailIn = TRAIL.every;
    let v = 0;
    const put = (p: Vec3): void => {
      this.trailPlaces[v++] = p.x;
      this.trailPlaces[v++] = p.y;
      this.trailPlaces[v++] = p.z;
    };
    for (const d of this.drawn) {
      if (d.entrant.out) {
        for (let i = 0; i < (TRAIL.pieces - 1) * 8; i++) put(d.position);
        continue;
      }
      const q = d.model.root.rotationQuaternion!;
      const tails = [-1, 1].map((side) => add(d.position, rotate(q, vec(side * 2.55, 1.35, -4.6))));
      if (add_ || d.trail.length === 0) {
        d.trail.unshift(...tails);
        d.trail.length = Math.min(d.trail.length, TRAIL.pieces * 2);
      }
      const wide = scale(d.sideways, 0.16);
      for (const side of [0, 1]) for (let i = 0; i < TRAIL.pieces - 1; i++) {
        const near = i === 0 ? tails[side]! : (d.trail[i * 2 + side] ?? d.trail.at(side - 2)!);
        const far = d.trail[(i + 1) * 2 + side] ?? d.trail.at(side - 2)!;
        put(sub(near, wide));
        put(add(near, wide));
        put(add(far, wide));
        put(sub(far, wide));
      }
    }
    this.trails.updateVerticesData(VertexBuffer.PositionKind, this.trailPlaces);
  }

  private buildBeams(hex: string): { mesh: Mesh; places: Float32Array } {
    const kit = new Kit();
    for (let i = 0; i < this.drawn.length * 2; i++) kit.face([vec(), vec(), vec(), vec()], hex, 1, [-1, 0, 1, 0, 1, 1.5, -1, 1.5]);
    const mesh = kit.build('race-beams', this.scene);
    const places = new Float32Array(mesh.getTotalVertices() * 3);
    mesh.setVerticesData(VertexBuffer.PositionKind, places, true);
    mesh.hasVertexAlpha = true;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.material = this.paints.glow('pour', 0.85);
    return { mesh, places };
  }

  private updateBeams(): void {
    const { beams, race } = this;
    if (!beams) return;
    beams.places.fill(0);
    const { holding, quarry } = race.chase!;
    const to = this.drawn.find((d) => d.entrant === quarry)!.position;
    let v = 0;
    for (const { entrant, position, model, sideways } of this.drawn) {
      if (!holding.includes(entrant)) continue;
      const q = model.root.rotationQuaternion!;
      const nose = add(position, rotate(q, vec(0, 0.2, 4.4)));
      // Narrow where it leaves, and wide where it holds on.
      for (const wide of [sideways, rotate(q, vec(0, 1, 0))]) for (const p of [sub(nose, scale(wide, 0.4)), add(nose, scale(wide, 0.4)), add(to, scale(wide, 3.2)), sub(to, scale(wide, 3.2))]) {
        beams.places[v++] = p.x;
        beams.places[v++] = p.y;
        beams.places[v++] = p.z;
      }
    }
    beams.mesh.updateVerticesData(VertexBuffer.PositionKind, beams.places);
  }

  private buildDust(): ShaderMaterial {
    const COUNT = 420;
    const [positions, uvs, indices]: number[][] = [[], [], []];
    for (let i = 0; i < COUNT; i++) {
      const at = [Math.random(), Math.random(), Math.random()];
      for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]] as const) {
        positions!.push(...at);
        uvs!.push(u, v);
      }
      indices!.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    const mesh = new Mesh('race-dust', this.scene);
    const data = new VertexData();
    Object.assign(data, { positions, uvs, indices });
    data.applyToMesh(mesh);
    mesh.alwaysSelectAsActiveMesh = true;
    const material = this.paints.dust();
    mesh.material = material;
    return material;
  }

  private buildSparks(): Mesh {
    const kit = new Kit();
    for (let i = 0; i < SPARKS; i++) kit.face([vec(), vec(), vec(), vec()], '#ffc36b', 1, [-1, 0, 1, 0, 1, 1, -1, 1]);
    const mesh = kit.build('race-sparks', this.scene);
    mesh.setVerticesData(VertexBuffer.PositionKind, this.sparkPlaces, true);
    mesh.hasVertexAlpha = true;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.material = this.paints.glow('trail', 2.4);
    return mesh;
  }

  /** From the wall it touches, or out of its engines. */
  private throwSparks(d: Drawn, count: number, engines = false): void {
    const { racer } = d.entrant;
    const spot = this.race.track.at(racer.travelled);
    const side = engines ? 0 : racer.side;
    const from = add(d.position, engines ? rotate(d.model.root.rotationQuaternion!, vec(0, 0, -4.6)) : scale(spot.right, side * 2.9));
    for (let i = 0; i < count; i++) {
      if (this.sparks.length >= SPARKS) this.sparks.shift();
      const r = (): number => Math.random() - 0.5;
      const velocity = add(add(scale(spot.forward, racer.along * (0.45 + Math.random() * 0.5)), scale(spot.right, engines ? r() * 40 : -side * Math.random() * 26)), add(scale(spot.up, Math.random() * 22), vec(r() * 12, r() * 8, r() * 12)));
      this.sparks.push({ position: add(from, vec(r() * 2, r(), r() * 2)), velocity, left: 0.25 + Math.random() * 0.45 });
    }
  }

  private updateSparks(seconds: number): void {
    for (const { entrant } of this.drawn) if (entrant.racer.scrape > 0.96 && !this.calm) this.throwSparks(this.drawn.find((d) => d.entrant === entrant)!, 1);
    this.sparkPlaces.fill(0);
    let v = 0;
    for (const s of this.sparks) {
      s.left -= seconds;
      s.velocity = add(approachVec(s.velocity, vec(), 1.2, seconds), vec(0, -46 * seconds, 0));
      s.position = add(s.position, scale(s.velocity, seconds));
      if (s.left <= 0) continue;
      const tail = sub(s.position, scale(s.velocity, 0.022));
      const w = normalize(sub(s.position, this.eye));
      const wide = scale(vec(w.z, 0, -w.x), 0.07);
      for (const p of [sub(s.position, wide), add(s.position, wide), add(tail, wide), sub(tail, wide)]) {
        this.sparkPlaces[v++] = p.x;
        this.sparkPlaces[v++] = p.y;
        this.sparkPlaces[v++] = p.z;
      }
    }
    while (this.sparks.length > 0 && this.sparks[0]!.left <= 0) this.sparks.shift();
    this.sparkMesh.updateVerticesData(VertexBuffer.PositionKind, this.sparkPlaces);
  }
}
