// The fly-through scene.
//
// main.js hands this file a canvas and, every frame, one number: how far along
// the flight the visitor has scrolled ("u"). This file turns that number into
// a camera position, works out what the pointer is over, and draws the picture.
//
//   path      where the camera is for any u, and where each planet goes
//   quality   three settings, stepped down by itself if the frame rate drops
//   frame     what happens every frame

import * as THREE from 'three';
import { Meteors, Sky, Stars, bakeNebula } from './sky.js';
import { World } from './worlds.js';
import { Beacon, BlackHole, Clouds, Home } from './landmarks.js';
import { Post } from './post.js';

// Distance flown for each step of u (one project is one step).
const SPACING = 26;

// Planets are lit from the right, above and behind the camera: the sun the flight starts beside.
const LIGHT = new THREE.Vector3(0.78, 0.42, 0.46).normalize();

// A planet of this radius fills this much of the half-screen: [across, up].
const REFERENCE_RADIUS = 1.6;
const FILL = { wide: [0.34, 0.42], tall: [0.62, 0.3] };
// ...and no planet, however many stars it has, may fill more than this.
const MOST = { wide: [0.5, 0.66], tall: [0.8, 0.36] };

// Where a planet sits on screen at its stop (-1 to 1; 0 is the middle).
// Wide screens: beside the text, alternating sides. Tall screens: above it.
const SPOT = { wide: [0.4, 0.04], tall: [0.08, 0.4] };

const QUALITY = {
  3: { dpr: 2, pixels: 3.6e6, post: true, samples: 4, bloom: 5, octaves: 5, cube: 1024, far: 7000, near: 2400, steps: 80, clouds: 11 },
  2: { dpr: 1.5, pixels: 2.2e6, post: true, samples: 2, bloom: 4, octaves: 4, cube: 512, far: 5000, near: 1600, steps: 56, clouds: 8 },
  1: { dpr: 1, pixels: 1.3e6, post: false, samples: 0, bloom: 0, octaves: 3, cube: 512, far: 3500, near: 1000, steps: 40, clouds: 6 },
};

const ROSE = new THREE.Color('#ff4f7b');     // hydrogen-alpha
const TEAL = new THREE.Color('#45efd0');     // doubly ionised oxygen
const BLUE = new THREE.Color('#4668ff');
const VIOLET = new THREE.Color('#8e56ff');
const WHITE = new THREE.Color('#ffffff');
const shade = (color, amount) => color.clone().multiplyScalar(amount);

const clamp = THREE.MathUtils.clamp;
const smoothstep = THREE.MathUtils.smoothstep;
const ease = (t) => t * t * (3 - 2 * t);
// How much of the way to move this frame so that a value settles in about `seconds`, at any frame rate.
const settle = (dt, seconds) => 1 - Math.exp(-dt / seconds);

function startingLevel(asked) {
  if (asked === '1' || asked === '2' || asked === '3') return Number(asked);
  const touch = matchMedia('(pointer: coarse)').matches;
  const cores = navigator.hardwareConcurrency || 8;
  const memory = navigator.deviceMemory || 8;
  return touch || cores <= 4 || memory <= 4 ? 2 : 3;
}

// Each language's share of the projects, for the stars at the Stack stop.
function languageShares(specs, first) {
  const counts = new Map();
  for (const spec of specs) counts.set(spec.color, (counts.get(spec.color) || 0) + 1);
  const list = [...counts]
    .map(([color, count]) => ({ color, share: count / specs.length }))
    .sort((a, b) => b.share - a.share);
  const index = first ? list.findIndex((entry) => entry.color === first) : -1;
  if (index > 0) list.unshift(...list.splice(index, 1));
  return list;
}

