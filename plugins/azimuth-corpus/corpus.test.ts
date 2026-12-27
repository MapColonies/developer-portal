import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { LoadContext, Plugin } from '@docusaurus/types';
import { assembleCorpus, canonicalJson, computeVersion } from './corpus';
import { extractSections } from './html';
import azimuthCorpusPlugin, { type AzimuthCorpusOptions, CORPUS_FILE_NAME, findMissingContent, type RequiredContent } from './index';
import { loadOpenApiSpecs, REDOC_PLUGIN_NAME, type RedocPluginLike } from './openapi';
import { normalizePath, stripBaseUrl } from './paths';
import type { AzimuthCorpus, CorpusPage } from './types';

const options = { baseUrl: '/developer-portal/', siteUrl: 'https://mapcolonies.github.io', title: 'Title' };

const article = (inner: string) => `<html><body><article><div class="theme-doc-markdown markdown"><header><h1>Title</h1></header>${inner}</div></article></body></html>`;

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const codeBlock = (language: string | null, lines: string[], title?: string) =>
  `<div class="${language ? `language-${language} ` : ''}codeBlockContainer_x theme-code-block">${title ? `<div class="codeBlockTitle_x">${title}</div>` : ''}` +
  `<div class="codeBlockContent_x"><pre tabindex="0" class="prism-code language-${language ?? 'text'}"><code>` +
  lines.map((line) => `<span class="token-line"><span class="token plain">${escapeHtml(line)}</span><br></span>`).join('') +
  `</code></pre></div></div>`;

