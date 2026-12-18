// Settings for the portfolio.
//
// The words on the page (name, tagline, About, contact links) live in index.html.
// This file holds the things the code needs to know.

export const CONFIG = {
  // The GitHub account whose public repositories become the planets.
  username: 'jameel7007',

  // Repositories to leave out. Forks and the profile README repository
  // (the one named after the account) are always left out.
  exclude: ['jameel7007.github.io', 'portfolio'],

  // Repositories to show first, in this order. Leave empty to sort by stars only.
  pinned: [],

  // The most repositories to show as planets. Any others go in a plain list underneath.
  maxWorlds: 16,

  // Skills to show as well as the ones worked out from the repositories.
  // Anything already found in the repositories is not shown twice.
  extraSkills: ['Three.js', 'WebGPU', 'GLSL', 'React', 'Astro', 'Vite', 'Vitest', 'GitHub Actions'],

  // How long a visitor's browser keeps GitHub's answer before asking again, in minutes.
  // GitHub allows 60 requests an hour from one network, so this keeps reloads cheap.
  cacheMinutes: 15,
};