export class SpaceScene {
  /**
   * options:
   *   canvas       the <canvas> to draw on
   *   wideQuery    media query for "text beside the planet" (the same one the CSS uses)
   *   quality      '1', '2' or '3' to fix the quality, or nothing to let the scene choose
   *   getProgress  () => u, the flight position the page is scrolled to
   *   onReady      () called after the first frame is drawn
   *   onFrame      (now) called after every frame
   *   onHover      (index or null) the planet under the pointer changed
   *   onSelect     (index) a planet was clicked or tapped
   *   onSlow       () even the lowest quality cannot keep up
   *   onLost       () the browser took the graphics context away
   */
  constructor(options) {
    this.options = options;
    this.canvas = options.canvas;
    this.level = startingLevel(options.quality);
    this.fixed = ['1', '2', '3'].includes(options.quality);
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.wideQuery = matchMedia(options.wideQuery);
    const tier = QUALITY[this.level];

    const renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,           // edges are smoothed in the off-screen picture instead (see post.js)
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    renderer.setClearColor(0x000000, 1);
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.3, 2600);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.cube = bakeNebula(renderer, tier.cube);
    this.sky = new Sky(this.cube);
    this.scene.add(this.sky.mesh);
    this.stars = new Stars({ far: tier.far, near: tier.near });
    this.scene.add(this.stars.group);
    this.meteors = new Meteors();
    this.camera.add(this.meteors.group);

    this.home = new Home({ octaves: tier.octaves });
    this.scene.add(this.home.group);
    this.clouds = new Clouds(renderer, { count: tier.clouds });
    this.scene.add(this.clouds.group);
    this.beacon = new Beacon();
    this.scene.add(this.beacon.group);
    this.hole = new BlackHole({ steps: tier.steps });
    this.scene.add(this.hole.mesh);

