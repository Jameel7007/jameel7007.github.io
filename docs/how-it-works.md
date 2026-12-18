# How the portfolio works

A plain-language tour of the code: what each part does, why it was built that way, what the choices cost, and the questions an interviewer is likely to ask about it.

## The short version

The page is an ordinary HTML document: a heading, a list of projects, an About section, a Stack section and contact links. On top of that document sits one full-screen `<canvas>` where a 3D scene is drawn.

As the visitor scrolls the document, JavaScript turns "how far down the page" into one number, called `u`, and hands it to the scene. The scene turns `u` into a camera position. So the browser's own scrolling drives the flight, and the text and the picture always agree about where the visitor is.

The projects come from one request to the GitHub API. Each project becomes two things: a list item in the HTML (with a real button) and a planet in the scene.

If the device cannot run the scene well, or the visitor has asked for less motion, the canvas is switched off and the same document is shown as a normal page with a project grid.

## The parts and how data moves between them

```
                         api.github.com
                               |
                         js/github.js          one request, cache, fallbacks
                               |
                        list of projects       plain objects: name, stars, language...
                               |
                          js/main.js           the conductor
                    ___________|___________
                   |                       |
               js/ui.js             js/scene/space.js
          builds the HTML:           builds the scene:
        list, card, Stack          one planet per project
                   |                       |
                   |______ js/main.js _____|
                 scroll position  ->  u  ->  camera
```

- `index.html` holds every word the visitor reads, plus a small script in the `<head>` that picks the view before anything is drawn.
- `js/main.js` starts everything and is the only file that knows about both the page and the scene.
- `js/github.js` knows about GitHub and nothing else. It returns data, never HTML.
- `js/ui.js` knows about HTML and nothing else. It never talks to GitHub or to the scene.
- `js/scene/*` knows about drawing and nothing else. It is given a canvas, a list of planets to make, and a function that returns `u`.

Keeping those three areas apart is the main design decision. It is why the simple view costs almost nothing extra: it is the same data and the same HTML with the scene left out.

## 1. Choosing the view before the first paint

A small script at the top of `index.html` runs before the browser draws anything. It sets `data-mode="3d"` or `data-mode="2d"` on the `<html>` element, and the style sheet has rules for each.

It picks the simple view when any of these is true:

- the browser cannot make a WebGL 2 context, or can only make one drawn by software;
- the visitor has "reduce motion" switched on;
- the device reports 2 GB of memory or less, 2 processor cores or fewer, or asks to save data.

A choice the visitor made with the button in the corner (saved in `localStorage`) wins over the automatic one, and `?view=3d` or `?view=simple` in the address wins over both.

Why a script in the head and not in `main.js`: modules run late. If the choice were made there, the page would first appear in one layout and then jump to the other.

Three.js (about 750 KB before compression) is only downloaded in the 3D view. `main.js` loads the scene with a dynamic `import()`, so the simple view never pays for it.

## 2. Getting the projects

`loadRepos()` in `js/github.js` makes one request:

```
GET https://api.github.com/users/<username>/repos?per_page=100&type=owner&sort=pushed
```

No sign-in and no token. That matters: a token in a static site would be readable by anyone who opened the page source.

The price is GitHub's limit for anonymous requests, 60 an hour for each network address. The code handles that in layers, and `loadRepos()` reports which one it used:

| Source | When |
| --- | --- |
| `recent` | This browser asked less than 15 minutes ago, so its saved answer is used and GitHub is not asked at all. |
| `live` | GitHub answered just now. The answer is saved in `localStorage`. |
| `kept` | GitHub failed, but this browser still has an older answer. |
| `snapshot` | GitHub failed and this browser has nothing, so `data/repos-snapshot.json`, a file saved with the site, is used. |
| `none` | Everything failed. |

Whatever happens, the page says so in one plain sentence under the Projects heading, for example "GitHub has paused requests from this network until 4:12 PM. These 13 projects come from a copy saved on 17 Dec 2026." with a "Try again" button. The rest of the page (About, Stack, Contact) works either way.

