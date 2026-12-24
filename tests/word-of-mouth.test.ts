import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { createPilot, parseProgress, progressOf } from '../src/sim/pilot';
import { RACES } from '../src/sim/race/events';
import { skinsFor } from '../src/sim/race/skins';
import { NO_CONTROLS, STARTER_SHIP as S } from '../src/sim/ship';
import { type Topic, answer, checkRaces, nodesOf, objective, stepNow, topicsAt } from '../src/sim/stories';
import type { NodeDef } from '../src/sim/story-file';
import { type SystemDef, problemsWith } from '../src/sim/system';
import { surfaceOf } from '../src/sim/surface';
import { createUniverse } from '../src/sim/travel';
import { type World, type WorldEvent, createWorld, stepWorld } from '../src/sim/world';

const SYSTEMS = loadSystems();
const start = (id: string, pilot = createPilot()): World => createWorld(SYSTEMS.find((s) => s.id === id)!, S, pilot, SYSTEMS);
const plain = (text: string): string => text.toLowerCase().replace(/[’']/g, "'").replace(/[“”"]/g, '');
const bare = (name: string): string => plain(name).replace(/^(the|a|an) /, '');

/** Everything that one person says, in small talk and in stories. */
const saidBy = (def: SystemDef, who: string): string => plain([
  ...def.conversations.filter((c) => c.who === who).flatMap((c) => c.nodes),
  ...def.stories.flatMap((s) => s.steps).flatMap((s) => (s.do === 'talk' && s.who === who ? s.nodes : [])),
].map((n) => n.says).join(' '));
const talk = new Map(SYSTEMS.map((s) => [s.id, plain([...s.people.map((p) => saidBy(s, p.id)), ...s.stories.flatMap((t) => [t.description, ...t.steps.map((x) => x.task)])].join(' '))]));
const everywhere = [...talk.values()].join(' ');

/** A system that only hidden doors lead to. Those are for finding, so nobody gives them away. */
const isSecret = (id: string): boolean => SYSTEMS.every((s) => s.wormholes.every((w) => w.leadsTo?.system !== id || w.hidden));