describe('extractSections', () => {
  it('returns null when the page has no doc article', () => {
    assert.equal(extractSections('<html><body><main>nope</main></body></html>', options), null);
  });

  it('splits sections by heading with the heading path, anchor and text before the first heading', () => {
    const html = article(
      '<p>Intro</p><h2 id="a">A<a href="#a" class="hash-link">\u200B</a></h2><p>In A</p><h3 id="a1">A1</h3><p>In A1</p><h2 id="b">B</h2><p>In B</p>',
    );
    assert.deepEqual(extractSections(html, options), [
      { headingPath: [], blocks: [{ type: 'text', text: 'Intro' }] },
      { headingPath: ['A'], anchor: 'a', blocks: [{ type: 'text', text: 'In A' }] },
      { headingPath: ['A', 'A1'], anchor: 'a1', blocks: [{ type: 'text', text: 'In A1' }] },
      { headingPath: ['B'], anchor: 'b', blocks: [{ type: 'text', text: 'In B' }] },
    ]);
  });

  it('keeps a first content H1 that differs from the page title as the outermost heading', () => {
    const html = `<html><body><article><div class="theme-doc-markdown markdown"><header><h1 id="general">General</h1></header><p>Intro</p><h2 id="a">A</h2><p>In A</p><h1 id="d">Domain</h1><p>In D</p></div></article></body></html>`;
    assert.deepEqual(extractSections(html, options), [
      { headingPath: ['General'], anchor: 'general', blocks: [{ type: 'text', text: 'Intro' }] },
      { headingPath: ['General', 'A'], anchor: 'a', blocks: [{ type: 'text', text: 'In A' }] },
      { headingPath: ['Domain'], anchor: 'd', blocks: [{ type: 'text', text: 'In D' }] },
    ]);
  });

  it('keeps headings without content, except parents that are already in the next headingPath', () => {
    const html = article('<h2 id="p">Parent</h2><h3 id="c">Child</h3><p>text</p><h3 id="e">Types of things</h3><h3 id="n">Next</h3><p>more</p><h2 id="last">Only diagram</h2>');
    assert.deepEqual(extractSections(html, options), [
      { headingPath: ['Parent', 'Child'], anchor: 'c', blocks: [{ type: 'text', text: 'text' }] },
      { headingPath: ['Parent', 'Types of things'], anchor: 'e', blocks: [] },
      { headingPath: ['Parent', 'Next'], anchor: 'n', blocks: [{ type: 'text', text: 'more' }] },
      { headingPath: ['Only diagram'], anchor: 'last', blocks: [] },
    ]);
  });

  it('reduces inlined data: images to their alt text and keeps normal images', () => {
    const html = article('<table><tr><th>Icon</th></tr><tr><td><img alt="Artwork-14.svg" src="data:image/png;base64,iVBORw0KGgo="></td></tr></table><p><img alt="Diagram" src="/developer-portal/img/d.png"></p>');
    const [section] = extractSections(html, options)!;
    assert.deepEqual(section!.blocks, [{ type: 'text', text: '| Icon |\n| - |\n| Artwork-14.svg |\n\n![Diagram](/img/d.png)' }]);
  });

  it('keeps every tab panel, hidden ones included, labelled by the tab', () => {
    const html = article(
      '<div class="tabs-container"><ul role="tablist" class="tabs"><li role="tab" aria-selected="true">Specific Layer</li><li role="tab">Fetch All Layers</li></ul>' +
        '<div class="margin-top--md"><div role="tabpanel"><p>one layer</p></div><div role="tabpanel" hidden=""><p>all layers</p>' +
        codeBlock('xml', ['<a>', '  <b/>', '</a>']) +
        '</div></div></div><p>after</p>',
    );
    const [section] = extractSections(html, options)!;
    assert.deepEqual(section!.blocks, [
      { type: 'text', text: 'one layer', tabs: ['Specific Layer'] },
      { type: 'text', text: 'all layers', tabs: ['Fetch All Layers'] },
      { type: 'code', language: 'xml', code: '<a>\n  <b/>\n</a>', tabs: ['Fetch All Layers'] },
      { type: 'text', text: 'after' },
    ]);
  });

  it('keeps the language, title, line breaks and blank lines of code blocks, and null for a fence without language', () => {
    const html = article(codeBlock('bash', ['curl -X POST \\', '  --data "{}"', '', 'echo done'], 'Request') + codeBlock(null, ['<URL>/x?a=1&b=2']));
    const [section] = extractSections(html, options)!;
    assert.deepEqual(section!.blocks, [
      { type: 'code', language: 'bash', code: 'curl -X POST \\\n  --data "{}"\n\necho done', title: 'Request' },
      { type: 'code', language: null, code: '<URL>/x?a=1&b=2' },
    ]);
  });

  it('renders admonitions, inline markup, lists and tables as Markdown and strips the baseUrl from links', () => {
    const html = article(
      '<div class="theme-admonition theme-admonition-info alert"><div class="admonitionHeading_x">info</div><div class="admonitionContent_x"><p>Mind the <code>token</code>.</p></div></div>' +
        '<p>See <a href="/developer-portal/docs/a/b#c">the page</a>, <a href="https://mapcolonies.github.io/developer-portal/docs/x">x</a> and <a href="https://example.com/">ext</a>. <strong>Bold</strong> &lt;TOKEN&gt;</p>' +
        '<ul><li>one</li><li>two<ul><li>nested</li></ul></li></ul>' +
        '<table><thead><tr><th>Name</th><th>Info</th></tr></thead><tbody><tr><td><code>a|b</code></td><td>x<br>y</td></tr></tbody></table>',
    );
    const [section] = extractSections(html, options)!;
    assert.deepEqual(section!.blocks, [
      {
        type: 'text',
        text: [
          '**Info:** Mind the `token`.',
          'See [the page](/docs/a/b#c), [x](/docs/x) and [ext](https://example.com/). **Bold** <TOKEN>',
          '- one\n- two\n  - nested',
          '| Name | Info |\n| - | - |\n| `a\\|b` | x<br>y |',
        ].join('\n\n'),
      },
    ]);
  });

  it('emits a code block inside a list item as its own block', () => {
    const html = article('<ul><li>run:' + codeBlock('sh', ['ls']) + '</li><li>done</li></ul>');
    const [section] = extractSections(html, options)!;
    assert.deepEqual(section!.blocks, [
      { type: 'text', text: '- run:' },
      { type: 'code', language: 'sh', code: 'ls' },
      { type: 'text', text: '- done' },
    ]);
  });

  it('continues the numbering of an ordered list split by a code block', () => {
    const html = article('<ol start="3"><li>a</li><li>run:' + codeBlock('sh', ['ls']) + '</li><li>c</li></ol>');
    const [section] = extractSections(html, options)!;
    assert.deepEqual(section!.blocks, [
      { type: 'text', text: '3. a\n4. run:' },
      { type: 'code', language: 'sh', code: 'ls' },
      { type: 'text', text: '5. c' },
    ]);
  });

  it('writes prose and alt text without Markdown escaping and escapes only pipes in table cells', () => {
    const html = article(
      '<p>Use <code>&lt;TOKEN&gt;</code> or &lt;HOST&gt; with snake_case *not* [x], 1 * 2 and # 3</p><p><img alt="elevated_terrain" src="/developer-portal/img/e.png"></p>' +
        '<table><thead><tr><th>a|b</th></tr></thead><tbody><tr><td><p>one</p><ul><li>x</li><li>y</li></ul></td></tr></tbody></table>',
    );
    const [section] = extractSections(html, options)!;
    assert.deepEqual(section!.blocks, [
      {
        type: 'text',
        text: 'Use `<TOKEN>` or <HOST> with snake_case *not* [x], 1 * 2 and # 3\n\n![elevated_terrain](/img/e.png)\n\n| a\\|b |\n| - |\n| one<br>• x<br>• y |',
      },
    ]);
  });

  it('renders details, headings in quotes as bold text, list items wrapped in inline tags, and drops empty emphasis', () => {
    const html = article(
      '<details><summary>Response</summary><div><p>body</p></div></details><blockquote><h3 id="q">Quoted</h3><p>said</p></blockquote>' +
        '<ul><i><li>a</li><li>b</li></i></ul><p><i></i>after</p>',
    );
    assert.deepEqual(extractSections(html, options), [{ headingPath: [], blocks: [{ type: 'text', text: '**Response**\n\nbody\n\n> **Quoted**\n>\n> said\n\n- a\n- b\n\nafter' }] }]);
  });

  it('renders a heading inside a list item as bold text in the list', () => {
    const html = article('<ul><li><h4 id="o">OSGB<a href="#o" class="hash-link">\u200b</a></h4><p>x</p></li><li>next</li></ul>');
    assert.deepEqual(extractSections(html, options), [{ headingPath: [], blocks: [{ type: 'text', text: '- **OSGB**\n  x\n- next' }] }]);
  });

  it('renders headings inside details and tab panels as bold text, so the text after the container stays in its section', () => {
    const html = article(
      '<h2 id="ex">Example</h2><details><summary>Request</summary><div><h5 id="rp">Response payload</h5><p>body</p></div></details>' +
        '<div class="tabs-container"><ul role="tablist"><li role="tab">One</li></ul><div><div role="tabpanel"><h3 id="t">In tab</h3><p>t</p></div></div></div><p>after</p>',
    );
    assert.deepEqual(extractSections(html, options), [
      {
        headingPath: ['Example'],
        anchor: 'ex',
        blocks: [
          { type: 'text', text: '**Request**\n\n**Response payload**\n\nbody' },
          { type: 'text', text: '**In tab**\n\nt', tabs: ['One'] },
          { type: 'text', text: 'after' },
        ],
      },
    ]);
  });

  it('renders a heading inside an admonition as bold text, so the text after the admonition stays in its section', () => {
    const html = article(
      '<h2 id="s">Setup</h2><div class="theme-admonition theme-admonition-info alert"><div class="admonitionHeading_x">info</div>' +
        '<div class="admonitionContent_x"><h3 id="in">Inside</h3><p>x</p></div></div><p>after</p>',
    );
    assert.deepEqual(extractSections(html, options), [{ headingPath: ['Setup'], anchor: 's', blocks: [{ type: 'text', text: '**Info:** **Inside**\n\nx\n\nafter' }] }]);
  });

  it('keeps text after a code block in its list item instead of starting a new item', () => {
    const html = article(
      '<ol start="3"><li>one</li><li>run:' + codeBlock('sh', ['ls']) + 'then check</li><li>c</li></ol>' + '<ul><li>a<ul><li>run:' + codeBlock('sh', ['pwd']) + 'after code</li><li>next</li></ul></li></ul>',
    );
    const [section] = extractSections(html, options)!;
    assert.deepEqual(section!.blocks, [
      { type: 'text', text: '3. one\n4. run:' },
      { type: 'code', language: 'sh', code: 'ls' },
      { type: 'text', text: 'then check\n5. c\n\n- a\n  - run:' },
      { type: 'code', language: 'sh', code: 'pwd' },
      { type: 'text', text: 'after code\n  - next' },
    ]);
  });

  it('leaves no stray list marker or quote prefix when a list item or quote starts with a code block or tab group', () => {
    const tabs = '<div class="tabs-container"><ul role="tablist"><li role="tab">One</li></ul><div><div role="tabpanel"><p>t</p></div></div></div>';
    const html = article(
      '<ol start="2"><li>a</li><li>' + codeBlock('sh', ['ls']) + 'after</li><li>c</li></ol>' + '<ul><li>' + tabs + '</li><li>d</li></ul>' + '<blockquote>' + codeBlock('sh', ['pwd']) + '<p>q</p></blockquote>',
    );
    const [section] = extractSections(html, options)!;
    assert.deepEqual(section!.blocks, [
      { type: 'text', text: '2. a' },
      { type: 'code', language: 'sh', code: 'ls' },
      { type: 'text', text: 'after\n4. c' },
      { type: 'text', text: 't', tabs: ['One'] },
      { type: 'text', text: '- d' },
      { type: 'code', language: 'sh', code: 'pwd' },
      { type: 'text', text: '> q' },
    ]);
  });

  it('keeps a line break followed by a number as text', () => {
    const html = article('<p>Version<br>1.</p>' + codeBlock('sh', ['ls']));
    const [section] = extractSections(html, options)!;
    assert.deepEqual(section!.blocks, [
      { type: 'text', text: 'Version\n1.' },
      { type: 'code', language: 'sh', code: 'ls' },
    ]);
  });

  it('skips a header H1 without text instead of failing', () => {
    const html = `<html><body><article><div class="theme-doc-markdown markdown"><header><h1 id="x"><a href="#x" class="hash-link">\u200b</a></h1></header><p>Intro</p></div></article></body></html>`;
    assert.deepEqual(extractSections(html, options), [{ headingPath: [], blocks: [{ type: 'text', text: 'Intro' }] }]);
  });

  it('escapes pipes in image alt text inside table cells', () => {
    const html = article('<table><tr><th>Image</th></tr><tr><td><img alt="a|b" src="/developer-portal/img/x.png"></td></tr></table>');
    const [section] = extractSections(html, options)!;
    assert.deepEqual(section!.blocks, [{ type: 'text', text: '| Image |\n| - |\n| ![a\\|b](/img/x.png) |' }]);
  });

  it('flattens a table inside a table cell to its own lines instead of adding rows to the outer table', () => {
    const html = article('<table><tr><th>Outer</th></tr><tr><td>x<table><tr><td>in1</td></tr><tr><td>in2</td></tr></table>z</td></tr><tr><td>y</td></tr></table>');
    const [section] = extractSections(html, options)!;
    assert.deepEqual(section!.blocks, [{ type: 'text', text: '| Outer |\n| - |\n| x<br>in1<br>in2<br>z |\n| y |' }]);
  });

  it('renders a definition list as a list of terms with their definitions', () => {
    const html = article('<dl><dt>Term</dt><dd>Definition</dd><dt>Other</dt><dd><p>One</p><p>Two</p></dd></dl>');
    const [section] = extractSections(html, options)!;
    assert.deepEqual(section!.blocks, [{ type: 'text', text: '- Term\n  Definition\n- Other\n  One\n  Two' }]);
  });

  it('fails on a lazy tab group, whose hidden panels are not in the HTML', () => {
    const html = article('<div class="tabs-container"><ul role="tablist"><li role="tab">A</li><li role="tab">B</li></ul><div role="tabpanel"><p>only A</p></div></div>');
    assert.throws(() => extractSections(html, options), /tab group "A \| B" has 1 panels in the HTML for 2 tabs/);
  });
});

