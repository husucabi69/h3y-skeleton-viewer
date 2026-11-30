/**
 * H3Y ANATOMY STUDIO — 근육 · 힘줄 실사 표본 셰이더  v1.1.0
 * ============================================================================
 *  v1.0.0-p0 (P0-04 수정본) 의 절차적 셰이더를 "실사 표본" 기준으로 다시 지었다.
 *
 *  ── v1.1 에서 바뀐 것 ───────────────────────────────────────────────────────
 *  [T1] 2048² 심리스 텍스처 기반 (근육/힘줄 각각 알베도·노멀·ORM)
 *       좌표계는 섬유장 UV: u = along/U_PERIOD_M(10mm), v = across 위상(2.64mm 1주기).
 *       두 축 모두 심리스이므로 근육 표면 어디에 붙여도 이음매가 없다.
 *       v1.0 의 굵은 사인 줄무늬는 없애고, 수십 갈래 근다발의 미세 결을
 *       노멀맵 + 거칠기 + AO 로 살린다(색은 큰 스케일만 반응 → 등고선 제거).
 *  [T2] 근건이행부 깃털 맞물림 (mtj_mask 텍스처)
 *       정점 FIBER.w(0=근복,1=힘줄)를 그대로 색 혼합에 쓰지 않고,
 *       (FIBER.w, across위상) 으로 2D 마스크를 샘플해 섬유마다 이행 위치가
 *       다른 V자 깃털/톱니 맞물림을 만든다. 이행대에는 요철(relief)도 함께 준다.
 *  [T3] 피질골 v4.2 와 같은 조명에서의 색 재교정
 *       근복 알베도는 레퍼런스 사진 실측(#723A31 중심, 황갈색 그림자)에 맞춘
 *       더스티 브릭. 조명·톤매핑은 뷰어(다크 스튜디오)가 맡는다.
 *  [T4] 정점 골(convave cavity) AO + 텍스처 AO 이중 적용
 *  [T5] 키 라이트 방향을 받아 섬유 방향으로 늘어진 새틴 하이라이트를 더한다.
 *  [T6] fwidth 기반 상자필터는 유지하되, 텍스처 밉맵이 주 필터가 된다.
 *
 *  사용
 *   1) const tex = await H3YMuscleShader.loadTextures(THREE, renderer, 'viewer/tex')
 *   2) geometry 에 computeH3ySeamFrame(THREE, geometry)
 *   3) createH3yMuscleMaterial(THREE, {kind:'muscle'|'ligament', textures:tex})
 *   4) 수축은 mat.userData.h3yUniforms.uAmount.value
 * ============================================================================
 */

export const H3Y_MUSCLE_SHADER_VERSION = "1.2.0-matte";

export const H3Y_FIBRE_PERIOD_M = 0.00264;
export const H3Y_TEX_U_PERIOD_M = 0.010;

export const H3Y_MUSCLE_SURFACE_SPEC = {
  muscle: {
    color: 0xffffff,
    roughness: 0.64,
    metalness: 0.0,
    rim: 0.016,
    mode: 2,
    normalScale: 1.0,
    texRoughness: 1.0,
  },
  ligament: {
    color: 0xffffff,
    roughness: 0.52,
    metalness: 0.0,
    rim: 0.042,
    mode: 3,
    normalScale: 1.0,
    texRoughness: 1.0,
  },
};

