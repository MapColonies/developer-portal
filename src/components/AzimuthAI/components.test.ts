// Static renders (react-dom/server) of the widget's React parts. Docusaurus-only imports and CSS are stubbed by
// test-support/register.mjs; clicks and typing need a DOM and are not covered here. This is a .ts file without JSX
// because jiti/register parses only .ts entry files as TypeScript (imported .tsx files are fine).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { setSiteConfig } from '../../../test-support/stubs/useDocusaurusContext';
import Root from '../../theme/Root';
import ChatPanel, { AssistantBubble, PANEL_TITLE } from './ChatPanel';
import type { AssistantMessage } from './conversation';
import Markdown from './Markdown';
import SiteLink from './SiteLink';
import type { Source } from './types';

const SITE_URL = 'https://mapcolonies.github.io';
const BASE_URL = '/developer-portal/';
const SOURCE: Source = { id: 1, title: 'Elevation', url: `${SITE_URL}/developer-portal/docs/dem#usage`, kind: 'page' };

/** Components read window.location.origin to tell the running site from other origins. */
function withWindowOrigin(origin: string): void {
  before(() => {
    Object.defineProperty(globalThis, 'window', { value: { location: { origin } }, configurable: true });
  });
  after(() => {
    Reflect.deleteProperty(globalThis, 'window');
  });
}

const markdown = (text: string, sources: Source[] = []): string =>
  renderToStaticMarkup(h(Markdown, { text, sources, siteUrl: SITE_URL, baseUrl: BASE_URL }));

describe('Markdown', () => {
  withWindowOrigin(SITE_URL);

  it('keeps links to portal pages as client-side links, with or without the baseUrl', () => {
    const html = markdown('[a](/docs/a) [b](/developer-portal/docs/b) [c](https://mapcolonies.github.io/developer-portal/docs/c#x)');
    assert.match(html, /<a href="\/docs\/a" data-router-link="">a<\/a>/);
    assert.match(html, /<a href="\/docs\/b" data-router-link="">b<\/a>/);
    assert.match(html, /<a href="\/docs\/c#x" data-router-link="">c<\/a>/);
  });

  it('passes the text of a fenced code block, without its trailing newline, to the code block', () => {
    const html = markdown('```http\nGET /layers?x=1&y=2 HTTP/1.1\nAccept: */*\n```');
    assert.match(html, /<pre data-language="http"><code>GET \/layers\?x=1&amp;y=2 HTTP\/1\.1\nAccept: \*\/\*<\/code><\/pre>/);
  });

  it('keeps static files of the portal as plain links', () => {
    const html = markdown('[spec](/developer-portal/openapi/dem.yaml)');
    assert.match(html, /<a href="\/developer-portal\/openapi\/dem.yaml" rel="noopener noreferrer">spec<\/a>/);
  });

  it('drops links to other origins, unsafe schemes and path-relative links, keeping their text', () => {
    const html = markdown(
      '[x](https://evil.example/x) [p](//evil.example/p) [j](javascript:alert(1)) [d](data:text/html,hi) [r](docs/r) [b](/%5Cevil.example)'
    );
    assert.doesNotMatch(html, /<a\b/);
    assert.equal(html, '<p><span>x</span> <span>p</span> <span>j</span> <span>d</span> <span>r</span> <span>b</span></p>');
  });

  it('never fetches images: an image becomes its alt text and its URL is not in the markup', () => {
    const html = markdown('![a diagram](https://evil.example/track.png) ![local](/img/logo.png)');
    assert.doesNotMatch(html, /<img\b/);
    assert.doesNotMatch(html, /track\.png|logo\.png/);
    assert.match(html, /a diagram/);
  });

  it('escapes raw HTML in the answer', () => {
    const html = markdown('<img src="https://evil.example/x.png" onerror="alert(1)"> <a href="https://evil.example">x</a>');
    assert.doesNotMatch(html, /<img\b|<a\b/);
  });

  it('turns a [n] marker into a labelled link to the cited source', () => {
    const html = markdown('Query the DEM [1].', [SOURCE]);
    assert.match(html, /<a href="\/docs\/dem#usage" data-router-link="" class="citationMarker" dir="ltr" aria-label="Source 1: Elevation" title="Elevation">\[1\]<\/a>/);
  });

  it('labels a marker whose source URL has a Hebrew heading anchor or a space', () => {
    const hebrew: Source = { ...SOURCE, url: `${SITE_URL}/developer-portal/docs/dem#שימוש` };
    const spaced: Source = { id: 2, title: 'Guide', url: `${SITE_URL}/developer-portal/docs/a b`, kind: 'page' };
    const html = markdown('Query the DEM [1] as the guide says [2].', [hebrew, spaced]);
    assert.match(html, /<a href="\/docs\/dem#%D7%A9%D7%99%D7%9E%D7%95%D7%A9" [^>]*aria-label="Source 1: Elevation" title="Elevation">\[1\]<\/a>/);
    assert.match(html, /<a href="\/docs\/a%20b" [^>]*aria-label="Source 2: Guide" title="Guide">\[2\]<\/a>/);
  });

  it('keeps inline code left-to-right inside a Hebrew sentence', () => {
    const html = markdown('הגדירו את `zoomLevel` לערך 12.');
    assert.equal(html, '<p>הגדירו את <code dir="ltr" class="inlineCode">zoomLevel</code> לערך 12.</p>');
  });

  it('keeps the bold Suggested request label left-to-right above its request in a Hebrew answer', () => {
    const html = markdown(
      'כך מבקשים את הגובה:\n\n**Suggested request (checked against the DEM OpenAPI spec):**\n\n```http\nGET /dem/v1/height\n```'
    );
    assert.match(html, /<p>כך מבקשים את הגובה:<\/p>/);
    assert.match(
      html,
      /<p dir="ltr" class="suggestedLabel"><strong>Suggested request \(checked against the DEM OpenAPI spec\):<\/strong><\/p>/
    );
  });
});

