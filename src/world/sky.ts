/** Céu em gradiente com sol (shader barato), mapa de ambiente PMREM para reflexos e cenário de fundo (morro + serra). */
import * as THREE from 'three';
import { Rng } from '../util/rng';

export const SUN_DIR = new THREE.Vector3(-0.55, 0.42, 0.62).normalize(); // fim de tarde
export const HORIZON = new THREE.Color(0xc9cdd0);

export function makeSky(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sunDir: { value: SUN_DIR }, top: { value: new THREE.Color(0x3d6fa8) }, mid: { value: new THREE.Color(0x9fbad3) }, horizon: { value: HORIZON }, sunCol: { value: new THREE.Color(0xffd9a0) } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w; }',
    fragmentShader: `uniform vec3 sunDir, top, mid, horizon, sunCol; varying vec3 vDir;
      void main(){ float h = clamp(vDir.y, -0.2, 1.0);
        vec3 c = mix(horizon, mid, smoothstep(0.0, 0.18, h)); c = mix(c, top, smoothstep(0.18, 0.85, h));
        if (h < 0.0) c = mix(horizon, vec3(0.42,0.44,0.43), smoothstep(0.0,-0.2,h));
        float s = max(dot(normalize(vDir), sunDir), 0.0);
        c += sunCol * (pow(s, 600.0) * 6.0 + pow(s, 12.0) * 0.35 + pow(s, 3.0) * 0.08 * (1.0 - h));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), mat);
  m.frustumCulled = false; m.renderOrder = -10; m.matrixAutoUpdate = true;
  return m;
}

export function makeEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene(); const sky = makeSky(); sky.scale.setScalar(0.1); s.add(sky);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0.02, 0.1, 200);
  pm.dispose(); sky.geometry.dispose(); (sky.material as THREE.Material).dispose();
  return rt.texture;
}

/** Morro do Cruzeiro ao fundo (casinhas instanciadas) + serra distante. Sem neblina: névoa "pintada" na cor. */
export function makeBackdrop(houses: number, bounds: number): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group(); const rng = new Rng(31); const disposables: { dispose(): void }[] = [];
  const haze = (c: number, k: number) => new THREE.Color(c).lerp(HORIZON, k);
  const hillH = (x: number, z: number) => { const d = Math.hypot(x / 1.6, z); return Math.max(0, 70 * Math.exp(-(d * d) / (2 * 120 * 120))) + 6 * Math.sin(x * 0.03) * Math.cos(z * 0.04); };
  const hcx = 40, hcz = -bounds - 175; // morro ao norte
  const hg = new THREE.PlaneGeometry(700, 360, 70, 36); hg.rotateX(-Math.PI / 2);
  const hp = hg.attributes.position as THREE.BufferAttribute; const cols = new Float32Array(hp.count * 3);
  for (let i = 0; i < hp.count; i++) {
    const x = hp.getX(i), z = hp.getZ(i); const y = hillH(x, z) - (z > 120 ? (z - 120) * 0.4 : 0); hp.setY(i, y);
    const c = haze(y > 22 ? 0x46663a : 0x6a6656, 0.2 + rng.range(-0.04, 0.04)); cols.set([c.r, c.g, c.b], i * 3);
  }
  hg.setAttribute('color', new THREE.BufferAttribute(cols, 3)); hg.computeVertexNormals();
  const hm = new THREE.MeshLambertMaterial({ vertexColors: true, fog: false });
  const hill = new THREE.Mesh(hg, hm); hill.position.set(hcx, -1, hcz); group.add(hill); disposables.push(hg, hm);
  // casinhas no morro (densas na base, rareando no alto, mata no topo)
  const hb = new THREE.BoxGeometry(1, 1, 1); hb.translate(0, 0.5, 0);
  const hmat = new THREE.MeshLambertMaterial({ fog: false });
  const im = new THREE.InstancedMesh(hb, hmat, houses); const m = new THREE.Matrix4(); const pal = [0xc9b28a, 0xb86a44, 0xcfc2ab, 0x9fb88a, 0x8fa0b0, 0xc8907e, 0xa45a36, 0x8a857c, 0xb0643c, 0xa86440];
  let n = 0;
  for (let tries = 0; n < houses && tries < houses * 6; tries++) {
    const x = rng.range(-330, 330), z = rng.range(-10, 170); const y = hillH(x, z) - (z > 120 ? (z - 120) * 0.4 : 0);
    if (y > 46 || (y > 26 && rng.chance(0.7)) || z > 165) continue;
    const w = rng.range(3, 6), d = rng.range(3, 6), h = rng.range(2.6, 6.5);
    m.compose(new THREE.Vector3(hcx + x, y - 1.5, hcz + z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.range(-0.3, 0.3)), new THREE.Vector3(w, h, d));
    im.setMatrixAt(n, m); im.setColorAt(n, haze(rng.pick(pal), 0.16).multiplyScalar(0.72)); n++;
  }
  im.count = n; im.computeBoundingSphere(); group.add(im); disposables.push(hb, hmat);
  // serra distante (anel de picos azulados)
  const rg = new THREE.CylinderGeometry(900, 900, 1, 96, 1, true); const rp = rg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rp.count; i++) if (rp.getY(i) > 0) { const a = Math.atan2(rp.getZ(i), rp.getX(i)); rp.setY(i, 60 + 70 * Math.abs(Math.sin(a * 3.1)) + 40 * Math.sin(a * 11.3) ** 2); } else rp.setY(i, -5);
  rg.computeVertexNormals();
  const rmat = new THREE.MeshBasicMaterial({ color: haze(0x52687a, 0.45), fog: false, side: THREE.BackSide });
  const ring = new THREE.Mesh(rg, rmat); group.add(ring); disposables.push(rg, rmat);
  // chão externo
  const og = new THREE.RingGeometry(bounds + 3, 950, 48, 2); og.rotateX(-Math.PI / 2);
  const omat = new THREE.MeshLambertMaterial({ color: haze(0x5a5a52, 0.3), fog: false });
  const outer = new THREE.Mesh(og, omat); outer.position.y = -0.05; group.add(outer); disposables.push(og, omat);
  group.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
  return { group, dispose: () => disposables.forEach((d) => d.dispose()) };
}