/* ------------------------------------------------------------------------- */
/*  텍스처 로더                                                               */
/* ------------------------------------------------------------------------- */
export function loadTextures(THREE, renderer, base = "./tex") {
  const loader = new THREE.TextureLoader();
  const root = base.replace(/\/$/, "");
  const aniso = renderer && renderer.capabilities
    ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
  const files = {
    muscleAlbedo: "muscle_albedo_2048.png",
    muscleNormal: "muscle_normal_2048.png",
    muscleOrm: "muscle_orm_2048.png",
    tendonAlbedo: "tendon_albedo_2048.png",
    tendonNormal: "tendon_normal_2048.png",
    tendonOrm: "tendon_orm_2048.png",
    mtjMask: "mtj_mask_2048.png",
  };
  const out = {};
  let pending = 0;
  return new Promise((resolve) => {
    Object.entries(files).forEach(([k, f]) => {
      pending++;
      loader.load(`${root}/${f}`, (t) => {
        t.wrapS = THREE.RepeatWrapping;
        t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = aniso;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        t.magFilter = THREE.LinearFilter;
        t.generateMipmaps = true;
        if ("encoding" in t) t.encoding = THREE.LinearEncoding;   // 셰이더에서 직접 선형화
        t.needsUpdate = true;
        out[k] = t;
        if (--pending === 0) resolve(out);
      }, undefined, () => { if (--pending === 0) resolve(out); });
    });
  });
}

/* ------------------------------------------------------------------------- */
/*  [S2] 위상(across) 최소자승 완화 — v1.0 그대로                            */
/* ------------------------------------------------------------------------- */
function buildGroups(pos, count) {
  const key = new Map();
  const groupOf = new Int32Array(count);
  let groups = 0;
  for (let i = 0; i < count; i++) {
    const k = Math.round(pos.getX(i) * 1e4) + "|" +
              Math.round(pos.getY(i) * 1e4) + "|" +
              Math.round(pos.getZ(i) * 1e4);
    let g = key.get(k);
    if (g === undefined) { g = groups++; key.set(k, g); }
    groupOf[i] = g;
  }
  return { groupOf, groups };
}

const wrapHalf = (x) => x - Math.round(x);

function solveAcross(groups, gN, gF, gP, links, period = H3Y_FIBRE_PERIOD_M) {
  const gA = new Float32Array(groups * 3);
  for (let g = 0; g < groups; g++) {
    const o = g * 3;
    gA[o] = gN[o + 1] * gF[o + 2] - gN[o + 2] * gF[o + 1];
    gA[o + 1] = gN[o + 2] * gF[o] - gN[o] * gF[o + 2];
    gA[o + 2] = gN[o] * gF[o + 1] - gN[o + 1] * gF[o];
    const l = Math.hypot(gA[o], gA[o + 1], gA[o + 2]);
    if (l > 1e-9) { gA[o] /= l; gA[o + 1] /= l; gA[o + 2] /= l; }
  }

  const ei = [], ej = [], eg = [];
  for (const [i, set] of links) {
    for (const j of set) {
      if (j <= i) continue;
      const io = i * 3, jo = j * 3;
      let ax = gA[io] + gA[jo], ay = gA[io + 1] + gA[jo + 1], az = gA[io + 2] + gA[jo + 2];
      const al = Math.hypot(ax, ay, az);
      if (al > 1e-6) { ax /= al; ay /= al; az /= al; }
      else { ax = gA[io]; ay = gA[io + 1]; az = gA[io + 2]; }
      const dx = gP[jo] - gP[io], dy = gP[jo + 1] - gP[io + 1], dz = gP[jo + 2] - gP[io + 2];
      ei.push(i); ej.push(j); eg.push((ax * dx + ay * dy + az * dz) / period);
    }
  }
  const m = eg.length;

  const across = new Float32Array(groups).fill(NaN);
  const stack = new Int32Array(groups);
  const edgeOf = new Map();
  for (let e = 0; e < m; e++) edgeOf.set(ei[e] * groups + ej[e], eg[e]);
  for (let seed = 0; seed < groups; seed++) {
    if (!Number.isNaN(across[seed]) || !links.has(seed)) continue;
    across[seed] = 0;
    let top = 0;
    stack[top++] = seed;
    while (top > 0) {
      const i = stack[--top];
      const s = links.get(i);
      if (!s) continue;
      for (const j of s) {
        if (!Number.isNaN(across[j])) continue;
        let g = 0, c = 0;
        if (edgeOf.has(i * groups + j)) { g = edgeOf.get(i * groups + j); c = 1; }
        else if (edgeOf.has(j * groups + i)) { g = -edgeOf.get(j * groups + i); c = 1; }
        across[j] = across[i] + (c ? g : 0);
        stack[top++] = j;
      }
    }
  }
  for (let g = 0; g < groups; g++) if (Number.isNaN(across[g])) across[g] = 0;

  const target = new Float32Array(m);
  for (let e = 0; e < m; e++) {
    const d = across[ej[e]] - across[ei[e]];
    target[e] = d - wrapHalf(d - eg[e]);
  }
  const sumW = new Float32Array(groups);
  for (let e = 0; e < m; e++) { sumW[ei[e]] += 1; sumW[ej[e]] += 1; }
  const x = Float32Array.from(across);
  const ITER = 48;
  for (let it = 0; it < ITER; it++) {
    const acc = new Float32Array(groups);
    for (let e = 0; e < m; e++) {
      const i = ei[e], j = ej[e], g = target[e];
      acc[i] += x[j] - g;
      acc[j] += x[i] + g;
    }
    const lam = it < ITER - 8 ? 1.0 : 0.5;
    for (let g = 0; g < groups; g++) {
      if (sumW[g] <= 0) continue;
      const v = acc[g] / sumW[g];
      x[g] = x[g] + lam * (v - x[g]);
    }
  }

  const resid = new Float32Array(groups);
  for (let e = 0; e < m; e++) {
    const r = Math.abs((x[ej[e]] - x[ei[e]]) - target[e]);
    resid[ei[e]] = Math.max(resid[ei[e]], r);
    resid[ej[e]] = Math.max(resid[ej[e]], r);
  }
  const conf = new Float32Array(groups);
  let bad = 0, rMax = 0;
  for (let g = 0; g < groups; g++) {
    const r = resid[g];
    rMax = Math.max(rMax, r);
    const c = 1.0 - Math.min(1.0, Math.max(0.0, (r - 0.10) / 0.28));
    conf[g] = c;
    if (c < 0.65) bad++;
  }
  return {
    across: x, conf,
    stats: { groups, edges: m, residualMaxPhase: rMax, lowConfidenceGroups: bad },
  };
}