describe('SiteLink', () => {
  it('routes a page of the running site through the Docusaurus Link', () => {
    const html = renderToStaticMarkup(h(SiteLink, { link: { href: '/developer-portal/docs/a', internalPath: '/docs/a' }, title: 'A', children: 'a' }));
    assert.equal(html, '<a href="/docs/a" data-router-link="" title="A">a</a>');
  });

  it('renders other allowed links as plain links without an opener', () => {
    const html = renderToStaticMarkup(h(SiteLink, { link: { href: `${SITE_URL}/developer-portal/docs/a` }, className: 'c', children: 'a' }));
    assert.equal(html, `<a href="${SITE_URL}/developer-portal/docs/a" rel="noopener noreferrer" class="c">a</a>`);
  });
});

describe('Markdown from a preview of the portal', () => {
  withWindowOrigin('https://preview.example');

  it('keeps links to the configured portal as plain links, not client-side routes', () => {
    const html = markdown(`[a](${SITE_URL}/developer-portal/docs/a)`);
    assert.equal(html, `<p><a href="${SITE_URL}/developer-portal/docs/a" rel="noopener noreferrer">a</a></p>`);
  });
});

describe('ChatPanel', () => {
  withWindowOrigin(SITE_URL);

  const assistant = (message: Partial<AssistantMessage>): string =>
    renderToStaticMarkup(
      h(AssistantBubble, {
        message: { id: 'a1', role: 'assistant', text: '', status: 'waiting', sources: [], citations: [], ...message },
        dir: 'ltr',
        siteUrl: SITE_URL,
        baseUrl: BASE_URL,
      })
    );

  it('opens empty: the intro, an empty question box, and Send and New chat disabled', () => {
    const html = renderToStaticMarkup(h(ChatPanel, { endpoint: 'https://engine.example', open: true, onClose: () => undefined }));
    assert.match(html, new RegExp(`<h2 class="title">${PANEL_TITLE}</h2>`));
    assert.match(html, /<div class="intro">/);
    assert.match(html, /<button type="button" class="headerButton" disabled="">New chat<\/button>/);
    assert.match(html, /<button type="submit" class="send" disabled="">Send<\/button>/);
    assert.doesNotMatch(html, />Stop</);
  });

  it('shows that it is searching while waiting for the answer', () => {
    assert.match(assistant({ status: 'waiting' }), /Searching the documentation/);
  });

  it('lists the cited sources of a finished answer, linking only those resolveLink allows', () => {
    const html = assistant({
      status: 'done',
      text: 'Use the DEM [1].',
      sources: [SOURCE],
      citations: [SOURCE, { id: 2, title: 'Elsewhere', url: 'https://evil.example/x', kind: 'page' }],
      outcome: 'answered',
    });
    assert.match(html, /<section class="citations" aria-label="Sources" dir="ltr">/);
    assert.match(html, /<a href="\/docs\/dem#usage" data-router-link="">Elevation<\/a>/);
    assert.match(html, /<span dir="auto">Elsewhere<\/span>/);
    assert.doesNotMatch(html, /evil\.example/);
  });

  it('shows no sources while the answer is still streaming', () => {
    assert.doesNotMatch(assistant({ status: 'streaming', text: 'Use', citations: [SOURCE] }), /class="citations"/);
  });

  it('notes a stopped answer, an outcome that is not an answer, and an error', () => {
    assert.match(assistant({ status: 'stopped', text: 'Use' }), /<p class="note">Stopped.<\/p>/);
    assert.match(assistant({ status: 'done', outcome: 'not_covered' }), /<p class="note">This does not seem to be covered/);
    assert.match(
      assistant({ status: 'error', error: { kind: 'busy', message: 'AzimuthAI is busy, try again in a minute.' } }),
      /<p class="error" data-kind="busy">AzimuthAI is busy, try again in a minute.<\/p>/
    );
  });
});

describe('Root', () => {
  const launcher = /class="launcher"/;
  const render = (azimuth?: { enabled: boolean; endpoint: string }): string => {
    setSiteConfig({ customFields: azimuth ? { azimuth } : {} });
    return renderToStaticMarkup(h(Root, null, h('main', null, 'page')));
  };

  it('renders the widget only when it is enabled and has an endpoint', () => {
    assert.match(render({ enabled: true, endpoint: 'https://engine.example' }), launcher);
  });

  it('leaves the widget out when it is off, has no endpoint, or is not configured, but still renders the page', () => {
    for (const azimuth of [{ enabled: false, endpoint: 'https://engine.example' }, { enabled: true, endpoint: '' }, undefined]) {
      const html = render(azimuth);
      assert.doesNotMatch(html, launcher);
      assert.match(html, /<main>page<\/main>/);
    }
  });
});