describe('paths', () => {
  it('strips the baseUrl and the site origin', () => {
    assert.equal(stripBaseUrl('/developer-portal/docs/a', '/developer-portal/'), '/docs/a');
    assert.equal(stripBaseUrl('/developer-portal', '/developer-portal/'), '/');
    assert.equal(stripBaseUrl('/developer-portal#x', '/developer-portal/'), '/#x');
    assert.equal(stripBaseUrl('https://mapcolonies.github.io/developer-portal/docs/a?b=1', '/developer-portal/', 'https://mapcolonies.github.io'), '/docs/a?b=1');
    assert.equal(stripBaseUrl('/developer-portal-other/x', '/developer-portal/'), '/developer-portal-other/x');
    assert.equal(stripBaseUrl('/docs/a', '/'), '/docs/a');
    assert.equal(stripBaseUrl('https://mapcolonies.github.io/docs/a', '/', 'https://mapcolonies.github.io'), '/docs/a');
  });

  it('leaves a link to another path on the same host unchanged', () => {
    assert.equal(stripBaseUrl('https://mapcolonies.github.io/other-repo/x', '/developer-portal/', 'https://mapcolonies.github.io'), 'https://mapcolonies.github.io/other-repo/x');
  });

  it('normalizes routes', () => {
    assert.equal(normalizePath('docs/a/'), '/docs/a');
    assert.equal(normalizePath('/'), '/');
    assert.equal(normalizePath(''), '/');
    assert.equal(normalizePath('/docs/a'), '/docs/a');
  });
});