function projectFibers(groups, gN, gF, links) {
  for (let g = 0; g < groups; g++) {
    const o = g * 3;
    const nx = gN[o], ny = gN[o + 1], nz = gN[o + 2];
    const d = gF[o] * nx + gF[o + 1] * ny + gF[o + 2] * nz;
    let fx = gF[o] - nx * d, fy = gF[o + 1] - ny * d, fz = gF[o + 2] - nz * d;
    let l = Math.hypot(fx, fy, fz);
    if (l < 0.2) {
      let ax = 0, ay = 0, az = 0, c = 0;
      const s = links.get(g);
      if (s) {
        for (const j of s) {
          const jo = j * 3;
          const dj = gF[jo] * nx + gF[jo + 1] * ny + gF[jo + 2] * nz;
          ax += gF[jo] - nx * dj; ay += gF[jo + 1] - ny * dj; az += gF[jo + 2] - nz * dj;
          c++;
        }
      }
      if (c > 0) { fx = ax / c; fy = ay / c; fz = az / c; l = Math.hypot(fx, fy, fz); }
      if (l < 1e-6) {
        const rx = Math.abs(nx) < 0.9 ? 1 : 0, ry = Math.abs(nx) < 0.9 ? 0 : 1;
        fx = ry * nz - 0 * ny; fy = 0 * nx - rx * nz; fz = rx * ny - ry * nx;
        l = Math.hypot(fx, fy, fz);
      }
    }
    gF[o] = fx / l; gF[o + 1] = fy / l; gF[o + 2] = fz / l;
  }
}

/**
 * 메쉬에 셰이더용 파생 속성을 붙인다.
 *   aH3yFrame = (평균법선 xyz, 위상 u)   aH3yDir = (섬유방향 xyz, 신뢰도)
 *   color.r   = 골(concave) AO
 */
