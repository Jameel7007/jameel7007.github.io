# Thomas Mooney: portfolio

Live at https://jameel7007.github.io/

A one-page portfolio. The visitor scrolls, and the camera flies through a 3D space scene in which every public GitHub repository is a planet. Hovering over a planet lights it up, and clicking it opens a card with the repository's name, description, language, stars and links.

The projects are read from the GitHub API each time the page loads, so a new repository shows up without any change to this site.

It is plain HTML, CSS and JavaScript. There is nothing to install and nothing to build: the files in this folder are the site.

For how it works inside, see [docs/how-it-works.md](docs/how-it-works.md).

## Preview it on your computer

```bash
python3 tools/serve.py
```

Then open http://127.0.0.1:5252 in a browser. Stop the server with Ctrl+C.

The page has to come from a small server like this one. Opening `index.html` straight from the folder does not work, because browsers refuse to load JavaScript modules from a `file://` address.

## Change the words

All the words a visitor reads are in `index.html`. Each one you are likely to change has a comment starting with `EDIT:` above it.

| What | Where in `index.html` |
| --- | --- |
| Browser tab title and the summary search engines show | `<title>` and the `<meta>` lines near the top |
| Your name (also in the top-left corner and the footer) | `hero__name`, `nav__name`, and the `foot` paragraph |
| Tagline under your name | `hero__tagline` |
| About text | the `about` section |
| Line above the contact links | the `contact` section |
| GitHub and email links | the `links` list |
| LinkedIn link | the same list: put your profile address in the two marked places, then delete the word `hidden` from its `<li>` |

If your name contains "moon", its two O's are drawn as moons. Any other name is set as plain letters.

## Settings

The settings the code needs are in `js/config.js`.

| Setting | What it does |
| --- | --- |
| `username` | The GitHub account whose public repositories become the planets. |
| `exclude` | Repositories to leave out, by name. |
| `pinned` | Repositories to show first, in the order you list them. Empty means "sort by stars only". |
| `maxWorlds` | The most repositories drawn as planets (16). Any others appear in a plain list under them. |
| `extraSkills` | Skills to show in the Stack section as well as the ones worked out from your repositories. |
| `cacheMinutes` | How long a visitor's browser keeps GitHub's answer before asking again (15). |

### Which repositories are shown, and in what order

