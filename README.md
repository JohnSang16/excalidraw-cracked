# excalidraw cracked

a personal fork of [excalidraw](https://github.com/excalidraw/excalidraw). i got frustrated that i couldn't easily save or open multiple canvases without paying for excalidraw+, so i added it. built for my own use, but take whatever you want. same mit license.

live: https://excalidraw-cracked.vercel.app

## what's different

- **vertical tab groups.** a sidebar on the right like chrome's vertical tabs. every tab is its own canvas. `+` for new, right click to group, recolor, rename or delete, drag between groups.
- **pdf export and full backups.** export a canvas as pdf, or every canvas and group as one json file you can import later.
- **sharing is a fallback.** i'm not hosting a server, so "export to link" packs the drawing into the link itself and opening it adds a read only copy as a new tab. there's **no live collaboration**, so you can't edit the same canvas with someone else. excalidraw's servers only accept excalidraw.com. self host [excalidraw-room](https://github.com/excalidraw/excalidraw-room) if you want it back.
- **no excalidraw+ upsells.**

everything else is stock excalidraw.

## where it's stored

nothing leaves your browser. each canvas is saved in the browser's indexeddb, and the tab list in local storage. that means one browser on one device: clearing site data wipes it, and another browser or computer starts empty. export a backup if you care about something or want to move it.

## running it

```bash
yarn install && yarn build
cd excalidraw-app && npx vite preview --port 5183
```

my code lives in `excalidraw-app/tabs/`. `master` mirrors upstream, `main` is this fork, so updating is `git fetch upstream && git merge upstream/master`.

---

original excalidraw readme: https://github.com/excalidraw/excalidraw#readme
