// The fixed sights along the flight:
//
//   Home       the planet under the opening screen, with its sun rising (hero)
//   Clouds     a bank of glowing gas to fly through (About)
//   Beacon     a bright star with a companion for each language (Stack)
//   BlackHole  a black hole and its disc of hot gas (Contact)

import * as THREE from 'three';
import { ADD, NOISE, SCREEN_VERTEX } from './glsl.js';
import { KIND, airMaterial, planetMaterial } from './worlds.js';
import { drawScreen } from './post.js';
import { neon, seededRandom } from '../languages.js';

const PLANE = new THREE.PlaneGeometry(1, 1);
const FINE_SPHERE = new THREE.SphereGeometry(1, 192, 128);
const BALL = new THREE.SphereGeometry(1, 40, 24);

// A flat card that always faces the camera.
const CARD_VERTEX = /* glsl */ `
varying vec2 vUv;
varying float vDepth;
void main() {
  vUv = uv;
  vDepth = -(modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).z;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// --------------------------------------------------------------------- home

const FLARE_FRAGMENT = /* glsl */ `
uniform vec3 uTint;
uniform float uGain;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float rim = smoothstep(1.0, 0.3, r);
  float core = exp(-r * r * 3000.0) * 48.0;
  float halo = 0.008 / (r * r + 0.003) * exp(-r * 2.5);
  float veil = exp(-r * 5.0) * 0.10;
  // The long horizontal streak a camera lens makes of a bright light.
  float streak = exp(-abs(p.y) * 110.0) * exp(-abs(p.x) * 6.0) * 0.9;
  vec3 col = vec3(1.0, 0.97, 0.93) * (core + halo * 0.6)
           + uTint * (halo * 0.5 + veil)
           + vec3(0.62, 0.8, 1.0) * streak;
  gl_FragColor = vec4(col * rim * uGain, 1.0);
  #include <colorspace_fragment>
}
`;

export class Home {
  constructor({ octaves = 5 } = {}) {
    this.radius = 46;
    this.center = new THREE.Vector3();
    this.sun = new THREE.Vector3();
    this.seen = new THREE.Vector3();
    this.light = new THREE.Vector3(0.4, 0.1, -0.9).normalize();   // towards the sun; set in place()
    this.group = new THREE.Group();

    const glow = new THREE.Color(0.2, 0.6, 1.0);
    const palette = {
      a: new THREE.Color('#030a1c'),
      b: new THREE.Color('#0d3a68'),
      c: new THREE.Color('#1a2a24'),
      d: new THREE.Color('#6a6656'),
    };
    this.surface = planetMaterial(KIND.OCEAN, palette, glow, {
      seed: 7.3, octaves, freq: 3.4, bump: 0.5, light: this.light, night: new THREE.Color(1.0, 0.8, 0.55),
      ambient: new THREE.Color(0.012, 0.016, 0.03), rim: [9, 0.7], town: 64,
    });
    this.body = new THREE.Mesh(FINE_SPHERE, this.surface);
    this.body.scale.setScalar(this.radius);
    this.body.rotation.set(1.25, 0.6, 0.1);   // turned so the opening view is of its middle latitudes, not an ice cap
    this.group.add(this.body);

    const shell = this.radius * 1.04;
    this.air = airMaterial({
      glow, light: this.light, planetRadius: this.radius, shellRadius: shell, strength: 1.6,
      sunColor: new THREE.Color(1.0, 0.72, 0.6),
    });
    this.airMesh = new THREE.Mesh(FINE_SPHERE, this.air);
    this.airMesh.scale.setScalar(shell);
    this.airMesh.renderOrder = 2;
    this.group.add(this.airMesh);

    this.flareUniforms = { uTint: { value: new THREE.Color(1.0, 0.42, 0.58) }, uGain: { value: 1 } };
    this.flare = new THREE.Mesh(PLANE, new THREE.ShaderMaterial({
      ...ADD, uniforms: this.flareUniforms, vertexShader: CARD_VERTEX, fragmentShader: FLARE_FRAGMENT,
    }));
    this.flare.scale.setScalar(120);
    this.flare.renderOrder = 4;
    this.group.add(this.flare);
  }

  /**
   * stop: where the camera is on the opening screen (it looks straight ahead, along -z).
   * tanH, tanV: the tangent of half the camera's view angle, across and up.
   */
  place(stop, { wide, tanH, tanV }) {
    // How large the planet looks (half its width as an angle), and where its
    // top edge crosses the middle of the screen (-1 is the bottom, 1 the top).
    const size = THREE.MathUtils.degToRad(50);
    const edge = wide ? 0.34 : 0.06;
    const below = size - Math.atan(edge * tanV);
    const toCentre = new THREE.Vector3(0, -Math.sin(below), -Math.cos(below));
    this.center.copy(stop).addScaledVector(toCentre, this.radius / Math.sin(size));
    this.body.position.copy(this.center);
    this.airMesh.position.copy(this.center);
    this.air.uniforms.uCenter.value.copy(this.center);

    // The sun: find the planet's edge at the sun's place across the screen
    // (by halving the search range until it is pinned down), then sit just above it.
    const across = (wide ? 0.5 : 0.4) * tanH;
    const look = new THREE.Vector3();
    let low = -2, high = 2;
    for (let i = 0; i < 40; i++) {
      const middle = (low + high) / 2;
      look.set(across, middle, -1).normalize();
      if (look.dot(toCentre) > Math.cos(size)) low = middle;
      else high = middle;
    }
    const up = high + 0.04 * tanV;
    const depth = 80;
    this.sun.set(stop.x + across * depth, stop.y + up * depth, stop.z - depth);
    this.flare.position.copy(this.sun);
    this.light.subVectors(this.sun, stop).normalize();
  }

  update(dt, time, camera) {
    this.body.rotation.y += dt * 0.003;
    this.surface.uniforms.uTime.value = time;
    this.flare.quaternion.copy(camera.quaternion);
    // Glare is made inside the lens, so it stays the same size on screen however near the sun is.
    this.flare.scale.setScalar(1.5 * camera.position.distanceTo(this.sun));
    this.air.uniforms.uSunDir.value.subVectors(this.sun, camera.position).normalize();
    // A lens only flares while the light is in the picture, so the glare goes as the sun slides out of frame.
    const seen = this.seen.copy(this.sun).applyMatrix4(camera.matrixWorldInverse);
    let glare = 0;
    if (seen.z < -1) {
      seen.applyMatrix4(camera.projectionMatrix);
      glare = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(seen.x), Math.abs(seen.y)), 0.92, 1.4);
    }
    this.flareUniforms.uGain.value = glare;
    this.flare.visible = glare > 0.001;
  }

  dispose() {
    this.surface.dispose();
    this.air.dispose();
    this.flare.material.dispose();
  }
}

// ------------------------------------------------------------------- clouds

const CLOUD_BAKE = /* glsl */ `
#define OCT 5
varying vec2 vUv;
${NOISE}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  vec3 q = vec3(p * 1.5, 0.37);
  vec3 w = vec3(fbm(q + vec3(3.1, 7.7, 1.3)), fbm(q + vec3(9.2, 2.4, 5.5)), 0.0);
  float a = fbm(q * 1.2 + w * 1.4);
  float b = fbm(q * 1.6 - w.yxz * 1.2 + 9.0);
  float dust = fbm(q * 3.0 + w * 2.0 + 21.0);
  // Ragged edges that reach nothing well inside the square.
  float edge = smoothstep(0.92, 0.2, length(p) + 0.22 * fbm(q * 2.2 + 4.0));
  a = smoothstep(-0.25, 0.75, a) * edge;
  b = smoothstep(-0.10, 0.85, b) * edge;
  gl_FragColor = vec4(sqrt(a), sqrt(b), smoothstep(0.05, 0.6, dust), 1.0);
}
`;

const CLOUD_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColA;
uniform vec3 uColB;
uniform float uGain;
uniform float uTurn;
varying vec2 vUv;
varying float vDepth;
void main() {
  vec2 p = vUv - 0.5;
  float c = cos(uTurn);
  float s = sin(uTurn);
  vec4 t = texture2D(uMap, vec2(p.x * c - p.y * s, p.x * s + p.y * c) + 0.5);
  vec3 col = uColA * (t.r * t.r) + uColB * (t.g * t.g);
  col *= mix(1.0, 0.25, t.b);
  // Thin out as the camera reaches a cloud, so flying through one is a fade and not a wall.
  float fade = smoothstep(2.0, 18.0, vDepth);
  gl_FragColor = vec4(col * uGain * fade, 1.0);
  #include <colorspace_fragment>
}
`;

