// Everything that builds or updates the page's HTML: the name with its moons,
// the project list, the project card, the stack section, messages.
//
// Text that comes from GitHub is always added with textContent, never as HTML,
// so a repository description cannot inject markup into the page.

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const RELATIVE = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Make an element. `props` are attributes, except `class` and `text`. */
export function make(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child);
  }
  return node;
}

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

// -------------------------------------------------------------- long names
//
// Repository names are set large, and some are one long word. Left alone, a
// name wider than its line would be cut in the middle of a word.

/** A repository name as page content: it may wrap after a hyphen, underscore or dot, and nowhere else. */
function nameParts(name) {
  const parts = [];
  for (const piece of name.match(/[^-_.]+[-_.]*|[-_.]+/g) || [name]) {
    parts.push(piece);
    if (/[_.]$/.test(piece)) parts.push(document.createElement('wbr'));   // browsers already wrap after a hyphen
  }
  return parts;
}

/**
 * Shrink a heading until its widest unbreakable part fits on one line.
 * `key` names the layout it was fitted for (screen width, view): the work is
 * skipped while that has not changed.
 */
export function fitHeading(heading, key = '') {
  if (key && heading.dataset.fit === key) return;
  heading.style.fontSize = '';
  const style = getComputedStyle(heading);
  const room = heading.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  if (!(room > 0)) return;      // not on screen yet: try again next time
  heading.dataset.fit = key;

  const probe = make('span', { 'aria-hidden': 'true', style: 'position:absolute;visibility:hidden;white-space:nowrap' });
  for (const piece of heading.textContent.match(/[^-_.\s]+[-_.]*|[-_.]+/g) || []) {
    probe.append(make('span', { text: piece, style: 'display:inline-block' }));
  }
  heading.append(probe);
  let widest = 0;
  for (const part of probe.children) widest = Math.max(widest, part.getBoundingClientRect().width);
  probe.remove();
  if (widest > room) {
    heading.style.fontSize = `${(parseFloat(style.fontSize) * Math.max(room / widest, 0.5) * 0.98).toFixed(2)}px`;
  }
}

/** Fit every project name on the page (see fitHeading). */
export function fitNames(key) {
  for (const heading of document.querySelectorAll('.world__name')) fitHeading(heading, key);
}

function timeAgo(then) {
  const minutes = Math.round((then - Date.now()) / 60000);
  if (Math.abs(minutes) < 1) return 'just now';
  if (Math.abs(minutes) < 60) return RELATIVE.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return RELATIVE.format(hours, 'hour');
  return RELATIVE.format(Math.round(hours / 24), 'day');
}

// ------------------------------------------------------------------ the name

let moonCount = 0;

function makeMoon() {
  const id = `moon-lit-${++moonCount}`;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.innerHTML = `
    <defs><clipPath id="${id}"><path></path></clipPath></defs>
    <circle class="moon__dark" cx="50" cy="50" r="49.5"></circle>
    <g clip-path="url(#${id})">
      <circle class="moon__lit" cx="50" cy="50" r="50"></circle>
      <circle class="moon__sea" cx="60" cy="34" r="13"></circle>
      <circle class="moon__sea" cx="38" cy="56" r="17"></circle>
      <circle class="moon__sea" cx="68" cy="64" r="9"></circle>
      <circle class="moon__sea" cx="30" cy="27" r="6"></circle>
    </g>`;
  const path = svg.querySelector('path');
  const node = make('span', { class: 'moon' });
  node.append(svg);

  // lit runs from 0 (new moon) to 1 (full moon). The bright side faces right,
  // towards the sun in the scene. The outline is the right-hand edge of the
  // disc plus the day/night line, which is half an ellipse.
  function setPhase(lit) {
    const k = Math.min(Math.max(lit, 0.001), 1);
    const rx = (50 * Math.abs(1 - 2 * k)).toFixed(2);
    const sweep = k < 0.5 ? 0 : 1;
    path.setAttribute('d', `M50 0A50 50 0 0 1 50 100A${rx} 50 0 0 ${sweep} 50 0Z`);
  }
  setPhase(1);
  return { node, setPhase };
}

/**
 * Split the name into one line per word. If a word contains "moon", its two
 * O's become moons. Screen readers still get the plain name.
 */
