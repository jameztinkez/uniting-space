import '@babylonjs/core/Meshes/thinInstanceMesh';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { SpotLight } from '@babylonjs/core/Lights/spotLight';
import type { Material } from '@babylonjs/core/Materials/material';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { Scene } from '@babylonjs/core/scene';
import { type Quat, type Vec3, add, approach, clamp, fromRotationVector, length, lookRotation, mul, scale, slerp, sub, vec, rotate, normalize } from '../sim/math';
import { GEAR_TIMES, isCloaking } from '../sim/gear';
import type { Loadout } from '../sim/parts';
import type { ShipState } from '../sim/ship';
import { type HollowPlace, isHollow } from '../sim/shell';
import { type PlanetDef, type SphereDef, type SystemDef, toVec } from '../sim/system';
import { type Place, ROCK_VARIANTS, type Rock, type World, type WorldEvent } from '../sim/world';
import { Dust, buildSky } from './backdrop';
import { Clouds } from './clouds';
import { SeaLife } from './sea';
import { CombatView } from './combat-view';
import type { Frame } from './frame';
import { type PlayerShip, buildShip } from './ship-model';
import { FreighterModel } from './freighter';
import { buildHulk, buildTooth, buildRock, buildWreckage, glow, paint } from './models';
import { BUBBLE_RADIUS } from '../sim/bubble';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { Carve } from '../sim/carved';
import { atmosphereMaterial, bubbleMaterial, wormholeMaterial } from './shaders';
import type { Pixels, SystemPainting } from './painting';
import { CometModel } from './comet';
import { DerelictModel } from './derelict';
import { FortressModel } from './fortress';
import { RuinModel } from './ruin';
import { BirdModel } from './bird';
import { GroundView } from './ground';
import { WormModel } from './worm';
import { SecretModel } from './secret';
import { GateModel } from './gate';
import { gale } from '../sim/storms';
import { HoleModel } from './hole';
import { RingModel } from './ring';
import { buildSphere } from './sphere';
import { tunnelsAround } from '../sim/carved';
import { buildCarved } from './carved';
import { TrainModel } from './train';
import { type Tap, beatAt, isBeating } from '../sim/stars';
import { calmOf } from '../sim/stories';
import { slipAt } from '../sim/slip';
import { MirrorModel } from './mirror';
import { isSharpScreen } from './engine';
import { LotusModel } from './lotus';
import { AHEAD, type Look } from '../ui/steering';
import { StreamModel } from './stream';
import { buildStarWorks } from './star-works';
import { buildStationOf } from './station';
import { STYLES } from './styles';
import { Surface } from './surface';
import { noiseTexture, ringTexture, sphereTexture } from './textures';

const NORMAL_FOV = 0.95;
/** Rounder balls have more pieces to draw. Each is for one that looks smaller than this many pixels from its middle to its rim, which hides the corners. */
const BALLS = [{ segments: 48, under: 600 }, { segments: 24, under: 140 }] as const;
/** How much glow to draw, and on phones, where it costs far more than it adds. */
const GLOW = { usual: { kernel: 72, scale: 0.5 }, phone: { kernel: 36, scale: 0.25 } } as const;
const WARP_FOV = 1.4;
const CAMERA_LAG = 0.16;
/** How closely the view follows the mouse while looking around, and how it swings back behind the ship. */
const LOOK_LAG = 0.07;
const LOOK_BACK = 0.22;
/** The same angle, between half a turn left and half a turn right. */
const wrap = (angle: number): number => angle - Math.round(angle / (Math.PI * 2)) * Math.PI * 2;
/** Below this width the station's screen covers the view. This and its size match the stylesheet. */
const DOCK_NARROW = 1000;
/** How fast a solar storm seems to blow past. */
const GALE_SPEED = 2600;
const SUNLIGHT = 1.25;
/** How fast ice blows down the tail of a comet, past a ship riding along. */
const FLECK_SPEED = 260;
/** The light that reaches everything, from the stars. */
const SHADE = new Color3(0.09, 0.1, 0.15);
const UNDERSIDE = new Color3(0.05, 0.05, 0.09);
const CORE_GLOW = new Color3(0.62, 0.3, 0.14);
/** How far the ship's own light carries. */
const HEADLIGHT_REACH = 9000;
const CAMERA_OFFSET = new Vector3(0, 7.5, -44);

const AIR: Record<PlanetDef['kind'], { colour: string; depth: number }> = {
  terran: { colour: '#5aa0ff', depth: 0.045 },
  desert: { colour: '#e0a070', depth: 0.03 },
  ice: { colour: '#a0d0f0', depth: 0.025 },
  lava: { colour: '#ff6030', depth: 0.03 },
  cloud: { colour: '#ffd0e4', depth: 0.05 },
  gas: { colour: '#e8c090', depth: 0.03 },
};

/** How far the cloak has taken hold, 0 to 1. */
const cloakAmount = ({ gear }: World): number => {
  const { phase, left } = gear.timers.cloak;
  return phase === 'active' ? 1 : phase === 'engaging' ? 1 - left / GEAR_TIMES.cloak.engaging : 0;
};

/** Where something appears on screen, in CSS pixels. */
export interface ScreenPoint {
  x: number;
  y: number;
  /** False when it is outside the view; x and y then only give a direction from the centre. */
  visible: boolean;
}