describe('word of mouth', () => {
  it('knows about every race and chase, in space and in other systems', () => {
    for (const race of RACES) {
      const [system, planet] = race.surface.split('/') as [string, string];
      const def = SYSTEMS.find((s) => s.id === system)!;
      const world = def.planets.find((p) => p.id === planet)!;
      const town = world.land!.stations.find((s) => s.id === race.station)!;
      const upThere = def.people.filter((p) => def.stations.some((s) => s.id === p.station)).map((p) => saidBy(def, p.id));
      expect(upThere.some((t) => t.includes(plain(town.name)) && t.includes(plain(world.name))), `nobody in ${def.name} sends pilots to ${race.name}`).toBe(true);
      // Somebody up there also puts the planet on the map.
      expect(def.conversations.some((c) => c.nodes.some((n) => n.choices.some((x) => x.shows === planet))), `${world.name} is not pointed out`).toBe(true);
      expect(SYSTEMS.some((s) => s.id !== system && talk.get(s.id)!.includes(plain(world.name)) && talk.get(s.id)!.includes(bare(def.name))), `nobody elsewhere knows about ${race.name}`).toBe(true);
      expect(SYSTEMS.some((s) => s.stories.some((t) => t.steps.some((x) => x.do === 'race' && x.race === race.id))), `${race.name} is in no story`).toBe(true);
    }
  });

  // Nobody needs to be told where the sun is.
  it('leaves nothing out: somebody mentions every place, every secret and every way that is hard to find', () => {
    const missing = SYSTEMS.flatMap((def) => {
      const lands = def.planets.flatMap((p) => (p.land ? [p.land] : []));
      const things = [
        ...def.planets, ...def.stations, ...def.fields, ...def.clouds, ...def.spheres, ...def.rings, ...def.holes, ...def.comets, ...def.derelicts, ...def.fortresses,
        ...def.ruins, ...def.birds, ...def.worms, ...def.freighters, ...def.trains, ...def.warrens, ...def.secrets,
        ...def.wormholes.filter((w) => w.hidden && w.leadsTo && !isSecret(w.leadsTo.system)),
        ...lands.flatMap((l) => [...l.stations, ...l.derelicts, ...l.ruins]),
      ];
      return things.filter((t) => !talk.get(def.id)!.includes(bare(t.name))).map((t) => `${def.name}: ${t.name}`);
    });
    expect(missing).toEqual([]);
  });

  it('spreads from system to system, but gives nothing secret away', () => {
    for (const def of SYSTEMS) {
      const others = SYSTEMS.filter((s) => s.id !== def.id && talk.get(s.id)!.includes(plain(def.name))).map((s) => s.name);
      if (isSecret(def.id)) expect(others, `${def.name} is supposed to be a secret`).toEqual([]);
      else expect(others.length, `nobody anywhere else has heard of ${def.name}`).toBeGreaterThan(0);
    }
    expect(SYSTEMS.filter((s) => isSecret(s.id)).map((s) => s.id).sort()).toEqual(['stadium', 'youw-velkome']);
    // Whoever sends a pilot to look for something hidden says roughly where, and leaves the rest to them.
    for (const def of SYSTEMS) {
      const hidden = new Set([...def.wormholes.filter((w) => w.hidden), ...def.secrets].map((x) => x.id));
      expect(def.conversations.flatMap((c) => c.nodes).flatMap((n) => n.choices).filter((c) => c.shows && hidden.has(c.shows))).toEqual([]);
    }
  });

  it('mentions what a ship can do', () => {
    for (const words of ['ping', 'mining beam', 'inventory', 'galaxy map', 'escort', 'league table', 'cloak', 'slingshot', 'battleship shield', 'turret', 'mines', 'air brake', 'pictures', 'designer', 'journal', 'showroom', 'music']) expect(everywhere, words).toContain(words);
  });

  it('is short enough to listen to', () => {
    for (const def of SYSTEMS) for (const c of def.conversations) for (const n of c.nodes) expect(n.says.split(/\s+/).length, `${c.id}, ${n.id}`).toBeLessThanOrEqual(75);
  });
});

describe('pointing somewhere out', () => {
  const pointers = (def: SystemDef): { who: string; node: NodeDef }[] => def.conversations.flatMap((c) => c.nodes.map((node) => ({ who: c.who, node })));

  it('always finds something that is really there', () => {
    let count = 0;
    for (const def of SYSTEMS) {
      const above = start(def.id);
      for (const { who, node } of pointers(def)) {
        const { station } = def.people.find((p) => p.id === who)!;
        const planet = def.planets.find((p) => p.land?.stations.some((s) => s.id === station));
        for (const { shows } of node.choices) {
          if (!shows) continue;
          count++;
          const world = planet ? createWorld(surfaceOf(def, planet), S, createPilot(), SYSTEMS) : above;
          expect(world.places.some((p) => p.id === shows), `${def.name}: ${who} points at ${shows}`).toBe(true);
        }
      }
    }
    expect(count).toBeGreaterThan(200);
  });

  it('puts the name on the map, and stays there when the game is saved', () => {
    const universe = createUniverse(SYSTEMS, 'first-light', null, [], () => 0.5);
    const world = universe.current;
    const topic = topicsAt(world, 'concord-station').find((t) => t.kind === 'chat' && t.conversation.id === 'kip-races') as Topic;
    const ochre = world.places.find((p) => p.id === 'ochre')!;
    expect([ochre.named, ochre.charted]).toEqual([false, false]);
    const events: WorldEvent[] = [];
    answer(world, topic, nodesOf(topic).flatMap((n) => n.choices).find((c) => c.shows === 'ochre')!, events);
    expect(events).toEqual([{ type: 'lead', place: ochre }]);
    // Hearing about a place is not the same as going there.
    expect([ochre.named, ochre.charted]).toEqual([true, false]);
    const saved = parseProgress(JSON.parse(JSON.stringify(progressOf(universe.worlds.values(), world, null, null))))!;
    expect(saved.found['first-light']!.named).toEqual(['ochre']);
    // Games from before anybody pointed things out still open.
    const old = JSON.parse(JSON.stringify(saved)) as { found: Record<string, { named?: string[] }> };
    for (const f of Object.values(old.found)) delete f.named;
    expect(parseProgress(old)!.found['first-light']!.named).toEqual([]);
  });

  it('is turned down where it could not work', () => {
    const def = SYSTEMS[0]!;
    const from = (who: string, shows: string): string[] => problemsWith({ ...def, conversations: [{ id: 'a-tip', who, about: 'A tip', nodes: [{ id: 'start', says: 'Over there.', choices: [{ says: 'Thanks.', shows }] }] }] });
    expect(from('odile', 'ochre')).toEqual([]);
    expect(from('odile', 'nowhere')).toEqual(['a-tip: nowhere cannot be pointed out from there']);
    expect(from('odile', 'copperhead')).toEqual(['a-tip: copperhead cannot be pointed out from there']);
    expect(from('marge', 'ochre')).toEqual(['a-tip: ochre cannot be pointed out from there']);
    expect(from('marge', 'copperhead')).toEqual([]);
  });
});