export function computeH3ySeamFrame(THREE, geometry, opts = {}) {
  if (!geometry || !geometry.getAttribute || !THREE) return null;
  if (geometry.userData && geometry.userData.h3ySeamFrame) return geometry.userData.h3ySeamFrame;

  const pos = geometry.getAttribute("position");
  const nor = geometry.getAttribute("normal");
  if (!pos || !nor) return null;
  const count = pos.count;
  const fiber = geometry.getAttribute("fiber");

  const { groupOf, groups } = buildGroups(pos, count);
  const gN = new Float32Array(groups * 3);
  const gF = new Float32Array(groups * 3);
  const gP = new Float32Array(groups * 3);
  const gC = new Float32Array(groups);
  for (let i = 0; i < count; i++) {
    const g = groupOf[i] * 3;
    gP[g] += pos.getX(i); gP[g + 1] += pos.getY(i); gP[g + 2] += pos.getZ(i);
    gN[g] += nor.getX(i); gN[g + 1] += nor.getY(i); gN[g + 2] += nor.getZ(i);
    if (fiber) { gF[g] += fiber.getX(i); gF[g + 1] += fiber.getY(i); gF[g + 2] += fiber.getZ(i); }
    gC[groupOf[i]] += 1;
  }
  for (let g = 0; g < groups; g++) {
    const o = g * 3, n = Math.max(1, gC[g]);
    gP[o] /= n; gP[o + 1] /= n; gP[o + 2] /= n;
    let l = Math.hypot(gN[o], gN[o + 1], gN[o + 2]);
    if (l > 1e-9) { gN[o] /= l; gN[o + 1] /= l; gN[o + 2] /= l; }
    else { gN[o] = 0; gN[o + 1] = 0; gN[o + 2] = 1; }
    l = Math.hypot(gF[o], gF[o + 1], gF[o + 2]);
    if (l > 1e-9) { gF[o] /= l; gF[o + 1] /= l; gF[o + 2] /= l; }
  }

  const index = geometry.index;
  const tri = index ? index.count : count;
  const links = new Map();
  const link = (a, b) => {
    if (a === b) return;
    let l = links.get(a);
    if (!l) { l = new Set(); links.set(a, l); }
    l.add(b);
  };
  for (let t = 0; t + 2 < tri; t += 3) {
    const a = groupOf[index ? index.getX(t) : t];
    const b = groupOf[index ? index.getX(t + 1) : t + 1];
    const c = groupOf[index ? index.getX(t + 2) : t + 2];
    link(a, b); link(b, a); link(b, c); link(c, b); link(c, a); link(a, c);
  }

  projectFibers(groups, gN, gF, links);
  const solved = fiber
    ? solveAcross(groups, gN, gF, gP, links, opts.period || H3Y_FIBRE_PERIOD_M)
    : { across: new Float32Array(groups), conf: new Float32Array(groups).fill(1), stats: {} };

  const frame = new Float32Array(count * 4);
  const dir = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const g = groupOf[i], o = g * 3, d = i * 4;
    frame[d] = gN[o]; frame[d + 1] = gN[o + 1]; frame[d + 2] = gN[o + 2];
    frame[d + 3] = solved.across[g];
    dir[d] = gF[o]; dir[d + 1] = gF[o + 1]; dir[d + 2] = gF[o + 2];
    dir[d + 3] = solved.conf[g];
  }
  geometry.setAttribute("aH3yFrame", new THREE.BufferAttribute(frame, 4));
  geometry.setAttribute("aH3yDir", new THREE.BufferAttribute(dir, 4));
  const info = { groups, stats: solved.stats, version: H3Y_MUSCLE_SHADER_VERSION };
  geometry.userData.h3ySeamFrame = info;
  return info;
}