export function enhanceName(heading) {
  const name = heading.textContent.trim().replace(/\s+/g, ' ');
  const moons = [];
  heading.setAttribute('aria-label', name);
  heading.textContent = '';
  for (const word of name.split(' ')) {
    const line = make('span', { class: 'line', 'aria-hidden': 'true' });
    const at = word.toLowerCase().indexOf('moon');
    [...word].forEach((letter, i) => {
      if (at !== -1 && (i === at + 1 || i === at + 2)) {
        const moon = makeMoon();
        moons.push(moon);
        line.append(moon.node);
      } else {
        line.append(letter);
      }
    });
    heading.append(line);
  }

  // Size the moons to the real height of a capital letter in the loaded font.
  const measure = () => {
    try {
      const style = getComputedStyle(heading);
      const context = document.createElement('canvas').getContext('2d');
      context.font = `${style.fontWeight} 200px ${style.fontFamily}`;
      const cap = context.measureText('H').actualBoundingBoxAscent / 200;
      if (cap > 0.5 && cap < 0.9) document.documentElement.style.setProperty('--cap', `${cap.toFixed(3)}em`);
    } catch { /* keep the value from the stylesheet */ }
  };
  measure();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
  return moons;
}

// -------------------------------------------------------------- project list

function languageLabel(project) {
  const wrap = make('span', { class: 'world__language' });
  wrap.append(make('i', { class: 'dot', 'aria-hidden': 'true' }), project.language || 'No main language');
  return wrap;
}

/**
 * Build one list item per project. `onOpen(index, button)` runs when its
 * button is chosen; `onPoint(index or null)` when the pointer or keyboard
 * focus enters or leaves its text.
 */
export function renderWorlds(list, projects, { onOpen, onPoint }) {
  list.textContent = '';
  projects.forEach((project, index) => {
    const open = make('button', {
      class: 'button world__open',
      type: 'button',
      'aria-label': `Open project: ${project.name}`,
      text: 'Open project',
    });
    open.addEventListener('click', () => onOpen(index, open));

    const meta = make('p', { class: 'world__meta' }, languageLabel(project));
    if (project.stars > 0) {
      meta.append(make('span', { 'aria-label': plural(project.stars, 'star'), text: `★ ${project.stars}` }));
    }
    if (project.live) {
      meta.append(make('a', { href: project.live, target: '_blank', rel: 'noopener', text: 'Live site' }));
    }

    const caption = make('div', { class: 'world__caption', 'data-ui': true },
      make('p', { class: 'world__count', text: `${index + 1} of ${projects.length}` }),
      make('h3', { class: 'world__name' }, ...nameParts(project.name)),
      project.description ? make('p', { class: 'world__desc', text: project.description }) : null,
      meta,
      open);
    caption.addEventListener('pointerenter', () => onPoint(index));
    caption.addEventListener('pointerleave', () => onPoint(null));
    caption.addEventListener('focusin', () => onPoint(index));
    caption.addEventListener('focusout', () => onPoint(null));

    list.append(make('li', { class: 'world', 'data-stop': 'world', 'data-index': index, style: `--lang:${project.color}` },
      make('div', { class: 'world__orb', 'aria-hidden': 'true' }),
      caption));
  });
}

/** Projects beyond the planet limit: a plain list of buttons that open the card. */
export function renderMore(box, list, projects, offset, onOpen) {
  list.textContent = '';
  box.hidden = projects.length === 0;
  projects.forEach((project, i) => {
    const button = make('button', { class: 'button button--quiet', type: 'button', text: project.name });
    button.addEventListener('click', () => onOpen(offset + i, button));
    list.append(make('li', {}, button));
  });
}

// --------------------------------------------------------------------- stack

export function renderStack(stack, { spectrum, langs, tools, lede, note, toolsTitle }) {
  spectrum.textContent = '';
  langs.textContent = '';
  tools.textContent = '';

  const hasLanguages = stack.languages.length > 0;
  spectrum.hidden = !hasLanguages;
  langs.hidden = !hasLanguages;
  lede.textContent = hasLanguages
    ? `Worked out from the main language of each public repository (${plural(stack.repoCount, 'repository', 'repositories')}).`
    : 'Languages are worked out from the repository list, which has nothing to show right now.';

  for (const language of stack.languages) {
    spectrum.append(make('span', { style: `--share:${language.count};--lang:${language.color}`, title: `${language.name}: ${plural(language.count, 'repo')}` }));
    langs.append(make('li', { style: `--lang:${language.color}` },
      make('i', { class: 'dot', 'aria-hidden': 'true' }),
      language.name,
      make('span', { class: 'count', text: plural(language.count, 'repo') })));
  }
  spectrum.setAttribute('aria-label', hasLanguages
    ? `Languages by number of repositories: ${stack.languages.map((l) => `${l.name} ${l.count}`).join(', ')}`
    : 'Languages');

  let counted = false;
  for (const tool of stack.tools) {
    const item = make('li', { text: tool.name });
    if (tool.count > 0) {
      counted = true;
      item.append(make('span', { class: 'count', text: String(tool.count), 'aria-label': `, tagged on ${plural(tool.count, 'repository', 'repositories')}` }));
    }
    tools.append(item);
  }
  toolsTitle.hidden = stack.tools.length === 0;
  tools.hidden = stack.tools.length === 0;
  note.hidden = !counted;
}

