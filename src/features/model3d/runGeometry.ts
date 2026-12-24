import * as THREE from 'three';

type V = [number, number, number];

/**
 * Sweeps a round pipe or a flat duct along polylines and merges them into one mesh. The texture coordinate v is
 * the distance travelled, so a moving stripe texture shows which way the content flows.
 */
export function runGeometry(paths: V[][], r: number, duct: boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const sides = duct ? 4 : 8;
  const dir = new THREE.Vector3();
  const u = new THREE.Vector3();
  const w = new THREE.Vector3();
  const n = new THREE.Vector3();
  const ring = (c: THREE.Vector3, k: number, v: number, normal: THREE.Vector3 | null, side: number) => {
    // Ducts are twice as wide as high; vertical ducts are square.
    const a = duct ? (k / sides) * 2 * Math.PI + Math.PI / 4 : (k / sides) * 2 * Math.PI;
    const s = duct ? Math.SQRT2 : 1;
    const wide = duct && Math.abs(dir.y) < 0.5 ? 1.7 : 1;
    const p = c
      .clone()
      .addScaledVector(u, Math.cos(a) * r * s * wide)
      .addScaledVector(w, Math.sin(a) * r * s);
    if (normal) n.copy(normal);
    else n.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a));
    pos.push(p.x, p.y, p.z);
    nor.push(n.x, n.y, n.z);
    uv.push(side, v);
  };
  for (const pts of paths) {
    let len = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = new THREE.Vector3(...pts[i]);
      const b = new THREE.Vector3(...pts[i + 1]);
      const d = a.distanceTo(b);
      if (d < 1e-5) continue;
      dir.copy(b).sub(a).divideScalar(d);
      // u is horizontal across the run, w completes the frame.
      if (Math.abs(dir.y) > 0.9) u.set(1, 0, 0);
      else u.set(-dir.z, 0, dir.x).normalize();
      w.copy(u).cross(dir).normalize();
      // Corners overlap by the radius so bends look closed.
      a.addScaledVector(dir, i > 0 ? -r * 0.9 : 0);
      b.addScaledVector(dir, i + 2 < pts.length ? r * 0.9 : 0);
      for (let k = 0; k < sides; k++) {
        const base = pos.length / 3;
        const face = duct
          ? u
              .clone()
              .multiplyScalar(Math.cos(((k + 0.5) / 4) * 2 * Math.PI + Math.PI / 4))
              .addScaledVector(w, Math.sin(((k + 0.5) / 4) * 2 * Math.PI + Math.PI / 4))
          : null;
        ring(a, k, len, face, k / sides);
        ring(a, k + 1, len, face, (k + 1) / sides);
        ring(b, k, len + d, face, k / sides);
        ring(b, k + 1, len + d, face, (k + 1) / sides);
        idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
      len += d;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
