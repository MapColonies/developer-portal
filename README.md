# Website

This website is built using [Docusaurus 2](https://docusaurus.io/), a modern static website generator.

### Installation

```
$ npm install
```

### Local Development

```
$ npm start
```

This command starts a local development server and opens up a browser window. Most changes are reflected live without having to restart the server.

In order for the search bar to be visible run:
```
$ npm run build && npm start
```

### Build

```
$ npm run build
```

This command generates static content into the `build` directory and can be served using any static contents hosting service.

### Deployment

Using SSH:

```
$ USE_SSH=true npm deploy
```

Not using SSH:

```
$ GIT_USER=<Your GitHub username> npm deploy
```

If you are using GitHub pages for hosting, this command is a convenient way to build the website and push to the `gh-pages` branch.

### AzimuthAI corpus (`azimuth-corpus.json`)

Every build also writes `azimuth-corpus.json` into the build root (local plugin in `plugins/azimuth-corpus/`), so it is published to GitHub Pages with each portal release, e.g. `https://mapcolonies.github.io/developer-portal/azimuth-corpus.json`. The AzimuthAI chatbot ingests it instead of Docusaurus's lunr search index, which drops non-default tabs, browser-rendered components and the structure of code blocks.

The plugin parses the server-rendered HTML of every doc page (all tab panels are in it, hidden or not) and reads the OpenAPI specs registered with `redocusaurus`. The TypeScript contract is in [`plugins/azimuth-corpus/types.ts`](plugins/azimuth-corpus/types.ts):

- `schemaVersion: 1`. Consumers must reject unknown versions.
- `version`: sha256 of the canonical JSON of `{ pages, openapi }`. It changes if and only if the content changes (`generatedAt` is not part of it), so consumers can skip a re-ingest when it is unchanged.
- `pages[]`: `{ path, title, description?, sections[] }`, sorted by `path`. `path` has no baseUrl and no trailing slash (`/docs/MapColonies/DEM/Services/elevation`).
- `sections[]`: `{ headingPath, anchor?, blocks[] }` in document order. A block is either `{ type: 'text', text, tabs? }` (Markdown) or `{ type: 'code', language, code, title?, tabs? }` (original line breaks, `language` is `null` when the fence has none). `tabs` lists the labels of the enclosing tab panels, outermost first.
- `openapi[]`: `{ id, title, path, specFile, spec }`, sorted by `id`, with the full parsed document in `spec`.

Inlined `data:` images (base64 icons in the symbology tables) are reduced to their alt text. A first content `# heading` that differs from the page title is kept as the outermost `headingPath` entry. A heading with no content of its own is kept as a section with an empty `blocks` array, unless the next heading is nested under it: then it only appears in that section's `headingPath`.

Known gaps: content that only exists in the browser is not in the server-rendered HTML, so Mermaid diagrams and the Special Phrases data grid are absent.

The build fails when known content that the lunr index drops is missing from the corpus, so a Docusaurus or theme markup change cannot publish an incomplete file. The strings are listed in `REQUIRED_CONTENT` in `plugins/azimuth-corpus/index.ts`; update them when the docs they quote change.

Run the plugin's and the widget's unit tests with `npm test`.

### AzimuthAI chat widget

The portal can show a "MapColonies AzimuthAI" chat widget (launcher button plus chat panel, `src/components/AzimuthAI/`, mounted from `src/theme/Root.js`). It is **off unless the build opts in**:

| Variable | Meaning |
|---|---|
| `AZIMUTH_ENABLED` | `true` turns the widget on. Anything else, or unset, means the widget is not rendered (its code is still part of the bundle). |
| `AZIMUTH_ENDPOINT` | Base URL of the AzimuthAI engine, e.g. `https://azimuth.example`; the widget POSTs to `${AZIMUTH_ENDPOINT}/v1/chat` (SSE). The widget also stays off when this is empty. The engine must expose `Retry-After` to the portal's origin (`Access-Control-Expose-Headers`), or the busy and daily-limit messages cannot say how long to wait. |

Only the GitHub Pages deploy (`.github/workflows/deploy.yaml`) may enable it. It sets `AZIMUTH_ENABLED: 'true'` and takes `AZIMUTH_ENDPOINT` from the repository variable of the same name (Settings → Secrets and variables → Actions → Variables), so the widget is on while that variable holds the engine URL and off while it is unset or empty. A change to the variable takes effect at the next deploy: run the workflow by hand (Actions → Deploy to GitHub Pages → Run workflow), since it is not a push. PR previews and the Dockerfile/Helm copy never set either, so the widget stays off there.

To try it locally against an engine on port 8080:

```
$ AZIMUTH_ENABLED=true AZIMUTH_ENDPOINT=http://localhost:8080 npm start -- --port 3000
```

The engine must allow the portal's origin in its CORS configuration. The widget renders the answer as Markdown without raw HTML, only links to the portal's own origin (everything else is shown as plain text), and lists the cited pages under each finished answer.

