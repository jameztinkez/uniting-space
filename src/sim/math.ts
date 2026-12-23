/** Plain double-precision maths. The simulation must not depend on the renderer. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const vec = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3): Vec3 => vec(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a: Vec3, b: Vec3): Vec3 => vec(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a: Vec3, s: number): Vec3 => vec(a.x * s, a.y * s, a.z * s);
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
// Math.hypot guards against overflow that never happens here, and costs several times as much.
export const length = (a: Vec3): number => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
export const distance = (a: Vec3, b: Vec3): number => {
  const x = a.x - b.x;
  const y = a.y - b.y;
  const z = a.z - b.z;
  return Math.sqrt(x * x + y * y + z * z);
};
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a);
  return l > 1e-9 ? scale(a, 1 / l) : vec(0, 0, 1);
};
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 =>
  vec(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Exponential approach: `tau` is the time in seconds to close ~63% of the gap. Independent of step size. */
export const approach = (current: number, target: number, tau: number, dt: number): number =>
  target + (current - target) * Math.exp(-dt / tau);

export const identity = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 });

/** Hamilton product: applying the result is "b first, then a". `mul(q, local)` turns in the ship's own frame. */
/** The turn that undoes another. */
export const conjugate = ({ x, y, z, w }: Quat): Quat => ({ x: -x, y: -y, z: -z, w });

export const mul = (a: Quat, b: Quat): Quat => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
});

export const normalizeQuat = (q: Quat): Quat => {
  const l = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l };
};

/** Quaternion for a rotation vector (axis * angle, radians). */
export const fromRotationVector = (r: Vec3): Quat => {
  const angle = length(r);
  if (angle < 1e-9) return identity();
  const s = Math.sin(angle / 2) / angle;
  return { x: r.x * s, y: r.y * s, z: r.z * s, w: Math.cos(angle / 2) };
};

export const rotate = (q: Quat, v: Vec3): Vec3 => {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return vec(
    v.x + q.w * tx + q.y * tz - q.z * ty,
    v.y + q.w * ty + q.z * tx - q.x * tz,
    v.z + q.w * tz + q.x * ty - q.y * tx,
  );
};

export const slerp = (a: Quat, b: Quat, t: number): Quat => {
  let cos = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  const sign = cos < 0 ? -1 : 1;
  cos *= sign;
  let wa = 1 - t;
  let wb = t;
  if (cos < 0.9995) {
    const theta = Math.acos(cos);
    const sin = Math.sin(theta);
    wa = Math.sin((1 - t) * theta) / sin;
    wb = Math.sin(t * theta) / sin;
  }
  wb *= sign;
  return normalizeQuat({
    x: a.x * wa + b.x * wb,
    y: a.y * wa + b.y * wb,
    z: a.z * wa + b.z * wb,
    w: a.w * wa + b.w * wb,
  });
};

/** Orientation facing `dir` with no roll. +Z is forward, +Y is up, +X is right. */
/** Turns +Z to face `forward`, with +Y towards `up`. The two have to be at right angles. */
export const standRotation = (forward: Vec3, up: Vec3): Quat => {
  const right = cross(up, forward);
  const [a, b, c] = [right.x, up.y, forward.z];
  const of = (n: number): number => Math.sqrt(Math.max(0, 1 + n)) * 2;
  if (a + b + c > 0) {
    const s = of(a + b + c);
    return { w: s / 4, x: (up.z - forward.y) / s, y: (forward.x - right.z) / s, z: (right.y - up.x) / s };
  }
  if (a > b && a > c) {
    const s = of(a - b - c);
    return { w: (up.z - forward.y) / s, x: s / 4, y: (up.x + right.y) / s, z: (forward.x + right.z) / s };
  }
  if (b > c) {
    const s = of(b - a - c);
    return { w: (forward.x - right.z) / s, x: (up.x + right.y) / s, y: s / 4, z: (forward.y + up.z) / s };
  }
  const s = of(c - a - b);
  return { w: (right.y - up.x) / s, x: (forward.x + right.z) / s, y: (forward.y + up.z) / s, z: s / 4 };
};

export const lookRotation = (dir: Vec3): Quat => {
  const d = normalize(dir);
  const yaw = Math.atan2(d.x, d.z);
  const pitch = -Math.asin(clamp(d.y, -1, 1));
  return mul(fromRotationVector(vec(0, yaw, 0)), fromRotationVector(vec(pitch, 0, 0)));
};

export const cross = (a: Vec3, b: Vec3): Vec3 =>
  vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);

export const approachVec = (current: Vec3, target: Vec3, tau: number, dt: number): Vec3 =>
  lerp(target, current, Math.exp(-dt / tau));

/** Angle between two unit vectors, in radians. */
export const angleBetween = (a: Vec3, b: Vec3): number => Math.acos(clamp(dot(a, b), -1, 1));

/** Turns unit vector `from` towards unit vector `to` by at most `maxAngle` radians. */
export const turnTowards = (from: Vec3, to: Vec3, maxAngle: number): Vec3 => {
  const angle = angleBetween(from, to);
  if (angle <= maxAngle) return to;
  let side = sub(to, scale(from, dot(from, to)));
  if (length(side) < 1e-6) side = cross(from, Math.abs(from.y) < 0.9 ? vec(0, 1, 0) : vec(1, 0, 0));
  return normalize(add(scale(from, Math.cos(maxAngle)), scale(normalize(side), Math.sin(maxAngle))));
};

/** Closest a point moving in a straight line from `a` to `b` comes to the origin. */
export const closestToOrigin = (a: Vec3, b: Vec3): number => {
  const path = sub(b, a);
  const span = dot(path, path);
  const t = span > 0 ? clamp(-dot(a, path) / span, 0, 1) : 0;
  return length(add(a, scale(path, t)));
};