- Only public repositories owned by the account. Forks are hidden.
- The profile README repository (the one named after the account) and anything in `exclude` are hidden.
- The order is: most stars first. Ties go to repositories with a live site, then to the most recently updated.
- A planet's colour is its repository's main language (GitHub's own language colours), and its size grows with its stars.
- "Live site" is the address in the repository's Website field on GitHub. If that is empty and GitHub Pages is switched on for the repository, its Pages address is used.

### What the Stack section shows

- Languages: the main language of each repository, counted.
- Libraries and tools: repository topics that name a tool (`threejs`, `react`, `vite` and so on; the list is `TOOL_NAMES` in `js/languages.js`), followed by anything in `extraSkills`.

To make a tool appear with a count, add its topic to the repository on GitHub.

## Put it on GitHub Pages

The site works from any address, because every link inside it is relative. Two usual choices:

- A repository named `jameel7007.github.io`. The site is then at `https://jameel7007.github.io/`.
- A repository with any other name, for example `portfolio`. The site is then at `https://jameel7007.github.io/portfolio/`.

This site uses the first one.

Steps:

1. Create the repository on GitHub and push this folder to its `main` branch.
2. On GitHub, open the repository's Settings, then Pages.
3. Under "Build and deployment", choose "Deploy from a branch", then branch `main` and folder `/ (root)`. Save.
4. Wait a minute or two, then open the address shown on that page.

After that, every push to `main` updates the site.

The empty file `.nojekyll` tells GitHub Pages to serve the files exactly as they are.

Both of those repository names are already in `exclude`, so the portfolio does not list itself as a project. If you pick another name, add it there.

## Refresh the saved copy of the project list

GitHub allows 60 requests an hour from one network without signing in. If a visitor's network has used them up, or GitHub cannot be reached, the page shows a short message and uses a copy of the project list saved with the site: `data/repos-snapshot.json`.

Refresh that copy after you add a repository or change a description:

```bash
node tools/update-snapshot.mjs
```

Then commit and push the changed file. It needs Node 18 or later.

A visitor's browser also keeps GitHub's last answer for 15 minutes. So after you change something on GitHub, the page can show the old version for up to 15 minutes in a browser that has already visited.

## Switches for testing

Add these to the address, for example `http://127.0.0.1:5252/?view=simple`.

| Switch | What it does |
| --- | --- |
| `?view=3d` | Use the 3D view, whatever the device reports. |
| `?view=simple` | Use the simple view. |
| `?q=1`, `?q=2`, `?q=3` | Fix the 3D quality (1 is lowest) and switch off the automatic step-down. |
| `?gh=rate-limit` | Pretend GitHub has paused requests. |
| `?gh=offline` | Pretend GitHub cannot be reached. |
| `?gh=not-found` | Pretend the username does not exist. |
| `?gh=empty` | Pretend the account has no public repositories. |
| `&nofallback` | With a `?gh=` switch: also pretend there is no saved copy to fall back on. |
| `?debug` | Put the scene on `window.__portfolio` for the browser console. |

Switches combine with `&`, for example `?view=simple&gh=offline&nofallback`.

## The two views

The page chooses a view before it draws anything:

- 3D view: the fly-through scene. Used when the browser has WebGL 2 on a real graphics chip.
- Simple view: the same content as a normal page, with projects in a grid and no motion. Used when the visitor has "reduce motion" switched on, when the device has no usable graphics chip, very little memory or very few processor cores, or when the browser asks to save data.

The button in the top-right corner switches between them, and the choice is remembered in that browser. If the 3D view cannot hold a steady frame rate, it lowers its own quality. If the lowest quality is still too slow, it switches to the simple view, with a message and a "Back to 3D" button.

## What is in the folder

```
index.html              the page: all the words, and the script that chooses the view
css/style.css           all the styling, for both views
js/config.js            settings (username, hidden repositories, extra skills)
js/main.js              starts everything; ties scrolling to the flight
js/github.js            asks GitHub for the repositories; cache, fallbacks, errors
js/ui.js                builds the project list, the card, the Stack section, messages
js/cursor.js            the custom cursor (mouse only, 3D view only)
js/languages.js         language colours, tool names, colour helpers
js/scene/space.js       the 3D scene: camera path, planet placement, each frame
js/scene/worlds.js      the planets (six kinds of surface, rings, moons)
js/scene/sky.js         nebula, stars, shooting stars
js/scene/landmarks.js   home planet and sun, gas clouds, beacon stars, black hole
js/scene/post.js        glow (bloom), tone curve, film grain
js/scene/glsl.js        noise functions shared by the shaders
data/repos-snapshot.json  saved copy of the project list (the fallback)
fonts/                  Jost, the one typeface
vendor/three/           Three.js, the 3D library
tools/serve.py          local preview server
tools/update-snapshot.mjs  refreshes the saved copy of the project list
docs/how-it-works.md    plain-language guide to the code
favicon.svg             the icon in the browser tab
.nojekyll               tells GitHub Pages to serve the files exactly as they are
.gitignore              keeps stray system files out of the repository
```

## Credits

- [Three.js](https://threejs.org) r185, MIT licence. Its files are in `vendor/three/` with their licence.
- [Jost](https://github.com/indestructible-type/Jost) by The Jost Project Authors, SIL Open Font Licence. The licence is in `fonts/OFL.txt`.
- Simplex noise by Ian McEwan and Stefan Gustavson (Ashima Arts), MIT licence, in `js/scene/glsl.js`.
- The blur behind the glow follows the "dual filter" method described by Marius Bjørge.
- Language colours are the ones GitHub uses.

No pictures are downloaded: every planet, star and cloud is drawn by code.
