// The planets. One is built for each project.
//
// Nothing here is a picture: every surface is worked out per pixel by a
// shader, from noise. There are six kinds of surface, handed out in turn so
// that neighbours never look alike. A planet's colours come from its
// project's language colour, and its size grows with the project's stars.

import * as THREE from 'three';
import { ADD, NOISE } from './glsl.js';
import { hexToHsl, hslToHex, neon, seededRandom } from '../languages.js';

export const KIND = { OCEAN: 0, GIANT: 1, MOLTEN: 2, CRATERED: 3, ICE: 4, CONTOUR: 5 };
const KIND_ORDER = [KIND.OCEAN, KIND.GIANT, KIND.MOLTEN, KIND.CONTOUR, KIND.ICE, KIND.CRATERED];

// How strong each kind's halo of air is. A cratered moon has almost none.
const AIR = [0.95, 0.75, 0.6, 0.16, 0.7, 0.9];

const SPHERE = new THREE.SphereGeometry(1, 96, 64);
const SMALL_SPHERE = new THREE.SphereGeometry(1, 32, 20);

// ------------------------------------------------------------------ surface

const PLANET_VERTEX = /* glsl */ `
varying vec3 vObj;
varying vec3 vWN;
varying vec3 vWP;
void main() {
  vObj = position;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWP = world.xyz;
  vWN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const PLANET_FRAGMENT = /* glsl */ `
uniform vec3 uA;
uniform vec3 uB;
uniform vec3 uC;
uniform vec3 uD;
uniform vec3 uGlow;       // air and neon details
uniform vec3 uNight;      // lights on the dark side
uniform vec3 uLight;      // direction towards the light
uniform vec3 uAmbient;
uniform float uTime;
uniform float uSeed;
uniform float uHover;
uniform float uBump;
uniform float uFreq;
uniform vec2 uRim;        // the glow of air at the planet's edge: x how tightly it hugs the edge, y how strong
uniform float uTown;      // how fine the pattern of night-side lights is
varying vec3 vObj;
varying vec3 vWN;
varying vec3 vWP;
${NOISE}

