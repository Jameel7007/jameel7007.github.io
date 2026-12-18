// The custom cursor: a dot that sits exactly on the pointer and a ring that
// trails behind it. The ring grows over links and buttons, and over a planet
// it becomes a dashed target with the project's name beside it.
//
// Only used with a mouse, and only in the 3D view. Touch screens and the
// simple view keep the system cursor.

export class Cursor {
  constructor(root) {
    this.root = root;
    this.dot = root.querySelector('.cursor__dot');
    this.ring = root.querySelector('.cursor__ring');
    this.label = root.querySelector('.cursor__label');
    this.home = root.parentNode;
    this.enabled = false;
    this.x = -100; this.y = -100;   // pointer
    this.rx = -100; this.ry = -100; // ring, catching up
    this.overLink = false;
    this.world = null;
    this.frame = 0;

    this.onMove = (event) => {
      if (event.pointerType && event.pointerType !== 'mouse') {
        this.root.classList.add('is-out');
        return;
      }
      this.root.classList.remove('is-out');
      this.x = event.clientX;
      this.y = event.clientY;
      this.dot.style.transform = `translate3d(${this.x}px, ${this.y}px, 0)`;
      const target = event.target instanceof Element ? event.target : null;
      this.overLink = Boolean(target && target.closest('a, button, summary, [role="button"]'));
      this.refresh();
    };
    this.onDown = () => this.root.setAttribute('data-down', '');
    this.onUp = () => this.root.removeAttribute('data-down');
    this.onLeave = () => this.root.classList.add('is-out');
    this.tick = () => {
      this.frame = requestAnimationFrame(this.tick);
      this.rx += (this.x - this.rx) * 0.22;
      this.ry += (this.y - this.ry) * 0.22;
      const where = `translate3d(${this.rx.toFixed(1)}px, ${this.ry.toFixed(1)}px, 0)`;
      this.ring.style.transform = where;
      this.label.style.transform = where;
    };
  }

  static get supported() {
    return matchMedia('(hover: hover) and (pointer: fine)').matches;
  }

  enable() {
    if (this.enabled || !Cursor.supported) return;
    this.enabled = true;
    document.documentElement.classList.add('has-cursor');
    this.root.classList.add('is-out');
    window.addEventListener('pointermove', this.onMove, { passive: true });
    window.addEventListener('pointerdown', this.onDown, { passive: true });
    window.addEventListener('pointerup', this.onUp, { passive: true });
    document.documentElement.addEventListener('pointerleave', this.onLeave);
    this.frame = requestAnimationFrame(this.tick);
  }

  disable() {
    if (!this.enabled) return;
    this.enabled = false;
    document.documentElement.classList.remove('has-cursor');
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointerup', this.onUp);
    document.documentElement.removeEventListener('pointerleave', this.onLeave);
    cancelAnimationFrame(this.frame);
  }

  /** Tell the cursor which planet is under the pointer (a name, or null). */
  setWorld(name) {
    if (name === this.world) return;
    this.world = name;
    if (name) this.label.textContent = `Open ${name}`;
    this.refresh();
  }

  refresh() {
    const state = this.world ? 'world' : this.overLink ? 'link' : 'default';
    if (this.root.dataset.state !== state) this.root.dataset.state = state;
  }

  /**
   * An open dialog is drawn above everything else on the page, including this
   * cursor. Moving the cursor inside the dialog keeps it visible.
   */
  moveInto(parent) {
    (parent || this.home).append(this.root);
  }
}