// ------------------------------------------------------------------ messages

/**
 * Say where the project list came from, or what went wrong and what the
 * visitor can do about it.
 */
export function renderStatus(box, details) {
  // A visitor who pressed "Try again" from the keyboard stays on the message
  // while it changes, and is put back on the button if it comes back.
  const hadFocus = box.contains(document.activeElement);
  fillStatus(box, details);
  if (!hadFocus) return;
  const button = box.querySelector('button');
  if (button) {
    button.focus({ preventScroll: true });
  } else {
    box.tabIndex = -1;
    box.focus({ preventScroll: true });
  }
}

function fillStatus(box, { result, shown, username, onRetry }) {
  box.textContent = '';
  const profile = () => make('a', { href: `https://github.com/${username}?tab=repositories`, target: '_blank', rel: 'noopener', text: `github.com/${username}` });
  const retry = () => {
    const button = make('button', { class: 'button button--quiet', type: 'button', text: 'Try again' });
    button.addEventListener('click', onRetry);
    return button;
  };
  const repos = plural(shown, 'public repository', 'public repositories');

  if (!result) {
    box.append('Loading projects from GitHub…');
    return;
  }

  const { source, error, at } = result;
  if (!error) {
    if (shown === 0) box.append('No public repositories to show yet.');
    else box.append(`${repos}, loaded from GitHub ${source === 'live' ? 'just now' : timeAgo(at)}.`);
    return;
  }

  if (error.kind === 'not-found') {
    box.append(`GitHub has no account named “${username}”. Check the username in js/config.js.`);
    return;
  }

  const limited = error.kind === 'rate-limit';
  let until = '';
  if (limited && error.resetAt) {
    until = ` until ${new Date(error.resetAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  }
  const reason = limited
    ? `GitHub has paused requests from this network${until}`
    : 'GitHub can’t be reached right now';

  if (source === 'none') {
    box.append(`${reason}, so the projects can’t load yet. They are all on `, profile(), '.', retry());
    return;
  }

  const saved = source === 'snapshot'
    ? (at ? `on ${DATE.format(at)}` : 'earlier')
    : timeAgo(at);
  box.append(`${reason}. These ${shown} projects come from a copy saved ${saved}. The latest are on `, profile(), '.', retry());
}

// ---------------------------------------------------------------------- card

/**
 * The project card: a dialog with the repository's name, description,
 * language, stars and links.
 */
export class Card {
  constructor(dialog, { onOpen, onChange, onClose }) {
    this.dialog = dialog;
    this.projects = [];
    this.index = -1;
    this.opener = null;
    this.handlers = { onOpen, onChange, onClose };
    this.closing = null;
    this.parts = {
      panel: dialog.querySelector('.card__panel'),
      count: dialog.querySelector('#card-count'),
      title: dialog.querySelector('#card-title'),
      desc: dialog.querySelector('#card-desc'),
      language: dialog.querySelector('#card-language'),
      stars: dialog.querySelector('#card-stars'),
      forks: dialog.querySelector('#card-forks'),
      updated: dialog.querySelector('#card-updated'),
      topics: dialog.querySelector('#card-topics'),
      repo: dialog.querySelector('#card-repo'),
      live: dialog.querySelector('#card-live'),
      prev: dialog.querySelector('#card-prev'),
      next: dialog.querySelector('#card-next'),
    };

    dialog.addEventListener('click', (event) => {
      if (event.target.closest('[data-close]')) this.close();
    });
    // Escape: close with the same short fade as the close button.
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      this.close();
    });
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft') this.step(-1);
      if (event.key === 'ArrowRight') this.step(1);
    });
    // Scrolling outside the card means "carry on": close and let the page scroll.
    dialog.addEventListener('wheel', (event) => {
      if (!event.target.closest('.card__panel')) this.close();
    }, { passive: true });
    this.parts.prev.addEventListener('click', () => this.step(-1));
    this.parts.next.addEventListener('click', () => this.step(1));
  }

  get isOpen() {
    return this.dialog.open && !this.closing;
  }

  setProjects(projects) {
    this.projects = projects;
    if (this.dialog.open) this.close(true);
  }

  fill(index) {
    const project = this.projects[index];
    const p = this.parts;
    this.index = index;
    this.dialog.style.setProperty('--lang', project.color);
    p.count.textContent = `Project ${index + 1} of ${this.projects.length}`;
    p.title.replaceChildren(...nameParts(project.name));
    if (this.dialog.open) fitHeading(p.title);
    p.desc.textContent = project.description || 'This repository has no description yet.';
    p.language.textContent = '';
    p.language.append(make('i', { class: 'dot', 'aria-hidden': 'true' }), project.language || 'None set');
    p.stars.textContent = String(project.stars);
    p.forks.textContent = String(project.forks);
    p.updated.textContent = project.updated ? DATE.format(project.updated) : 'Unknown';
    p.topics.textContent = '';
    p.topics.hidden = project.topics.length === 0;
    for (const topic of project.topics) p.topics.append(make('li', { text: topic }));
    p.repo.href = project.url;
    p.live.hidden = !project.live;
    if (project.live) p.live.href = project.live;
    else p.live.removeAttribute('href');
    p.prev.disabled = index === 0;
    p.next.disabled = index === this.projects.length - 1;
    p.panel.scrollTop = 0;
  }

  open(index, opener = null) {
    if (!this.projects[index]) return;
    if (this.closing) this.finishClose();
    this.opener = opener;
    this.fill(index);
    if (!this.dialog.open) this.dialog.showModal();
    fitHeading(this.parts.title);      // only now does the card have a width to fit the name to
    this.handlers.onOpen(index, this.parts.panel);
  }

  step(delta) {
    const next = this.index + delta;
    if (!this.isOpen || !this.projects[next]) return;
    this.fill(next);
    this.handlers.onChange(next, this.parts.panel);
  }

  close(immediately = false) {
    if (!this.dialog.open || this.closing) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.dialog.classList.add('is-closing');
    this.handlers.onClose(this.index, this.opener);
    if (immediately || reduce) this.finishClose();
    else this.closing = setTimeout(() => this.finishClose(), 170);
  }

  finishClose() {
    clearTimeout(this.closing);
    this.closing = null;
    this.dialog.classList.remove('is-closing');
    if (this.dialog.open) this.dialog.close();
    const opener = this.opener;
    this.opener = null;
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
  }
}

// --------------------------------------------------------------------- toast

export class Toast {
  constructor(box) {
    this.box = box;
    this.text = box.querySelector('#toast-text');
    this.action = box.querySelector('#toast-action');
    this.timer = null;
    this.onAction = null;
    this.action.addEventListener('click', () => {
      const run = this.onAction;
      this.hide();
      if (run) run();
    });
  }

  show(message, { label = '', onAction = null, seconds = 9 } = {}) {
    clearTimeout(this.timer);
    this.text.textContent = message;
    this.action.textContent = label;
    this.action.hidden = !label;
    this.onAction = onAction;
    this.box.hidden = false;
    this.timer = setTimeout(() => this.hide(), seconds * 1000);
  }

  hide() {
    clearTimeout(this.timer);
    this.box.hidden = true;
  }
}

// ----------------------------------------------------------------------- nav

/** Underline the nav link of the section that is on screen. */
export function trackSections(links) {
  const byId = new Map();
  for (const link of links) {
    const id = link.getAttribute('href').slice(1);
    const section = document.getElementById(id);
    if (section) byId.set(section, link);
  }
  const visible = new Map();
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) visible.set(entry.target, entry.isIntersecting);
    let current = null;
    for (const [section] of byId) if (visible.get(section)) current = section;
    for (const [section, link] of byId) {
      if (section === current) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
  }, { rootMargin: '-45% 0px -45% 0px' });
  for (const [section] of byId) observer.observe(section);
}

export function labelViewToggle(button, mode) {
  const to3d = mode === '2d';
  button.textContent = '';
  button.append(
    make('span', { class: 'long', text: to3d ? '3D view' : 'Simple view' }),
    make('span', { class: 'short', text: to3d ? '3D' : 'Simple' }));
  button.setAttribute('aria-label', to3d ? 'Switch to the 3D view' : 'Switch to the simple view, without motion');
  button.hidden = false;
}
