// Starts the page: loads the projects, fills in the HTML, and (in the 3D view)
// starts the scene and tells it how far along the flight the visitor has scrolled.
//
// The three.js scene is only downloaded when the 3D view is used.

import { CONFIG } from './config.js';
import { loadRepos, toProjects, toStack } from './github.js';
import { hashString } from './languages.js';
import { Cursor } from './cursor.js';
import {
  Card, Toast, enhanceName, fitHeading, fitNames, labelViewToggle, renderMore, renderStack, renderStatus, renderWorlds,
  trackSections,
} from './ui.js';

// Wide screens put text beside each planet; tall ones put it underneath.
// The same test is written in css/style.css.
const WIDE = '(min-aspect-ratio: 1/1) and (min-width: 46rem)';

const root = document.documentElement;
const query = new URLSearchParams(location.search);
const view = window.__VIEW__ || { mode: '2d', why: 'unknown', can3d: false };
const $ = (id) => document.getElementById(id);

const state = {
  mode: view.mode,     // '3d' or '2d'
  projects: [],        // every project, in the order shown
  worlds: [],          // the projects drawn as planets
  account: CONFIG.username,
  plan: null,          // where each stop sits along the flight path
  anchors: [],         // scroll position of each stop
  blocks: [],          // the text blocks that lie over the 3D scene, and where each sits on the page
  heroHeight: 1,
  scene: null,
  starting: null,
  fixedQuality: query.get('q'),
};

const hero = $('top');
const menu = document.querySelector('.nav');
const toggle = $('view-toggle');
const statusBox = $('repo-status');
const cursor = new Cursor($('cursor'));
const toast = new Toast($('toast'));
const moons = enhanceName($('name'));

// ------------------------------------------------------------ flight plan
//
// The camera's position along its path is one number, u. Each "stop" on the
// page (the hero, the projects heading, every project, About, Stack, Contact)
// owns a value of u. When a stop is in the middle of the screen the camera is
// at that stop's u; in between, u slides evenly from one to the next.

function planStops(count) {
  const plan = { hero: 0, intro: 1.5, worlds: [], about: 0, stack: 0, contact: 0 };
  let u = plan.intro;
  for (let i = 0; i < count; i++) {
    u += 1;
    plan.worlds.push(u);
  }
  plan.about = u + 1.7;
  plan.stack = plan.about + 1.6;
  plan.contact = plan.stack + 1.9;
  return plan;
}

function stopValue(element) {
  const kind = element.dataset.stop;
  if (kind === 'world') return state.plan.worlds[Number(element.dataset.index)];
  return state.plan[kind];
}

// A stop is "reached" when its text sits where it reads best: in the middle
// of a wide screen (the planet is beside it), near the bottom of a tall one
// (the planet is above it). Text too long for the screen starts just under
// the menu instead, so its heading is never hidden.
function measure() {
  // Long project names are sized to their line first, because that changes how tall the page is.
  fitNames(`${state.mode} ${window.innerWidth}`);
  if (card.isOpen) fitHeading($('card-title'));

  const height = window.innerHeight;
  const end = Math.max(1, root.scrollHeight - height);
  const wide = matchMedia(WIDE).matches;
  const line = menu.offsetHeight;
  const margin = Math.min(Math.max(height * 0.05, 20), 56);
  const anchors = [];
  for (const element of document.querySelectorAll('[data-stop]')) {
    const u = stopValue(element);
    if (!Number.isFinite(u)) continue;
    const text = element.querySelector('[data-ui]') || element;
    const box = text.getBoundingClientRect();
    let rest = (height - box.height) / 2;                    // where the text's top edge should be on screen
    if (text !== element && box.height > height - line - margin - 8) rest = line + 8;
    else if (text !== element && !wide && element.dataset.stop !== 'intro') rest = height - margin - box.height;
    anchors.push({ element, u, y: Math.min(Math.max(box.top + window.scrollY - rest, 0), end) });
  }
  if (anchors.length) {
    anchors[0].y = 0;
    anchors[anchors.length - 1].y = end;
  }
  for (let i = 1; i < anchors.length; i++) {
    if (anchors[i].y <= anchors[i - 1].y) anchors[i].y = anchors[i - 1].y + 1;
  }
  state.anchors = anchors;
  state.heroHeight = hero.offsetHeight || height;

  state.blocks = [];
  for (const element of document.querySelectorAll('main [data-ui]')) {
    const box = element.getBoundingClientRect();
    if (box.height) state.blocks.push({ element, top: box.top + window.scrollY, height: box.height, shown: 1 });
  }
  lastBlocksY = -1;
}