const CLOUD_TINTS = [
  ['#ff4f7b', '#8e56ff'],
  ['#ff4f7b', '#45efd0'],
  ['#8e56ff', '#4668ff'],
  ['#45efd0', '#4668ff'],
  ['#ff7aa0', '#4668ff'],
];

export class Clouds {
  constructor(renderer, { count = 10, size = 512 } = {}) {
    this.group = new THREE.Group();

    // One picture of a cloud, painted once and reused for every cloud at a different turn and tint.
    this.map = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    const bake = new THREE.ShaderMaterial({
      vertexShader: SCREEN_VERTEX, fragmentShader: CLOUD_BAKE, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    drawScreen(renderer, bake, this.map);
    renderer.setRenderTarget(null);
    bake.dispose();

    const rnd = seededRandom(424242);
    this.items = [];
    for (let i = 0; i < count; i++) {
      const tints = CLOUD_TINTS[i % CLOUD_TINTS.length];
      const uniforms = {
        uMap: { value: this.map.texture },
        uColA: { value: new THREE.Color(tints[0]) },
        uColB: { value: new THREE.Color(tints[1]) },
        uGain: { value: 0.16 + rnd() * 0.16 },
        uTurn: { value: rnd() * 6.283 },
      };
      const mesh = new THREE.Mesh(PLANE, new THREE.ShaderMaterial({
        ...ADD, uniforms, vertexShader: CARD_VERTEX, fragmentShader: CLOUD_FRAGMENT,
      }));
      mesh.renderOrder = 3;
      this.group.add(mesh);
      this.items.push({
        mesh,
        uniforms,
        size: 26 + rnd() * 34,
        along: rnd(),
        side: rnd(),
        lift: rnd(),
        turn: uniforms.uTurn.value,
        drift: (rnd() - 0.5) * 0.02,
      });
    }
  }

  /** stop: where the camera is at the About section. Clouds lie ahead of it and to the side the text leaves free. */
  place(stop, wide) {
    for (const item of this.items) {
      const x = wide ? 2 + item.side * 26 : (item.side - 0.5) * 24;
      const y = wide ? (item.lift - 0.5) * 22 : -2 + item.lift * 20;
      const z = 24 - item.along * 58;
      item.mesh.position.set(stop.x + x, stop.y + y, stop.z + z);
      item.mesh.scale.setScalar(item.size);
    }
  }

  update(time, camera) {
    for (const item of this.items) {
      item.mesh.quaternion.copy(camera.quaternion);
      item.uniforms.uTurn.value = item.turn + time * item.drift;
    }
  }

  dispose() {
    this.map.dispose();
    for (const item of this.items) item.mesh.material.dispose();
  }
}

// ------------------------------------------------------------------- beacon

const BEACON_FRAGMENT = /* glsl */ `
uniform vec3 uTint;
uniform float uTime;
uniform float uSeed;
varying vec2 vUv;
// One pair of the thin rays a telescope's mirror supports draw across a bright star.
float ray(vec2 p, float angle, float thick, float reach) {
  vec2 d = vec2(cos(angle), sin(angle));
  float along = abs(dot(p, d));
  float across = abs(p.x * d.y - p.y * d.x);
  float line = thick / (across + thick);
  return line * line * exp(-along / reach);
}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float rim = smoothstep(1.0, 0.45, r);
  float core = exp(-r * r * 2400.0) * 36.0;
  float halo = 0.007 / (r * r + 0.003);
  // Six long rays and two short ones: the pattern of the James Webb telescope.
  float rays = ray(p, 1.5708, 0.0045, 0.30) + ray(p, 0.5236, 0.0045, 0.30) + ray(p, 2.6180, 0.0045, 0.30)
             + ray(p, 0.0, 0.003, 0.12) * 0.6;
  float twinkle = 0.93 + 0.07 * sin(uTime * 1.7 + uSeed);
  vec3 col = vec3(core) + mix(vec3(1.0), uTint, 0.75) * halo + uTint * rays * 1.4;
  gl_FragColor = vec4(col * rim * twinkle, 1.0);
  #include <colorspace_fragment>
}
`;

// Where the companions sit around the main star, as (across, up, towards the camera).
const COMPANIONS = [[0, 0, 0], [-4.6, 2.3, -3], [3.9, -3.1, 2], [-2.4, -4.3, -5], [4.8, 3.6, -7]];

export class Beacon {
  constructor() {
    this.group = new THREE.Group();
    this.center = new THREE.Vector3();
    this.items = COMPANIONS.map((offset, i) => {
      const uniforms = { uTint: { value: new THREE.Color(1, 1, 1) }, uTime: { value: 0 }, uSeed: { value: i * 2.1 } };
      const mesh = new THREE.Mesh(PLANE, new THREE.ShaderMaterial({
        ...ADD, uniforms, vertexShader: CARD_VERTEX, fragmentShader: BEACON_FRAGMENT,
      }));
      mesh.renderOrder = 4;
      this.group.add(mesh);
      return { mesh, uniforms, offset, size: 1 };
    });
    this.setColors([]);
  }

  /** list: [{ color, share }], the most-used language first. The main star takes the first colour. */
  setColors(list) {
    const top = list.length ? list[0].share : 1;
    this.items.forEach((item, i) => {
      const entry = list[i];
      item.mesh.visible = i === 0 || Boolean(entry);
      item.uniforms.uTint.value.set(neon(entry ? entry.color : '#8fb8ff'));
      item.size = i === 0 ? 17 : 4.5 + 6 * Math.sqrt((entry ? entry.share : 0) / top);
    });
    this.place(this.center);
  }

  place(center) {
    this.center.copy(center);
    for (const item of this.items) {
      item.mesh.position.set(center.x + item.offset[0], center.y + item.offset[1], center.z + item.offset[2]);
      item.mesh.scale.setScalar(item.size);
    }
  }

  update(time, camera) {
    for (const item of this.items) {
      item.mesh.quaternion.copy(camera.quaternion);
      item.uniforms.uTime.value = time;
    }
  }

  dispose() {
    for (const item of this.items) item.mesh.material.dispose();
  }
}

// --------------------------------------------------------------- black hole
//
// Light does not travel straight near a black hole, so this cannot be drawn as
// an ordinary shape. For every pixel the shader follows one ray of light
// backwards from the camera in short steps, bending it towards the hole at each
// step, and notes what the ray meets: the disc of gas (which adds light), the
// hole itself (black), or open space (nothing). Because rays that pass over the
// top are bent down onto the far side of the disc, the disc appears to arch
// over the hole, as it does in real images.
//
// Lengths are in units of the hole's own radius (its "Schwarzschild radius").

const HOLE_FRAGMENT = /* glsl */ `
#define OCT 3
uniform vec3 uCenter;
uniform mat3 uToLocal;      // world directions into the disc's own frame (the disc lies flat in x and z)
uniform float uScale;       // world units per hole radius
uniform float uTime;
varying vec3 vWP;
${NOISE}

const float R_IN = 2.6;     // inner edge of the disc
const float R_OUT = 8.0;    // outer edge
const float R_FAR = 9.5;    // rays are only bent inside this distance

vec4 disc(vec3 hit, vec3 travel) {
  float r = length(hit.xz);
  float band = smoothstep(R_IN, R_IN + 0.45, r) * smoothstep(R_OUT, R_OUT - 3.4, r);
  if (band <= 0.0) return vec4(0.0);

  // Gas nearer the hole orbits faster, which would wind any pattern into a
  // blur. So two copies of the pattern run on offset clocks and each fades out
  // before it winds too far.
  float angle = atan(hit.z, hit.x);
  float turn = 1.6 * pow(r, -1.5);
  float gas = 0.0;
  for (int k = 0; k < 2; k++) {
    float clock = fract(uTime / 12.0 + float(k) * 0.5);
    float a = angle - 0.07 * uTime - (turn - 0.07) * clock * 12.0;
    float weight = 1.0 - abs(2.0 * clock - 1.0);
    float n = 0.62 * snoise(vec3(r * 2.4, cos(a) * 2.0, sin(a) * 2.0))
            + 0.38 * snoise(vec3(r * 6.5, cos(a) * 5.0 + 3.0, sin(a) * 5.0));
    gas += weight * n;
  }
  float density = clamp(0.55 + 0.5 * gas, 0.0, 1.0);

  // Hotter, whiter gas towards the middle.
  float heat = pow(R_IN / r, 1.7);
  vec3 col = mix(vec3(0.30, 0.20, 1.0), vec3(1.0, 0.22, 0.42), smoothstep(0.06, 0.42, heat));
  col = mix(col, vec3(1.0, 0.86, 0.80), smoothstep(0.38, 1.0, heat));

  // The gas moves at a good fraction of the speed of light. The side coming
  // towards the camera looks brighter and bluer; the side going away, dimmer and redder.
  vec3 along = normalize(vec3(-hit.z, 0.0, hit.x));
  float speed = sqrt(0.5 / r);
  float doppler = sqrt(1.0 - speed * speed) / (1.0 - speed * dot(along, -normalize(travel)));
  col *= mix(vec3(1.12, 0.84, 0.80), vec3(0.86, 1.0, 1.28), smoothstep(0.7, 1.45, doppler));
  float beam = doppler * doppler * doppler;

  float light = band * (0.3 + 0.7 * density) * (0.25 + heat) * beam * 3.4 * sqrt(1.0 - 1.0 / r);
  float cover = band * (0.5 + 0.45 * density);
  return vec4(col * light, cover);
}

void main() {
  vec3 from = uToLocal * ((cameraPosition - uCenter) / uScale);
  vec3 travel = uToLocal * normalize(vWP - cameraPosition);

  // Start where the ray enters the region around the hole.
  float b = dot(from, travel);
  float c = dot(from, from) - R_FAR * R_FAR;
  float inside = b * b - c;
  if (inside <= 0.0) discard;
  vec3 p = from + travel * max(-b - sqrt(inside), 0.0);

  vec3 swing = cross(p, travel);
  float swing2 = dot(swing, swing);     // stays the same along the ray; sets how hard it bends

  vec3 col = vec3(0.0);
  float clear = 1.0;                    // how much of what lies behind still shows
  float swallowed = 1.0;                // rays still circling when the steps run out count as swallowed
  for (int i = 0; i < STEPS; i++) {
    float r2 = dot(p, p);
    if (r2 < 1.0) break;
    if (r2 > R_FAR * R_FAR * 1.03) { swallowed = 0.0; break; }
    float r = sqrt(r2);
    float dt = clamp(0.16 * (r - 0.6), 0.03, 1.2);
    travel += (-1.5 * swing2 * p / (r2 * r2 * r)) * dt;
    vec3 next = p + travel * dt;
    if (p.y * next.y < 0.0) {
      vec4 d = disc(mix(p, next, p.y / (p.y - next.y)), travel);
      col += clear * d.rgb;
      clear *= 1.0 - d.a;
    }
    p = next;
  }

  float alpha = 1.0 - clear * (1.0 - swallowed);
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}
`;

export class BlackHole {
  constructor({ steps = 72 } = {}) {
    this.center = new THREE.Vector3();
    this.scale = 1;

    // The disc is seen nearly edge-on, tipped a little towards the camera and rolled to one side.
    const turn = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.19, 0, -0.3, 'ZXY'));
    const toLocal = new THREE.Matrix3().setFromMatrix4(turn).transpose();

    this.uniforms = {
      uCenter: { value: this.center },
      uToLocal: { value: toLocal },
      uScale: { value: this.scale },
      uTime: { value: 0 },
    };
    this.mesh = new THREE.Mesh(BALL, new THREE.ShaderMaterial({
      defines: { STEPS: steps },
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        varying vec3 vWP;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWP = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: HOLE_FRAGMENT,
    }));
    this.mesh.renderOrder = 5;
  }

  /** How far away the camera must be for the whole disc to fit, given the room on screen (0 to 1 of half the screen). */
  distanceFor(room, tan) {
    return (8.0 * this.scale) / (room * tan);
  }

  place(center) {
    this.center.copy(center);
    this.mesh.position.copy(center);
    this.mesh.scale.setScalar(9.6 * this.scale);   // a little more than R_FAR, so the ball's flat faces never cut into it
  }

  update(time) {
    this.uniforms.uTime.value = time;
  }

  dispose() {
    this.mesh.material.dispose();
  }
}