`toProjects()` then filters and sorts: forks out, hidden repositories out, most stars first. `toStack()` counts languages and tool topics for the Stack section.

Text from GitHub is always put into the page with `textContent`, never as HTML. A repository description containing `<script>` is shown as those characters and cannot run.

## 3. Scrolling drives the flight

This is the part people ask about most.

**Stops.** Some elements in the HTML carry a `data-stop` attribute: the hero, the Projects intro, every project, About, Stack and Contact. `planStops()` in `main.js` gives each one a value of `u`: the hero is 0, the intro 1.5, the projects 2.5, 3.5, 4.5 and so on, then About, Stack and Contact after the last project.

**Anchors.** `measure()` works out, for each stop, the scroll position at which its text sits where it reads best: in the middle of a wide screen (the planet is beside it), near the bottom of a tall one (the planet is above it). That gives a list of pairs: scroll position and `u`.

**From scroll to u.** `progressAt(scrollY)` finds the two anchors the page is between and blends their `u` values in a straight line. This is the whole link between page and scene.

**From u to a camera.** In `js/scene/space.js`, the camera always flies forward, 26 units for each step of `u`. On top of that it weaves from side to side (or dips, on a phone) through a list of key positions, easing between them with a cosine curve. Each planet is placed where the camera will see it at its stop: at a chosen spot on screen, at a distance that makes it a chosen size.

**Smoothing.** The scene does not jump to the new `u`. Every frame it moves part of the way there:

```js
u += (goal - u) * (1 - Math.exp(-dt / 0.16));
```

`dt` is the time since the last frame. Using `exp` makes the motion take the same time whatever the frame rate, which a fixed "move 10% each frame" would not.

Why not take over scrolling ("scroll-jacking")? Because the browser's own scrolling already handles touch, trackpads, keyboards, screen readers and the address bar on phones. The page never fights it; it only reads `scrollY`.

Layout changes (a font arriving, the phone rotating, the window resizing) call `measure()` again, through a `ResizeObserver`.

## 4. What is drawn, and how

Three.js is used as a thin layer over WebGL: it manages the camera, the meshes and the shader programs. Almost everything visible is drawn by small programs called shaders that run on the graphics chip, once for every pixel. There are no image files in the scene.

**Noise.** `js/scene/glsl.js` holds the building block: smooth random noise, and "fbm", which adds several layers of noise at finer and finer scales. Layered noise is what makes coastlines, cloud bands and gas look natural.

**Planets** (`worlds.js`). Each is a sphere whose surface colour is worked out per pixel. There are six kinds (ocean, gas giant, molten, contour-lined, ice, cratered), handed out in turn so neighbours differ. The project's language colour sets the palette, its stars set the size (on a log scale, so 100 stars is not 100 times bigger), and its name seeds the random numbers, so the same project always gets the same planet. Some get rings or moons.

One detail worth knowing: fine noise on a far-away planet turns into flicker, because each pixel covers more surface than the pattern is wide. The shaders measure how much surface a pixel covers (`fwidth`) and fade out any layer of noise finer than that.

**Nebula** (`sky.js`). Gas clouds are expensive to compute. So they are painted once, when the page opens, onto the six faces of a cube around the camera (a "cube map"). After that each frame only looks the picture up and tints it. The tint changes along the flight, which is why each section has its own colour mood.

**Stars** (`sky.js`). Two layers of points. Far stars sit on a huge sphere and never get closer. Near stars fill a box around the camera that wraps around, so the same few thousand stars are reused for the whole flight. Because near stars slide past faster than far ones, you get parallax. When the camera moves fast, near stars are drawn as short lines along the direction of travel.

**Landmarks** (`landmarks.js`). The home planet and rising sun under the name, a bank of gas at About, a bright star at Stack in the colour of the most-used language, with a smaller star for each of the next few languages, and a black hole at Contact.

