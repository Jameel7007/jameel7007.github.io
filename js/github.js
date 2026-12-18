// Loads the public repository list from the GitHub API and turns it into the
// projects and skills the page shows.
//
// One request is enough for up to 100 repositories. The answer is kept in the
// visitor's browser for a few minutes so that reloading does not use up
// GitHub's allowance (60 requests an hour for each network, shared by everyone
// on it). If GitHub cannot answer, the page falls back to the last answer it
// kept, and after that to the snapshot file saved with the site.

import { languageColor, TOOL_NAMES } from './languages.js';

const API = 'https://api.github.com';
const SNAPSHOT_URL = 'data/repos-snapshot.json';
const FIELDS = [
  'name', 'html_url', 'description', 'language', 'stargazers_count', 'forks_count',
  'topics', 'homepage', 'has_pages', 'pushed_at', 'fork', 'archived',
];

class GitHubError extends Error {
  constructor(kind, extra = {}) {
    super(kind);
    this.kind = kind; // 'rate-limit' | 'not-found' | 'network' | 'timeout' | 'http'
    Object.assign(this, extra);
  }
}

const cacheKey = (username) => `portfolio:repos:${username.toLowerCase()}`;

function readCache(username) {
  try {
    const saved = JSON.parse(localStorage.getItem(cacheKey(username)));
    if (saved && Array.isArray(saved.repos) && typeof saved.at === 'number') return saved;
  } catch { /* private mode, or nothing saved yet */ }
  return null;
}

function writeCache(username, repos) {
  try {
    localStorage.setItem(cacheKey(username), JSON.stringify({ at: Date.now(), repos }));
  } catch { /* storage full or blocked: the page still works without it */ }
}

function keepFields(repo) {
  const out = {};
  for (const field of FIELDS) out[field] = repo[field];
  return out;
}

async function fetchPage(username, page, signal) {
  const url = `${API}/users/${encodeURIComponent(username)}/repos?per_page=100&type=owner&sort=pushed&page=${page}`;
  const response = await fetch(url, { headers: { Accept: 'application/vnd.github+json' }, signal });
  if (response.status === 404) throw new GitHubError('not-found');
  if (response.status === 403 || response.status === 429) {
    const reset = Number(response.headers.get('x-ratelimit-reset'));
    throw new GitHubError('rate-limit', { resetAt: reset ? reset * 1000 : null });
  }
  if (!response.ok) throw new GitHubError('http', { status: response.status });
  return response.json();
}

