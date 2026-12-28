/**
 * The camera for watching a battle rather than playing it.
 *
 * It keeps both fighters in the frame: it looks at the point between them and
 * draws back as they spread apart. When a card resolves, the camera leans
 * toward where it happened for a moment and then eases back between the
 * fighters, so it moves from one effect to the next instead of jumping. It
 * also circles slowly, so the arena is seen to be a place. The battle board
 * owns the camera it moves; this only writes to it.
 *
 * It is used behind the fighter-select screen, where two computer players
 * fight all the time, and can be switched on during the review of a battle.
 */

/** Positions are in sixteenths of a unit, as the battle reports them. */
const UNIT = 16;
/** The arena's centre and half-width, in units. */
const CENTRE = 50;
const HALF = 50;
/** How long the camera leans toward an effect before easing back, in seconds. */
const LEAN_SECONDS = 1.1;

export class ReplayCam {
  constructor(board) {
    this.board = board;
    this.x = CENTRE;
    this.z = CENTRE;
    this.zoom = 1;
    this.yaw = board.camera.yaw;
    this.pitch = 0.74;
    this.lean = null;
    this.leanLeft = 0;
  }

  /** Something just happened at a battle position (in sixteenths of a unit). */
  focusOn(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    this.lean = { x: x / UNIT, z: z / UNIT };
    this.leanLeft = LEAN_SECONDS;
  }

  /**
   * Move the camera for this frame. `frame` is the battle frame on show;
   * `dt` is the time since the last frame in seconds.
   */
  update(dt, frame) {
    const live = (frame && Array.isArray(frame.fighters) ? frame.fighters : []).filter((fighter) => fighter && !fighter.dead);
    let betweenX = CENTRE;
    let betweenZ = CENTRE;
    let spread = 36;
    if (live.length >= 2) {
      const a = live[0];
      const b = live[1];
      betweenX = (a.x + b.x) / (2 * UNIT);
      betweenZ = (a.z + b.z) / (2 * UNIT);
      spread = Math.hypot(a.x - b.x, a.z - b.z) / UNIT;
    } else if (live.length === 1) {
      betweenX = live[0].x / UNIT;
      betweenZ = live[0].z / UNIT;
      spread = 18;
    }
    // Lean toward the latest effect, most at first and less as it fades.
    let towardX = betweenX;
    let towardZ = betweenZ;
    if (this.lean && this.leanLeft > 0) {
      const strength = 0.5 * Math.min(1, this.leanLeft / (LEAN_SECONDS * 0.6));
      towardX = betweenX + (this.lean.x - betweenX) * strength;
      towardZ = betweenZ + (this.lean.z - betweenZ) * strength;
      this.leanLeft -= dt;
    }
    // Never look off the arena, and keep the whole spread of the fight in
    // frame: the further apart the fighters, the further back the camera.
    towardX = clamp(towardX, CENTRE - HALF * 0.7, CENTRE + HALF * 0.7);
    towardZ = clamp(towardZ, CENTRE - HALF * 0.7, CENTRE + HALF * 0.7);
    const wantedZoom = clamp(1.95 - spread / 85, 1.1, 1.95);
    // Easing: a share of the remaining distance each frame, so the camera
    // tweens rather than snaps, at any frame rate.
    const ease = 1 - Math.exp(-dt * 3.4);
    const zoomEase = 1 - Math.exp(-dt * 1.9);
    this.x += (towardX - this.x) * ease;
    this.z += (towardZ - this.z) * ease;
    this.zoom += (wantedZoom - this.zoom) * zoomEase;
    this.yaw += dt * 0.075;
    const camera = this.board.camera;
    camera.panX = this.x - CENTRE;
    camera.panZ = this.z - CENTRE;
    camera.zoom = this.zoom;
    camera.yaw = this.yaw;
    camera.pitch = this.pitch;
  }
}

function clamp(n, low, high) {
  return n < low ? low : n > high ? high : n;
}