**After the scene is drawn** (`post.js`). The scene is drawn into an off-screen picture that can hold values brighter than white. Then:

1. Bloom: the bright parts are copied, shrunk and blurred several times, and added back, so lights glow as they do through a lens.
2. A tone curve eases very bright values down into what a screen can show.
3. A little colour fringing and film grain.

## 5. Hover, click and keyboard

**Hover.** Each frame, the scene draws a line from the camera through the pointer and tests it against each planet's sphere with a short formula (a ray and sphere test). The nearest hit is the hovered planet. It glows, and `main.js` lights the matching button in the HTML and tells the custom cursor to show the project's name.

**Click.** Clicking a planet opens the project card. Clicking empty sky launches a shooting star.

**The card** is a native `<dialog>` opened with `showModal()`. The browser then does the hard parts for free: focus stays inside the card, Escape closes it, and the page behind cannot be used. While it is open, the camera glides to frame that planet in the part of the screen the card leaves free. Left and right arrow keys move to the previous and next project.

**Keyboard and screen readers.** A canvas is invisible to both. That is fine here, because the canvas is decoration (`aria-hidden="true"`) and every project also exists as a list item with an "Open project" button. Tabbing to a button scrolls the page, which moves the camera to that planet. When the card closes, focus goes back to the button it came from.

**Custom cursor.** A dot and a trailing ring, only with a mouse and only in the 3D view. Touch screens and the simple view keep the system cursor.

## 6. Staying fast

- **Three quality levels.** They differ in resolution, star count, noise layers and whether the glow pass runs. Touch devices, and computers with four processor cores or 4 GB of memory or less, start on the middle one.
- **A pixel budget.** High-density screens are not drawn at full density. The scene caps both the density and the total number of pixels.
- **A watchdog.** The scene measures its own frame rate. If it stays below 42 frames a second, it steps down a level. If the lowest level cannot hold 24, it switches to the simple view and says so, with a "Back to 3D" button.
- **Shaders built in the background.** Planets are added to the scene only after their shader programs are ready, so the frame rate does not stumble when the project list arrives.
- **Nothing runs when it does not need to.** Text fading is skipped when the scroll position has not changed.

## 7. Keeping text readable

The brief said project text must stay readable against the background. A moving picture behind text is the hard case, so each kind of text has its own protection:

- Captions that sit straight on the sky have a soft black ground behind them, the same black in the shape and in the shadow around it, so there is no visible box.
- About and Stack sit on dark panels. The project card is a dark panel too, and in the simple view it is fully solid, because the page's own text is still behind it there.
- The menu has a soft shade behind it that fades out below the words.
- The name on the opening screen sits over the night side of the home planet, with a soft shadow under it.
- As a block of text scrolls up towards the menu, it fades out before it can run through it. A block too tall for that (long text on a small phone) slides under the menu instead, and the menu gets a firmer shade for as long as it is there.

The colours were checked by calculation, not by eye:

- On black, main text is 19:1 and the smaller grey text 12:1. The usual minimum is 4.5:1.
- The grounds behind captions and panels are dark enough that even if the sky behind them were pure white, main text would stay above 7:1 and grey text above 4.5:1.
- The menu was measured against the real scene at 160 scroll positions along the whole flight, at a desktop size and a phone size. Even against the brightest single point behind its words, the contrast never dropped below 6:1.

## Trade-offs: what each choice costs

| Choice | What it buys | What it costs |
| --- | --- | --- |
| No build step, plain ES modules | Deploys by copying files. Anyone can read the source as written. | No minifying or bundling of my own code, so more small requests. Needs browsers with import maps (all current ones). |
| Three.js copied into `vendor/` | No outside server to depend on; works offline in preview. | Updating it is a manual copy. |
| GitHub API without a token | Nothing secret in the site; always current. | 60 requests an hour per network, hence the cache and the saved copy. |
| Scroll position drives the camera | Native scrolling keeps working everywhere. | The page has to be tall, and the mapping must be re-measured whenever the layout changes. |
| Everything drawn by shaders | No image downloads; sharp at any size; each project gets its own planet. | More work for the graphics chip, and shader code is harder to debug than a picture. |
| WebGL 2, not WebGPU | Runs in every current browser, including phones. | Misses newer features. |
| A separate simple view | Works with reduced motion, weak devices and no graphics chip. | Two layouts to keep right. |
| One typeface and one accent colour | The page reads as one design, and the planets carry the colour. | Less room for emphasis. |