describe('corpus version', () => {
  const page = (path: string, text: string): CorpusPage => ({ path, title: path, sections: [{ headingPath: [], blocks: [{ type: 'text', text }] }] });
  const spec = { id: 's', title: 'S', path: '/s/api', specFile: '/openapi/s.yaml', spec: { openapi: '3.0.0', info: { title: 'S' } } };

  it('is stable across builds: generatedAt and key order do not matter', () => {
    const a = assembleCorpus([page('/a', 'x')], [spec], new Date('2026-01-01T00:00:00Z'));
    const b = assembleCorpus([page('/a', 'x')], [{ ...spec, spec: { info: { title: 'S' }, openapi: '3.0.0' } }], new Date('2026-02-02T00:00:00Z'));
    assert.match(a.version, /^[0-9a-f]{64}$/);
    assert.equal(a.version, b.version);
    assert.notEqual(a.generatedAt, b.generatedAt);
  });

  it('changes when a page or a spec changes', () => {
    const base = assembleCorpus([page('/a', 'x')], [spec], new Date()).version;
    assert.notEqual(base, assembleCorpus([page('/a', 'x!')], [spec], new Date()).version);
    assert.notEqual(base, assembleCorpus([page('/a', 'x')], [{ ...spec, title: 'T' }], new Date()).version);
    assert.notEqual(base, assembleCorpus([page('/a', 'x'), page('/b', 'y')], [spec], new Date()).version);
  });

  it('sorts pages by path and specs by id', () => {
    const corpus = assembleCorpus([page('/b', 'x'), page('/a', 'x')], [{ ...spec, id: 'z' }, spec], new Date());
    assert.deepEqual(corpus.pages.map((p) => p.path), ['/a', '/b']);
    assert.deepEqual(corpus.openapi.map((s) => s.id), ['s', 'z']);
    assert.equal(corpus.version, computeVersion(corpus.pages, corpus.openapi));
  });

  it('serializes canonically', () => {
    assert.equal(canonicalJson({ b: [{ d: 1, c: 2 }], a: null }), '{"a":null,"b":[{"c":2,"d":1}]}');
  });
});