function progressAt(y) {
  const anchors = state.anchors;
  if (!anchors.length) return 0;
  if (y <= anchors[0].y) return anchors[0].u;
  for (let i = 1; i < anchors.length; i++) {
    const a = anchors[i - 1], b = anchors[i];
    if (y <= b.y) return a.u + (b.u - a.u) * ((y - a.y) / (b.y - a.y));
  }
  return anchors[anchors.length - 1].u;
}

function worldAnchor(index) {
  return state.anchors.find((a) => a.element.dataset.stop === 'world' && Number(a.element.dataset.index) === index);
}

// In the 3D view a link to a section goes to that section's stop, where the
// camera is posed for it, rather than to the section's top edge.
function goToSection(id, behavior = 'auto') {
  const section = document.getElementById(id);
  const anchor = section && state.anchors.find((a) => a.element === section || section.contains(a.element));
  if (!anchor) return false;
  window.scrollTo({ top: anchor.y, behavior });
  return true;
}

document.addEventListener('click', (event) => {
  if (state.mode !== '3d' || event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
  const id = link ? link.getAttribute('href').slice(1) : '';
  if (!id || !goToSection(id)) return;
  event.preventDefault();
  history.replaceState(null, '', `#${id}`);
  // Keyboard and screen-reader users carry on from the section they asked for.
  const heading = document.getElementById(id).querySelector('h1, h2');
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
});

// The stop nearest the middle of the screen: used to keep the visitor's place
// when the layout changes underneath them.
function nearestStop() {
  let best = null, bestGap = Infinity;
  for (const anchor of state.anchors) {
    const gap = Math.abs(anchor.y - window.scrollY);
    if (gap < bestGap) { best = anchor.element; bestGap = gap; }
  }
  return best;
}

// ------------------------------------------------------------------- hero

// The moons start new, fill to these phases as the page opens, and carry on
// towards full as the visitor scrolls away.
const MOON_REST = [0.34, 0.8];
const moonIntro = { start: 0, value: state.mode === '3d' && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1 };
let lastAway = -1;

function updateHero(now) {
  if (moonIntro.value < 1) {
    if (!moonIntro.start) moonIntro.start = now;
    const t = Math.min((now - moonIntro.start - 500) / 1800, 1);
    moonIntro.value = t <= 0 ? 0 : 1 - Math.pow(1 - t, 3);
    lastAway = -1;
  }
  const away = state.mode === '3d' ? Math.min(Math.max(window.scrollY / (state.heroHeight * 0.8), 0), 1) : 0;
  if (Math.abs(away - lastAway) < 0.002) return;
  lastAway = away;
  hero.style.setProperty('--away', away.toFixed(3));
  moons.forEach((moon, i) => moon.setPhase(MOON_REST[i % MOON_REST.length] * moonIntro.value + away * 0.9));
}

// ------------------------------------------------ text leaving the screen
//
// In the 3D view the text floats over the scene, and the menu has no solid bar
// behind it, so a block scrolling up the screen would run straight through the
// menu. Instead each block fades out as its top edge nears the menu. A block
// taller than half the screen may slide further first: long text on a small
// phone has to stay readable down to its last line. While such a block is
// under the menu, the menu gets a dark shade behind it (data-solid).

let lastBlocksY = -1;
let menuShaded = false;

// The style sheet keeps a block visible while a link or button inside it has
// keyboard focus, wherever it has scrolled to. This finds that block, so the
// menu can be shaded while the block sits under it. It mirrors the two rules
// in the style sheet (":has(:focus-visible)", or ":focus-within" in browsers
// without ":has").
const HAS = typeof CSS !== 'undefined' && CSS.supports('selector(:has(*))');

function heldBlock() {
  const active = document.activeElement;
  if (!active || active === document.body || !active.closest) return null;
  if (HAS && !active.matches(':focus-visible')) return null;
  return active.closest('main [data-ui]');
}

// Focus can move without the page scrolling, so look again on the next frame.
document.addEventListener('focusin', () => { lastBlocksY = -1; });
document.addEventListener('focusout', () => { lastBlocksY = -1; });

function showBlock(block, shown) {
  block.shown = shown;
  if (shown === 1) block.element.style.removeProperty('--fade');
  else block.element.style.setProperty('--fade', shown.toFixed(3));
  // A block that can no longer be seen must not catch clicks meant for the planet behind it.
  block.element.toggleAttribute('data-gone', shown < 0.05);
}

function updateBlocks() {
  const y = window.scrollY;
  if (y === lastBlocksY) return;
  lastBlocksY = y;
  const screen = window.innerHeight;
  const line = menu.offsetHeight;                            // no block's top edge is seen above this
  const run = Math.min(Math.max(screen * 0.12, 64), 120);    // the fade takes this many pixels of scrolling
  const held = heldBlock();
  let under = false;
  for (const block of state.blocks) {
    const top = block.top - y;
    const allowed = Math.max(0, block.height - screen * 0.5);
    const room = top + allowed - line;                       // how far the top edge still is from the line
    const shown = Math.min(Math.max(room / run, 0), 1);
    const seen = shown > 0.05 || block.element === held;
    if (seen && top < line - 2 && top + block.height > line * 0.4) under = true;
    const settled = shown === 0 || shown === 1;
    if (shown === block.shown || (!settled && Math.abs(shown - block.shown) < 0.004)) continue;
    showBlock(block, shown);
  }
  shadeMenu(under);
}

function shadeMenu(on) {
  if (on === menuShaded) return;
  menuShaded = on;
  menu.toggleAttribute('data-solid', on);
}

function clearBlocks() {
  for (const block of state.blocks) if (block.shown !== 1) showBlock(block, 1);
  shadeMenu(false);
  lastBlocksY = -1;
}

// ---------------------------------------------------------------- 3D view

const worldSpec = (project) => ({
  name: project.name,
  color: project.color,
  stars: project.stars,
  forks: project.forks,
  seed: hashString(project.name),
});

function showPointed(index) {
  cursor.setWorld(index === null ? null : state.worlds[index].name);
  for (const lit of document.querySelectorAll('.world.is-lit')) lit.classList.remove('is-lit');
  if (index !== null) {
    const item = document.querySelector(`.world[data-index="${index}"]`);
    if (item) item.classList.add('is-lit');
  }
}

function start3d() {
  if (state.scene || state.starting) return state.starting;
  state.mode = '3d';
  root.dataset.mode = '3d';
  state.starting = import('./scene/space.js')
    .then(({ SpaceScene }) => {
      if (state.mode !== '3d') return;
      const scene = new SpaceScene({
        canvas: $('space'),
        wideQuery: WIDE,
        quality: state.fixedQuality,
        getProgress: () => progressAt(window.scrollY),
        onReady: () => { root.dataset.scene = 'on'; },
        onFrame: (now) => { updateHero(now); updateBlocks(); },
        onHover: showPointed,
        onSelect: (index) => openProject(index, null),
        onSlow: () => fallBack('slow'),
        onLost: () => fallBack('lost'),
      });
      state.scene = scene;
      scene.setPlan(state.plan);
      if (state.worlds.length) scene.setWorlds(state.worlds.map(worldSpec), starColor());
      scene.start();
      cursor.enable();
      if (query.has('debug')) window.__portfolio = { state, scene, progressAt, measure };
    })
    .catch((error) => {
      console.error('The 3D view could not start.', error);
      stop3d();
      labelViewToggle(toggle, '2d');
      toast.show('The 3D view could not start on this device, so this is the simple view.');
    })
    .finally(() => { state.starting = null; });
  return state.starting;
}

function stop3d() {
  if (state.scene) state.scene.destroy();
  state.scene = null;
  state.mode = '2d';
  root.dataset.mode = '2d';
  delete root.dataset.scene;
  cursor.setWorld(null);
  cursor.disable();
  clearBlocks();
  // A canvas whose graphics context has been closed cannot be reused.
  const old = $('space');
  old.replaceWith(old.cloneNode(false));
  lastAway = -1;
  moonIntro.value = 1;
  updateHero(performance.now());
}

// Where the last switch left the visitor. In the simple view several projects
// share a row, so without this a switch there and straight back could land on a
// neighbour of the project the visitor was looking at.
let kept = null;

function switchMode(mode, { remember = false } = {}) {
  if (mode === state.mode) return;
  const keep = kept && Math.abs(window.scrollY - kept.y) < 4 ? kept.element : nearestStop();
  if (card.isOpen) card.close(true);
  if (mode === '3d') start3d();
  else stop3d();
  labelViewToggle(toggle, mode);
  if (remember) {
    try {
      localStorage.setItem('portfolio:view', mode);
      sessionStorage.removeItem('portfolio:too-slow');
    } catch { /* storage blocked: the choice lasts for this visit only */ }
  }
  // The two views have different heights, so put the visitor back where they were.
  requestAnimationFrame(() => {
    measure();
    if (keep && keep !== hero) {
      // In 3D, go to the stop itself, where the camera is posed for it.
      const anchor = state.mode === '3d' ? state.anchors.find((a) => a.element === keep) : null;
      if (anchor) window.scrollTo({ top: anchor.y, behavior: 'instant' });
      else keep.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
    kept = keep ? { element: keep, y: window.scrollY } : null;
    lastAway = -1;
  });
}

// The scene reports that it cannot hold a steady frame rate even on its
// lowest setting, or that the graphics context was lost.
function fallBack(reason) {
  try { sessionStorage.setItem('portfolio:too-slow', '1'); } catch { /* ignore */ }
  switchMode('2d');
  toast.show(reason === 'slow'
    ? 'Switched to the simple view to keep things smooth.'
    : 'The 3D view stopped, so this is the simple view.', {
    label: 'Back to 3D',
    onAction: () => {
      state.fixedQuality = '1';
      switchMode('3d');
    },
  });
}

// --------------------------------------------------------------- projects

// The brightest star at the Stack stop takes the colour of the most-used language.
function starColor() {
  const counts = new Map();
  for (const project of state.projects) {
    if (project.language) counts.set(project.color, (counts.get(project.color) || 0) + 1);
  }
  let best = null, most = 0;
  for (const [color, count] of counts) if (count > most) { best = color; most = count; }
  return best;
}

function freeSpaceBeside(panel) {
  // The part of the screen the card leaves uncovered, in the scene's own
  // measure: -1 to 1 across and up the screen, with 0 in the middle.
  const box = panel.getBoundingClientRect();
  const width = window.innerWidth, height = window.innerHeight;
  let left = 0, right = width, top = 0, bottom = height;
  if (box.width < width * 0.9) right = Math.max(box.left, width * 0.3);
  else { top = 56; bottom = Math.max(box.top, height * 0.25); }
  return {
    x: (left + right) / width - 1,
    y: 1 - (top + bottom) / height,
    halfWidth: (right - left) / width,
    halfHeight: (bottom - top) / height,
  };
}

function focusOn(index, panel) {
  if (!state.scene || index >= state.worlds.length) {
    if (state.scene) state.scene.setFocus(null);
    return;
  }
  // Bring the page to this project too, so closing the card lands beside its planet.
  const anchor = worldAnchor(index);
  if (anchor && Math.abs(window.scrollY - anchor.y) > window.innerHeight * 0.2) {
    window.scrollTo({ top: anchor.y, behavior: 'instant' });
  }
  state.scene.setFocus(index, freeSpaceBeside(panel));
}

const card = new Card($('card'), {
  onOpen: (index, panel) => {
    root.dataset.card = 'open';     // the page's own text steps back while the card is up (see style.css)
    cursor.moveInto($('card'));
    cursor.setWorld(null);
    focusOn(index, panel);
  },
  onChange: (index, panel) => {
    // "Next project" moves the page on, so closing should hand focus to the project now on screen.
    card.opener = openerFor(index) || card.opener;
    focusOn(index, panel);
  },
  onClose: () => {
    delete root.dataset.card;
    cursor.moveInto(null);
    if (state.scene) state.scene.setFocus(null);
  },
});

/** The button on the page that opens this project: where keyboard focus goes back to when its card closes. */
function openerFor(index) {
  return document.querySelector(`.world[data-index="${index}"] .world__open`)
    || $('more-list').querySelectorAll('button')[index - state.worlds.length]
    || null;
}

function openProject(index, opener) {
  // A planet has no button of its own, so hand focus back to its list item's button.
  card.open(index, opener || openerFor(index));
}

async function loadProjects(force = false) {
  renderStatus(statusBox, { result: null });
  const result = await loadRepos(CONFIG.username, {
    cacheMinutes: CONFIG.cacheMinutes,
    force,
    simulate: query.get('gh'),
    noFallback: query.has('nofallback'),
  });

  state.projects = toProjects(result.repos, CONFIG);
  state.worlds = state.projects.slice(0, CONFIG.maxWorlds);
  const owner = result.repos[0] && result.repos[0].html_url ? result.repos[0].html_url.split('/')[3] : null;
  state.account = owner || CONFIG.username;

  renderWorlds($('worlds'), state.worlds, {
    onOpen: openProject,
    onPoint: (index) => { if (state.scene) state.scene.setPointed(index); },
  });
  renderMore($('more'), $('more-list'), state.projects.slice(CONFIG.maxWorlds), state.worlds.length, openProject);
  renderStack(toStack(state.projects, CONFIG.extraSkills), {
    spectrum: $('spectrum'),
    langs: $('langs'),
    tools: $('tools'),
    lede: $('stack-lede'),
    note: $('tools-note'),
    toolsTitle: document.querySelector('.plate__sub'),
  });
  renderStatus(statusBox, {
    result,
    shown: state.projects.length,
    username: state.account,
    onRetry: () => loadProjects(true),
  });
  card.setProjects(state.projects);

  state.plan = planStops(state.worlds.length);
  measure();
  if (state.scene) {
    state.scene.setPlan(state.plan);
    state.scene.setWorlds(state.worlds.map(worldSpec), starColor());
  }
}

// ------------------------------------------------------------------- boot

state.plan = planStops(0);
measure();
updateHero(performance.now());
trackSections(document.querySelectorAll('.nav__links a'));

if (view.can3d) {
  labelViewToggle(toggle, state.mode);
  toggle.addEventListener('click', () => switchMode(state.mode === '3d' ? '2d' : '3d', { remember: true }));
}

if (state.mode === '3d') start3d();

loadProjects().then(() => {
  // A link straight to a section (…/#contact) was followed before the
  // projects existed, so the section has moved: go to it again.
  if (location.hash.length > 1) {
    const id = location.hash.slice(1);
    const target = document.getElementById(id);
    if (target && !(state.mode === '3d' && goToSection(id, 'instant'))) target.scrollIntoView({ behavior: 'instant' });
  }
});

// Re-measure whenever the page's layout changes (fonts arriving, rotation, resizing).
let measureQueued = false;
const queueMeasure = () => {
  if (measureQueued) return;
  measureQueued = true;
  requestAnimationFrame(() => {
    measureQueued = false;
    measure();
    lastAway = -1;
    if (state.mode === '2d') updateHero(performance.now());
  });
};
window.addEventListener('resize', queueMeasure);
new ResizeObserver(queueMeasure).observe($('main'));

// If the visitor turns on "reduce motion" while the page is open, respect it,
// unless they picked the 3D view themselves.
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', (event) => {
  let chosen = null;
  try { chosen = localStorage.getItem('portfolio:view'); } catch { /* ignore */ }
  if (event.matches && state.mode === '3d' && chosen !== '3d' && view.why !== 'address') switchMode('2d');
});