describe('a race in a story', () => {
  const tale = (world: World, id: string) => world.tales.find((t) => t.def.id === id)!;
  const at = (world: World, id: string, step: string): void => { world.pilot.stories[tale(world, id).key] = { step, count: 0, done: false }; };

  it('points to the planet from space, and to the town from the ground', () => {
    const world = start('first-light');
    at(world, 'the-sheriffs-hat', 'chase');
    expect(objective(world, tale(world, 'the-sheriffs-hat'))).toMatchObject({ place: { id: 'ochre' } });
    const def = SYSTEMS[0]!;
    const below = createWorld(surfaceOf(def, def.planets.find((p) => p.id === 'ochre')!), S, world.pilot, SYSTEMS);
    expect(objective(below, tale(below, 'the-sheriffs-hat'))).toMatchObject({ place: { id: 'copperhead' } });
  });

  it('goes on only once it is won, if it has to be', () => {
    const world = start('first-light');
    const hat = tale(world, 'the-sheriffs-hat');
    at(world, 'the-sheriffs-hat', 'chase');
    const events: WorldEvent[] = [];
    checkRaces(world, events);
    world.pilot.races['stop-thief'] = { place: 2, time: 90, lap: 40 };
    checkRaces(world, events);
    expect(stepNow(world, hat)?.id).toBe('chase');
    expect(events).toEqual([]);
    world.pilot.races['stop-thief'] = { place: 1, time: 90, lap: 40 };
    checkRaces(world, events);
    expect(stepNow(world, hat)?.id).toBe('cell');
    expect(events).toContainEqual(expect.objectContaining({ type: 'story', phase: 'step' }));
  });

  it('counts whatever was flown before, and the stickers end up on the racer', () => {
    const world = start('the-narrows');
    const collection = tale(world, 'the-sticker-collection');
    const skin = (): boolean => skinsFor(world).find((s) => s.id === 'stickers')!.won;
    for (const { id } of RACES) world.pilot.races[id] = { place: 7, time: 200, lap: 60 };
    at(world, 'the-sticker-collection', 'cup');
    stepWorld(world, NO_CONTROLS, 1 / 60);
    stepWorld(world, NO_CONTROLS, 1 / 60);
    expect(stepNow(world, collection)?.id).toBe('two');
    at(world, 'the-sticker-collection', 'coil');
    for (let i = 0; i < 4; i++) stepWorld(world, NO_CONTROLS, 1 / 60);
    expect(stepNow(world, collection)?.id).toBe('all');
    expect(skin()).toBe(false);
    const last = stepNow(world, collection)!;
    const topic: Topic = { kind: 'story', who: SYSTEMS.find((s) => s.id === 'the-narrows')!.people.find((p) => p.id === 'dot')!, tale: collection, step: last } as unknown as Topic;
    answer(world, topic, nodesOf(topic).flatMap((n) => n.choices).find((c) => c.leads === 'next')!, []);
    expect(skin()).toBe(true);
  });
});