function tempSite(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'azimuth-corpus-'));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeFile(root: string, relative: string, content: string): void {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const SPEC = { openapi: '3.0.0', info: { title: 'Elevation API', version: '1.0.0' }, paths: {} };
const redoc = (spec: unknown, route: unknown = '/developer-portal/docs/dem/api', bundle: unknown = SPEC) => ({ name: REDOC_PLUGIN_NAME, options: { spec, route }, content: { bundle } });

describe('loadOpenApiSpecs', () => {
  it('maps a spec under a static directory to its served path, strips the baseUrl from the route and keeps the loaded document', () => {
    const specs = loadOpenApiSpecs([redoc('static/openapi/dem/elevation-openapi.yaml'), { name: 'other-plugin', options: {} }], '/site', ['static'], '/developer-portal/');
    assert.deepEqual(specs, [
      {
        id: 'elevation-openapi',
        title: 'Elevation API',
        path: '/docs/dem/api',
        specFile: '/openapi/dem/elevation-openapi.yaml',
        spec: SPEC,
      },
    ]);
  });

  it('rejects a remote spec, a duplicate id, a spec outside the static directories and an entry without spec or route', () => {
    const load = (plugins: ReturnType<typeof redoc>[]) => () => loadOpenApiSpecs(plugins, '/site', ['static'], '/developer-portal/');
    assert.throws(load([redoc('https://example.com/spec.yaml')]), /remote OpenAPI spec/);
    assert.throws(load([redoc('static/a/spec.yaml'), redoc('static/b/spec.yaml')]), /share the id "spec"/);
    assert.throws(load([redoc('specs/outside.yaml')]), /not inside a static directory/);
    assert.throws(load([redoc(undefined)]), /without a string "spec" and "route"/);
  });

  it('rejects an entry without a loaded document and a document without info.title', () => {
    const load = (plugin: RedocPluginLike) => () => loadOpenApiSpecs([plugin], '/site', ['static'], '/');
    assert.throws(load({ name: REDOC_PLUGIN_NAME, options: { spec: 'static/spec.yaml', route: '/api' } }), /redocusaurus loaded no OpenAPI document for static\/spec\.yaml/);
    assert.throws(load(redoc('static/spec.yaml', '/api', { openapi: '3.0.0', info: {} })), /has no info.title/);
  });
});

describe('postBuild', () => {
  const doc = (permalink: string, extra: Record<string, unknown> = {}) => ({ title: 'Title', permalink, frontMatter: {}, ...extra });

  async function build(docs: ReturnType<typeof doc>[], requiredContent: RequiredContent[] = [], trailingSlash?: boolean): Promise<AzimuthCorpus> {
    return runPostBuild(docs, { [trailingSlash === false ? 'docs/a.html' : 'docs/a/index.html']: article('<p>Page A</p>') }, { requiredContent }, trailingSlash);
  }

  async function runPostBuild(
    docs: ReturnType<typeof doc>[],
    files: Record<string, string>,
    pluginOptions?: AzimuthCorpusOptions,
    trailingSlash?: boolean,
  ): Promise<AzimuthCorpus> {
    const site = tempSite();
    const outDir = path.join(site, 'build');
    for (const [file, html] of Object.entries(files)) {
      writeFile(outDir, file, html);
    }
    const props = {
      outDir,
      siteDir: site,
      baseUrl: '/developer-portal/',
      siteConfig: { url: 'https://mapcolonies.github.io', staticDirectories: ['static'], trailingSlash },
      plugins: [
        { name: 'docusaurus-plugin-content-docs', content: { loadedVersions: [{ docs }] } },
        redoc('static/openapi/elevation-openapi.yaml', '/docs/dem/api'),
      ],
    } as unknown as Parameters<NonNullable<Plugin['postBuild']>>[0];
    await azimuthCorpusPlugin({} as LoadContext, pluginOptions).postBuild!(props);
    return JSON.parse(fs.readFileSync(path.join(outDir, CORPUS_FILE_NAME), 'utf8')) as AzimuthCorpus;
  }

  it('writes the listed pages with their description and the OpenAPI specs, skipping draft and unlisted docs', async () => {
    const corpus = await build([
      doc('/developer-portal/docs/a/', { frontMatter: { description: '  About A  ' } }),
      doc('/developer-portal/docs/draft', { draft: true }),
      doc('/developer-portal/docs/unlisted', { unlisted: true }),
    ]);
    assert.equal(corpus.schemaVersion, 1);
    assert.deepEqual(corpus.pages, [{ path: '/docs/a', title: 'Title', description: 'About A', sections: [{ headingPath: [], blocks: [{ type: 'text', text: 'Page A' }] }] }]);
    assert.deepEqual(
      corpus.openapi.map(({ id, path: route, specFile }) => ({ id, path: route, specFile })),
      [{ id: 'elevation-openapi', path: '/docs/dem/api', specFile: '/openapi/elevation-openapi.yaml' }],
    );
  });

  it('reads the page from <path>.html when trailingSlash is false', async () => {
    const corpus = await build([doc('/developer-portal/docs/a')], [], false);
    assert.deepEqual(corpus.pages.map((page) => page.path), ['/docs/a']);
  });

  it('fails when a listed doc has no built HTML', async () => {
    await assert.rejects(build([doc('/developer-portal/docs/missing')]), /Expected output HTML file to be found at .*docs\/missing\/index\.html for permalink \/docs\/missing/);
  });

  it('fails when known content is missing from the corpus', async () => {
    await build([doc('/developer-portal/docs/a/')], [{ path: '/docs/a', text: 'Page A' }]);
    await assert.rejects(build([doc('/developer-portal/docs/a/')], [{ path: '/docs/a', text: 'Page B' }]), /known content is missing from the corpus: "Page B" on \/docs\/a/);
  });

  it('checks REQUIRED_CONTENT when no requiredContent option is given', async () => {
    const raster = '/docs/MapColonies/Raster/Guides/raster-getting-started';
    const threeD = '/docs/MapColonies/3D/Guides/3d-getting-started';
    const fetchAllTab = (content: string) =>
      article(
        '<div class="tabs-container"><ul role="tablist" class="tabs"><li role="tab" aria-selected="true">Specific Layer</li><li role="tab">Fetch All Layers (Pagination)</li></ul>' +
          `<div class="margin-top--md"><div role="tabpanel"><p>one layer</p></div><div role="tabpanel" hidden=""><p>${escapeHtml(content)}</p></div></div></div>`,
      );
    const run = (rasterContent: string) =>
      runPostBuild([doc(`/developer-portal${raster}/`), doc(`/developer-portal${threeD}/`)], {
        [`${raster}/index.html`]: fetchAllTab(rasterContent),
        [`${threeD}/index.html`]: fetchAllTab('<csw:GetRecords maxRecords="200">'),
      });

    await run('You can enquire all raster products');
    await assert.rejects(run('another sentence'), (error: Error) => {
      assert.match(error.message, /known content is missing from the corpus: "You can enquire all raster products" on \/docs\/MapColonies\/Raster\/Guides\/raster-getting-started in tab/);
      assert.doesNotMatch(error.message, /3d-getting-started/);
      return true;
    });
  });
});

describe('findMissingContent', () => {
  const corpus = assembleCorpus(
    [
      {
        path: '/docs/a',
        title: 'A',
        sections: [{ headingPath: [], blocks: [{ type: 'text', text: 'visible' }, { type: 'code', language: 'xml', code: '<all/>', tabs: ['Fetch All'] }] }],
      },
    ],
    [],
    new Date(),
  );

  it('finds text and code, inside the named tab when one is given', () => {
    assert.deepEqual(findMissingContent(corpus, [{ path: '/docs/a', text: 'visible' }, { path: '/docs/a', tab: 'Fetch All', text: '<all/>' }]), []);
  });

  it('reports content on a missing page, outside the named tab, or absent', () => {
    assert.deepEqual(
      findMissingContent(corpus, [
        { path: '/docs/b', text: 'visible' },
        { path: '/docs/a', tab: 'Fetch All', text: 'visible' },
        { path: '/docs/a', text: 'gone' },
      ]),
      ['"visible" on /docs/b', '"visible" on /docs/a in tab "Fetch All"', '"gone" on /docs/a'],
    );
  });
});