/* ------------------------------------------------------------------------- */
/*  재질                                                                      */
/* ------------------------------------------------------------------------- */
export function createH3yMuscleMaterial(THREE, opts = {}) {
  const kind = opts.kind || "muscle";
  const tex = opts.textures || {};
  const spec = H3Y_MUSCLE_SURFACE_SPEC[kind] || H3Y_MUSCLE_SURFACE_SPEC.muscle;

  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.color),
    roughness: spec.roughness,
    metalness: 0.0,
    vertexColors: false,
    side: THREE.DoubleSide,
    envMapIntensity: 0.0,
  });

  const uniforms = {
    uMuscleAlbedo: { value: tex.muscleAlbedo || null },
    uMuscleNormal: { value: tex.muscleNormal || null },
    uMuscleOrm: { value: tex.muscleOrm || null },
    uTendonAlbedo: { value: tex.tendonAlbedo || null },
    uTendonNormal: { value: tex.tendonNormal || null },
    uTendonOrm: { value: tex.tendonOrm || null },
    uMtjMask: { value: tex.mtjMask || null },
    uHasTex: { value: (tex.muscleAlbedo && tex.tendonAlbedo) ? 1.0 : 0.0 },
    uUPeriod: { value: H3Y_TEX_U_PERIOD_M },
    uNormalScale: { value: (opts.normalScale !== undefined ? opts.normalScale : spec.normalScale) },
    uTexScale: { value: opts.texScale || 1.0 },
    uDetail: { value: opts.detail !== undefined ? opts.detail : 1.0 },
    uAmount: { value: 0.0 },
    uRim: { value: spec.rim },
    uMode: { value: spec.mode },
    uKeyDir: { value: new THREE.Vector3(0.5, 0.7, 0.6).normalize() },
    uSheen: { value: kind === "ligament" ? 0.016 : 0.020 },
    uApoBias: { value: 0.0 },
    uTipFade: { value: opts.tipFade !== undefined ? opts.tipFade : 1.0 },
  };
  material.userData.h3yUniforms = uniforms;
  material.userData.h3yKind = kind;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", /* glsl */ `
#include <common>
attribute vec4 fiber;
attribute vec4 color;
attribute vec4 aH3yFrame;
attribute vec4 aH3yDir;
varying vec3 vH3yObj;
varying vec3 vH3yWorld;
varying vec3 vH3yNormalW;
varying vec4 vH3yFiber;
varying vec4 vH3yAO;
varying float vH3yPhase;
varying float vH3yConf;
`)
      .replace("#include <begin_vertex>", /* glsl */ `
#include <begin_vertex>
vH3yObj = position;
vH3yWorld = (modelMatrix * vec4(position, 1.0)).xyz;
vH3yNormalW = normalize(mat3(modelMatrix) * objectNormal);
vH3yAO = color;
vH3yPhase = aH3yFrame.w;
vH3yConf = aH3yDir.w;
vH3yFiber = fiber;
`);

    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", /* glsl */ `
#include <common>
uniform sampler2D uMuscleAlbedo;
uniform sampler2D uMuscleNormal;
uniform sampler2D uMuscleOrm;
uniform sampler2D uTendonAlbedo;
uniform sampler2D uTendonNormal;
uniform sampler2D uTendonOrm;
uniform sampler2D uMtjMask;
uniform float uHasTex;
uniform float uUPeriod;
uniform float uNormalScale;
uniform float uTexScale;
uniform float uDetail;
uniform float uAmount;
uniform float uRim;
uniform float uMode;
uniform vec3 uKeyDir;
uniform float uSheen;
uniform float uApoBias;
uniform float uTipFade;

varying vec3 vH3yObj;
varying vec3 vH3yWorld;
varying vec3 vH3yNormalW;
varying vec4 vH3yFiber;
varying vec4 vH3yAO;
varying float vH3yPhase;
varying float vH3yConf;

