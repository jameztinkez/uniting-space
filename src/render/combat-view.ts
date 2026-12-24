import { factionOf, isOutlaw } from '../sim/factions';
import { DUEL_COLOURS } from './styles';
import { rivalShip } from '../sim/duel';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { FresnelParameters } from '@babylonjs/core/Materials/fresnelParameters';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { type Vec3, add, clamp, length, lookRotation, rotate, scale, slerp, sub, vec } from '../sim/math';
import { EMP_RANGE, raisedShield } from '../sim/gear';
import { coastDown } from '../sim/ship';
import { targets } from '../sim/combat';
import { carriedBy } from '../sim/comets';
import type { World, WorldEvent } from '../sim/world';
import type { Frame } from './frame';
import { buildRaider, outlawShip } from './fleet';
import { type RaiderPaint, type ShipModel, buildCrate, buildMine, glow, raiderPaint } from './models';

const MAX_BOLTS = 240;
const MAX_TORPEDOES = 12;
const MAX_FLASHES = 90;
const MAX_LOOSE = 32;

/** A glow that grows and fades. Kept relative to the player so it holds steady at any speed. */
interface Flash {
  offset: Vec3;
  velocity: Vec3;
  age: number;
  life: number;
  size: number;
  colour: FlashColour;
}

type FlashColour = 'fire' | 'spark' | 'shield';
const FLASH_COLOURS: Record<FlashColour, string> = { fire: '#ff9a4a', spark: '#ffd9a0', shield: '#6fb4ff' };

/** Many copies of one shape, drawn in a single call. */
class Copies {
  private readonly matrices: Float32Array;

  constructor(private readonly mesh: Mesh, private readonly size: Vector3, private readonly max: number) {
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.matrices = new Float32Array(max * 16);
    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
  }

  draw(items: { offset: Vec3; heading: Vec3 }[]): void {
    const shown = items.slice(-this.max);
    this.mesh.isVisible = shown.length > 0;
    shown.forEach(({ offset, heading }, i) => {
      const q = lookRotation(heading);
      Matrix.ComposeToRef(
        this.size,
        new Quaternion(q.x, q.y, q.z, q.w),
        new Vector3(offset.x, offset.y, offset.z),
        scratch,
      );
      scratch.copyToArray(this.matrices, i * 16);
    });
    this.mesh.thinInstanceCount = shown.length;
    this.mesh.thinInstanceBufferUpdated('matrix');
  }
}
const scratch = new Matrix();

/** Glowing bolts, stretched along the way they fly. */
const streaks = (scene: Scene, name: string, colour: string, size: Vector3, max: number): Copies => {
  const mesh = CreateBox(name, { size: 1 }, scene);
  mesh.material = glow(scene, name, colour);
  return new Copies(mesh, size, max);
};

/** Raiders, shots, explosions and the scanner pulse. */
export class CombatView {
  private readonly raiders = new Map<string, ShipModel>();
  private readonly playerBolts: Copies;
  private readonly raiderBolts: Copies;
  private readonly ringBolts: Copies;
  private readonly torpedoes: Copies;
  private readonly flashes: Flash[] = [];
  private readonly flashMaterials: Record<FlashColour, StandardMaterial>;
  private readonly flashMeshes: Mesh[];
  private readonly pulse: Mesh;
  private readonly crates: Copies;
  private readonly mines: Record<'player' | 'raider', Copies>;
  private readonly beam: Mesh;
  private readonly beamMaterials: Record<'mining' | 'tractor', StandardMaterial>;
  private sparkIn = 0;
  private crackleIn = 0;
  private pulseAge = Infinity;
  private readonly aegis: Mesh;
  private readonly emp: Mesh;
  private empAge = Infinity;
  private time = 0;

