// Language colours (the ones GitHub uses), tool names, and small colour helpers.

export const LANGUAGE_COLORS = {
  'JavaScript': '#f1e05a', 'TypeScript': '#3178c6', 'HTML': '#e34c26', 'CSS': '#663399',
  'SCSS': '#c6538c', 'Astro': '#ff5a03', 'Vue': '#41b883', 'Svelte': '#ff3e00', 'MDX': '#fcb32c',
  'Python': '#3572a5', 'Jupyter Notebook': '#da5b0b', 'Shell': '#89e051', 'PowerShell': '#012456',
  'GLSL': '#5686a5', 'WGSL': '#1a5e9a', 'C': '#555555', 'C++': '#f34b7d', 'C#': '#178600',
  'Go': '#00add8', 'Rust': '#dea584', 'Zig': '#ec915c', 'Swift': '#f05138', 'Kotlin': '#a97bff',
  'Java': '#b07219', 'Scala': '#c22d40', 'Ruby': '#701516', 'PHP': '#4f5d95', 'Dart': '#00b4ab',
  'Lua': '#000080', 'R': '#198ce7', 'Julia': '#a270ba', 'Elixir': '#6e4a7e', 'Haskell': '#5e5086',
  'Clojure': '#db5855', 'OCaml': '#ef7a08', 'Perl': '#0298c3', 'Objective-C': '#438eff',
  'Solidity': '#aa6746', 'HCL': '#844fba', 'Nix': '#7e7eff', 'TeX': '#3d6117', 'Makefile': '#427819',
  'Dockerfile': '#384d54', 'Vim Script': '#199f4b', 'GDScript': '#355570', 'Processing': '#0096d8',
};

// Used for repositories with no main language (notes, documents).
export const NO_LANGUAGE_COLOR = '#c7cede';

// Repository topics that name a library or tool, and how to write them.
export const TOOL_NAMES = {
  'threejs': 'Three.js', 'three-js': 'Three.js', 'webgpu': 'WebGPU', 'webgl': 'WebGL', 'glsl': 'GLSL',
  'wgsl': 'WGSL', 'tsl': 'TSL', 'react': 'React', 'reactjs': 'React', 'nextjs': 'Next.js',
  'react-three-fiber': 'React Three Fiber', 'vite': 'Vite', 'vitest': 'Vitest', 'astro': 'Astro',
  'svelte': 'Svelte', 'sveltekit': 'SvelteKit', 'vue': 'Vue', 'nuxt': 'Nuxt', 'tailwindcss': 'Tailwind CSS',
  'webcodecs': 'WebCodecs', 'webaudio': 'Web Audio', 'web-audio': 'Web Audio', 'canvas': 'Canvas',
  'svg': 'SVG', 'd3': 'D3', 'd3js': 'D3', 'gsap': 'GSAP', 'nodejs': 'Node.js', 'node': 'Node.js',
  'express': 'Express', 'deno': 'Deno', 'bun': 'Bun', 'graphql': 'GraphQL', 'postgresql': 'PostgreSQL',
  'postgres': 'PostgreSQL', 'sqlite': 'SQLite', 'indexeddb': 'IndexedDB', 'firebase': 'Firebase',
  'supabase': 'Supabase', 'docker': 'Docker', 'github-actions': 'GitHub Actions',
  'cloudflare-workers': 'Cloudflare Workers', 'cloudflare-pages': 'Cloudflare Pages',
  'webassembly': 'WebAssembly', 'wasm': 'WebAssembly', 'playwright': 'Playwright', 'jest': 'Jest',
  'django': 'Django', 'flask': 'Flask', 'fastapi': 'FastAPI', 'numpy': 'NumPy', 'pandas': 'pandas',
  'pytorch': 'PyTorch', 'tensorflow': 'TensorFlow', 'electron': 'Electron', 'tauri': 'Tauri',
  'pwa': 'PWA', 'storybook': 'Storybook',
};

export function languageColor(name) {
  if (!name) return NO_LANGUAGE_COLOR;
  if (LANGUAGE_COLORS[name]) return LANGUAGE_COLORS[name];
  // A language this list does not know: give it a steady colour made from its name.
  const hue = hashString(name) % 360;
  return hslToHex(hue, 0.62, 0.58);
}

// ---------------------------------------------------------------- small helpers

// A steady whole number made from a piece of text (FNV-1a).
export function hashString(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// A repeatable random number maker: the same seed always gives the same run of numbers.
export function seededRandom(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const to = (v) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

export function hexToHsl(hex) {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHsl(r, g, b);
}

// A brighter, more saturated version of a colour, for glows. Dark language
// colours (C is grey, Lua is navy) would otherwise give no light at all.
export function neon(hex) {
  const [h, s, l] = hexToHsl(hex);
  if (s < 0.12) return hslToHex(h, 0.1, 0.86); // greys stay grey, just brighter
  return hslToHex(h, Math.max(s, 0.85), Math.min(Math.max(l, 0.62), 0.7));
}