async function fetchLive(username) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    let all = [];
    for (let page = 1; page <= 3; page++) {
      const batch = await fetchPage(username, page, controller.signal);
      all = all.concat(batch);
      if (batch.length < 100) break;
    }
    return all.map(keepFields);
  } catch (error) {
    if (error instanceof GitHubError) throw error;
    throw new GitHubError(error && error.name === 'AbortError' ? 'timeout' : 'network');
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSnapshot(username) {
  try {
    const response = await fetch(SNAPSHOT_URL);
    if (!response.ok) return null;
    const snapshot = await response.json();
    if (!snapshot || !Array.isArray(snapshot.repos)) return null;
    if (String(snapshot.username).toLowerCase() !== username.toLowerCase()) return null;
    return { repos: snapshot.repos, at: Date.parse(snapshot.saved) || null };
  } catch {
    return null;
  }
}

// For checking the error messages without waiting for a real failure:
// add ?gh=rate-limit, ?gh=offline, ?gh=not-found or ?gh=empty to the address.
function simulated(kind) {
  if (kind === 'rate-limit') throw new GitHubError('rate-limit', { resetAt: Date.now() + 37 * 60 * 1000 });
  if (kind === 'offline') throw new GitHubError('network');
  if (kind === 'not-found') throw new GitHubError('not-found');
  if (kind === 'empty') return [];
  return null;
}

/**
 * Get the repository list.
 *
 * Returns { repos, source, at, error } where source says where the list came from:
 *   'live'      asked GitHub just now
 *   'recent'    GitHub's answer from a few minutes ago, kept in this browser
 *   'kept'      GitHub failed; an older answer kept in this browser
 *   'snapshot'  GitHub failed; the file saved with the site
 *   'none'      GitHub failed and there is nothing to fall back on
 */
export async function loadRepos(username, { cacheMinutes = 15, force = false, simulate = null, noFallback = false } = {}) {
  const kept = simulate ? null : readCache(username);
  const fresh = kept && Date.now() - kept.at < cacheMinutes * 60 * 1000;
  if (kept && fresh && !force) {
    return { repos: kept.repos, source: 'recent', at: kept.at, error: null };
  }

  try {
    const pretend = simulate ? simulated(simulate) : null;
    const repos = pretend || (await fetchLive(username));
    if (!simulate) writeCache(username, repos);
    return { repos, source: 'live', at: Date.now(), error: null };
  } catch (error) {
    const problem = { kind: error.kind || 'network', resetAt: error.resetAt || null };
    // A wrong username is not something an old copy can fix.
    if (problem.kind === 'not-found' || noFallback) return { repos: [], source: 'none', at: null, error: problem };
    if (kept) return { repos: kept.repos, source: 'kept', at: kept.at, error: problem };
    const snapshot = await fetchSnapshot(username);
    if (snapshot) return { repos: snapshot.repos, source: 'snapshot', at: snapshot.at, error: problem };
    return { repos: [], source: 'none', at: null, error: problem };
  }
}

function liveSiteFor(repo) {
  const home = (repo.homepage || '').trim();
  if (home) {
    try {
      const url = new URL(home);
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
    } catch { /* not a full address: ignore it */ }
  }
  if (repo.has_pages) {
    const owner = (repo.html_url || '').split('/')[3];
    if (owner) return `https://${owner.toLowerCase()}.github.io/${repo.name}/`;
  }
  return null;
}

/**
 * Turn the raw list into projects: forks and hidden repositories out,
 * most-starred first. Ties go to projects with a live site, then to the most
 * recently updated.
 */
export function toProjects(repos, config) {
  const username = config.username.toLowerCase();
  const hidden = new Set((config.exclude || []).map((name) => name.toLowerCase()));
  const pinned = (config.pinned || []).map((name) => name.toLowerCase());
  const pinRank = (name) => {
    const at = pinned.indexOf(name.toLowerCase());
    return at === -1 ? Infinity : at;
  };

  return repos
    .filter((repo) => repo && repo.name && !repo.fork)
    .filter((repo) => repo.name.toLowerCase() !== username && repo.name !== '.github')
    .filter((repo) => !hidden.has(repo.name.toLowerCase()))
    .map((repo) => ({
      name: repo.name,
      url: repo.html_url,
      description: (repo.description || '').trim(),
      language: repo.language || null,
      color: languageColor(repo.language),
      stars: repo.stargazers_count || 0,
      forks: repo.forks_count || 0,
      topics: Array.isArray(repo.topics) ? repo.topics : [],
      live: liveSiteFor(repo),
      updated: repo.pushed_at ? new Date(repo.pushed_at) : null,
      archived: Boolean(repo.archived),
    }))
    .sort((a, b) =>
      pinRank(a.name) - pinRank(b.name) ||
      b.stars - a.stars ||
      Number(Boolean(b.live)) - Number(Boolean(a.live)) ||
      (b.updated ? b.updated.getTime() : 0) - (a.updated ? a.updated.getTime() : 0) ||
      a.name.localeCompare(b.name));
}

/**
 * Work out the tech stack from the projects:
 *   languages  the main language of each repository, counted
 *   tools      libraries and tools named in repository topics, counted,
 *              followed by the ones added by hand in config.js
 */
export function toStack(projects, extraSkills = []) {
  const languageCounts = new Map();
  const toolCounts = new Map();
  for (const project of projects) {
    if (project.language) languageCounts.set(project.language, (languageCounts.get(project.language) || 0) + 1);
    const seen = new Set();
    for (const topic of project.topics) {
      const tool = TOOL_NAMES[topic.toLowerCase()];
      if (tool && !seen.has(tool)) {
        seen.add(tool);
        toolCounts.set(tool, (toolCounts.get(tool) || 0) + 1);
      }
    }
  }

  const byCount = (a, b) => b.count - a.count || a.name.localeCompare(b.name);
  const languages = [...languageCounts].map(([name, count]) => ({ name, count, color: languageColor(name) })).sort(byCount);
  const total = languages.reduce((sum, language) => sum + language.count, 0);
  for (const language of languages) language.share = total ? language.count / total : 0;

  const tools = [...toolCounts].map(([name, count]) => ({ name, count })).sort(byCount);
  const known = new Set([...tools.map((tool) => tool.name.toLowerCase()), ...languages.map((language) => language.name.toLowerCase())]);
  for (const name of extraSkills) {
    if (!name || known.has(name.toLowerCase())) continue;
    known.add(name.toLowerCase());
    tools.push({ name, count: 0 });
  }
  return { languages, tools, repoCount: projects.length };
}
