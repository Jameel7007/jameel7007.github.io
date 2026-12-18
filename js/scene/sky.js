// The backdrop of the scene: the nebula, the stars, and shooting stars.
//
// Nebula  Painted once, when the page opens, into the six faces of a cube
//         (a "cube map"). Each frame only looks that picture up and tints it,
//         which is cheap even on a phone. The colours change along the flight.
// Stars   Two layers. Far stars sit on a huge sphere around the camera and
//         never get closer. Near stars fill the space the camera flies through,
//         so they slide past at different speeds (parallax). When the camera
//         moves fast, the near stars stretch into streaks.
// Meteors A few short streaks across the far sky, at random and on a click.

import * as THREE from 'three';
import { ADD, NOISE } from './glsl.js';
import { seededRandom } from '../languages.js';

// Most of the gas and the densest stars lie along one great circle, like the Milky Way.
const BAND_AXIS = new THREE.Vector3(0.35, 0.9, 0.25).normalize();

// ------------------------------------------------------------------ nebula

const BAKE_FRAGMENT = /* glsl */ `
#define OCT 6
varying vec3 vDir;
${NOISE}
void main() {
  vec3 d = normalize(vDir);
  vec3 q = d * 1.35;
  // "Domain warping": noise bent by more noise, which gives wisps and filaments.
  vec3 w = vec3(fbm(q + vec3(1.7, 9.2, 3.1)), fbm(q + vec3(8.3, 2.8, 5.4)), fbm(q + vec3(4.1, 6.7, 0.9)));
  float fine = fbm(q * 5.0 + w * 2.0);
  float a = fbm(q * 1.1 + w * 1.25 + 3.0) + fine * 0.12;
  float b = fbm(q * 1.4 - w.zxy * 1.1 + 17.0) + fine * 0.10;
  float dust = fbm(q * 2.6 + w.yzx * 1.8 + 31.0);
  a = smoothstep(-0.10, 0.80, a);
  b = smoothstep(0.00, 0.85, b);
  dust = smoothstep(0.05, 0.60, dust);

  float lat = dot(d, normalize(vec3(0.35, 0.9, 0.25)));
  float band = exp(-lat * lat / 0.16);
  float patches = smoothstep(-0.25, 0.45, fbm(d * 0.9 + 40.0));
  float mask = mix(0.08, 1.0, band) * mix(0.3, 1.0, patches);
  float milky = band * (0.5 + 0.5 * fbm(d * 7.0 + 50.0));

  // Stored as square roots so the dark end keeps its detail in 8 bits.
  gl_FragColor = vec4(sqrt(a * mask), sqrt(b * mask), dust, sqrt(clamp(milky, 0.0, 1.0)));
}
`;

/** Paint the nebula into a cube map. Runs once. */
export function bakeNebula(renderer, size) {
  const target = new THREE.WebGLCubeRenderTarget(size, {
    type: THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  });
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: BAKE_FRAGMENT,
  });
  const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material);
  const scene = new THREE.Scene();
  scene.add(box);
  const camera = new THREE.CubeCamera(0.1, 10, target);
  camera.update(renderer, scene);
  box.geometry.dispose();
  material.dispose();
  return target;
}