float h3yHash(vec3 p){
  p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.13));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float h3yNoise(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3yHash(i), h3yHash(i + vec3(1,0,0)), f.x),
                 mix(h3yHash(i + vec3(0,1,0)), h3yHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3yHash(i + vec3(0,0,1)), h3yHash(i + vec3(1,0,1)), f.x),
                 mix(h3yHash(i + vec3(0,1,1)), h3yHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float h3yFbm(vec3 p){
  return 0.62 * h3yNoise(p) + 0.38 * h3yNoise(p * 2.13 + 7.3);
}

// 섬유장 좌표 + 접선 기저
void h3yBasis(out vec3 nW, out vec3 fd, out vec3 bd){
  nW = normalize(vH3yNormalW);
  fd = normalize(vH3yFiber.xyz + vec3(0.0, 0.0, 1e-7));
  fd = normalize(fd - nW * dot(fd, nW) + (abs(dot(fd, nW)) > 0.999 ? vec3(0.0, 1e-4, 1.0) : vec3(0.0)));
  bd = normalize(cross(nW, fd) + vec3(1e-6));
}
`)
      .replace("#include <map_fragment>", /* glsl */ `
#include <map_fragment>

vec3 h3yAlb;     // 최종 알베도(선형)
float h3yRough;
float h3yAoTex;
float h3yApo;    // 0 근복 ~ 1 힘줄 (깃털 마스크 반영)
vec3 h3yNrmTS;
vec3 h3yN, h3yF, h3yB;

{
  h3yBasis(h3yN, h3yF, h3yB);
  float along = dot(vH3yObj, h3yF);
  float phase = vH3yPhase;
  vec2 uv = vec2(along / (uUPeriod / max(uTexScale, 0.01)), phase);
  vec2 uvT = vec2(uv.x * 1.6, phase * 3.4);
  // 반복을 흐리는 미세 오프셋(10mm 주기 티가 나지 않게)
  uv.x += 0.037 * (h3yFbm(vH3yObj * 61.0) - 0.5);

  vec3 albM = vec3(0.42, 0.20, 0.17);
  vec3 albT = vec3(0.80, 0.76, 0.68);
  float roughM = 0.46, roughT = 0.38;
  float aoM = 1.0, aoT = 1.0;
  vec3 nrmM = vec3(0.5, 0.5, 1.0);
  vec3 nrmT = vec3(0.5, 0.5, 1.0);

  if (uHasTex > 0.5) {
    albM = pow(texture2D(uMuscleAlbedo, uv).rgb, vec3(2.2));
    albT = pow(texture2D(uTendonAlbedo, uvT).rgb, vec3(2.2));
    vec4 om = texture2D(uMuscleOrm, uv);
    vec4 ot = texture2D(uTendonOrm, uvT);
    aoM = om.r; roughM = om.g;
    aoT = ot.r; roughT = ot.g;
    nrmM = texture2D(uMuscleNormal, uv).xyz * 2.0 - 1.0;
    nrmT = texture2D(uTendonNormal, uvT).xyz * 2.0 - 1.0;
  }

  // ── 근건이행부: 정점 w 를 깃털 마스크로 다시 쓴다 ─────────────────────
  float w = clamp(vH3yFiber.w + uApoBias, 0.0, 1.0);
  // v1.2(R17-2) — 이행대를 넓게(0.08~0.92), 마스크는 부분 기여만 하게 한다
  float feather = smoothstep(0.08, 0.92, w);
  vec3 nA = nrmM;   // 0..1 탄젠트공간 샘플
  vec3 nB = nrmT;
  if (uHasTex > 0.5) {
    vec2 muv = vec2(clamp(w, 0.001, 0.999), phase);
    vec4 mt = texture2D(uMtjMask, muv);
    // 마스크는 이행대에서만 작동한다(근복 w=0, 힘줄 w=1 은 그대로)
    float gate = smoothstep(0.02, 0.16, w) * (1.0 - smoothstep(0.86, 0.99, w));
    feather = mix(feather, mt.r, gate * 0.35);
    // 이행대 요철: 깃털 경계에서 노멀을 눌러 맞물림 음영을 만든다
    float relief = mt.g * gate;
    nB = mix(nB, vec3(0.5, 0.5 - 0.40 * relief, 0.85), relief * 0.45);
    nA = mix(nA, nB, 0.0);
  }
  h3yApo = feather;
  h3yNrmTS = mix(nA, nB, feather) * 2.0 - 1.0;

  // v1.2(R17-2) — 색 경계는 마스크보다 넓고 부드러운 w 창을 쓴다(톱니 제거).
  //  마스크는 굴곡·거칠기(미세 맞물림)에만 남기고 알베도에는 25%만 기여시킨다.
  float featherAlb = mix(feather, smoothstep(0.12, 0.88, w), 0.65);
  h3yAlb = mix(albM, albT, featherAlb);
  h3yRough = mix(roughM, roughT, featherAlb);
  h3yAoTex = mix(aoM, aoT, featherAlb);

  // 큰 스케일 얼룩 — 텍스처 반복감을 지운다
  float macro = h3yFbm(vH3yObj * 38.0);
  float micro = h3yFbm(vH3yObj * 260.0);
  h3yAlb *= 0.96 + 0.08 * macro;
  h3yAlb *= 0.98 + 0.04 * micro;
  // 정점 골 AO (vH3yAO.r) + 텍스처 AO
  float vao = clamp(vH3yAO.r, 0.0, 1.0);
  h3yAlb *= mix(1.0, h3yAoTex, 0.85) * mix(1.0, vao, 0.9);

  // 수축 시 붉은기·광택
  h3yAlb *= mix(vec3(1.0), vec3(1.10, 0.84, 0.82), uAmount);

  // 힘줄 끝(정지부·기시부)은 골 쪽으로 한 단계 옅어진다 — 뼈에 스며드는 느낌
  h3yAlb = mix(h3yAlb, h3yAlb * vec3(0.965, 0.955, 0.925), feather);

  diffuseColor.rgb = h3yAlb;
}
`)
      .replace("#include <roughnessmap_fragment>", /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = clamp(h3yRough + 0.08
  - 0.04 * uAmount * (1.0 - h3yApo)
  + 0.03 * (1.0 - h3yAoTex), 0.34, 0.96);
`)
      .replace("#include <normal_fragment_begin>", /* glsl */ `
#include <normal_fragment_begin>
{
  float s = uNormalScale * 0.85;
  vec3 nTS = vec3(h3yNrmTS.xy * s, max(h3yNrmTS.z, 0.15));
  vec3 nPert = normalize(h3yF * nTS.x + h3yB * nTS.y + h3yN * nTS.z);
  // 원거리에서 노멀 요철이 과해지지 않게(FIBER 신뢰도로 감쇠)
  nPert = normalize(mix(h3yN, nPert, mix(0.55, 1.0, clamp(vH3yConf, 0.0, 1.0))));
  normal = normalize(mat3(viewMatrix) * nPert);
}
`)
      .replace("#include <output_fragment>", /* glsl */ `
{
  vec3 V = normalize(vViewPosition);
  vec3 Lk = normalize((viewMatrix * vec4(normalize(uKeyDir), 0.0)).xyz);
  vec3 Hk = normalize(Lk + V);
  float ndh = clamp(dot(normal, Hk), 0.0, 1.0);
  float ndv = clamp(dot(normal, V), 0.0, 1.0);
  // 섬유 방향으로 늘어진 새틴 하이라이트 (콜라겐 다발의 젖은 윤기)
  float sheen = pow(ndh, mix(30.0, 20.0, h3yApo)) * mix(0.020, 0.034, h3yApo);
  sheen *= 0.55 + 0.45 * h3yAoTex;
  outgoingLight += sheen * uSheen * vec3(1.0, 0.95, 0.90);
  // 얕은 림(윤곽을 뼈에서 떼어 보이게)
  vec3 rimCol = mix(vec3(1.0, 0.72, 0.62), vec3(1.0, 0.94, 0.84), h3yApo);
  outgoingLight += uRim * pow(1.0 - ndv, 3.0) * rimCol;
}
#include <output_fragment>
`);

    material.userData.h3yShader = shader;
  };

  material.customProgramCacheKey = () => `h3y-muscle-v1p2-${kind}`;
  return material;
}

const api = {
  H3Y_MUSCLE_SHADER_VERSION,
  H3Y_MUSCLE_SURFACE_SPEC,
  H3Y_FIBRE_PERIOD_M,
  H3Y_TEX_U_PERIOD_M,
  loadTextures,
  computeH3ySeamFrame,
  createH3yMuscleMaterial,
};
if (typeof window !== "undefined") window.H3YMuscleShader = api;
export default api;