    this.worlds = [];
    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);
    this.batch = null;
    this.worldsShown = false;

    this.post = tier.post && Post.supported(renderer) ? new Post(renderer, { samples: tier.samples, levels: tier.bloom }) : null;
    renderer.setRenderTarget(null);
    renderer.autoClear = false;   // from here on the frame is cleared by hand, once

    // The flight
    this.plan = { hero: 0, intro: 1.5, worlds: [], about: 3.2, stack: 4.8, contact: 6.7 };
    this.keys = [{ u: 0, x: 0, y: 0 }, { u: 1, x: 0, y: 0 }];
    this.moods = [];
    this.mood = { a: new THREE.Color(), b: new THREE.Color(), c: new THREE.Color(), gain: 0.2 };
    this.u = 0;
    this.time = 0;
    this.started = false;
    this.intro = this.calm ? 1 : 0;
    this.position = new THREE.Vector3();
    this.previous = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.speed = 0;
    this.kick = 0;

    // The pointer and the planet it is on
    this.pointer = { x: 0, y: 0, easedX: 0, easedY: 0, over: false };
    this.hovered = null;
    this.pointed = null;
    this.ray = new THREE.Raycaster();

    // The open project card
    this.focus = null;
    this.region = null;
    this.focusAmount = 0;
    this.focusPosition = new THREE.Vector3();
    this.focusGoal = new THREE.Vector3();

    // Frame-rate watch
    this.frames = 0;
    this.spent = 0;
    this.strikes = 0;
    this.fps = 0;

    this.running = false;
    this.destroyed = false;
    this.ready = false;
    this.needsLayout = true;
    this.lastTime = 0;
    this.raf = 0;
    this.tmp = new THREE.Vector3();
    this.tmp2 = new THREE.Vector3();
    this.bufferSize = new THREE.Vector2();

    this.frame = this.frame.bind(this);
    this.onMove = (event) => {
      if (event.pointerType === 'touch') return;
      this.pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
      this.pointer.y = 1 - (event.clientY / window.innerHeight) * 2;
      // Text and buttons lie over the canvas; a planet behind them is not "under" the pointer.
      this.pointer.over = event.target === this.canvas;
    };
    this.onLeave = () => { this.pointer.over = false; };
    this.onClick = (event) => {
      const box = this.canvas.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * 2 - 1;
      const y = 1 - ((event.clientY - box.top) / box.height) * 2;
      const index = this.pick(x, y);
      if (index !== null) this.options.onSelect(index);
      else if (!this.calm) this.meteors.spawn(this.viewTanH(), this.viewTanV(), x, y);
    };
    this.onContextLost = (event) => {
      event.preventDefault();
      this.running = false;
      cancelAnimationFrame(this.raf);
      this.options.onLost();
    };
    this.onLayoutChange = () => { this.needsLayout = true; };

    window.addEventListener('pointermove', this.onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', this.onLeave);
    this.canvas.addEventListener('click', this.onClick);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.wideQuery.addEventListener('change', this.onLayoutChange);
    this.observer = new ResizeObserver(this.onLayoutChange);
    this.observer.observe(this.canvas);

    this.layout();
  }

  // ------------------------------------------------------------ public API

  /** plan: { hero, intro, worlds: [u…], about, stack, contact }, the u of every stop. */
  setPlan(plan) {
    this.plan = plan;
    this.arrange();
  }

  /** specs: one { name, color, stars, forks, seed } per project. starColor: the most-used language's colour. */
  setWorlds(specs, starColor) {
    this.clearWorlds();
    const tier = QUALITY[this.level];
    this.worlds = specs.map((spec, i) => new World(spec, i, { light: LIGHT, octaves: tier.octaves }));
    const batch = new THREE.Group();
    for (const world of this.worlds) batch.add(world.group);
    this.batch = batch;
    this.beacon.setColors(languageShares(specs, starColor));
    this.arrange();
    // Build the planets' shaders in the background, and only then show them,
    // so the frame rate does not stumble when they arrive.
    this.prepare(batch).then(() => {
      if (this.destroyed || this.batch !== batch) return;
      this.worldGroup.add(batch);
      this.worldsShown = true;
    });
  }

  /** Light a planet from outside the scene (the pointer is on its text). null to stop. */
  setPointed(index) {
    this.pointed = index;
  }

  /**
   * Bring one planet close while its card is open; null to return to the flight.
   * region: the part of the screen the card leaves free, { x, y, halfWidth, halfHeight } in -1 to 1 units.
   */
  setFocus(index, region = null) {
    if (index === null || !this.worlds[index]) {
      this.focus = null;
      return;
    }
    if (this.focus === null) this.focusPosition.copy(this.camera.position);
    this.focus = index;
    this.region = region;
  }

  start() {
    if (this.running || this.started || this.destroyed) return;
    this.started = true;
    this.layout();
    this.prepare(this.scene).then(() => {
      if (this.destroyed) return;
      this.running = true;
      this.lastTime = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    });
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('pointermove', this.onMove);
    document.documentElement.removeEventListener('pointerleave', this.onLeave);
    this.canvas.removeEventListener('click', this.onClick);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.wideQuery.removeEventListener('change', this.onLayoutChange);
    this.observer.disconnect();

    this.clearWorlds();
    for (const part of [this.sky, this.stars, this.meteors, this.home, this.clouds, this.beacon, this.hole]) part.dispose();
    if (this.post) this.post.dispose();
    this.cube.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  // ------------------------------------------------------------------ path
  //
  // The camera always flies towards -z, SPACING units for each step of u. On
  // top of that it weaves: a list of "keys" says where it should be, across
  // and up, at certain values of u, and it eases from one key to the next.
  //
  // The weave is what keeps the camera clear of the planets. Each planet sits
  // just off the camera's line at its stop; straight afterwards the camera
  // swings away from it (sideways on wide screens, downwards on tall ones)
  // and so passes it at a comfortable distance.

  buildPath() {
    const plan = this.plan;
    const wide = this.isWide;
    const base = 16;    // by the time the projects start, the camera has climbed this far above the home planet
    const keys = [
      { u: plan.hero, x: 0, y: 0 },
      { u: plan.intro, x: wide ? -2 : 0, y: base },
    ];
    plan.worlds.forEach((u, i) => {
      const side = i % 2 === 0 ? 1 : -1;
      const lift = Math.sin(i * 0.9) * 1.5;
      if (wide) {
        keys.push({ u, x: side * 6, y: base + lift });
      } else {
        keys.push({ u, x: side * 1.2, y: base + lift + 2.2 });
        keys.push({ u: u + 0.5, x: 0, y: base + lift - 2.2 });
      }
    });
    keys.push({ u: plan.about, x: 0, y: base + 1 });
    keys.push({ u: plan.stack, x: wide ? -3 : 0, y: base + 4 });
    keys.push({ u: plan.contact, x: 0, y: base + 2 });
    // Keys must run in order; drop any that do not (a plan with no projects, for example).
    this.keys = keys.filter((key, i) => i === 0 || key.u > keys[i - 1].u + 0.001);
    this.maxU = this.keys[this.keys.length - 1].u;

    const count = plan.worlds.length;
    const first = count ? plan.worlds[0] : plan.intro + 0.5;
    const last = count ? plan.worlds[count - 1] : first;
    const moods = [
      { u: plan.hero, a: shade(BLUE, 0.7), b: shade(TEAL, 0.45), c: shade(WHITE, 0.2), gain: 0.2 },
      { u: plan.intro, a: ROSE, b: shade(TEAL, 0.7), c: shade(WHITE, 0.4), gain: 0.17 },
      { u: first, a: ROSE, b: TEAL, c: shade(WHITE, 0.4), gain: 0.19 },
      { u: (first + last) / 2, a: VIOLET, b: BLUE, c: shade(ROSE, 0.6), gain: 0.2 },
      { u: last, a: shade(TEAL, 0.9), b: BLUE, c: shade(WHITE, 0.4), gain: 0.18 },
      { u: plan.about, a: ROSE, b: VIOLET, c: shade(WHITE, 0.5), gain: 0.24 },
      { u: plan.stack, a: BLUE, b: shade(TEAL, 0.8), c: shade(WHITE, 0.4), gain: 0.16 },
      { u: plan.contact, a: shade(VIOLET, 0.8), b: shade(BLUE, 0.6), c: shade(ROSE, 0.4), gain: 0.09 },
    ];
    this.moods = moods.filter((mood, i) => i === 0 || mood.u > moods[i - 1].u + 0.001);
  }

  /** The camera's place on the path at u. */
  pathAt(u, out) {
    const keys = this.keys;
    const end = keys.length - 1;
    const at = clamp(u, keys[0].u, keys[end].u);
    let i = 1;
    while (i < end && keys[i].u < at) i++;
    const a = keys[i - 1], b = keys[i];
    const t = clamp((at - a.u) / (b.u - a.u), 0, 1);
    const e = (1 - Math.cos(Math.PI * t)) / 2;
    return out.set(a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e, -SPACING * at);
  }

  /** The sky colours at u. */
  moodAt(u, out) {
    const moods = this.moods;
    const end = moods.length - 1;
    let i = 1;
    while (i < end && moods[i].u < u) i++;
    const a = moods[i - 1], b = moods[i];
    const t = clamp((u - a.u) / (b.u - a.u), 0, 1);
    out.a.lerpColors(a.a, b.a, t);
    out.b.lerpColors(a.b, b.b, t);
    out.c.lerpColors(a.c, b.c, t);
    out.gain = a.gain + (b.gain - a.gain) * t;
    return out;
  }

  /** Put every planet and landmark where the camera will find it at its stop. */
  arrange() {
    this.buildPath();
    const plan = this.plan;
    const wide = this.isWide;
    const tanH = this.tanH, tanV = this.tanV;
    const stop = this.tmp, place = this.tmp2;

    const fill = wide ? FILL.wide : FILL.tall;
    const spot = wide ? SPOT.wide : SPOT.tall;
    const most = wide ? MOST.wide : MOST.tall;
    const usual = Math.max(REFERENCE_RADIUS / (fill[0] * tanH), REFERENCE_RADIUS / (fill[1] * tanV));
    this.worlds.forEach((world, i) => {
      if (plan.worlds[i] === undefined) return;
      this.pathAt(plan.worlds[i], stop);
      const side = i % 2 === 0 ? 1 : -1;
      // Planets are all seen from the same distance, so a bigger planet looks bigger;
      // one too big for the screen is set further back until it fits.
      const distance = Math.max(usual, world.radius / (most[0] * tanH), world.radius / (most[1] * tanV));
      world.place(place.set(
        stop.x + side * spot[0] * tanH * distance,
        stop.y + spot[1] * tanV * distance,
        stop.z - distance));
    });

    this.home.place(this.pathAt(plan.hero, stop), { wide, tanH, tanV });
    this.clouds.place(this.pathAt(plan.about, stop), wide);

    this.pathAt(plan.stack, stop);
    const starDistance = 17;
    this.beacon.place(place.set(
      stop.x + (wide ? 0.46 : 0) * tanH * starDistance,
      stop.y + (wide ? 0.08 : 0.5) * tanV * starDistance,
      stop.z - starDistance));

    this.pathAt(plan.contact, stop);
    const holeDistance = Math.max(this.hole.distanceFor(wide ? 0.4 : 0.92, tanH), this.hole.distanceFor(1.6, tanV));
    this.hole.place(place.set(
      stop.x + (wide ? 0.5 : 0) * tanH * holeDistance,
      stop.y + (wide ? 0.06 : 0.48) * tanV * holeDistance,
      stop.z - holeDistance));
  }

  // --------------------------------------------------------------- quality

  /** Match the drawing size to the canvas, the screen's pixel density and the quality setting. */
  layout() {
    this.needsLayout = false;
    const width = this.canvas.clientWidth, height = this.canvas.clientHeight;
    if (!width || !height) return;
    const tier = QUALITY[this.level];
    const density = Math.min(window.devicePixelRatio || 1, tier.dpr, Math.sqrt(tier.pixels / (width * height)));
    this.renderer.setPixelRatio(density);
    this.renderer.setSize(width, height, false);
    if (this.post) {
      const size = this.renderer.getDrawingBufferSize(this.bufferSize);
      this.post.setSize(size.x, size.y);
    }

    // A wider view angle on tall screens, so a planet and its text both fit.
    this.isWide = this.wideQuery.matches;
    this.baseFov = this.isWide ? 50 : 62;
    this.cssHeight = height;
    this.camera.aspect = width / height;
    this.tanV = Math.tan(THREE.MathUtils.degToRad(this.baseFov / 2));
    this.tanH = this.tanV * this.camera.aspect;
    this.arrange();
  }

  /** Step down a quality level while running. */
  setLevel(level) {
    this.level = level;
    const tier = QUALITY[level];
    if (this.post && !tier.post) {
      this.post.dispose();
      this.post = null;
    } else if (this.post) {
      this.post.setQuality({ samples: tier.samples, levels: tier.bloom });
    }
    this.stars.far.geometry.setDrawRange(0, tier.far);
    this.stars.near.geometry.setDrawRange(0, tier.near);
    this.stars.streaks.geometry.setDrawRange(0, tier.near * 2);
    this.needsLayout = true;
  }

  /** Build an object's shaders without blocking; resolves when they are ready to draw. */
  prepare(object) {
    // Shaders are built for where they will draw: the off-screen picture, or straight onto the canvas.
    this.renderer.setRenderTarget(this.post ? this.post.scene : null);
    const done = this.renderer.compileAsync(object, this.camera, this.scene);
    this.renderer.setRenderTarget(null);
    return done;
  }

  watch(elapsed) {
    if (this.fixed || document.visibilityState !== 'visible') {
      this.frames = 0;
      this.spent = 0;
      return;
    }
    if (this.time < 2.5 || elapsed > 0.25) return;   // still loading, or a pause rather than a slow frame
    this.frames++;
    this.spent += elapsed;
    if (this.frames < 80) return;
    this.fps = this.frames / this.spent;
    this.frames = 0;
    this.spent = 0;

    const tooSlow = this.fps < (this.level > 1 ? 42 : 24);
    this.strikes = tooSlow ? this.strikes + 1 : 0;
    if (this.strikes < (this.level > 1 ? 2 : 3)) return;
    this.strikes = 0;
    if (this.level > 1) this.setLevel(this.level - 1);
    else this.options.onSlow();
  }

  // ----------------------------------------------------------------- frame

  viewTanV() { return Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)); }
  viewTanH() { return this.viewTanV() * this.camera.aspect; }

  /** The planet at a point on screen (-1 to 1 each way), or null. */
  pick(x, y) {
    if (!this.worldsShown) return null;
    this.ray.setFromCamera({ x, y }, this.camera);
    const origin = this.ray.ray.origin, direction = this.ray.ray.direction;
    let best = null, nearest = Infinity;
    this.worlds.forEach((world, i) => {
      // Where, if anywhere, the line from the eye meets this planet's sphere.
      const toEye = this.tmp.subVectors(origin, world.center);
      const b = toEye.dot(direction);
      const c = toEye.lengthSq() - Math.pow(world.radius * 1.08, 2);
      const inside = b * b - c;
      if (inside <= 0) return;
      const distance = -b - Math.sqrt(inside);
      if (distance > 0.3 && distance < nearest) { nearest = distance; best = i; }
    });
    return best;
  }

  clearWorlds() {
    if (this.batch) this.worldGroup.remove(this.batch);
    for (const world of this.worlds) world.dispose();
    this.worlds = [];
    this.batch = null;
    this.worldsShown = false;
    this.focus = null;
    if (this.hovered !== null) {
      this.hovered = null;
      this.options.onHover(null);
    }
  }

  frame(now) {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    const elapsed = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (elapsed <= 0) return;
    this.tick(Math.min(elapsed, 0.1), now);
    this.watch(elapsed);
  }

  tick(dt, now) {
    if (this.needsLayout) this.layout();
    this.time += dt;
    const time = this.time;
    const camera = this.camera;

    // Follow the page: ease towards where the visitor has scrolled to.
    const goal = this.options.getProgress();
    if (!this.ready) {
      this.u = goal;
      if (goal > 0.5) this.intro = 1;
    } else {
      this.u += (goal - this.u) * settle(dt, this.calm ? 0.08 : 0.16);
    }
    const u = this.u;

    // The camera's place on the path, and how the path is heading there.
    const position = this.pathAt(u, this.position);
    const before = this.pathAt(u - 0.01, this.tmp), after = this.pathAt(u + 0.01, this.tmp2);
    const span = Math.max((after.z - before.z) / -SPACING, 0.0001);
    const slopeX = (after.x - before.x) / span, slopeY = (after.y - before.y) / span;

    // Turn a little into each swing, and bank like an aircraft.
    let yaw = -0.3 * Math.atan2(slopeX, SPACING);
    let pitch = 0.2 * Math.atan2(slopeY, SPACING);
    let roll = -0.005 * slopeX;

    if (!this.calm) {
      // The pointer nudges the view; a slow drift keeps the scene alive when nothing else moves.
      const pointer = this.pointer;
      pointer.easedX += (pointer.x - pointer.easedX) * settle(dt, 0.35);
      pointer.easedY += (pointer.y - pointer.easedY) * settle(dt, 0.35);
      yaw -= pointer.easedX * 0.03;
      pitch += pointer.easedY * 0.022;
      position.x += Math.sin(time * 0.31) * 0.1;
      position.y += Math.sin(time * 0.23 + 1) * 0.08;
      roll += Math.sin(time * 0.17) * 0.004;
    }

    // The opening: the camera rises a little, which brings the sun up over the planet's edge.
    if (this.intro < 1) {
      this.intro = Math.min(1, this.intro + dt / 3.6);
      const left = Math.pow(1 - this.intro, 3) * (1 - smoothstep(u, 0, 0.5));
      position.y -= 4.5 * left;
      position.z += 3 * left;
    }

    // A project card is open: glide to a close view of its planet, framed in the free part of the screen.
    const focused = this.focus !== null && this.worlds[this.focus];
    this.focusAmount += ((focused ? 1 : 0) - this.focusAmount) * settle(dt, 0.2);
    if (focused) {
      const world = this.worlds[this.focus];
      const region = this.region || { x: 0, y: 0, halfWidth: 1, halfHeight: 1 };
      const distance = Math.max(
        world.radius / (0.6 * region.halfWidth * this.tanH),
        world.radius / (0.6 * region.halfHeight * this.tanV));
      this.focusGoal.set(
        world.center.x - region.x * this.tanH * distance,
        world.center.y - region.y * this.tanV * distance,
        world.center.z + distance);
      this.focusPosition.lerp(this.focusGoal, settle(dt, 0.2));
    }
    if (this.focusAmount > 0.001) {
      const amount = ease(clamp(this.focusAmount, 0, 1));
      position.lerp(this.focusPosition, amount);
      yaw *= 1 - amount;
      pitch *= 1 - amount;
      roll *= 1 - amount;
    }

    camera.position.copy(position);
    camera.rotation.set(pitch, yaw, roll);

    // Speed, for the star streaks and a slight widening of the view.
    if (!this.ready) this.previous.copy(position);
    this.velocity.subVectors(position, this.previous).divideScalar(dt);
    this.previous.copy(position);
    this.speed = this.calm ? 0 : this.velocity.length();
    this.kick += (smoothstep(this.speed, 30, 240) * 9 - this.kick) * settle(dt, 0.25);
    camera.fov = this.baseFov + this.kick;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    // What the pointer is on.
    const hovered = this.pointer.over && this.focus === null ? this.pick(this.pointer.x, this.pointer.y) : null;
    if (hovered !== this.hovered) {
      this.hovered = hovered;
      this.options.onHover(hovered);
    }

    // Everything that moves by itself.
    const angle = u * 0.05;
    this.sky.update(camera, this.moodAt(u, this.mood), angle);
    this.stars.far.quaternion.setFromAxisAngle(this.sky.axis, -angle);   // the far stars turn with the gas behind them
    const size = this.renderer.getDrawingBufferSize(this.bufferSize);
    this.stars.update({
      camera,
      velocity: this.velocity,
      speed: this.speed,
      time,
      pixel: this.renderer.getPixelRatio() * clamp(this.cssHeight / 900, 0.8, 1.25),
      proj: size.y / 2 / this.viewTanV(),
    });
    if (!this.calm) this.meteors.update(dt, this.viewTanH(), this.viewTanV());
    this.worlds.forEach((world, i) => {
      world.update(dt, time, i === this.hovered || i === this.pointed ? 1 : (i === this.focus ? 0.3 : 0));
    });
    this.home.update(dt, time, camera);
    this.clouds.update(time, camera);
    this.beacon.update(time, camera);
    this.hole.update(time);

    // Draw.
    const renderer = this.renderer;
    if (this.post) {
      renderer.setRenderTarget(this.post.scene);
      renderer.clear();
      renderer.render(this.scene, camera);
      this.post.render(time, smoothstep(this.speed, 40, 260));
    } else {
      renderer.setRenderTarget(null);
      renderer.clear();
      renderer.render(this.scene, camera);
    }

    this.options.onFrame(now);
    if (!this.ready) {
      this.ready = true;
      this.options.onReady();
    }
  }

  /** For testing from the console (?debug): advance the scene by hand. */
  step(seconds = 1 / 60) {
    this.tick(seconds, performance.now());
  }
}