export class Sky {
  constructor(cube) {
    this.uniforms = {
      uNeb: { value: cube.texture },
      uTurn: { value: new THREE.Matrix3() },
      uColA: { value: new THREE.Color() },
      uColB: { value: new THREE.Color() },
      uColC: { value: new THREE.Color() },
      uGain: { value: 1 },
    };
    this.mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        side: THREE.BackSide,
        depthTest: false,
        depthWrite: false,
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform samplerCube uNeb;
          uniform mat3 uTurn;
          uniform vec3 uColA;
          uniform vec3 uColB;
          uniform vec3 uColC;
          uniform float uGain;
          varying vec3 vDir;
          void main() {
            vec4 n = textureCube(uNeb, uTurn * normalize(vDir));
            float a = n.r * n.r;
            float b = n.g * n.g;
            float milky = n.a * n.a;
            vec3 col = uColA * a + uColB * b + uColC * (a * b) * 4.0;
            col *= mix(1.0, 0.12, n.b * 0.9) * uGain;          // dark dust lanes
            col += vec3(0.42, 0.5, 0.75) * milky * 0.022;      // unresolved starlight
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
          }`,
      }));
    this.mesh.scale.setScalar(200);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.turn = new THREE.Matrix4();
    this.axis = new THREE.Vector3(0.3, 1, 0.2).normalize();
  }

  /** mood: { a, b, c: THREE.Color, gain }. angle slowly turns the sky along the flight. */
  update(camera, mood, angle) {
    this.mesh.position.copy(camera.position);
    this.uniforms.uColA.value.copy(mood.a);
    this.uniforms.uColB.value.copy(mood.b);
    this.uniforms.uColC.value.copy(mood.c);
    this.uniforms.uGain.value = mood.gain;
    this.turn.makeRotationAxis(this.axis, angle);
    this.uniforms.uTurn.value.setFromMatrix4(this.turn);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

// -------------------------------------------------------------------- stars

// Star colours by temperature, hot to cool, and how common each is in the sky we draw.
const STAR_TINTS = [
  [[0.62, 0.72, 1.0], 0.16],
  [[0.80, 0.86, 1.0], 0.30],
  [[1.0, 1.0, 1.0], 0.30],
  [[1.0, 0.95, 0.82], 0.14],
  [[1.0, 0.82, 0.62], 0.07],
  [[1.0, 0.64, 0.52], 0.03],
];

function pickTint(rnd) {
  let roll = rnd();
  for (const [tint, share] of STAR_TINTS) {
    if (roll < share) return tint;
    roll -= share;
  }
  return STAR_TINTS[2][0];
}

const STAR_FRAGMENT = /* glsl */ `
varying vec3 vTint;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  if (r2 > 1.0) discard;
  gl_FragColor = vec4(vTint * exp(-r2 * 3.2), 1.0);
  #include <colorspace_fragment>
}
`;

// Keeps the near stars around the camera for ever: a star that falls behind
// is moved to the front of the box, far enough away that it fades in unseen.
const WRAP = /* glsl */ `
uniform vec3 uCam;
uniform vec3 uSpan;
vec3 wrapAround(vec3 p) {
  vec3 q;
  q.x = uCam.x + mod(p.x - uCam.x + uSpan.x * 0.5, uSpan.x) - uSpan.x * 0.5;
  q.y = uCam.y + mod(p.y - uCam.y + uSpan.y * 0.5, uSpan.y) - uSpan.y * 0.5;
  q.z = uCam.z + mod(p.z - uCam.z, uSpan.z) - uSpan.z * 0.86;
  return q;
}
float nearFade(vec3 p, float dist) {
  float ahead = uCam.z - p.z;
  return smoothstep(uSpan.z * 0.86, uSpan.z * 0.55, ahead) * smoothstep(0.5, 3.5, dist);
}
`;

export class Stars {
  constructor({ far = 7000, near = 2400 } = {}) {
    const rnd = seededRandom(20261217);
    this.group = new THREE.Group();
    this.span = new THREE.Vector3(170, 120, 340);

    // ---- far layer
    const farPos = new Float32Array(far * 3);
    const farSize = new Float32Array(far);
    const farTint = new Float32Array(far * 3);
    const farSeed = new Float32Array(far);
    const dir = new THREE.Vector3();
    for (let i = 0; i < far; i++) {
      const y = rnd() * 2 - 1, angle = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y);
      dir.set(r * Math.cos(angle), y, r * Math.sin(angle));
      if (rnd() < 0.45) dir.addScaledVector(BAND_AXIS, -dir.dot(BAND_AXIS) * (0.5 + 0.45 * rnd())).normalize();
      dir.multiplyScalar(1000);
      farPos.set([dir.x, dir.y, dir.z], i * 3);
      const bright = Math.pow(rnd(), 7);                 // a few bright stars, many faint ones
      farSize[i] = 1.0 + bright * 3.2 + rnd() * 0.7;
      const tint = pickTint(rnd);
      const level = 0.32 + bright * 1.5 + rnd() * 0.2;
      farTint.set([tint[0] * level, tint[1] * level, tint[2] * level], i * 3);
      farSeed[i] = rnd();
    }
    const farGeometry = new THREE.BufferGeometry();
    farGeometry.setAttribute('position', new THREE.BufferAttribute(farPos, 3));
    farGeometry.setAttribute('aSize', new THREE.BufferAttribute(farSize, 1));
    farGeometry.setAttribute('aTint', new THREE.BufferAttribute(farTint, 3));
    farGeometry.setAttribute('aSeed', new THREE.BufferAttribute(farSeed, 1));
    this.farUniforms = { uTime: { value: 0 }, uPixel: { value: 1 } };
    this.far = new THREE.Points(farGeometry, new THREE.ShaderMaterial({
      ...ADD,
      uniforms: this.farUniforms,
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute vec3 aTint;
        attribute float aSeed;
        uniform float uTime;
        uniform float uPixel;
        varying vec3 vTint;
        void main() {
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          float px = aSize * uPixel;
          float twinkle = 0.84 + 0.16 * sin(uTime * (0.5 + aSeed * 1.6) + aSeed * 60.0);
          gl_PointSize = max(px, 1.0);
          vTint = aTint * twinkle * min(px, 1.0);
        }`,
      fragmentShader: STAR_FRAGMENT,
    }));
    this.far.frustumCulled = false;
    this.far.renderOrder = -900;
    this.group.add(this.far);

    // ---- near layer (points) and its streaks (lines)
    const nearPos = new Float32Array(near * 3);
    const nearSize = new Float32Array(near);
    const nearTint = new Float32Array(near * 3);
    const linePos = new Float32Array(near * 6);
    const lineTint = new Float32Array(near * 6);
    const lineEnd = new Float32Array(near * 2);
    for (let i = 0; i < near; i++) {
      const x = (rnd() - 0.5) * this.span.x, y = (rnd() - 0.5) * this.span.y, z = rnd() * this.span.z;
      nearPos.set([x, y, z], i * 3);
      nearSize[i] = 0.035 + Math.pow(rnd(), 3) * 0.09;
      const tint = pickTint(rnd);
      const level = 0.55 + rnd() * 0.75;
      const rgb = [tint[0] * level, tint[1] * level, tint[2] * level];
      nearTint.set(rgb, i * 3);
      linePos.set([x, y, z, x, y, z], i * 6);
      lineTint.set([...rgb, ...rgb], i * 6);
      lineEnd[i * 2] = 0;
      lineEnd[i * 2 + 1] = 1;
    }
    this.nearUniforms = {
      uCam: { value: new THREE.Vector3() },
      uSpan: { value: this.span },
      uProj: { value: 800 },
      uVel: { value: new THREE.Vector3() },
      uStreak: { value: 0 },
    };
    const nearGeometry = new THREE.BufferGeometry();
    nearGeometry.setAttribute('position', new THREE.BufferAttribute(nearPos, 3));
    nearGeometry.setAttribute('aSize', new THREE.BufferAttribute(nearSize, 1));
    nearGeometry.setAttribute('aTint', new THREE.BufferAttribute(nearTint, 3));
    this.near = new THREE.Points(nearGeometry, new THREE.ShaderMaterial({
      ...ADD,
      uniforms: this.nearUniforms,
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute vec3 aTint;
        uniform float uProj;
        varying vec3 vTint;
        ${WRAP}
        void main() {
          vec3 p = wrapAround(position);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(-mv.z, 0.001);
          float px = aSize * uProj / dist;
          gl_PointSize = clamp(px, 1.0, 9.0);
          vTint = aTint * nearFade(p, dist) * min(px, 1.0);
        }`,
      fragmentShader: STAR_FRAGMENT,
    }));
    this.near.frustumCulled = false;
    this.near.renderOrder = -800;
    this.group.add(this.near);

    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
    lineGeometry.setAttribute('aTint', new THREE.BufferAttribute(lineTint, 3));
    lineGeometry.setAttribute('aEnd', new THREE.BufferAttribute(lineEnd, 1));
    this.streaks = new THREE.LineSegments(lineGeometry, new THREE.ShaderMaterial({
      ...ADD,
      uniforms: this.nearUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aTint;
        attribute float aEnd;
        uniform vec3 uVel;
        uniform float uStreak;
        varying vec3 vTint;
        ${WRAP}
        void main() {
          vec3 p = wrapAround(position);
          vec4 head = viewMatrix * vec4(p, 1.0);
          float fade = nearFade(p, max(-head.z, 0.001));
          // The tail is where the star was a moment ago, as seen from the moving camera.
          p += uVel * aEnd;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          vTint = aTint * fade * uStreak * (1.0 - aEnd);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vTint;
        void main() {
          gl_FragColor = vec4(vTint, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = -790;
    this.group.add(this.streaks);
  }

  /**
   * velocity: the camera's movement in units per second.
   * pixel: scale for far stars (device pixels per CSS pixel, adjusted for screen size).
   * proj: how many device pixels one unit covers at a distance of one unit.
   */
  update({ camera, velocity, speed, time, pixel, proj }) {
    this.far.position.copy(camera.position);
    this.farUniforms.uTime.value = time;
    this.farUniforms.uPixel.value = pixel;
    const u = this.nearUniforms;
    u.uCam.value.copy(camera.position);
    u.uProj.value = proj;
    const streak = THREE.MathUtils.smoothstep(speed, 22, 170);
    u.uStreak.value = streak * 0.9;
    this.streaks.visible = streak > 0.002;
    // Length of a streak: the distance covered during a short "exposure".
    u.uVel.value.copy(velocity).multiplyScalar(0.035);
    if (u.uVel.value.length() > 70) u.uVel.value.setLength(70);
  }

  dispose() {
    for (const object of [this.far, this.near, this.streaks]) {
      object.geometry.dispose();
      object.material.dispose();
    }
  }
}

// ------------------------------------------------------------------ meteors

export class Meteors {
  constructor(count = 5) {
    this.group = new THREE.Group();   // lives in the camera's own space, far in front
    this.depth = 300;
    this.rnd = seededRandom(99);
    this.wait = 2.5;
    const geometry = new THREE.PlaneGeometry(1, 1);
    geometry.translate(-0.5, 0, 0);   // the head is at the origin, the tail trails behind
    this.geometry = geometry;
    this.items = [];
    for (let i = 0; i < count; i++) {
      const uniforms = { uFade: { value: 0 }, uColor: { value: new THREE.Color(0.55, 1.0, 0.9) } };
      const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
        ...ADD,
        uniforms,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uFade;
          uniform vec3 uColor;
          varying vec2 vUv;
          void main() {
            float along = vUv.x;                       // 0 at the tail, 1 at the head
            float across = abs(vUv.y - 0.5) * 2.0;
            float body = pow(along, 3.0) * exp(-across * across * 7.0);
            float head = exp(-pow(1.0 - along, 2.0) * 1400.0) * exp(-across * across * 2.5);
            gl_FragColor = vec4((uColor * body * 1.5 + vec3(3.0) * head) * uFade, 1.0);
            #include <colorspace_fragment>
          }`,
      }));
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = -700;
      this.group.add(mesh);
      this.items.push({ mesh, uniforms, life: 0, span: 1, vx: 0, vy: 0 });
    }
  }

  /** Start a shooting star. x and y (-1 to 1 across the screen) place it; leave them out for a random start. */
  spawn(tanH, tanV, x = null, y = null) {
    const item = this.items.find((m) => !m.mesh.visible);
    if (!item) return;
    const rnd = this.rnd;
    const halfW = this.depth * tanH, halfH = this.depth * tanV;
    const leftward = rnd() < 0.5;
    const angle = (leftward ? Math.PI : 0) + (leftward ? 1 : -1) * (0.3 + rnd() * 0.5);   // always falling
    const speed = 420 + rnd() * 380;
    item.vx = Math.cos(angle) * speed;
    item.vy = Math.sin(angle) * speed;
    const sx = x === null ? (rnd() * 1.6 - 0.8) : x;
    const sy = y === null ? (0.25 + rnd() * 0.7) : y;
    item.mesh.position.set(sx * halfW, sy * halfH, -this.depth);
    item.mesh.rotation.z = angle;
    item.mesh.scale.set(70 + rnd() * 90, 2.4, 1);
    item.life = 0;
    item.span = 0.55 + rnd() * 0.5;
    item.mesh.visible = true;
  }

  update(dt, tanH, tanV) {
    this.wait -= dt;
    if (this.wait <= 0) {
      this.spawn(tanH, tanV);
      this.wait = 2.2 + this.rnd() * 5.5;
    }
    for (const item of this.items) {
      if (!item.mesh.visible) continue;
      item.life += dt;
      const t = item.life / item.span;
      if (t >= 1) { item.mesh.visible = false; continue; }
      item.mesh.position.x += item.vx * dt;
      item.mesh.position.y += item.vy * dt;
      item.uniforms.uFade.value = Math.pow(Math.sin(Math.PI * t), 0.7);
    }
  }

  dispose() {
    this.geometry.dispose();
    for (const item of this.items) item.mesh.material.dispose();
  }
}
