#!/usr/bin/env node
// Refresh data/repos-snapshot.json: the copy of the repository list that the
// site falls back on when a visitor's browser cannot reach GitHub.
//
//   node tools/update-snapshot.mjs              uses the username in js/config.js
//   node tools/update-snapshot.mjs someone      uses another username
//   node tools/update-snapshot.mjs someone out.json   writes somewhere else
//
// It asks GitHub the same question the site asks, keeps the same fields, and
// writes the file. Needs Node 18 or later. There are no packages to install.

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// The same fields js/github.js keeps. Change both lists together.
const FIELDS = [
  'name', 'html_url', 'description', 'language', 'stargazers_count', 'forks_count',
  'topics', 'homepage', 'has_pages', 'pushed_at', 'fork', 'archived',
];

async function usernameFromConfig() {
  const config = await readFile(path.join(ROOT, 'js', 'config.js'), 'utf8');
  const found = config.match(/username:\s*['"]([^'"]+)['"]/);
  if (!found) throw new Error('No username found in js/config.js.');
  return found[1];
}

async function fetchRepos(username) {
  let all = [];
  for (let page = 1; page <= 3; page++) {
    const url = `https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&type=owner&sort=pushed&page=${page}`;
    const response = await fetch(url, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'portfolio-snapshot-script' },
    });
    if (response.status === 404) throw new Error(`GitHub has no account named "${username}".`);
    if (response.status === 403 || response.status === 429) {
      throw new Error('GitHub has paused requests from this network for now. Try again in an hour.');
    }
    if (!response.ok) throw new Error(`GitHub answered with an error (${response.status}).`);
    const batch = await response.json();
    all = all.concat(batch);
    if (batch.length < 100) break;
  }
  return all;
}

function keepFields(repo) {
  const out = {};
  for (const field of FIELDS) out[field] = repo[field] ?? null;
  return out;
}

try {
  const username = process.argv[2] || (await usernameFromConfig());
  const file = process.argv[3] ? path.resolve(process.argv[3]) : path.join(ROOT, 'data', 'repos-snapshot.json');
  const repos = (await fetchRepos(username)).map(keepFields);
  const snapshot = {
    username,
    saved: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    repos,
  };
  await writeFile(file, `${JSON.stringify(snapshot, null, 2)}\n`);
  const shown = file.startsWith(ROOT + path.sep) ? path.relative(ROOT, file) : file;
  console.log(`Saved ${repos.length} repositories for ${username} to ${shown}`);
} catch (error) {
  console.error(`Snapshot not updated: ${error.message}`);
  process.exitCode = 1;
}