  constructor(scene: Scene, world: World) {
    const colours = new Map<string | null, RaiderPaint>();
    for (const raider of world.raiders) {
      const def = factionOf(world, raider.faction);
      const colour = raider.role ? DUEL_COLOURS[raider.role] : isOutlaw(def) ? null : def!.colour;
      const theme = def?.theme;
      if (!colours.has(colour)) colours.set(colour, raiderPaint(scene, colour, theme));
      const model = buildRaider(scene, raider.id, colours.get(colour)!, theme ?? (colour === null ? outlawShip(raider.id) : undefined));
      model.root.rotationQuaternion = Quaternion.Identity();
      this.raiders.set(raider.id, model);
    }
    this.playerBolts = streaks(scene, 'bolt-player', '#7fd4ff', new Vector3(0.45, 0.45, 20), MAX_BOLTS);
    this.raiderBolts = streaks(scene, 'bolt-raider', '#ff5540', new Vector3(0.45, 0.45, 15), MAX_BOLTS);
    this.ringBolts = streaks(scene, 'bolt-ring', '#6dffb8', new Vector3(0.8, 0.8, 30), MAX_BOLTS);
    this.torpedoes = streaks(scene, 'torpedo', '#ffe2b0', new Vector3(1.1, 1.1, 7), MAX_TORPEDOES);

    const spot = softSpot(scene);
    const flashMaterial = (colour: FlashColour): StandardMaterial => {
      const material = glow(scene, `flash-${colour}`, FLASH_COLOURS[colour]);
      material.opacityTexture = spot;
      material.alphaMode = Constants.ALPHA_ADD;
      material.disableDepthWrite = true;
      return material;
    };
    this.flashMaterials = { fire: flashMaterial('fire'), spark: flashMaterial('spark'), shield: flashMaterial('shield') };
    this.flashMeshes = Array.from({ length: MAX_FLASHES }, (_, i) => {
      const plane = CreatePlane(`flash-${i}`, { size: 1 }, scene);
      plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
      plane.isVisible = false;
      return plane;
    });

    this.crates = new Copies(buildCrate(scene), Vector3.One(), MAX_LOOSE);
    this.mines = {
      player: new Copies(buildMine(scene, 'mine-player', '#1d4f80'), Vector3.One(), MAX_LOOSE),
      raider: new Copies(buildMine(scene, 'mine-raider', '#a02818'), Vector3.One(), MAX_LOOSE),
    };

    this.beam = CreateBox('mining-beam', { size: 1 }, scene);
    this.beamMaterials = { mining: glow(scene, 'mining-beam', '#ffc76a'), tractor: glow(scene, 'tractor-beam', '#7fd4ff') };
    this.beam.material = this.beamMaterials.mining;
    this.beam.alwaysSelectAsActiveMesh = true;
    this.beam.rotationQuaternion = Quaternion.Identity();
    this.beam.isVisible = false;

    this.pulse = CreateTorus('scan-pulse', { diameter: 2, thickness: 0.012, tessellation: 96 }, scene);
    const pulseMaterial = glow(scene, 'scan-pulse', '#8fb4ff');
    pulseMaterial.alphaMode = Constants.ALPHA_ADD;
    pulseMaterial.alpha = 0.99;
    this.pulse.material = pulseMaterial;
    this.pulse.isVisible = false;

    this.aegis = CreateSphere('aegis', { diameter: 2, segments: 24 }, scene);
    const aegisMaterial = glow(scene, 'aegis', '#8fd0ff');
    // Bright at the rim and clear in the middle, so it never hides what is behind it.
    aegisMaterial.emissiveFresnelParameters = new FresnelParameters({
      bias: 0.02, power: 3.4, leftColor: Color3.White(), rightColor: Color3.Black(),
    });
    aegisMaterial.alphaMode = Constants.ALPHA_ADD;
    aegisMaterial.alpha = 0.99;
    this.aegis.material = aegisMaterial;
    this.aegis.isVisible = false;

    this.emp = CreateTorus('emp-pulse', { diameter: 2, thickness: 0.07, tessellation: 72 }, scene);
    const empMaterial = glow(scene, 'emp-pulse', '#b9a4ff');
    empMaterial.alphaMode = Constants.ALPHA_ADD;
    empMaterial.alpha = 0.99;
    this.emp.material = empMaterial;
    this.emp.alwaysSelectAsActiveMesh = true;
    this.emp.isVisible = false;
  }

