import { describe, expect, it } from 'vitest';
import { loadSystems } from '../src/data/systems';
import { logMark, stow } from '../src/sim/derelicts';
import { type Lead, canFollow, journal, journalPage, raceOn } from '../src/sim/journal';
import { parseProgress, progressOf } from '../src/sim/pilot';
import { treasure, wordsMark } from '../src/sim/ruins';
import { type Topic, answer, nodesOf, topicsAt } from '../src/sim/stories';
import { surfaceBelow, createUniverse, descend, type Universe } from '../src/sim/travel';
import { nextLeg, startTrip } from '../src/sim/trips';
import { stepWorld } from '../src/sim/world';
import { NO_CONTROLS } from '../src/sim/ship';

const SYSTEMS = loadSystems();
const start = (id = 'first-light'): Universe => createUniverse(SYSTEMS, id, null, [], () => 0.5);
const def = (id: string) => SYSTEMS.find((s) => s.id === id)!;
const page = (u: Universe, id = 'first-light') => journalPage(u, def(id));
const topic = (id: string): Topic => ({ kind: 'chat', person: def('first-light').people.find((p) => p.station === 'concord-station')!, conversation: def('first-light').conversations.find((c) => c.id === id)!, key: `first-light/${id}` });

describe('the journal', () => {
  it('starts with a blank page for the system you are in', () => {
    const pages = journal(start());
    expect(pages.map((p) => p.system.id)).toEqual(['first-light']);
    expect([pages[0]!.heard, pages[0]!.read, pages[0]!.seen, pages[0]!.stories]).toEqual([[], [], [], []]);
  });

  it('writes down what was said, but only the parts you asked about', () => {
    const u = start();
    const chat = topicsAt(u.current, 'concord-station').find((t) => t.kind === 'chat' && t.conversation.id === 'kip-races')!;
    const nodes = nodesOf(chat);
    const first = nodes[0]!.choices.find((c) => c.then)!;
    answer(u.current, chat, first, []);
    // Talks count once they are over.
    expect(page(u).heard).toEqual([]);
    answer(u.current, chat, nodes.find((n) => n.id === first.then)!.choices.find((c) => !c.then) ?? null, []);
    const [entry] = page(u).heard;
    expect(entry).toMatchObject({ person: 'Kip Adeyo', station: 'Concord Station' });
    expect(entry!.says).toEqual(nodes.filter((n) => n === nodes[0] || n.id === first.then).map((n) => n.says));
    expect(nodes.length).toBeGreaterThan(entry!.says.length);
    // It is still there after a save, and a game from before the journal shows all of the talk.
    const saved = parseProgress(JSON.parse(JSON.stringify(progressOf(u.worlds.values(), u.current, null))))!;
    expect(page(createUniverse(SYSTEMS, 'first-light', saved)).heard[0]!.says).toEqual(entry!.says);
    const old = JSON.parse(JSON.stringify(saved)) as { pilot: { notes?: unknown } };
    delete old.pilot.notes;
    expect(page(createUniverse(SYSTEMS, 'first-light', parseProgress(old)!)).heard[0]!.says).toHaveLength(nodes.length);
  });

  it('puts the places that were mentioned beside it, and says which have a race', () => {
    const u = start();
    answer(u.current, topic('kip-races'), null, []);
    delete u.current.pilot.notes['first-light/kip-races'];
    const { leads } = page(u).heard[0]!;
    const ochre = leads.find((l) => l.id === 'ochre')!;
    expect(ochre).toMatchObject({ name: 'Ochre', planet: null, state: 'known' });
    expect(raceOn(ochre)).toBeTruthy();
    expect(leads.some((l) => l.id === 'concord-station')).toBe(false);
    expect(canFollow(u, ochre)).toBe(true);
    expect(startTrip(u, { system: 'first-light', planet: null, station: 'ochre', name: 'Ochre' })).toBe(true);
    expect(nextLeg(u)).toMatchObject({ id: 'ochre' });
    // Systems nobody has been to are named, but there is no flying to them.
    const far = leads.find((l) => l.id === null) as Lead;
    expect(far.state).toBe('unseen');
    expect(canFollow(u, far)).toBe(false);
  });

  it('never gives a way to something that still has to be found', () => {
    for (const system of SYSTEMS) {
      const u = start(system.id);
      for (const c of system.conversations) u.current.pilot.heard.push(`${system.id}/${c.id}`);
      const leads = page(u, system.id).heard.flatMap((e) => e.leads);
      const lost = new Set([...system.secrets.map((s) => s.id), ...u.current.places.filter((p) => p.hidden || p.debris || p.enclosure).map((p) => p.id)]);
      for (const l of leads.filter((x) => x.system === system && x.planet === null && x.id !== null)) {
        if (u.current.places.find((p) => p.id === l.id)?.charted) continue;
        expect(canFollow(u, l), `${system.name}: ${l.name}`).toBe(!lost.has(l.id!));
      }
      // Every secret comes up somewhere, so every one of them ends up in the journal.
      for (const s of system.secrets) expect(leads.some((l) => l.id === s.id && l.state === 'secret'), `${system.name}: ${s.name}`).toBe(true);
    }
  });

  it('keeps logs, words on walls, pictures and finds', () => {
    let logs = 0;
    for (const system of SYSTEMS) {
      const u = start(system.id);
      const w = u.current;
      for (const d of w.derelicts) {
        expect(stow(d, []).find((c) => c.contents.kind === 'credits')?.once).toBe(logMark(d.def.id));
        w.pilot.taken.push(logMark(d.def.id));
        logs++;
      }
      for (const r of w.ruins) {
        expect(treasure(r, []).find((c) => c.contents.kind === 'credits')?.once).toBe(wordsMark(r.def));
        w.pilot.taken.push(wordsMark(r.def));
        logs++;
      }
      for (const s of system.secrets) w.pilot.taken.push(`secret:${system.id}/${s.id}`);
      const p = page(u, system.id);
      expect(p.read.map((r) => r.text).sort()).toEqual([...w.derelicts.map((d) => d.def.log), ...w.ruins.map((r) => r.def.words)].sort());
      expect(p.seen.map((s) => s.name)).toEqual(system.secrets.map((s) => s.name));
    }
    expect(logs).toBeGreaterThan(8);
  });

  it('has a page with the sights of a planet', () => {
    const u = start();
    const planet = u.current.places.find((p) => p.id === 'ochre')!;
    descend(u, surfaceBelow(u, planet)!);
    const sight = u.current.places.find((p) => p.kind === 'sight')!;
    u.current.ship.position = { ...sight.position, y: sight.position.y + 30 };
    u.current.ship.previousPosition = { ...u.current.ship.position };
    stepWorld(u.current, NO_CONTROLS, 1 / 60);
    expect(page(u).seen).toEqual([{ key: `ochre/${sight.name}`, name: `${sight.name}, on Ochre`, text: sight.description }]);
  });
});
