/** Construtor de geometria estática mesclada: um BufferGeometry por material e setor (poucas draw calls). */
import * as THREE from 'three';
export type V3 = [number, number, number];
const tmpC = new THREE.Color();

export class GeoBuilder {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  get vertexCount(): number { return this.pos.length / 3; }
  /** Quad p0→p1→p2→p3 em sentido anti-horário visto pela frente. uv: [u0,v0,u1,v1]. */
  quad(p0: V3, p1: V3, p2: V3, p3: V3, n: V3, uv: [number, number, number, number], color: number | THREE.Color = 0xffffff): void {
    const b = this.vertexCount;
    this.pos.push(...p0, ...p1, ...p2, ...p3);
    for (let i = 0; i < 4; i++) this.nor.push(...n);
    const [u0, v0, u1, v1] = uv; this.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    const c = color instanceof THREE.Color ? color : tmpC.setHex(color);
    for (let i = 0; i < 4; i++) this.col.push(c.r, c.g, c.b);
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  /** Caixa com UV em escala de mundo (su/sv = metros por repetição). faces: string com N S E W T B. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number | THREE.Color, su = 1, sv = 1, faces = 'NSEWT', uOff = 0, vOff = 0): void {
    const w = x1 - x0, d = z1 - z0, h = y1 - y0;
    const v0 = vOff, v1 = vOff + h / sv;
    if (faces.includes('S')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [uOff, v0, uOff + w / su, v1], color);
    if (faces.includes('N')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [uOff, v0, uOff + w / su, v1], color);
    if (faces.includes('E')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [uOff, v0, uOff + d / su, v1], color);
    if (faces.includes('W')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [uOff, v0, uOff + d / su, v1], color);
    if (faces.includes('T')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [x0 / su, -z1 / su, x1 / su, -z0 / su], color);
    if (faces.includes('B')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [0, 0, w / su, d / su], color);
  }
  /** Face vertical única com UV explícito (fachadas com janelas alinhadas). */
  wall(face: 'N' | 'S' | 'E' | 'W', x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, uv: [number, number, number, number], color: number | THREE.Color, aoBottom = 1): void {
    const start = this.col.length;
    this.wallRaw(face, x0, z0, x1, z1, y0, y1, uv, color);
    // AO falso: escurece os 2 vértices da base (gradiente até o topo) — oclusão de contato sem custo de GPU
    if (aoBottom !== 1) for (let k = 0; k < 6; k++) this.col[start + k] *= aoBottom;
  }
  private wallRaw(face: 'N' | 'S' | 'E' | 'W', x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, uv: [number, number, number, number], color: number | THREE.Color): void {
    if (face === 'S') this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], uv, color);
    else if (face === 'N') this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], uv, color);
    else if (face === 'E') this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], uv, color);
    else this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], uv, color);
  }
  build(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.vertexCount > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
