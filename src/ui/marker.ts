import type { Vec3 } from '../sim/math';
import type { ScreenPoint } from '../render/view';
import { write } from './dom';
import { onTouch } from './touch';

export type ToScreen = (offset: Vec3) => ScreenPoint;

export const place = (element: HTMLElement, x: number, y: number, extra = ''): void => {
  element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) ${extra}`;
};

/** Pixels at the bottom of the screen kept clear for the instruments and equipment. */
const INSTRUMENTS = 250;
/** The same with touch controls, which leave the middle of the screen free. */
const INSTRUMENTS_TOUCH = 118;

/** A label pinned to something in space. When that thing is out of view it can become an arrow pointing to it. */
export class Marker {
  private readonly root = document.createElement('div');
  private readonly label = document.createElement('span');
  private readonly text = document.createTextNode('');
  private readonly bars = [document.createElement('b'), document.createElement('b')] as const;

  constructor(parent: HTMLElement, private readonly look: 'nav' | 'scanned' | 'hostile' | 'crate' | 'mine' | 'locked' | 'shelter' | 'stone' | 'story') {
    this.root.className = `marker ${look}`;
    this.label.append(this.text);
    if (look === 'locked') {
      this.bars[0].className = 'shield';
      this.label.append(...this.bars);
    }
    this.root.append(document.createElement('i'), this.label);
    this.hide();
    parent.append(this.root);
  }

  /** Shows it in a colour of its own, or in the usual one. */
  tint(colour: string | null): void {
    this.root.style.color = colour ?? '';
  }

  remove(): void {
    this.root.remove();
  }

  hide(): void {
    this.root.hidden = true;
  }

  show(at: ScreenPoint, text: string, health?: { shield: number; hull: number }): void {
    const arrow = this.look === 'nav' || this.look === 'locked' || this.look === 'shelter' || this.look === 'stone' || this.look === 'story';
    this.root.hidden = !at.visible && !arrow;
    if (this.root.hidden) return;
    write(this.text, text);
    if (health) {
      this.bars[0].style.transform = `scaleX(${health.shield})`;
      this.bars[1].style.transform = `scaleX(${health.hull})`;
    }
    this.root.classList.toggle('away', !at.visible);
    if (at.visible) {
      place(this.root, at.x, at.y);
      return;
    }
    // Park the arrow on a circle, pointing the way to turn. Each kind uses a circle of its own.
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const angle = Math.atan2(at.y - cy, at.x - cx);
    const reach = this.look === 'locked' ? 0.5 : this.look === 'shelter' || this.look === 'stone' ? 0.6 : this.look === 'story' ? 0.84 : 0.72;
    const radius = Math.max(60, Math.min(cx - 100, cy * reach));
    this.root.style.setProperty('--turn', `${angle + Math.PI / 2}rad`);
    place(this.root, cx + Math.cos(angle) * radius, Math.min(cy + Math.sin(angle) * radius, window.innerHeight - (onTouch() ? INSTRUMENTS_TOUCH : INSTRUMENTS)));
  }
}
