import { type Quat, type Vec3, lerp, slerp, sub } from '../sim/math';
import type { World } from '../sim/world';

interface Mover {
  position: Vec3;
  previousPosition: Vec3;
}

/**
 * One moment to draw, somewhere between the last two simulation steps. Everything that moves must
 * use the same moment: at warp speed, one step of disagreement is over 80 metres.
 */
export class Frame {
  readonly position: Vec3;
  readonly orientation: Quat;

  constructor(readonly world: World, readonly blend: number) {
    const { ship } = world;
    this.position = lerp(ship.previousPosition, ship.position, blend);
    this.orientation = slerp(ship.previousOrientation, ship.orientation, blend);
  }

  /** Where a moving thing is, relative to the player's ship. */
  offsetOf(mover: Mover): Vec3 {
    return sub(lerp(mover.previousPosition, mover.position, this.blend), this.position);
  }

  offsetTo(place: Vec3): Vec3 {
    return sub(place, this.position);
  }
}