## Questions an interviewer might ask

**Why no framework?**
The page has one list that is filled in once and a card. That does not need React. Leaving it out removes the build step, which is what lets it deploy to GitHub Pages as plain files.

**How does scrolling control the camera?**
Elements in the HTML are marked as stops, each with a number `u`. I measure where each stop sits on the page, map the scroll position to `u` by blending between the two nearest stops, and ease the scene towards that `u` every frame. The camera position is a function of `u`.

**Is that scroll-jacking?**
No. I never call `preventDefault` on a scroll or set the scroll position while the visitor is scrolling. The browser scrolls; I only read `scrollY`.

**What happens when the GitHub API is down or rate-limited?**
The page falls back to the last answer saved in the browser, then to a snapshot file shipped with the site, and tells the visitor in one sentence which of those they are seeing. If there is nothing at all, it says so and links to the GitHub profile.

**How do you keep it smooth on a phone?**
Lower starting quality on touch devices, a cap on pixels drawn, the nebula painted once instead of every frame, and a watchdog that steps quality down and finally switches to the simple view.

**How is it accessible if the content is a canvas?**
The content is not the canvas. It is HTML that would make sense with the canvas removed, which is exactly what the simple view is. The canvas is hidden from assistive technology. Every planet has a matching button. Reduced motion is respected. Contrast was measured.

**How do you know which planet the mouse is over?**
A ray from the camera through the pointer, tested against each planet's sphere. With 16 planets at most, a direct test each frame is cheaper than anything cleverer.

**Why draw planets with shaders instead of textures?**
No downloads, no blurry close-ups, and every project gets its own planet from its name and language. The cost is graphics-chip work, which the quality levels manage.

**How do you make motion independent of frame rate?**
Every eased value moves by `1 - exp(-dt / time)` of the remaining distance, where `dt` is the real time since the last frame. At 30 or 120 frames a second it settles in the same time.

**Could someone inject code through a repository description?**
No. Text from GitHub goes in with `textContent`. A repository's live-site address is only used if it parses as an `http` or `https` address.

**How do you avoid a flash of the wrong layout?**
A small script in the `<head>` sets the view on `<html>` before the first paint.

**What is an import map?**
A block of JSON in the page that tells the browser where the name `three` lives, so the code can write `import * as THREE from 'three'` without a bundler.

**What would you do next?**
Automated tests for the data code (sorting, fallbacks), a scheduled GitHub Action to refresh the snapshot, a preview image for link sharing, and a minifying step if the page ever needed to load faster.

## Words used in the code

| Word | Meaning |
| --- | --- |
| `u` | How far along the flight the visitor is. One step per project. |
| stop | A place on the flight with text to read. |
| anchor | The scroll position of a stop. |
| world | A planet that stands for a project. |
| shader | A small program that runs on the graphics chip for every pixel (or every corner of a shape). |
| uniform | A value handed to a shader from JavaScript, such as the time or a colour. |
| fbm | Several layers of noise added together. |
| cube map | Six square pictures that form the inside of a box around the camera. |
| bloom | The glow around bright things. |
| tone curve | The step that fits very bright values into what a screen can show. |
| tier, level | One of the three quality settings. |

## Checking it yourself

Run `python3 tools/serve.py`, open the page, and try the switches listed in the README: `?view=simple`, `?q=1`, `?gh=rate-limit`, `?gh=offline&nofallback`. Each one shows a path through the code that is otherwise hard to reach.
