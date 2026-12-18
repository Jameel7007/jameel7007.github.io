// What happens to the picture after the scene is drawn.
//
// The scene is first drawn into an off-screen picture that can hold values
// brighter than white (a "high dynamic range" buffer). Then:
//   1. Bloom: the bright parts are copied, shrunk and blurred several times,
//      and added back, so lights glow the way they do through a camera lens.
//   2. Tone curve: very bright values are eased down into what a screen can show.
//   3. A touch of colour fringing and film grain.
//
// The blur is the "dual filter" by Marius Bjørge (ARM): shrinking and growing
// the picture in halves, with a few samples each time, costs far less than one
// big blur.

import * as THREE from 'three';
import { SCREEN_VERTEX } from './glsl.js';

// One triangle that covers the screen, used for every full-screen step.
const triangle = new THREE.BufferGeometry();
triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
triangle.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
const screenMesh = new THREE.Mesh(triangle);
screenMesh.frustumCulled = false;
const screenScene = new THREE.Scene();
screenScene.add(screenMesh);
const screenCamera = new THREE.Camera();

/** Run one full-screen shader, writing into target (or onto the canvas when target is null). */
export function drawScreen(renderer, material, target) {
  screenMesh.material = material;
  renderer.setRenderTarget(target);
  renderer.render(screenScene, screenCamera);
}

const pass = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({
  uniforms,
  vertexShader: SCREEN_VERTEX,
  fragmentShader,
  depthTest: false,
  depthWrite: false,
  blending: THREE.NoBlending,
  ...extra,
});

const SHRINK = /* glsl */ `
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(uSrc, vUv).rgb * 4.0;
  c += texture2D(uSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(uSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(uSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture2D(uSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.125;
  #ifdef FIRST
    // Keep only what is brighter than the threshold, easing in so there is no hard edge.
    c = min(c, vec3(30.0));
    float bright = max(c.r, max(c.g, c.b));
    float soft = clamp(bright - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = soft * soft / (4.0 * uKnee + 0.0001);
    c *= max(soft, bright - uThreshold) / max(bright, 0.0001);
  #endif
  gl_FragColor = vec4(c, 1.0);
}
`;

const GROW = /* glsl */ `
uniform sampler2D uSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(uSrc, vUv + uTexel * vec2(-2.0, 0.0)).rgb;
  c += texture2D(uSrc, vUv + uTexel * vec2(2.0, 0.0)).rgb;
  c += texture2D(uSrc, vUv + uTexel * vec2(0.0, -2.0)).rgb;
  c += texture2D(uSrc, vUv + uTexel * vec2(0.0, 2.0)).rgb;
  c += texture2D(uSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb * 2.0;
  c += texture2D(uSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb * 2.0;
  c += texture2D(uSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb * 2.0;
  c += texture2D(uSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb * 2.0;
  gl_FragColor = vec4(c / 12.0, 1.0);
}
`;

const FINISH = /* glsl */ `
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uBloomGain;
uniform float uExposure;
uniform float uFringe;
uniform float uTime;
varying vec2 vUv;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
void main() {
  // Colour fringing: red and blue are read a little apart, more so towards the corners.
  vec2 away = (vUv - 0.5) * uFringe;
  vec3 col = vec3(
    texture2D(uScene, vUv - away).r,
    texture2D(uScene, vUv).g,
    texture2D(uScene, vUv + away).b);
  col += texture2D(uBloom, vUv).rgb * uBloomGain;
  col = max(col, vec3(0.0));

  // Tone curve: close to a straight line in the darks, flattening out towards white.
  col = 1.0 - exp(-col * uExposure);

  // The scene works in linear light; screens expect sRGB.
  col = mix(col * 12.92, 1.055 * pow(col, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), col));

  // Grain, which also hides banding in the dark gradients.
  float grain = hash(gl_FragCoord.xy + fract(uTime * 0.37) * 517.0) - 0.5;
  col += grain * 0.022;
  gl_FragColor = vec4(col, 1.0);
}
`;

export class Post {
  /** Can this device draw into a buffer that holds more than 0 to 1? */
  static supported(renderer) {
    return renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  }

  constructor(renderer, { samples = 4, levels = 5 } = {}) {
    this.renderer = renderer;
    this.width = 1;
    this.height = 1;
    this.scene = null;
    this.chain = [];

    this.first = pass(SHRINK, {
      uSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.0 }, uKnee: { value: 0.55 },
    }, { defines: { FIRST: 1 } });
    this.shrink = pass(SHRINK, {
      uSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0 }, uKnee: { value: 0 },
    });
    // Each grown copy is added on top of the level it lands on.
    this.grow = pass(GROW, { uSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, {
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.finish = pass(FINISH, {
      uScene: { value: null },
      uBloom: { value: null },
      uBloomGain: { value: 0.2 },
      uExposure: { value: 1.2 },
      uFringe: { value: 0.0012 },
      uTime: { value: 0 },
    });

    this.setQuality({ samples, levels });
  }

  /** samples: how hard edges are smoothed. levels: how far the glow spreads. */
  setQuality({ samples, levels }) {
    this.disposeTargets();
    const gl = this.renderer.getContext();
    // Not every device can smooth edges in a high-range buffer, so ask before relying on it.
    let most = 0;
    try {
      const list = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES);
      for (const count of list || []) most = Math.max(most, count);
    } catch { most = 0; }

    const options = {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    };
    this.scene = new THREE.WebGLRenderTarget(1, 1, { ...options, depthBuffer: true, stencilBuffer: false, samples: Math.min(samples, most) });
    this.chain = [];
    for (let i = 0; i < levels; i++) {
      this.chain.push(new THREE.WebGLRenderTarget(1, 1, { ...options, depthBuffer: false }));
    }
    this.finish.uniforms.uBloomGain.value = 1.0 / levels;
    this.setSize(this.width, this.height);
  }

  /** Width and height in device pixels. */
  setSize(width, height) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.scene.setSize(this.width, this.height);
    this.chain.forEach((target, i) => {
      target.setSize(Math.max(1, this.width >> (i + 1)), Math.max(1, this.height >> (i + 1)));
    });
  }

  /** fringe: extra colour fringing, 0 to 1, used when the camera moves fast. */
  render(time, fringe = 0) {
    const renderer = this.renderer;
    const levels = this.chain.length;

    let source = this.scene;
    for (let i = 0; i < levels; i++) {
      const material = i === 0 ? this.first : this.shrink;
      material.uniforms.uSrc.value = source.texture;
      material.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
      drawScreen(renderer, material, this.chain[i]);
      source = this.chain[i];
    }
    for (let i = levels - 2; i >= 0; i--) {
      const from = this.chain[i + 1];
      this.grow.uniforms.uSrc.value = from.texture;
      this.grow.uniforms.uTexel.value.set(0.5 / from.width, 0.5 / from.height);
      drawScreen(renderer, this.grow, this.chain[i]);
    }

    const uniforms = this.finish.uniforms;
    uniforms.uScene.value = this.scene.texture;
    uniforms.uBloom.value = this.chain[0].texture;
    uniforms.uFringe.value = 0.0012 + fringe * 0.006;
    uniforms.uTime.value = time;
    drawScreen(renderer, this.finish, null);
  }

  disposeTargets() {
    if (this.scene) this.scene.dispose();
    for (const target of this.chain) target.dispose();
    this.scene = null;
    this.chain = [];
  }

  dispose() {
    this.disposeTargets();
    for (const material of [this.first, this.shrink, this.grow, this.finish]) material.dispose();
  }
}