  react(event: WorldEvent, world: World): void {
    const relative = (p: Vec3): Vec3 => sub(p, world.ship.position);
    if (event.type === 'scan') this.pulseAge = 0;
    if (event.type === 'gear' && event.id === 'emp' && event.phase === 'cooling') {
      this.empAge = 0;
      this.flash(vec(), world.ship.velocity, 'shield', 110, 0.45);
    }
    if (event.type === 'gear' && event.id === 'slingshot' && event.phase === 'cooling') {
      for (let i = 0; i < 10; i++) {
        const way = vec(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
        this.flash(scale(way, 20), add(world.ship.velocity, scale(way, 260)), 'shield', 30 + Math.random() * 30, 0.5);
      }
    }
    if (event.type === 'hit') {
      const shield = event.layer === 'shield';
      // Smaller on the player's own ship, which sits right in front of the camera.
      const size = (shield ? 26 : 14) * (event.onPlayer ? 0.6 : 1);
      this.flash(relative(event.position), event.velocity, shield ? 'shield' : 'spark', size, 0.22);
    }
    if (event.type === 'duel' && ['begun', 'won', 'fled'].includes(event.phase)) {
      // Ships that come and go do it with a flash.
      const crew = event.phase === 'begun' ? world.raiders.filter((r) => r.alive && r.role && r.role !== 'rival') : [rivalShip(world)!];
      for (const { position, velocity } of crew) this.flash(relative(position), velocity, 'shield', 90, 0.5);
    }
    if (event.type === 'fizzled') this.flash(relative(event.position), vec(), 'shield', 46, 0.35);
    if (event.type === 'shatter') {
      // Bits of glass, going everywhere.
      for (let i = 0; i < 16; i++) {
        const way = vec(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
        this.flash(relative(event.position), add(event.velocity, scale(way, 130)), 'shield', 5 + Math.random() * 13, 0.5 + Math.random() * 0.7);
      }
    }
    if (event.type === 'explosion') {
      const at = relative(event.position);
      this.flash(at, event.velocity, 'spark', event.size * 2.4, 0.3);
      for (let i = 0; i < 12; i++) {
        const way = vec(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
        this.flash(
          at, add(event.velocity, scale(way, event.size * 2.6)), i % 3 === 0 ? 'spark' : 'fire',
          event.size * (0.4 + Math.random() * 0.8), 0.7 + Math.random() * 0.9,
        );
      }
    }
  }

  draw(frame: Frame, seconds: number): void {
    const { world } = frame;
    this.time += seconds;
    for (const raider of world.raiders) {
      const model = this.raiders.get(raider.id)!;
      model.root.setEnabled(raider.alive);
      if (!raider.alive) continue;
      const at = frame.offsetOf(raider);
      model.root.position.set(at.x, at.y, at.z);
      const q = slerp(raider.previousOrientation, raider.orientation, frame.blend);
      model.root.rotationQuaternion!.set(q.x, q.y, q.z, q.w);
      model.setThrust(clamp(length(raider.drift) / 200, 0.3, 1.6), Math.sin(this.time * 41 + raider.phase));
    }

    const streak = (shot: World['bolts'][number] | World['torpedoes'][number]) => ({
      offset: frame.offsetOf(shot),
      heading: shot.own,
    });
    this.playerBolts.draw(world.bolts.filter((b) => b.from === 'player').map(streak));
    this.raiderBolts.draw(world.bolts.filter((b) => b.from === 'raider').map(streak));
    this.ringBolts.draw(world.bolts.filter((b) => b.from === 'ring').map(streak));
    this.torpedoes.draw(world.torpedoes.map(streak));
    const tumbling = (thing: World['crates'][number] | World['mines'][number], i: number) => ({
      offset: frame.offsetOf(thing),
      heading: vec(Math.cos(this.time * 0.6 + i), Math.sin(this.time * 0.43 + i * 2) * 0.7, Math.sin(this.time * 0.6 + i)),
    });
    this.crates.draw(world.crates.map(tumbling));
    for (const from of ['player', 'raider'] as const) this.mines[from].draw(world.mines.filter((m) => m.from === from).map(tumbling));

    this.drawGear(world, seconds);
    this.drawBeam(frame, seconds);
    this.drawFlashes(world, seconds);
    this.pulseAge += seconds;
    const spread = this.pulseAge / 1.3;
    this.pulse.isVisible = spread < 1;
    if (spread < 1) {
      const radius = 20 + 2600 * spread ** 1.6;
      this.pulse.scaling.set(radius, radius, radius);
      this.pulse.visibility = (1 - spread) * 0.8;
    }
  }

  private drawGear(world: World, seconds: number): void {
    const up = raisedShield(world);
    const left = up ? world.gear.timers[up].left : 0;
    this.aegis.isVisible = up !== null && world.relaunchIn <= 0 && !world.docked;
    this.aegis.scaling.setAll(13 + 0.25 * Math.sin(this.time * 3));
    // Flickers in its last seconds, as a warning.
    this.aegis.visibility = left < 6 && Math.sin(this.time * 16) < 0 ? 0.15 : 0.7;

    this.empAge += seconds;
    const spread = this.empAge / 0.7;
    this.emp.isVisible = spread < 1;
    this.emp.scaling.setAll(20 + EMP_RANGE * spread ** 1.4);
    this.emp.visibility = Math.max(0, 1 - spread) ** 0.7;
    this.crackleIn -= seconds;
    if (this.crackleIn > 0) return;
    this.crackleIn = 0.12;
    for (const raider of targets(world)) {
      if (!raider.alive || raider.stunnedFor <= 0) continue;
      const way = vec(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
      this.flash(add(sub(raider.position, world.ship.position), scale(way, 14)), raider.velocity, 'shield', 7 + Math.random() * 8, 0.16);
    }
  }

  private drawBeam(frame: Frame, seconds: number): void {
    const { mining, tractor } = frame.world;
    const crate = tractor.active ? tractor.target : null;
    const point = crate ? frame.offsetOf(crate) : mining.active && mining.target
      // Riding along with a comet, it keeps its place beside the ship.
      ? frame.world.ride ? sub(mining.target.point, frame.world.ship.position) : frame.offsetTo(mining.target.point)
      : null;
    this.beam.isVisible = point !== null;
    if (!point) return;
    this.beam.material = this.beamMaterials[crate ? 'tractor' : 'mining'];
    const nose = rotate(frame.orientation, vec(0, -1.6, 7));
    const end = point;
    const line = sub(end, nose);
    const middle = add(nose, scale(line, 0.5));
    const width = 0.35 + 0.12 * Math.sin(this.time * 70);
    this.beam.position.set(middle.x, middle.y, middle.z);
    this.beam.scaling.set(width, width, length(line));
    const q = lookRotation(line);
    this.beam.rotationQuaternion!.set(q.x, q.y, q.z, q.w);
    this.sparkIn -= seconds;
    if (crate || this.sparkIn > 0) return;
    this.sparkIn = 0.06;
    const way = vec(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
    this.flash(end, add(scale(way, 60), carriedBy(frame.world)), Math.random() < 0.4 ? 'spark' : 'fire', 6 + Math.random() * 9, 0.35);
  }

  private flash(offset: Vec3, velocity: Vec3, colour: FlashColour, size: number, life: number): void {
    if (this.flashes.length >= MAX_FLASHES) this.flashes.shift();
    this.flashes.push({ offset, velocity, colour, size, life, age: 0 });
  }

  private drawFlashes(world: World, seconds: number): void {
    const { stats, ship } = world;
    for (const f of this.flashes) {
      f.age += seconds;
      const speed = length(f.velocity);
      if (speed > stats.thrusterSpeed) {
        f.velocity = scale(f.velocity, coastDown(speed, stats.thrusterSpeed, stats.coastDrag, seconds) / speed);
      }
      f.offset = add(f.offset, scale(sub(f.velocity, ship.velocity), seconds));
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      if (this.flashes[i]!.age >= this.flashes[i]!.life) this.flashes.splice(i, 1);
    }
    this.flashMeshes.forEach((mesh, i) => {
      const f = this.flashes[i];
      mesh.isVisible = f !== undefined;
      if (!f) return;
      const t = f.age / f.life;
      mesh.material = this.flashMaterials[f.colour];
      mesh.position.set(f.offset.x, f.offset.y, f.offset.z);
      mesh.scaling.setAll(f.size * (0.45 + 0.55 * Math.sqrt(t)));
      mesh.visibility = (1 - t) ** 1.5;
    });
  }
}

const softSpot = (scene: Scene): DynamicTexture => {
  const size = 128;
  const texture = new DynamicTexture('spot', size, scene, true);
  const context = texture.getContext();
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
  gradient.addColorStop(0.3, 'rgba(255, 255, 255, 0.65)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  texture.update();
  texture.hasAlpha = true;
  return texture;
};