/** Pulls a ball into the shape of a heart, point down, facing along Z. */
const shapeHeart = (ball: Mesh, radius: number): void => {
  const points = ball.getVerticesData(VertexBuffer.PositionKind)!;
  for (let i = 0; i < points.length; i += 3) {
    const [x, y, z] = [points[i]! / radius, points[i + 1]! / radius, points[i + 2]! / radius];
    const [out, t] = [Math.hypot(x, y), Math.atan2(x, y)];
    points[i] = radius * out * 0.95 * Math.sin(t) ** 3;
    points[i + 1] = radius * out * ((13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 17 + 0.1);
    points[i + 2] = radius * z * 0.5;
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(points, ball.getIndices(), normals);
  ball.setVerticesData(VertexBuffer.PositionKind, points);
  ball.setVerticesData(VertexBuffer.NormalKind, normals);
};

/** Turns the end of a globe where the middle of an eye is painted to the front. */
const FACING = Quaternion.RotationAxis(Vector3.Right(), -Math.PI / 2);

/**
 * Draws one solar system. The ship always sits at the origin and everything else is placed relative to it,
 * which keeps graphics-card precision high no matter how far the player flies.
 */
export class View {
  private readonly scene: Scene;
  private readonly camera: TargetCamera;
  private readonly sun: PointLight;
  private readonly ambient: HemisphericLight;
  /** The ship's own light, for places the star does not reach. */
  private readonly headlight: SpotLight;
  private ship!: PlayerShip;
  private shownLoadout: Loadout;
  /** Lights the ship while it is docked, so its colours can be seen. */
  private readonly dockLight: HemisphericLight;
  private readonly dust: Dust;
  private readonly combat: CombatView;
  /** Cargo ships and robot rings. */
  private readonly machines: (FreighterModel | TrainModel | RingModel | DerelictModel)[];
  private readonly comets: CometModel[];
  private readonly holes: HoleModel[];
  private readonly gates: GateModel[];
  private readonly fortresses: FortressModel[];
  private readonly ruins: RuinModel[];
  private readonly birds: BirdModel[];
  private readonly worms: WormModel[];
  private readonly secrets: SecretModel[];
  /** Which copy of which shape each rock is drawn as. */
  private readonly rocks = new Map<Rock, { mesh: Mesh; index: number }>();
  /** Bits of ice streaming past in the tail of a comet. */
  private readonly embers: Dust;
  private readonly flecks: Dust;
  private readonly clouds: Clouds;
  private readonly seaLife: SeaLife;
  private readonly anchors: { node: TransformNode; position: Vec3 }[] = [];
  /** Whatever moves by itself on a station, given the time. */
  private readonly tickers: ((time: number) => void)[] = [];
  private readonly spinners: { node: TransformNode; rate: number }[] = [];
  private readonly atmospheres: { material: ShaderMaterial; position: Vec3; airRadius: number; light: boolean }[] = [];
  private readonly wormholes: { material: ShaderMaterial; bubble: ShaderMaterial; place: Place }[] = [];
  /** The land and sky, on the surface of a planet. */
  private readonly land: GroundView | null;
  private readonly start: Vec3;
  private readonly surfaces: Surface[] = [];
  private readonly noise: BaseTexture;
  private readonly effects: DefaultRenderingPipeline;
  private lighter = false;
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private cameraOrientation: Quat;
  private lastPosition: Vec3;
  /** Where the pilot is looking, following the mouse closely but smoothly. */
  private looking: Look = AHEAD;
  private bank = 0;
  private dockAngle = 2.5;
  private thrust = 0;
  private time = 0;
  /** How much of the light of the star gets here. */
  private sunlight = 1;
  /** What shines because the star does, and how brightly when it is off. */
  private readonly shining: { texture: BaseTexture; least: number }[] = [];
  private shown = 1;
  private starId = '';
  private starBody: Mesh | null = null;
  /** Reflections, and how much of each can still be seen. */
  private readonly images: { place: Place; root: TransformNode; shown: number }[] = [];
  private readonly mirrors: MirrorModel[] = [];
  private readonly pictures = new Map<Pixels, Texture>();
  private stream: StreamModel | null = null;
  private lotus: LotusModel | null = null;
  /** Small ones, round the doors that lead to the middle of everything. */
  private readonly doorsteps: LotusModel[] = [];
  /** The fire of a star that was stopped while it blew up. It only flows while time slips. */
  private burst: { root: TransformNode; surfaces: Surface[]; time: number } | null = null;

  /** The size of the picture on the page, read once a frame. Asking in between makes the browser lay the page out each time. */
  private size: { width: number; height: number };

  constructor(
    private readonly engine: Engine,
    private readonly canvas: HTMLCanvasElement,
    world: World,
    private readonly painting: SystemPainting,
  ) {
    this.size = this.measure();
    this.scene = new Scene(engine);
    this.scene.clearColor = new Color4(0.01, 0.012, 0.025, 1);
    this.scene.skipPointerMovePicking = true;
    this.cameraOrientation = world.ship.orientation;
    this.lastPosition = world.ship.position;

    this.camera = new TargetCamera('chase', Vector3.Zero(), this.scene);
    this.camera.rotationQuaternion = Quaternion.Identity();
    this.camera.minZ = 1;
    this.camera.maxZ = 700_000;
    this.camera.fov = NORMAL_FOV;

    const { star } = world.def;
    this.sun = new PointLight('sun', Vector3.Zero(), this.scene);
    this.sun.diffuse = Color3.Lerp(Color3.FromHexString(star.colour), Color3.White(), star.look === 'heart' ? 0.88 : 0.6);
    this.sun.intensity = SUNLIGHT;
    const ambient = (this.ambient = new HemisphericLight('ambient', Vector3.Up(), this.scene));
    ambient.diffuse = SHADE.clone();
    ambient.groundColor = UNDERSIDE.clone();
    ambient.specular = Color3.Black();

    this.noise = noiseTexture(this.scene);
    const nebula = sphereTexture(this.scene, painting.nebula);
    this.land = world.ground && new GroundView(this.scene, world.ground, this.noise);
    this.start = world.ship.position;
    const sky = this.land ? [this.land.dome] : buildSky(this.scene, world.def.sky, nebula, 1 / engine.getHardwareScalingLevel());
    if (this.land) {
      // By day the light comes from everywhere, and the sun is a point in the sky too far away to reach.
      this.anchor('sun', toVec(world.def.star.position));
      this.sun.diffuse = Color3.FromHexString(this.land.look.sun);
      ambient.diffuse = Color3.FromHexString(this.land.look.horizon).scale(0.8);
      ambient.groundColor = Color3.Lerp(Color3.FromHexString(this.land.look.low), Color3.FromHexString(this.land.look.horizon), 0.4).scale(0.55);
    } else if (star.look === 'dead') this.buildEmber(star);
    else if (star.look === 'burst') this.buildBurst(star);
    else {
      this.starId = star.id;
      this.buildStar(star, 11);
      const turn = buildStarWorks(this.scene, star, this.anchors[0]!.node);
      if (turn) this.tickers.push(turn);
      if (star.look === 'lotus') {
        const starOf = (id: string | undefined): string => world.network.find((s) => s.id === id)?.star.colour ?? star.colour;
        this.lotus = new LotusModel(this.scene, star.radius, world.def.wormholes.map((w) => ({ to: sub(toVec(w.position), toVec(star.position)), colour: starOf(w.leadsTo?.system) })), this.anchors[0]!.node);
      }
      const end = star.tap && world.places.find((p) => p.id === star.tap!.to);
      if (end) {
        this.stream = new StreamModel(this.scene, toVec(star.position), end.position, star.radius, star.colour);
        this.anchors.push({ node: this.stream.root, position: toVec(star.position) });
      }
    }
    this.headlight = new SpotLight('headlight', Vector3.Zero(), Vector3.Forward(), 1.9, 7, this.scene);
    this.headlight.diffuse = new Color3(1, 0.95, 0.84);
    this.headlight.range = HEADLIGHT_REACH;
    this.headlight.intensity = 0;
    for (const planet of world.def.planets) this.buildPlanet(planet);
    for (const place of world.places) if (place.image) this.buildImage(place, world.def);
    for (const mirror of world.def.mirrors) {
      const model = new MirrorModel(this.scene, mirror, this.sun, toVec(star.position));
      this.mirrors.push(model);
      this.anchors.push({ node: model.root, position: model.position });
    }
    for (const sphere of world.def.spheres) this.buildSphere(sphere, world);
    for (const { id, made, colour } of world.def.warrens) {
      const { position, radius, carve } = world.places.find((p) => p.id === id)!;
      const root = this.anchor(id, position);
      const { mesh, surface } = buildCarved(this.scene, id, painting.shapes.get(id)!, made === 'rock' ? 'cinder' : made, colour, this.noise);
      mesh.parent = root;
      this.surfaces.push(surface);
      if (made === 'flesh') this.buildLips(id, carve!, root, mesh.material!);
      if (made === 'plasma') this.buildAir(id, radius, 0.06, colour, root, true);
    }
    for (const place of world.places) {
      if (place.kind === 'station' || place.image?.kind === 'station') {
        const { design, faction } = world.def.stations.find((s) => s.id === (place.image?.of ?? place.id))!;
        const owner = world.def.factions.find((f) => f.id === faction);
        const { root, surfaces, spins, tick } = buildStationOf(this.scene, place.id, design, this.noise, owner?.theme ?? world.def.theme, owner?.colour);
        this.anchors.push({ node: root, position: place.position });
        if (place.image) this.images.push({ place, root, shown: 1 });
        this.surfaces.push(...surfaces);
        const { x, y, z, w } = place.orientation;
        if (tick) this.tickers.push(tick);
        if (spins) this.spinners.push({ node: root, rate: 0.05 });
        else root.rotationQuaternion = new Quaternion(x, y, z, w);
      }
      if (place.kind === 'wormhole') this.buildWormhole(place, world.network);
    }
    this.machines = [
      ...world.freighters.map((f) => new FreighterModel(this.scene, f, this.noise)),
      ...world.trains.map((t) => new TrainModel(this.scene, t, this.noise)),
      ...world.rings.map((r) => new RingModel(this.scene, r, this.noise)),
      ...world.derelicts.map((d) => new DerelictModel(this.scene, d, this.noise)),
    ];
    for (const { surfaces } of this.machines) this.surfaces.push(...surfaces);
    this.comets = world.comets.map((c) => new CometModel(this.scene, c, this.noise, this.calm));
    for (const { surfaces } of this.comets) this.surfaces.push(...surfaces);
    this.holes = world.def.holes.map((def) => new HoleModel(this.scene, world.places.find((p) => p.id === def.id)!, def, this.noise, nebula, this.calm));
    this.gates = world.places.filter((p) => p.kind === 'wormhole' && p.hull).map((p) => new GateModel(this.scene, p, this.noise));
    for (const { surfaces } of this.gates) this.surfaces.push(...surfaces);
    this.fortresses = world.fortresses.map((f) => new FortressModel(this.scene, f, this.noise));
    for (const { surfaces } of this.fortresses) this.surfaces.push(...surfaces);
    this.ruins = world.ruins.map((r) => new RuinModel(this.scene, r, this.noise));
    for (const { surfaces } of this.ruins) this.surfaces.push(...surfaces);
    this.birds = world.birds.map((b) => new BirdModel(this.scene, b, this.noise));
    for (const { surfaces } of this.birds) this.surfaces.push(...surfaces);
    this.worms = world.worms.map((w) => new WormModel(this.scene, w, this.noise));
    for (const { surfaces } of this.worms) this.surfaces.push(...surfaces);
    this.secrets = world.secrets.map((s) => new SecretModel(this.scene, s));
    this.buildFields(world);
    this.dockLight = new HemisphericLight('dock', new Vector3(0.3, 1, -0.4), this.scene);
    this.dockLight.intensity = 0.6;
    this.dockLight.groundColor = new Color3(0.35, 0.35, 0.42);
    this.dockLight.setEnabled(false);
    this.dust = new Dust(this.scene, 'dust', world.ground?.def.kind === 'ice' ? [1, 1, 1] : world.ground?.def.kind === 'lava' ? [1, 0.55, 0.2] : world.def.theme ? STYLES[world.def.theme].dust : undefined);
    this.flecks = new Dust(this.scene, 'flecks', [0.75, 0.95, 1]);
    this.embers = new Dust(this.scene, 'embers', [1, 0.72, 0.34]);
    this.combat = new CombatView(this.scene, world);
    this.seaLife = new SeaLife(this.scene, world);
    this.clouds = new Clouds(this.scene, world, this.noise, this.calm);
    this.clouds.adopt(this.scene.meshes.filter((m) => !sky.includes(m as Mesh)) as Mesh[], world);

    this.shownLoadout = world.pilot.loadout;
    // The sky is group 0; the depth buffer clears before group 1, so nothing can fall behind it.
    for (const mesh of this.scene.meshes) mesh.renderingGroupId = sky.includes(mesh as Mesh) ? 0 : 1;
    this.fitShip(world);

    const effects = (this.effects = new DefaultRenderingPipeline('effects', true, this.scene, [this.camera]));
    // Smoothing the edges is close to half the work of drawing a frame.
    effects.samples = isSharpScreen() ? 2 : 4;
    effects.bloomEnabled = true;
    effects.bloomThreshold = 0.72;
    effects.bloomWeight = 0.45;
    effects.bloomKernel = GLOW.usual.kernel;
    effects.bloomScale = GLOW.usual.scale;
    effects.imageProcessing.vignetteEnabled = true;
    effects.imageProcessing.vignetteWeight = 1.6;
    effects.imageProcessing.vignetteColor = new Color4(0, 0, 0, 0);
    effects.imageProcessing.contrast = 1.12;
    if (!this.land) return;
    // A bright sky would set everything glowing.
    effects.bloomThreshold = 0.93;
    effects.bloomWeight = 0.3;
    effects.imageProcessing.vignetteEnabled = false;
    // Light has no need of haze.
    for (const mesh of this.scene.meshes) if (mesh.material?.alphaMode === Constants.ALPHA_ADD) mesh.applyFog = false;
  }

  /** Frees everything this system holds on the graphics card. */
  /** True once everything in sight can be drawn. The browser prepares shaders in the background, slowly the first time. */
  get ready(): boolean {
    if (this.land && !this.land.prepare(this.start)) return false;
    return this.scene.meshes.every((m) => !m.isEnabled() || !m.material || m.isReady(true));
  }

  dispose(): void {
    this.effects.dispose();
    this.scene.dispose();
    this.engine.wipeCaches(true);
  }

  /** Phones have pixels too small to need their edges smoothed. */
  set onPhone(on: boolean) {
    if (on === this.lighter) return;
    this.lighter = on;
    const { kernel, scale } = GLOW[on ? 'phone' : 'usual'];
    this.effects.samples = on ? 1 : isSharpScreen() ? 2 : 4;
    this.effects.bloomKernel = kernel;
    this.effects.bloomScale = scale;
  }

  react(event: WorldEvent, world: World): void {
    this.combat.react(event, world);
    if (event.type === 'rock-eaten') {
      const drawn = this.rocks.get(event.rock);
      drawn?.mesh.thinInstanceSetMatrixAt(drawn.index, Matrix.Scaling(0, 0, 0));
    }
  }

  /** `look` is where the pilot is looking from the ship while the autopilot flies. */
  render(frame: Frame, seconds: number, look: Look = AHEAD): void {
    this.size = this.measure();
    const { position, orientation, world } = frame;
    const { ship } = world;
    this.time += seconds;
    const relative = (p: Vec3): Vector3 => new Vector3(p.x - position.x, p.y - position.y, p.z - position.z);
    for (const a of this.anchors) a.node.position.copyFrom(relative(a.position));
    for (const s of this.spinners) s.node.rotation.y += s.rate * seconds;
    for (const tick of this.tickers) tick(this.time);
    // The shell of a sphere keeps the system's star out, and its own star lights everything inside.
    const daylight = this.anchors[0]!.node.position;
    this.sun.position.copyFrom(world.sphere ? relative(world.sphere.position) : daylight);

    if (!world.ground) this.lightTunnels(world, position);
    this.dim(world.shine);
    this.fadeImages(seconds);
    if (world.tap) this.sizeStar(world, world.tap, seconds);
    for (const flower of this.doorsteps) flower.draw(this.calm ? 0 : world.time, seconds, 0, null);
    this.lotus?.draw(this.calm ? 0 : world.time, seconds, calmOf(world), this.camera.position);
    if (this.burst) {
      this.burst.root.scaling.setAll(world.swell);
      if (slipAt(world.time) !== null) this.burst.time += seconds * 5;
      for (const surface of this.burst.surfaces) surface.time = this.burst.time;
    }
    if (isBeating(world.def.star) && !world.ground && !this.calm) this.starBody?.scaling.setAll(1 + 0.05 * beatAt(world.time));
    if (world.pilot.loadout !== this.shownLoadout) this.refitShip(world);
    this.ship.root.setEnabled(world.relaunchIn <= 0);
    this.ship.setVisibility(1 - cloakAmount(world) * 0.86);
    this.moveShip(ship, orientation, seconds, world.debris !== null || isCloaking(world));
    const unlit = world.shine < 0.4 && !world.ground;
    this.dockLight.setEnabled(world.docked !== null || unlit);
    this.dockLight.intensity = world.docked ? 0.6 : 0.3;
    this.dockLight.includedOnlyMeshes = world.docked ? [] : this.ship.root.getChildMeshes();
    if (world.docked) this.circleShip(orientation, seconds);
    else this.moveCamera(ship, orientation, seconds, look);

    const { x: qx, y: qy, z: qz, w: qw } = this.ship.root.rotationQuaternion!;
    for (const mirror of this.mirrors) mirror.update(position, { x: qx, y: qy, z: qz, w: qw }, this.camera.position, world.pilot.loadout, world.relaunchIn <= 0);
    for (const { material, position: centre, airRadius } of this.atmospheres) {
      const c = relative(centre);
      const inside = Vector3.Distance(c, this.camera.position) < airRadius * 1.002;
      // From within the air the near side of the shell is behind us, so draw the far side instead.
      material.cullBackFaces = !inside;
      material.setVector3('eye', this.camera.position);
      material.setVector3('centre', c);
      material.setVector3('sunDirection', daylight.subtract(c).normalize());
    }
    const lampWay = rotate(orientation, vec(0, 0, 1));
    this.headlight.direction.set(lampWay.x, lampWay.y, lampWay.z);
    for (const surface of this.surfaces) {
      surface.time = this.time;
      surface.lamp.way = lampWay;
    }
    this.land?.draw(position, this.camera.position, this.time, new Set(world.places.filter((p) => p.charted).map((p) => p.id)));
    this.clouds.update(relative, this.camera.position, position, this.time, this.anchors[0]!.position);
    this.seaLife.draw(frame, world.time - (1 - frame.blend) / 60, seconds);
    for (const { material, bubble, place } of this.wormholes) {
      material.setFloat('time', this.time);
      // A hidden wormhole only shimmers into view around the distance where it gets charted.
      const distance = length(sub(place.position, position));
      const range = distance / place.chartRadius;
      const presence = place.hidden && !place.detected ? clamp((1.25 - range) / 0.45, 0, 1) : 1;
      const clarity = place.cloud ? this.clouds.clarity(distance) : 1;
      material.setFloat('presence', presence * (place.seal ? clamp(place.seal.open * 2 - 1, 0, 1) : 1) * clarity);
      const centre = relative(place.position);
      // From within, only the far side is in view.
      bubble.cullBackFaces = Vector3.Distance(centre, this.camera.position) > BUBBLE_RADIUS;
      bubble.setVector3('eye', this.camera.position);
      bubble.setVector3('centre', centre);
      bubble.setFloat('time', this.calm ? 0 : this.time);
      bubble.setFloat('presence', presence * clarity);
    }

    const moved = sub(position, this.lastPosition);
    // Near a black hole everything streams inwards, even past a ship holding still.
    const inflow = world.fall?.velocity ?? vec();
    this.dust.update(sub(moved, scale(inflow, seconds)), sub(ship.velocity, inflow));
    const blowing = gale(world) * (world.storm?.sheltered ? 0.12 : 1);
    const outward = scale(normalize(sub(position, this.anchors[0]!.position)), GALE_SPEED);
    this.embers.update(sub(moved, scale(outward, seconds)), sub(ship.velocity, outward), blowing);
    this.sun.intensity = SUNLIGHT * this.sunlight * (1 + gale(world) * (0.35 + (this.calm ? 0 : 0.12 * Math.sin(this.time * 9) * Math.sin(this.time * 5.3))));
    const { ride } = world;
    const stream = ride ? add(ride.velocity, scale(ride.comet.tail, FLECK_SPEED)) : vec();
    this.flecks.update(sub(moved, scale(stream, seconds)), sub(ship.velocity, stream), ride?.strength ?? 0);
    for (const hole of this.holes) hole.draw(frame, this.time, this.camera.position);
    for (const gate of this.gates) gate.draw(frame, this.time);
    for (const fortress of this.fortresses) fortress.draw(frame, this.time, seconds);
    for (const ruin of this.ruins) ruin.draw(frame, this.time, seconds);
    for (const bird of this.birds) bird.draw(frame, this.time, seconds);
    for (const worm of this.worms) worm.draw(frame, this.time, seconds);
    for (const secret of this.secrets) secret.draw(frame, this.time);
    for (const comet of this.comets) comet.draw(frame, this.time, this.camera.position);
    this.lastPosition = position;
    for (const machine of this.machines) machine.draw(frame, this.time);
    this.combat.draw(frame, seconds);
    this.scene.render();
  }

  /** A star that is being drained is as big as what is left of it. */
  private sizeStar({ def: { star } }: World, { left, runs }: Tap, seconds: number): void {
    this.anchors[0]!.node.scaling.setAll(left);
    for (const air of this.atmospheres) if (air.light) {
      air.airRadius = star.radius * left * 1.1;
      air.material.setFloat('planetRadius', star.radius * left);
      air.material.setFloat('airRadius', air.airRadius);
    }
    this.stream?.draw(this.calm ? 0 : this.time, seconds, left, runs);
  }

  /** Turns down everything that shines because the star does. A star that is off still shows, like the glass of a bulb. */
  private dim(shine: number): void {
    if (shine === this.shown) return;
    this.shown = shine;
    for (const { texture, least } of this.shining) texture.level = least + (1 - least) * shine;
    for (const { material, light } of this.atmospheres) material.setFloat('light', light ? shine : 0.12 + 0.88 * shine);
  }

  /** Between glowing walls the light comes from all sides, and none of it from the star. */
  private lightTunnels(world: World, position: Vec3): void {
    const water = this.clouds.colour;
    if (water) {
      // Blue light from every side, and less of it all the way down.
      const { down } = this.clouds;
      Color3.LerpToRef(SHADE, water, 0.75, this.ambient.diffuse);
      Color3.LerpToRef(UNDERSIDE, water, 0.75, this.ambient.groundColor);
      this.sunlight = world.shine * (0.75 - 0.62 * down);
      this.headlight.intensity = world.docked ? 0 : 1.5 * clamp(down * 2 - 0.2, 0, 1);
      return;
    }
    const around = tunnelsAround(world.places, position);
    const warren = around && world.def.warrens.find((w) => w.id === around.id);
    const shine = world.sphere ? 1 : world.shine;
    const deep = around ? clamp((around.carve.reach - length(sub(position, around.position))) / 600, 0, 1) : 0;
    const lit = warren && warren.made !== 'rock';
    const planet = around && world.def.planets.find((p) => p.id === around.id);
    if (planet) {
      // Between the pieces of a broken world, the core lights everything from below.
      const near = planet.heart > 0 ? clamp(1.15 - length(sub(position, around.position)) / (planet.radius * 0.75), 0, 1) : 0;
      Color3.LerpToRef(SHADE, CORE_GLOW, near, this.ambient.diffuse);
      Color3.LerpToRef(UNDERSIDE, CORE_GLOW, near, this.ambient.groundColor);
      this.sunlight = shine * (1 - near * 0.7);
      this.headlight.intensity = world.docked ? 0 : Math.max(0.5 * deep, 1.7 * (1 - shine));
      return;
    }
    const shade = around ? Color3.FromHexString(warren?.colour ?? world.def.star.colour).scale(lit ? 0.62 : 0.12) : SHADE;
    Color3.LerpToRef(SHADE, shade, deep, this.ambient.diffuse);
    Color3.LerpToRef(UNDERSIDE, shade, deep * 0.8, this.ambient.groundColor);
    this.sunlight = shine * (1 - deep);
    this.headlight.intensity = world.docked || lit ? 0 : 1.7 * Math.max(1 - shine, deep);
  }

  private fitShip(world: World): void {
    this.shownLoadout = world.pilot.loadout;
    this.ship = buildShip(this.scene, this.shownLoadout);
    this.ship.root.rotationQuaternion = Quaternion.Identity();
    const meshes = this.ship.root.getChildMeshes() as Mesh[];
    for (const mesh of meshes) mesh.renderingGroupId = 1;
    this.clouds.adopt(meshes, world);
  }

  private refitShip(world: World): void {
    this.clouds.forget(this.ship.root.getChildMeshes() as Mesh[]);
    this.ship.dispose();
    for (const mirror of this.mirrors) mirror.refit();
    this.fitShip(world);
  }

  /** While docked, turns slowly around the ship and keeps it clear of the station's screen on the left. */
  private circleShip(orientation: Quat, seconds: number): void {
    this.cameraOrientation = orientation;
    this.camera.fov = NORMAL_FOV;
    this.dockAngle += this.calm ? 0 : seconds * 0.28;
    const q = mul(orientation, fromRotationVector(vec(0, this.dockAngle, 0)));
    const tilted = mul(q, fromRotationVector(vec(0.32, 0, 0)));
    const rotation = this.camera.rotationQuaternion!;
    rotation.set(tilted.x, tilted.y, tilted.z, tilted.w);
    const { width, height } = this.size;
    const covered = width > DOCK_NARROW ? Math.min(820, width * 0.62) / width : 0;
    const halfHeight = Math.tan(NORMAL_FOV / 2);
    // Far enough back for the ship to fit in what the station's screen leaves free, middle to middle.
    const distance = Math.max(34, 15 / (halfHeight * (width / height) * (1 - covered)));
    const aside = -covered * halfHeight * (width / height) * distance;
    new Vector3(aside, 0, -distance).rotateByQuaternionToRef(rotation, this.camera.position);
  }

  private measure(): { width: number; height: number } {
    return { width: this.canvas.clientWidth, height: this.canvas.clientHeight };
  }

  /** `offset` is relative to the ship. */
  toScreen(offset: Vec3): ScreenPoint {
    const p = Vector3.TransformCoordinates(new Vector3(offset.x, offset.y, offset.z), this.camera.getViewMatrix());
    const { width, height } = this.size;
    const half = Math.tan(this.camera.fov / 2);
    const depth = Math.max(Math.abs(p.z), 1e-3);
    const x = p.x / (depth * half * (width / height));
    const y = p.y / (depth * half);
    return {
      x: (x * 0.5 + 0.5) * width,
      y: (0.5 - y * 0.5) * height,
      visible: p.z > 0 && Math.abs(x) < 0.96 && Math.abs(y) < 0.94,
    };
  }

  /** The point `distance` metres away under a spot on screen, relative to the ship. */
  aimPoint(x: number, y: number, distance: number): Vec3 {
    const half = Math.tan(this.camera.fov / 2);
    const { width, height } = this.size;
    const ray = new Vector3(((x / width) * 2 - 1) * half * (width / height), (1 - (y / height) * 2) * half, 1);
    ray.normalize().rotateByQuaternionToRef(this.camera.rotationQuaternion!, ray);
    const reach = distance - CAMERA_OFFSET.z;
    const { position } = this.camera;
    return vec(position.x + ray.x * reach, position.y + ray.y * reach, position.z + ray.z * reach);
  }

  private moveShip(ship: ShipState, orientation: Quat, seconds: number, choked: boolean): void {
    // Lean into turns. This is only for show; the simulation does not know about it.
    this.bank = approach(this.bank, clamp(-ship.angularVelocity.y * 0.55, -0.7, 0.7), 0.18, seconds);
    const q = mul(orientation, fromRotationVector(vec(0, 0, this.bank)));
    this.ship.root.rotationQuaternion!.set(q.x, q.y, q.z, q.w);
    const target = (ship.engineCut || choked) && !ship.thrusterActive
      ? 0
      : ship.drive === 'warp' ? 2.6 : ship.thrusterActive ? 1.9 : ship.throttle;
    this.thrust = approach(this.thrust, target, 0.12, seconds);
    this.ship.setThrust(this.thrust, Math.sin(this.time * 47) * Math.sin(this.time * 31));
  }

  private moveCamera(ship: ShipState, orientation: Quat, seconds: number, look: Look): void {
    this.cameraOrientation = slerp(orientation, this.cameraOrientation, Math.exp(-seconds / CAMERA_LAG));
    // The short way round, for when the view swings back to the front.
    const lag = look === AHEAD ? LOOK_BACK : LOOK_LAG;
    this.looking = {
      yaw: approach(look.yaw + wrap(this.looking.yaw - look.yaw), look.yaw, lag, seconds),
      pitch: approach(this.looking.pitch, look.pitch, lag, seconds),
    };
    const turned = mul(this.cameraOrientation, fromRotationVector(vec(0, this.looking.yaw, 0)));
    const q = mul(turned, fromRotationVector(vec(-this.looking.pitch, 0, 0)));
    const rotation = this.camera.rotationQuaternion!;
    rotation.set(q.x, q.y, q.z, q.w);

    const speed = length(ship.velocity);
    const rush = clamp((speed - 500) / 500, 0, 1) * 0.1 + clamp((speed - 1000) / 4000, 0, 1) * (WARP_FOV - NORMAL_FOV - 0.1);
    this.camera.fov = approach(this.camera.fov, NORMAL_FOV + (this.calm ? 0 : rush), 0.25, seconds);

    const shake = this.calm
      ? 0
      : ship.drive === 'charging' ? ship.warpCharge * 0.12 : ship.drive === 'warp' ? 0.07 : ship.thrusterActive ? 0.04 : 0;
    const offset = CAMERA_OFFSET.add(new Vector3(
      Math.sin(this.time * 61) * shake, Math.sin(this.time * 73 + 1) * shake, 0,
    ));
    offset.rotateByQuaternionToRef(rotation, this.camera.position);
  }

  private anchor(name: string, position: Vec3): TransformNode {
    const node = new TransformNode(name, this.scene);
    this.anchors.push({ node, position });
    return node;
  }

  /** A hollow world, with its own star if it has one. */
  private buildSphere(sphere: SphereDef, world: World): void {
    const place = world.places.find((p): p is HollowPlace => p.id === sphere.id && isHollow(p))!;
    const { root, surfaces } = buildSphere(this.scene, place, sphere.colour, sphere.core?.colour ?? '#c8d0e0', this.noise);
    this.anchors.push({ node: root, position: place.position });
    this.surfaces.push(...surfaces);
    if (!sphere.core) return;
    this.buildStar({ ...sphere.core, position: sphere.position }, 8);
  }

  /** A dead star: cold rock, with a little fire left in the cracks and perhaps in the middle. */
  private buildEmber(star: SystemDef['star']): void {
    const root = this.anchor(star.id, toVec(star.position));
    const { mesh, surface } = buildCarved(this.scene, star.id, this.painting.shapes.get(star.id)!, 'cinder', '#4a4340', this.noise);
    mesh.parent = root;
    this.surfaces.push(surface);
    if (star.heart > 0) this.buildHeart(star.id, star.heart, star.colour, root);
  }

  /** A star that was stopped half way through blowing up. */
  private buildBurst(star: SystemDef['star']): void {
    const root = this.anchor(star.id, toVec(star.position));
    const { mesh, surface } = buildCarved(this.scene, star.id, this.painting.shapes.get(star.id)!, 'burst', star.colour, this.noise);
    mesh.parent = root;
    this.buildHeart(star.id, star.heart, '#fff2d0', root);
    this.buildGlare(star, 4, root);
    this.burst = { root, surfaces: [surface, this.surfaces.pop()!], time: 0 };
  }

  /** The burning middle of something. The rock is drawn a little inside this, so all that shows is the fire. */
  private buildHeart(id: string, radius: number, colour: string, root: TransformNode): void {
    const heart = CreateSphere(`${id}-heart`, { diameter: radius * 2.06, segments: 48 }, this.scene);
    const fire = paint(this.scene, `${id}-heart`, colour, 0);
    fire.disableLighting = true;
    fire.emissiveColor = Color3.FromHexString(colour);
    this.surfaces.push(new Surface(fire, 'core', this.noise));
    heart.material = fire;
    heart.parent = root;
  }

  /** `glare` is how many times wider than the star its light spills. The system's own star must be the first thing built: the light follows it. */
  private buildStar(star: Pick<SystemDef['star'], 'id' | 'radius' | 'colour' | 'position'> & { look?: SystemDef['star']['look'] }, glare: number): void {
    const root = this.anchor(star.id, { x: star.position[0], y: star.position[1], z: star.position[2] });
    const surface = new StandardMaterial('star', this.scene);
    surface.emissiveTexture = this.picture(this.painting.stars.get(star.id)!);
    surface.disableLighting = true;
    surface.useLogarithmicDepth = true;
    this.surfaces.push(new Surface(surface, 'star', this.noise));
    const ball = CreateSphere('star', { diameter: star.radius * 2, segments: 96 }, this.scene);
    ball.material = surface;
    ball.parent = root;
    if (star.look !== 'heart') this.simplify(ball, star.radius);
    if (star.id === this.starId) this.starBody = ball;
    if (star.look === 'heart') {
      shapeHeart(ball, star.radius);
      // Its good side is always towards the ship.
      this.tickers.push(() => { ball.rotation.y = Math.atan2(root.position.x, root.position.z); });
    } else this.spinners.push({ node: ball, rate: 0.004 });
    if (star.look !== 'heart') this.buildAir(star.id, star.radius, 0.1, star.colour, root, true);
    const halo = this.buildGlare(star, glare, root);
    if (star.id === this.starId) this.shining.push({ texture: surface.emissiveTexture!, least: 0.1 }, { texture: halo, least: 0 });
  }

  /** One picture serves for a place and all its reflections. */
  private picture(pixels: Pixels): Texture {
    const texture = this.pictures.get(pixels) ?? sphereTexture(this.scene, pixels);
    this.pictures.set(pixels, texture);
    return texture;
  }

  /** Something that is not there. It looks exactly the same as the real one. Stations are built with the others. */
  private buildImage(place: Place, { star, planets }: SystemDef): void {
    const { of, kind } = place.image!;
    const at = { id: place.id, position: [place.position.x, place.position.y, place.position.z] as [number, number, number] };
    if (kind === 'star') {
      this.painting.stars.set(place.id, this.painting.stars.get(of)!);
      this.buildStar({ ...star, ...at }, 11);
    } else if (kind === 'planet') {
      this.painting.planets.set(place.id, this.painting.planets.get(of)!);
      this.buildPlanet({ ...planets.find((p) => p.id === of)!, ...at });
    } else return;
    this.images.push({ place, root: this.anchors.find((a) => a.node.name === place.id)!.node, shown: 1 });
  }

  /** Those that have been seen through ripple, and fade until they are hardly there. */
  private fadeImages(seconds: number): void {
    for (const image of this.images) {
      if (!image.place.charted || image.shown <= 0) continue;
      image.shown = Math.max(0, image.shown - seconds / 2.2);
      const wobble = 1 + 0.04 * Math.sin(image.shown * 38) * image.shown;
      image.root.scaling.set(wobble, 2 - wobble, wobble);
      for (const mesh of image.root.getChildMeshes()) mesh.visibility = image.shown;
      const air = this.atmospheres.find((a) => a.position === image.place.position || (a.position.x === image.place.position.x && a.position.z === image.place.position.z));
      air?.material.setFloat('light', image.shown);
      if (image.shown <= 0) image.root.setEnabled(false);
    }
  }

  /** The light that spills out round something very bright. */
  private buildGlare(star: { radius: number; colour: string }, glare: number, root: TransformNode): DynamicTexture {
    const size = 512;
    const halo = new DynamicTexture('halo', size, this.scene, true);
    const context = halo.getContext();
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    const tint = Color3.FromHexString(star.colour).scale(255);
    const stop = (at: number, light: number): void => {
      const c = tint.scale(light);
      gradient.addColorStop(at, `rgb(${c.r | 0}, ${c.g | 0}, ${c.b | 0})`);
    };
    stop(0, 1); stop(0.12, 0.85); stop(0.2, 0.36); stop(0.4, 0.11); stop(0.7, 0.025); stop(1, 0);
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
    halo.update();
    const spill = new StandardMaterial('glare', this.scene);
    spill.emissiveTexture = halo;
    spill.disableLighting = true;
    spill.alpha = 0.999;
    spill.alphaMode = Constants.ALPHA_ADD;
    spill.disableDepthWrite = true;
    spill.useLogarithmicDepth = true;
    const plane = CreatePlane('glare', { size: star.radius * glare }, this.scene);
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    plane.material = spill;
    plane.parent = root;
    return halo;
  }

  private buildPlanet(planet: PlanetDef): void {
    const position = { x: planet.position[0], y: planet.position[1], z: planet.position[2] };
    const root = this.anchor(planet.id, position);
    if (planet.shape !== 'ball') {
      const { mesh, surface } = buildCarved(this.scene, planet.id, this.painting.shapes.get(planet.id)!, planet.shape === 'broken' ? 'cinder' : planet.skin === 'panels' ? 'works' : 'rock', '#ffffff', this.noise);
      mesh.parent = root;
      this.surfaces.push(surface);
      if (planet.heart > 0) this.buildHeart(planet.id, planet.heart, '#ff7a2e', root);
      if (planet.rings) this.buildRings(planet, root);
      return;
    }
    const texture = this.picture(this.painting.planets.get(planet.id)!);
    const surface = paint(this.scene, planet.id, '#ffffff', planet.kind === 'terran' ? 0.12 : 0.02);
    surface.diffuseTexture = texture;
    surface.specularPower = 24;
    if (planet.kind === 'lava' && planet.skin === 'natural') {
      surface.emissiveTexture = texture;
      surface.emissiveColor = new Color3(-0.32, -0.32, -0.32);
    }
    const isAwake = planet.skin === 'eye' || planet.skin === 'cat' || planet.skin === 'lion' || planet.skin === 'knee' || planet.skin === 'peacock';
    if (isAwake) {
      surface.specularColor = new Color3(0.4, 0.4, 0.4);
      surface.specularPower = 90;
      // Its own colours show, whatever the colour of the star.
      surface.emissiveTexture = sphereTexture(this.scene, this.painting.planets.get(planet.id)!);
      surface.emissiveTexture.level = planet.skin === 'eye' ? 0.42 : 0.6;
      surface.diffuseColor = new Color3(0.5, 0.62, 0.62);
    } else if (planet.skin === 'football') {
      // Leather is smooth, and bright enough to find in the dark.
      surface.emissiveTexture = sphereTexture(this.scene, this.painting.planets.get(planet.id)!);
      surface.emissiveTexture.level = 0.14;
      surface.diffuseColor = new Color3(0.82, 0.82, 0.82);
      surface.specularColor = new Color3(0.16, 0.16, 0.16);
    } else this.surfaces.push(new Surface(surface, planet.skin === 'panels' ? 'works' : planet.skin === 'flesh' ? 'flesh' : planet.kind === 'gas' ? 'gas' : 'rock', this.noise));
    const globe = CreateSphere(planet.id, { diameter: planet.radius * 2, segments: 96 }, this.scene);
    globe.material = surface;
    globe.parent = root;
    if (planet.skin === 'eye') return this.openEye(planet, root, globe);
    if (planet.skin === 'cat' || planet.skin === 'lion' || planet.skin === 'knee') return this.faceShip(planet, root, globe);
    this.simplify(globe, planet.radius);
    this.spinners.push({ node: globe, rate: planet.kind === 'gas' ? 0.006 : 0.003 });

    // Nobody puts air round something they have made.
    const { colour, depth } = AIR[planet.kind];
    if (planet.skin === 'natural' || planet.skin === 'peacock') this.buildAir(planet.id, planet.radius, depth, colour, root, false);
    if (planet.rings) this.buildRings(planet, root);
  }

  /** A soft rim round every way in, which hides the ragged edge where the skin turns inwards. */
  private buildLips(id: string, carve: Carve, root: TransformNode, material: Material): void {
    for (const { path, bore } of carve.tunnels) for (const [end, next] of [[path[0]!, path[1]!], [path.at(-1)!, path.at(-2)!]] as const) {
      if (length(end) < carve.reach - 1) continue;
      const lip = CreateTorus(`${id}-lip`, { diameter: bore * 2.08, thickness: bore * 0.2 + 60, tessellation: 56 }, this.scene);
      const { x, y, z, w } = lookRotation(sub(end, next));
      // A little way in from the end, as the skin curves back from it.
      const at = scale(normalize(end), Math.sqrt(carve.reach ** 2 - bore ** 2));
      lip.rotationQuaternion = new Quaternion(x, y, z, w).multiply(FACING);
      lip.position.set(at.x, at.y, at.z);
      lip.material = material;
      lip.parent = root;
    }
  }

  /** It turns to look at the ship. Cats have ears, and lions have a mane as well. */
  private faceShip({ id, radius, skin }: PlanetDef, root: TransformNode, globe: Mesh): void {
    const neck = new TransformNode(`${id}-neck`, this.scene);
    neck.parent = root;
    neck.rotationQuaternion = Quaternion.Identity();
    globe.rotationQuaternion = Quaternion.Identity();
    if (skin === 'cat') {
      const [fur, pink] = [paint(this.scene, `${id}-ear`, '#18181c', 0.05), paint(this.scene, `${id}-ear-inside`, '#e8a0b2', 0.05)];
      fur.emissiveColor = new Color3(0.02, 0.02, 0.024);
      pink.emissiveColor = pink.diffuseColor.scale(0.25);
      for (const side of [1, -1]) for (const [of, size, front] of [[fur, 1, 0], [pink, 0.66, 0.1]] as const) {
        const ear = CreateCylinder(`${id}-ear`, { height: radius * 0.8 * size, diameterTop: 0, diameterBottom: radius * 0.84 * size, tessellation: 28 }, this.scene);
        ear.scaling.z = 0.42;
        ear.position.set(side * radius * 0.62, radius * (0.98 - (1 - size) * 0.3), radius * front);
        ear.rotation.z = -side * 0.42;
        ear.material = of;
        ear.parent = neck;
      }
    }
    if (skin === 'lion') {
      const [gold, ...manes] = ['#dca34e', '#7a3d17', '#96521f'].map((hex, i) => {
        const fur = paint(this.scene, `${id}-fur-${i}`, hex, 0.05);
        fur.emissiveColor = fur.diffuseColor.scale(0.3);
        return fur;
      });
      const grow = (of: StandardMaterial, meshes: Mesh[]): void => {
        const all = Mesh.MergeMeshes(meshes, true, true)!;
        all.name = `${id}-mane`;
        all.material = of;
        all.parent = neck;
      };
      // Two rows of tufts, and none of them quite the same length.
      for (const [row, [many, near, far, back, wide]] of ([[26, 0.7, 1.72, -0.22, 0.5], [23, 0.72, 1.46, 0.12, 0.42]] as const).entries()) grow(manes[row]!, Array.from({ length: many }, (_, i) => {
        const [turn, long] = [((i + row / 2) / many) * Math.PI * 2, (far - near) * (0.86 + ((i * 7) % 5) * 0.07)];
        const tuft = CreateCylinder('tuft', { height: radius * long, diameterTop: 0, diameterBottom: radius * wide, tessellation: 12 }, this.scene);
        tuft.scaling.z = 0.6;
        tuft.rotation.z = -turn;
        tuft.position.set(Math.sin(turn) * radius * (near + long / 2), Math.cos(turn) * radius * (near + long / 2), radius * back);
        return tuft;
      }));
      grow(gold!, [1, -1].map((side) => {
        const ear = CreateSphere('ear', { diameter: radius * 0.56, segments: 16 }, this.scene);
        ear.scaling.z = 0.45;
        ear.position.set(side * radius * 0.72, radius * 0.76, radius * 0.3);
        return ear;
      }));
    }
    const wanted = new Quaternion();
    let last = 0;
    this.tickers.push((time) => {
      const { x, y, z, w } = lookRotation(scale(root.position, -1));
      wanted.set(x, y, z, w);
      const share = last === 0 ? 1 : 1 - Math.exp(-(time - last) * 1.2);
      last = time;
      Quaternion.SlerpToRef(neck.rotationQuaternion!, wanted, share, neck.rotationQuaternion!);
      neck.rotationQuaternion!.multiplyToRef(FACING, globe.rotationQuaternion!);
    });
  }

  /** It follows the ship about, and blinks. The ball is a little smaller than the planet, to leave room for the lids. */
  private openEye({ id, radius, seed }: PlanetDef, root: TransformNode, globe: Mesh): void {
    globe.scaling.setAll(0.955);
    globe.rotationQuaternion = Quaternion.Identity();
    const skin = paint(this.scene, `${id}-lid`, '#c06a66', 0.3);
    skin.backFaceCulling = false;
    this.surfaces.push(new Surface(skin, 'flesh', this.noise));
    const socket = new TransformNode(`${id}-socket`, this.scene);
    socket.parent = root;
    socket.rotationQuaternion = Quaternion.Identity();
    // Half a ball each. They meet at the back, and swing shut over the front.
    const lids = [1, -1].map((side) => {
      const lid = CreateSphere(`${id}-lid`, { diameter: radius * 2, segments: 40, slice: 0.5 }, this.scene);
      if (side < 0) {
        lid.rotation.x = Math.PI;
        lid.bakeCurrentTransformIntoVertices();
      }
      lid.material = skin;
      lid.parent = socket;
      return lid;
    });
    const wanted = new Quaternion();
    let last = 0;
    this.tickers.push((time) => {
      // The ship is always in the middle, so the way to it is straight back.
      const { x, y, z, w } = lookRotation(scale(root.position, -1));
      wanted.set(x, y, z, w);
      const share = last === 0 ? 1 : 1 - Math.exp(-(time - last) * 1.6);
      last = time;
      Quaternion.SlerpToRef(socket.rotationQuaternion!, wanted, share, socket.rotationQuaternion!);
      socket.rotationQuaternion!.multiplyToRef(FACING, globe.rotationQuaternion!);
      const at = (time + (seed % 7)) % 9;
      const shut = this.calm ? 0 : Math.max(0, 1 - Math.abs(at - 0.22) / 0.22);
      const open = 0.62 * (1 - shut);
      lids[0]!.rotation.x = -open;
      lids[1]!.rotation.x = open;
    });
  }

  /** Draws a ball with fewer pieces when it looks small. There can be a dozen in sight, and most are far away. */
  private simplify(ball: Mesh, radius: number): void {
    const pixels = (this.engine.getRenderHeight() / 2 / Math.tan(NORMAL_FOV / 2)) * radius;
    for (const { segments, under } of BALLS) {
      const simple = CreateSphere(ball.name, { diameter: radius * 2, segments }, this.scene);
      simple.material = ball.material;
      ball.addLODLevel(pixels / under, simple);
    }
  }

  /** The glow around a globe: air lit by the star, or the star's own fire. */
  private buildAir(id: string, radius: number, depth: number, colour: string, root: TransformNode, glows: boolean): void {
    const airRadius = radius * (1 + depth);
    const air = atmosphereMaterial(`${id}-air`, this.scene);
    air.setColor3('colour', Color3.FromHexString(colour));
    air.setFloat('planetRadius', radius);
    air.setFloat('airRadius', airRadius);
    air.setFloat('glows', glows ? 1 : 0);
    const shell = CreateSphere(`${id}-air`, { diameter: airRadius * 2, segments: 96 }, this.scene);
    shell.material = air;
    shell.parent = root;
    this.simplify(shell, airRadius);
    const { position } = this.anchors.find((a) => a.node === root)!;
    air.setFloat('light', 1);
    this.atmospheres.push({ material: air, position, airRadius, light: id === this.starId });
  }

  private buildRings(planet: PlanetDef, root: TransformNode): void {
    const segments = 160;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const angle = (i / segments) * Math.PI * 2;
      for (const [edge, r] of [[0, 1.35], [1, 2.3]] as const) {
        positions.push(Math.cos(angle) * planet.radius * r, 0, Math.sin(angle) * planet.radius * r);
        normals.push(0, 1, 0);
        uvs.push(edge, 0.5);
      }
      if (i < segments) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const rings = new Mesh(`${planet.id}-rings`, this.scene);
    const data = new VertexData();
    Object.assign(data, { positions, normals, uvs, indices });
    data.applyToMesh(rings);
    const material = new StandardMaterial(`${planet.id}-rings`, this.scene);
    material.emissiveTexture = ringTexture(this.scene, planet.seed);
    material.opacityTexture = material.emissiveTexture;
    material.disableLighting = true;
    material.backFaceCulling = false;
    material.useLogarithmicDepth = true;
    material.alpha = 0.8;
    rings.material = material;
    rings.parent = root;
    rings.rotation.set(0.32, 0, 0.18);
  }

  private buildWormhole(place: Place, network: SystemDef[]): void {
    const { id, position, radius } = place;
    const root = this.anchor(id, position);
    const material = wormholeMaterial(id, this.scene);
    const plane = CreatePlane(id, { size: radius * 2.6 }, this.scene);
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    plane.material = material;
    plane.parent = root;
    const bubble = bubbleMaterial(`${id}-bubble`, this.scene);
    const skin = CreateSphere(`${id}-bubble`, { diameter: BUBBLE_RADIUS * 2, segments: 24 }, this.scene);
    skin.material = bubble;
    skin.parent = root;
    const beyond = network.find((s) => s.id === place.leadsTo?.system);
    if (beyond?.star.look === 'lotus') this.doorsteps.push(new LotusModel(this.scene, radius * 1.1, [], root));
    this.wormholes.push({ material, bubble, place });
  }

  /** One hulk in five still has a little power, and shows a few lamps along its back. */
  private lightHulks(id: string, rocks: Rock[], root: TransformNode): void {
    const lit = rocks.filter((_, i) => Math.floor(i / ROCK_VARIANTS) % 5 === 0);
    if (lit.length === 0) return;
    const lamp = CreateSphere(`${id}-lamps`, { diameter: 1, segments: 3 }, this.scene);
    lamp.material = glow(this.scene, `${id}-lamps`, '#ff5b3a');
    lamp.parent = root;
    lamp.alwaysSelectAsActiveMesh = true;
    lamp.thinInstanceAdd(lit.map((r) => {
      const at = add(r.position, rotate(r.orientation, vec(0, r.radius * 0.72, 0)));
      const size = Math.max(3, r.radius * 0.09);
      return Matrix.Compose(new Vector3(size, size, size), Quaternion.Identity(), new Vector3(at.x, at.y, at.z));
    }));
    this.tickers.push((time) => { lamp.setEnabled(this.calm || Math.sin(time * 2.1) + Math.sin(time * 5.3) > -1.1); });
  }

  private buildFields(world: World): void {
    for (const field of world.def.fields) {
      const root = this.anchor(field.id, { x: field.position[0], y: field.position[1], z: field.position[2] });
      const material = paint(this.scene, field.id, field.colour, 0.05);
      material.backFaceCulling = false;
      if (field.kind === 'teeth') {
        material.specularColor = new Color3(0.4, 0.38, 0.34);
        material.emissiveColor = material.diffuseColor.scale(0.16);
      }
      const rocks = world.rocks.get(field.id)!;
      if (field.kind === 'hulks') this.surfaces.push(new Surface(material, 'wreck', this.noise));
      for (let variant = 0; variant < ROCK_VARIANTS; variant++) {
        const alike = rocks.filter((r) => r.variant === variant);
        const matrices = alike.map((r) => Matrix.Compose(
            new Vector3(r.radius, r.radius, r.radius),
            new Quaternion(r.orientation.x, r.orientation.y, r.orientation.z, r.orientation.w),
            new Vector3(r.position.x, r.position.y, r.position.z),
          ));
        if (matrices.length === 0) continue;
        const rock = field.kind === 'debris'
          ? buildWreckage(this.scene, `wreckage-${field.id}-${variant}`, variant)
          : field.kind === 'hulks' ? buildHulk(this.scene, `hulk-${field.id}-${variant}`, variant)
          : field.kind === 'teeth' ? buildTooth(this.scene, `tooth-${field.id}-${variant}`, variant) : buildRock(this.scene, field.seed + variant);
        rock.material = material;
        rock.parent = root;
        rock.alwaysSelectAsActiveMesh = true;
        rock.thinInstanceAdd(matrices);
        alike.forEach((r, index) => this.rocks.set(r, { mesh: rock, index }));
        const tints = matrices.flatMap((_, i) => {
          const shade = field.kind === 'teeth' ? 1 - ((i * 37) % 20) / 100 : 0.75 + ((i * 37) % 50) / 100;
          return [shade, shade, shade, 1];
        });
        rock.thinInstanceSetBuffer(VertexBuffer.ColorKind, new Float32Array(tints), 4, true);
      }
      if (field.kind === 'hulks') this.lightHulks(field.id, rocks, root);
    }
  }
}
