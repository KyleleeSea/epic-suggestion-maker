# Over the Top Epic Suggestion Maker

Turn any suggestion ("we should get tacos") into an absurdly epic, interactive 3D experience, then send the link to your friends.

1. **Pick a world** — three real-time 3D templates: Cosmic Odyssey, Titan's Forge, Neon Megacity.
2. **Write** — fill in a handful of lines while the world previews them live.
3. **Share** — get a link. Your words are stored entirely inside the link's `#hash`; nothing is uploaded.

## How it is built

A static site with no build step, hosted on GitHub Pages.

```
index.html, css/studio.css, js/studio.js   the studio (picker, editor, share)
view.html, js/viewer.js                    the viewer a shared link opens
js/share.js                                share-link encoding (deflate + base64url)
templates/<id>/meta.js                     a template's name, colours and slide fields
templates/<id>/index.js                    exports mount(container, options)
```

Templates use three.js (loaded from a CDN through an import map) and generate everything procedurally: geometry, shaders, textures and audio. There are no asset files.

## Run locally

Any static file server works:

```bash
python3 -m http.server 4173
```

Then open `http://localhost:4173/`. To jump straight to a slide of a template: `view.html?t=forge&slide=3`.

## Add a template

Create `templates/<id>/meta.js` and `templates/<id>/index.js`, then add the id to `TEMPLATE_IDS` in `js/share.js`. `mount(container, { slides, from, mode, startSlide, onSlideChange })` must return `{ goTo, setSlides, destroy }`.