// Tilt the surface normal by the slope of a height value, so light catches
// ridges and crater rims. Uses the change in height between neighbouring pixels.
vec3 bumped(vec3 N, float height, float amount) {
  vec3 dpx = dFdx(vWP);
  vec3 dpy = dFdy(vWP);
  float dhx = dFdx(height) * amount;
  float dhy = dFdy(height) * amount;
  vec3 r1 = cross(dpy, N);
  vec3 r2 = cross(N, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  return normalize(abs(det) * N - grad + N * 1e-9);
}

// How much of a pattern to keep when its waves are close to a pixel wide
// (see fbmSoft in glsl.js). k is the pattern's frequency.
#define KEEP(k) (1.0 - smoothstep(0.25, 0.65, foot * (k)))

void main() {
  vec3 p = normalize(vObj);
  vec3 Ng = normalize(vWN);
  vec3 V = normalize(cameraPosition - vWP);
  vec3 L = normalize(uLight);
  vec3 s = p * uFreq + vec3(uSeed, uSeed * 1.7, uSeed * 2.3);
  float foot = length(fwidth(s));     // how far s moves from one pixel to the next

  vec3 albedo = vec3(0.5);
  vec3 emissive = vec3(0.0);
  float height = 0.0;
  float relief = 0.0;
  float gloss = 0.0;
  float night = 0.0;

#if KIND == 0
  // Ocean world: seas, land, ice caps, drifting cloud, and towns that light up at night.
  float cont = fbmSoft(s * 1.55, foot * 1.55);
  float detail = fbmSoft(s * 5.0 + 3.0, foot * 5.0);
  float shore = cont + detail * 0.18;
  float land = smoothstep(0.02, 0.09, shore);
  vec3 sea = mix(uA, uB, smoothstep(-0.55, 0.05, shore));
  vec3 ground = mix(uC, uD, smoothstep(0.08, 0.7, shore + detail * 0.25));
  albedo = mix(sea, ground, land);
  float cap = smoothstep(0.70, 0.84, abs(p.y) + detail * 0.10);
  albedo = mix(albedo, vec3(0.90, 0.94, 1.0), cap);
  vec3 cp = s * 2.3 + vec3(uTime * 0.012, 0.0, uTime * 0.007);
  float cloud = smoothstep(0.08, 0.6, fbmSoft(cp, foot * 2.3) + 0.3 * snoise(cp * 3.1 + 7.0) * KEEP(7.1));
  albedo = mix(albedo, vec3(0.95), cloud * 0.9);
  height = land * (0.35 + shore) + cloud * 0.3;
  relief = 0.9;
  gloss = (1.0 - land) * (1.0 - cloud) * 0.9;
  float towns = smoothstep(0.30, 0.75, snoise(s * uTown)) * smoothstep(0.0, 0.5, snoise(s * 4.0 + 9.0)) * KEEP(uTown);
  // From close by, a town breaks up into districts instead of swelling into one bright patch.
  float close = KEEP(uTown * 3.3);
  if (close > 0.0) towns *= mix(1.0, smoothstep(-0.15, 0.45, snoise(s * uTown * 3.3 + 5.0)) * 1.25, close);
  night = land * (1.0 - cap) * towns * (1.0 - cloud * 0.8);

#elif KIND == 1
  // Gas giant: bands that drift at different speeds, fine streaks, and one storm.
  float lat = p.y;
  float spin = uTime * 0.02 * (0.5 + cos(lat * 4.0));
  float cs = cos(spin);
  float sn = sin(spin);
  vec3 q = vec3(p.x * cs - p.z * sn, p.y, p.x * sn + p.z * cs);
  vec3 qs = q + vec3(uSeed, uSeed * 1.7, uSeed * 2.3);
  foot = length(fwidth(qs));
  float warp = fbmSoft(qs * vec3(1.6, 4.5, 1.6), foot * 4.5) * 0.10 + snoise(qs * vec3(4.0, 9.0, 4.0)) * 0.018 * KEEP(9.0);
  float t = sin((lat + warp) * (7.0 + mod(uSeed, 5.0)) * 3.14159) * 0.5 + 0.5;
  albedo = mix(uA, uB, smoothstep(0.0, 0.55, t));
  albedo = mix(albedo, uC, smoothstep(0.5, 1.0, t));
  float streak = fbmSoft(qs * vec3(3.0, 30.0, 3.0), foot * 30.0);
  albedo *= 0.88 + 0.22 * streak;
  vec3 eye = normalize(vec3(cos(uSeed * 2.1), -0.32, sin(uSeed * 2.1)));
  float storm = smoothstep(0.30, 0.10, length((q - eye) * vec3(1.0, 2.4, 1.0)));
  albedo = mix(albedo, uD, storm * 0.85);
  height = t * 0.15 + streak * 0.05;
  relief = 0.25;

#elif KIND == 2
  // Molten world: a dark crust split by glowing cracks.
  float n1 = snoise(s * 2.1);
  float n2 = snoise(s * 4.6 + 5.0) * KEEP(4.6);
  float ridge = 1.0 - abs(n1 + 0.45 * n2) / 1.45;
  float crack = pow(smoothstep(0.82, 1.0, ridge), 1.6) * KEEP(12.0);
  float plates = fbmSoft(s * 3.2, foot * 3.2) * 0.5 + 0.5;
  albedo = mix(uA, uB, plates) * (1.0 - 0.7 * crack);
  float pulse = 0.78 + 0.22 * sin(uTime * 0.9 + n2 * 6.0);
  emissive = mix(uGlow, uD, crack) * crack * 2.6 * pulse + uGlow * 0.16 * smoothstep(0.55, 0.85, ridge);
  height = plates * 0.4 - crack * 0.6;
  relief = 0.9;

#elif KIND == 3
  // Airless moon: dust and craters of two sizes.
  float base = fbmSoft(s * 2.4, foot * 2.4) * 0.5 + 0.5;
  float big = KEEP(8.0);
  float small = KEEP(19.0);
  vec2 w1 = worley(s * 3.2);
  float bowl1 = smoothstep(0.42, 0.0, w1.x) * big;
  float rim1 = smoothstep(0.34, 0.44, w1.x) * smoothstep(0.56, 0.44, w1.x) * big;
  float bowl2 = 0.0;
  float rim2 = 0.0;
  if (small > 0.0) {
    vec2 w2 = worley(s * 7.5 + 4.0);
    bowl2 = smoothstep(0.36, 0.0, w2.x) * small;
    rim2 = smoothstep(0.28, 0.37, w2.x) * smoothstep(0.48, 0.37, w2.x) * small;
  }
  height = base * 0.5 - bowl1 * 0.55 + rim1 * 0.35 - bowl2 * 0.25 + rim2 * 0.15;
  albedo = mix(uA, uB, base);
  albedo = mix(albedo, uC, rim1 * 0.5 + rim2 * 0.3);
  albedo *= 1.0 - 0.35 * bowl1;
  relief = 1.4;

#elif KIND == 4
  // Ice world: a cracked shell, bright and glossy.
  vec2 w = worley(s * 2.6 + fbmSoft(s * 2.0, foot * 2.0) * 0.5);
  float edge = w.y - w.x;
  float fissure = smoothstep(0.07, 0.0, edge) * KEEP(16.0);
  float frost = fbmSoft(s * 6.0, foot * 6.0) * 0.5 + 0.5;
  albedo = mix(uA, uB, frost * 0.7 + 0.3 * smoothstep(0.0, 0.5, edge));
  albedo = mix(albedo, uC, fissure * 0.85);
  emissive = uGlow * fissure * 0.35;
  height = edge * 0.6 + frost * 0.2 - fissure * 0.4;
  relief = 0.8;
  gloss = 0.9 * (1.0 - fissure);

#else
  // Contour world: a dark globe drawn like a survey map, in lines of light.
  float hgt = fbmSoft(s * 1.7, foot * 1.7);
  float k = hgt * 7.0;
  float iso = 1.0 - smoothstep(0.0, 1.6, abs(fract(k + 0.5) - 0.5) / max(fwidth(k), 0.0001));
  float lonLines = atan(p.z, p.x) * 12.0 / 3.14159;
  float latLines = asin(clamp(p.y, -1.0, 1.0)) * 6.0 / 1.5708;
  float gridLat = 1.0 - smoothstep(0.0, 1.4, abs(fract(latLines + 0.5) - 0.5) / max(fwidth(latLines), 0.0001));
  float gridLon = 1.0 - smoothstep(0.0, 1.4, abs(fract(lonLines + 0.5) - 0.5) / max(fwidth(lonLines), 0.0001));
  gridLon *= smoothstep(0.98, 0.9, abs(p.y));
  float land = smoothstep(0.0, 0.05, hgt);
  albedo = mix(uA, uB, land);
  emissive = uGlow * (iso * (0.45 + land) * 1.3 + (gridLat + gridLon) * 0.2);
#endif

  // Relief is dropped where the surface is seen edge-on, where it would only add noise.
  vec3 N = bumped(Ng, height, relief * uBump * KEEP(6.0) * smoothstep(0.02, 0.3, dot(Ng, V)));
  float ndl = dot(N, L);
  float ndlG = dot(Ng, L);
  float day = smoothstep(-0.08, 0.30, ndl) * smoothstep(-0.22, 0.12, ndlG);
  vec3 col = albedo * (uAmbient + vec3(1.12) * day);

  vec3 H = normalize(L + V);
  col += vec3(1.0, 0.96, 0.9) * gloss * pow(max(dot(N, H), 0.0), 60.0) * day;

  // Air seen from above: a rim of colour, stronger on the lit side.
  float fres = pow(1.0 - max(dot(Ng, V), 0.0), uRim.x);
  float lit = smoothstep(-0.4, 0.4, ndlG);
  col += uGlow * fres * (0.08 + 0.5 * lit) * uRim.y;

  col += emissive;
  col += uNight * night * (1.0 - day) * 1.7;
  col += uGlow * uHover * (0.05 + 0.45 * fres);

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

/** A planet surface material. palette = { a, b, c, d } as THREE.Color. */
export function planetMaterial(kind, palette, glow, {
  seed = 1, octaves = 5, bump = 0.07, freq = 1, light, night = null, ambient = null, rim = [3, 1], town = 13,
} = {}) {
  return new THREE.ShaderMaterial({
    defines: { KIND: kind, OCT: octaves },
    uniforms: {
      uA: { value: palette.a },
      uB: { value: palette.b },
      uC: { value: palette.c },
      uD: { value: palette.d },
      uGlow: { value: glow },
      uNight: { value: night || glow },
      uLight: { value: light },
      uAmbient: { value: ambient || new THREE.Color(0.03, 0.036, 0.055) },
      uRim: { value: new THREE.Vector2(rim[0], rim[1]) },
      uTown: { value: town },
      uTime: { value: 0 },
      uSeed: { value: seed },
      uHover: { value: 0 },
      uBump: { value: bump },
      uFreq: { value: freq },
    },
    vertexShader: PLANET_VERTEX,
    fragmentShader: PLANET_FRAGMENT,
  });
}

// ---------------------------------------------------------------------- air

/**
 * The halo around a planet: a slightly larger shell drawn from the inside.
 * Brightness depends on how close each line of sight passes to the surface.
 */
export function airMaterial({ glow, light, planetRadius, shellRadius, strength = 1, sunColor = null }) {
  return new THREE.ShaderMaterial({
    ...ADD,
    side: THREE.BackSide,
    uniforms: {
      uCenter: { value: new THREE.Vector3() },
      uRp: { value: planetRadius },
      uRa: { value: shellRadius },
      uGlow: { value: glow },
      uLight: { value: light },
      uHover: { value: 0 },
      uStrength: { value: strength },
      uSunDir: { value: new THREE.Vector3(0, 0, -1) },
      uSunColor: { value: sunColor || new THREE.Color(0, 0, 0) },
      uSunBoost: { value: sunColor ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWP;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWP = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uCenter;
      uniform float uRp;
      uniform float uRa;
      uniform vec3 uGlow;
      uniform vec3 uLight;
      uniform float uHover;
      uniform float uStrength;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunBoost;
      varying vec3 vWP;
      void main() {
        vec3 rd = normalize(vWP - cameraPosition);
        float along = dot(uCenter - cameraPosition, rd);
        vec3 off = cameraPosition + rd * along - uCenter;   // from the centre to the nearest point of this line of sight
        float miss = length(off);
        float t = clamp((miss - uRp) / (uRa - uRp), 0.0, 1.0);
        float glow = pow(1.0 - t, mix(3.0, 1.7, uHover));
        float lit = smoothstep(-0.55, 0.45, dot(off / max(miss, 0.0001), normalize(uLight)));
        vec3 col = uGlow * glow * (0.07 + 0.93 * lit) * uStrength * (1.0 + 2.4 * uHover);
        // Looking towards the sun through the air: the flash of a sunrise.
        col += uSunColor * glow * pow(max(dot(rd, uSunDir), 0.0), 90.0) * uSunBoost;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

// --------------------------------------------------------------------- ring

function ringMaterial({ inner, outer, colorA, colorB, light, planetRadius, seed }) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uInner: { value: inner },
      uOuter: { value: outer },
      uColorA: { value: colorA },
      uColorB: { value: colorB },
      uCenter: { value: new THREE.Vector3() },
      uRp: { value: planetRadius },
      uLight: { value: light },
      uSeed: { value: seed },
    },
    vertexShader: /* glsl */ `
      varying float vR;
      varying vec3 vWP;
      void main() {
        vR = length(position.xz);
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWP = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uInner;
      uniform float uOuter;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform vec3 uCenter;
      uniform float uRp;
      uniform vec3 uLight;
      uniform float uSeed;
      varying float vR;
      varying vec3 vWP;
      float h1(float x) { return fract(sin(x * 127.1 + uSeed) * 43758.5453); }
      float n1(float x) {
        float i = floor(x);
        float f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(h1(i), h1(i + 1.0), f);
      }
      void main() {
        float t = (vR - uInner) / (uOuter - uInner);
        float bands = 0.5 * n1(t * 9.0) + 0.3 * n1(t * 31.0) + 0.2 * n1(t * 97.0);
        float gaps = smoothstep(0.0, 0.035, abs(t - 0.58)) * smoothstep(0.0, 0.015, abs(t - 0.83));
        float alpha = smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.9, t) * (0.16 + 0.84 * bands) * gaps * 0.9;
        // The planet's shadow falls across the ring.
        vec3 L = normalize(uLight);
        vec3 rel = vWP - uCenter;
        float along = dot(rel, L);
        float miss = sqrt(max(dot(rel, rel) - along * along, 0.0));
        float shadow = along < 0.0 ? smoothstep(uRp * 0.97, uRp * 1.05, miss) : 1.0;
        vec3 col = mix(uColorA, uColorB, bands) * (0.12 + 0.95 * shadow);
        gl_FragColor = vec4(col * alpha, alpha);
        #include <colorspace_fragment>
      }`,
  });
}

// ----------------------------------------------------------------- palettes

function paletteFor(kind, hex) {
  const [h, s] = hexToHsl(hex);
  const grey = s < 0.12;
  const sat = Math.max(s, 0.55);
  // Languages with a grey colour (C, or no language at all) get grey planets.
  const c = (hue, saturation, lightness) => new THREE.Color(hslToHex(hue, grey ? saturation * 0.14 : saturation, lightness));
  switch (kind) {
    case KIND.OCEAN:
      return { a: c(h + 8, sat, 0.085), b: c(h, sat, 0.36), c: c(h + 150, 0.28, 0.2), d: c(h + 172, 0.22, 0.5) };
    case KIND.GIANT:
      return { a: c(h + 14, sat * 0.8, 0.2), b: c(h, sat, 0.46), c: c(h - 20, 0.55, 0.72), d: c(h + 165, 0.85, 0.6) };
    case KIND.MOLTEN:
      return { a: c(h, 0.25, 0.035), b: c(h, 0.3, 0.11), c: c(h, 0.5, 0.2), d: c(h - 12, 1, 0.86) };
    case KIND.CRATERED:
      return { a: c(h, sat * 0.4, 0.16), b: c(h, sat * 0.5, 0.56), c: c(h - 10, 0.35, 0.84), d: c(h, 0.2, 0.5) };
    case KIND.ICE:
      return { a: c(h, sat * 0.85, 0.4), b: c(h - 8, 0.3, 0.92), c: c(h + 10, 0.6, 0.1), d: c(h, 0.5, 0.6) };
    default:
      return { a: c(h, 0.6, 0.02), b: c(h, 0.65, 0.085), c: c(h, 0.5, 0.2), d: c(h, 0.5, 0.5) };
  }
}

// -------------------------------------------------------------------- world

export class World {
  /**
   * spec: { name, color, stars, forks, seed } from the project.
   * index: its place in the list, which decides the kind of surface.
   * light: a shared THREE.Vector3 pointing towards the light.
   */
  constructor(spec, index, { light, octaves = 5 }) {
    const rnd = seededRandom(spec.seed);
    this.name = spec.name;
    this.kind = KIND_ORDER[index % KIND_ORDER.length];
    this.radius = Math.min(1.5 + 0.45 * Math.log2(1 + spec.stars) + (rnd() - 0.5) * 0.3, 3) * (this.kind === KIND.GIANT ? 1.14 : 1);
    this.center = new THREE.Vector3();
    this.hover = 0;
    this.spin = (0.03 + rnd() * 0.06) * (rnd() < 0.5 ? -1 : 1);

    const glow = new THREE.Color(neon(spec.color));
    const palette = paletteFor(this.kind, spec.color);
    const seed = 1 + rnd() * 40;

    this.group = new THREE.Group();
    this.tilt = new THREE.Group();
    this.tilt.rotation.set((rnd() - 0.5) * 0.7, rnd() * 6.28, (rnd() - 0.5) * 0.8);
    this.group.add(this.tilt);

    this.surface = planetMaterial(this.kind, palette, glow, { seed, octaves, bump: this.radius * 0.035, light });
    this.body = new THREE.Mesh(SPHERE, this.surface);
    this.body.scale.setScalar(this.radius);
    this.tilt.add(this.body);

    const shell = this.radius * (this.kind === KIND.CRATERED ? 1.1 : 1.24);
    this.air = airMaterial({ glow, light, planetRadius: this.radius, shellRadius: shell, strength: AIR[this.kind] });
    const airMesh = new THREE.Mesh(SMALL_SPHERE, this.air);
    airMesh.scale.setScalar(shell);
    airMesh.renderOrder = 2;
    this.group.add(airMesh);
    // On hover the halo swells; the shell must be big enough to hold it.
    this.airMesh = airMesh;
    this.shell = shell;

    this.materials = [this.surface, this.air];
    this.centred = [this.air];

    // Rings: every gas giant, and now and then another world.
    this.ring = null;
    if (this.kind === KIND.GIANT || rnd() < 0.2) {
      const inner = this.radius * (1.38 + rnd() * 0.2);
      const outer = this.radius * (2.05 + rnd() * 0.5);
      const geometry = new THREE.RingGeometry(inner, outer, 160, 1);
      geometry.rotateX(-Math.PI / 2);
      const material = ringMaterial({
        inner, outer, light,
        colorA: palette.b.clone().lerp(new THREE.Color(1, 1, 1), 0.35),
        colorB: glow.clone().lerp(new THREE.Color(1, 1, 1), 0.55),
        planetRadius: this.radius,
        seed: rnd() * 50,
      });
      this.ring = new THREE.Mesh(geometry, material);
      this.ring.renderOrder = 1;
      this.tilt.add(this.ring);
      this.materials.push(material);
      this.centred.push(material);
      this.ringGeometry = geometry;
    }

    // Moons: small cratered balls on tilted orbits.
    this.moons = [];
    const moonCount = this.ring ? 0 : (rnd() < 0.42 ? 1 : 0) + (rnd() < 0.14 ? 1 : 0);
    for (let i = 0; i < moonCount; i++) {
      const orbit = new THREE.Group();
      orbit.rotation.set((rnd() - 0.5) * 1.1, 0, (rnd() - 0.5) * 1.1);
      const size = this.radius * (0.1 + rnd() * 0.09);
      const material = planetMaterial(KIND.CRATERED, paletteFor(KIND.CRATERED, '#9aa3b5'), new THREE.Color(0.6, 0.66, 0.8), {
        seed: rnd() * 40, octaves: 3, bump: size * 0.04, light,
      });
      const mesh = new THREE.Mesh(SMALL_SPHERE, material);
      mesh.scale.setScalar(size);
      orbit.add(mesh);
      this.group.add(orbit);
      this.materials.push(material);
      this.moons.push({ mesh, distance: this.radius * (2.1 + rnd() * 1.0 + i * 0.9), speed: (0.12 + rnd() * 0.2) * (rnd() < 0.5 ? -1 : 1), angle: rnd() * 6.28 });
    }
  }

  place(position) {
    this.group.position.copy(position);
    this.center.copy(position);
    for (const material of this.centred) material.uniforms.uCenter.value.copy(position);
  }

  /** glow: 0 to 1. Full while the planet is hovered or pointed at from the page; partial while its card is open. */
  update(dt, time, glow) {
    this.hover += (glow - this.hover) * (1 - Math.exp(-dt / 0.14));
    this.body.rotation.y += this.spin * dt;
    this.surface.uniforms.uTime.value = time;
    this.surface.uniforms.uHover.value = this.hover;
    this.air.uniforms.uHover.value = this.hover;
    for (const moon of this.moons) {
      moon.angle += moon.speed * dt;
      moon.mesh.position.set(Math.cos(moon.angle) * moon.distance, 0, Math.sin(moon.angle) * moon.distance);
      moon.mesh.rotation.y += dt * 0.2;
    }
  }

  dispose() {
    for (const material of this.materials) material.dispose();
    if (this.ringGeometry) this.ringGeometry.dispose();
  }
}
