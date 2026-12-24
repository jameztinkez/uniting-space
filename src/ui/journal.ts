import { type HeardEntry, type JournalPage, type Lead, canFollow, journal, raceOn } from '../sim/journal';
import { systemNow } from '../sim/travel';
import type { Universe } from '../sim/travel';
import type { Trip } from '../sim/trips';
import { h } from './dom';

export interface JournalEvents {
  /** Send the autopilot somewhere, in this system or another. */
  onTrip(trip: Trip): void;
  /** Make every wormhole lead to this system. */
  onCourse(system: string): void;
}

const ABOUT: Record<Lead['state'], string> = {
  known: 'You haven’t been there yet', been: 'You’ve been there', secret: 'Not found yet', found: 'You found it', unseen: 'A system you haven’t been to',
};

/** A page for each system, of what the pilot has heard, read and seen there. */
export class JournalSheet {
  private readonly body = h('div', { className: 'journal' });
  private universe!: Universe;
  private picked: string | null = null;
  private everything = false;

  constructor(private readonly events: JournalEvents) {}

  open(universe: Universe): HTMLElement {
    // Begin with where the pilot is each time.
    this.universe = universe;
    this.picked = systemNow(universe).id;
    this.draw();
    return this.body;
  }

  private draw(top = true): void {
    const focused = this.body.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined;
    const scrolled = top ? 0 : this.body.querySelector('.pages')?.scrollTop ?? 0;
    const pages = journal(this.universe);
    const page = pages.find((p) => p.system.id === this.picked) ?? pages[0]!;
    const list = h('ul', {}, ...pages.map((p) => {
      const count = p.heard.length + p.read.length + p.seen.length;
      const button = h('button', { type: 'button', className: 'charted', ariaPressed: String(p === page), onclick: () => { this.picked = p.system.id; this.draw(); } },
        h('span', { textContent: p.system.name }), h('span', { textContent: p.system.id === systemNow(this.universe).id ? 'You are here' : String(count) }));
      button.dataset.key = `page-${p.system.id}`;
      return h('li', {}, button);
    }));
    this.body.replaceChildren(h('div', { className: 'side' }, list), h('div', { className: 'pages' }, ...this.page(page)));
    this.body.querySelector('.pages')!.scrollTop = scrolled;
    if (focused) this.body.querySelector<HTMLElement>(`[data-key="${focused}"]`)?.focus();
  }

  private page({ system, stories, heard, read, seen }: JournalPage): Node[] {
    const useful = heard.filter((e) => e.leads.length > 0);
    const shown = this.everything ? heard : useful;
    const rest = heard.length - useful.length;
    const box = h('input', { type: 'checkbox', checked: this.everything, onchange: () => { this.everything = box.checked; this.draw(false); } });
    box.dataset.key = 'everything';
    const blank = stories.length + heard.length + read.length + seen.length === 0;
    return [
      h('h2', { textContent: system.name }),
      ...(blank ? [h('p', { className: 'note', textContent: 'Nothing yet. Talk to people at stations, look inside wrecks and ruins, and fly over planets, and it all goes in here.' })] : []),
      ...section('Stories', stories.map((s) => h('article', { className: s.done ? 'done' : '' }, h('h4', { textContent: s.name }), h('p', { className: 'by', textContent: s.done ? 'Finished' : 'Under way' }), h('p', { textContent: s.text })))),
      ...section('Heard', heard.length === 0 ? [] : [
        ...(rest > 0 ? [h('label', { className: 'check' }, box, ` Show small talk too (${rest} ${rest === 1 ? 'chat' : 'chats'} about nowhere in particular)`)] : []),
        ...shown.map((e) => this.heard(e)),
      ]),
      ...section('Read', read.map((r) => note(r.name, r.text))),
      ...section('Seen', seen.map((r) => note(r.name, r.text))),
    ];
  }

  private heard({ about, person, station, says, leads }: HeardEntry): HTMLElement {
    const [first, ...more] = says;
    return h('article', {}, h('h4', { textContent: about }), h('p', { className: 'by', textContent: `${person}, at ${station}` }),
      h('p', { textContent: `“${first}”` }),
      more.length > 0 ? h('details', {}, h('summary', { textContent: 'The rest of what they said' }), ...more.map((text) => h('p', { textContent: `“${text}”` }))) : null,
      leads.length > 0 ? h('ul', { className: 'leads' }, ...leads.map((l) => this.lead(l))) : null);
  }

  private lead(lead: Lead): HTMLElement {
    const race = raceOn(lead);
    const { system, planet, id, name, state } = lead;
    const down = planet ? system.planets.find((p) => p.id === planet)?.name : undefined;
    const go = canFollow(this.universe, lead) ? h('button', { type: 'button', textContent: 'Fly there', ariaLabel: `Fly to ${name}`, onclick: () => this.events.onTrip({ system: system.id, planet, station: id!, name }) })
      : id === null && state === 'been' ? h('button', { type: 'button', textContent: 'Set course', ariaLabel: `Set course for ${name}`, onclick: (e: Event) => {
        this.events.onCourse(system.id);
        (e.target as HTMLElement).replaceWith(h('span', { className: 'set', textContent: 'Course set. Any wormhole will do' }));
      } }) : null;
    return h('li', { className: state }, h('div', {}, h('strong', { textContent: down ? `${name}, on ${down}` : name }),
      h('span', { textContent: race && state !== 'been' ? `${ABOUT[state]}. There’s a race there` : race ? 'There’s a race there' : ABOUT[state] })), go);
  }
}

const section = (name: string, entries: Node[]): Node[] => (entries.length === 0 ? [] : [h('section', {}, h('h3', { textContent: name }), ...entries)]);
const note = (name: string, text: string): HTMLElement => h('article', {}, h('h4', { textContent: name }), h('p', { textContent: text }));
