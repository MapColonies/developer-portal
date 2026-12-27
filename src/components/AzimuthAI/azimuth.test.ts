// Run with `npm test`. Covers the widget's pure logic: chat event parsing, link allow-list, citation markers, error mapping,
// conversation state, and the fetch/stream plumbing (with a fake fetch). The React components are in components.test.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chatUrl, ChatRequestError, streamChat } from './api';
import { linkCitationMarkers } from './citations';
import {
  ask,
  conversationReducer,
  NEW_CONVERSATION,
  type AssistantMessage,
  type ChatMessage,
  type Conversation,
  type ConversationAction,
} from './conversation';
import { chatDirections, detectDirection, detectMessageDirection, proseOf, type TextDirection } from './direction';
import { errorFromHttp, errorFromStreamEvent, formatWait, noteForMessage, outcomeNote, parseRetryAfter } from './errors';
import { DEFAULT_MAX_QUESTION_CHARS, questionLength, resolveMaxQuestionChars } from './limits';
import { isSuggestedRequestLabel } from './suggested';
import { buildAllowedOrigins, isSiteRelative, resolveLink, type LinkContext } from './links';
import { createLocation, createPath } from 'history';
import { parseChatEvent } from './sse';
import type { ChatEvent, Source } from './types';

const sse = (event: string, data: unknown): string => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

const SOURCE: Source = { id: 1, title: 'Elevation', section: 'Usage > Query', url: 'https://mapcolonies.github.io/developer-portal/docs/dem#usage', kind: 'page' };
const SOURCE_2: Source = { id: 2, title: 'API', url: 'https://mapcolonies.github.io/developer-portal/docs/api', kind: 'openapi' };

describe('parseChatEvent', () => {
  it('maps the four contract events', () => {
    assert.deepEqual(parseChatEvent({ event: 'sources', data: JSON.stringify({ conversationId: 'c', messageId: 'm', sources: [SOURCE] }) }), {
      type: 'sources',
      conversationId: 'c',
      messageId: 'm',
      sources: [SOURCE],
    });
    assert.deepEqual(parseChatEvent({ event: 'text', data: '{"delta":"é"}' }), { type: 'text', delta: 'é' });
    assert.deepEqual(parseChatEvent({ event: 'done', data: JSON.stringify({ conversationId: 'c', messageId: 'm', citations: [SOURCE], outcome: 'answered' }) }), {
      type: 'done',
      conversationId: 'c',
      messageId: 'm',
      citations: [SOURCE],
      outcome: 'answered',
    });
    assert.deepEqual(parseChatEvent({ event: 'error', data: '{"code":"internal","message":"boom"}' }), { type: 'error', code: 'internal', message: 'boom' });
  });

  it('returns null for unknown events, bad JSON and payloads that break the contract', () => {
    assert.equal(parseChatEvent({ event: 'weird', data: '{}' }), null);
    assert.equal(parseChatEvent({ event: 'text', data: '{nope' }), null);
    assert.equal(parseChatEvent({ event: 'text', data: '{"delta":3}' }), null);
    assert.equal(parseChatEvent({ event: 'text', data: '[]' }), null);
    assert.equal(parseChatEvent({ event: 'done', data: JSON.stringify({ conversationId: 'c', messageId: 'm', citations: [], outcome: 'bogus' }) }), null);
    assert.equal(parseChatEvent({ event: 'sources', data: JSON.stringify({ conversationId: 'c', messageId: 'm', sources: [{ id: 'x' }] }) }), null);
  });

  it('defaults an unknown source kind to page', () => {
    const event = parseChatEvent({ event: 'sources', data: JSON.stringify({ conversationId: 'c', messageId: 'm', sources: [{ ...SOURCE, kind: 'new_kind' }] }) });
    assert.equal(event?.type === 'sources' && event.sources[0].kind, 'page');
  });
});

describe('link allow-list', () => {
  const context: LinkContext = {
    allowedOrigins: buildAllowedOrigins('https://mapcolonies.github.io', 'http://localhost:3000'),
    locationOrigin: 'http://localhost:3000',
    baseUrl: '/developer-portal/',
  };

  it('builds the allowed origins from the site URL and the page origin', () => {
    assert.deepEqual(buildAllowedOrigins('https://mapcolonies.github.io/', 'https://mapcolonies.github.io'), ['https://mapcolonies.github.io']);
    assert.deepEqual(buildAllowedOrigins('not a url', undefined), []);
  });

  it('allows the portal origin and the page origin', () => {
    assert.equal(resolveLink('https://mapcolonies.github.io/developer-portal/docs/x#y', context)?.href, 'https://mapcolonies.github.io/developer-portal/docs/x#y');
    assert.equal(resolveLink('http://localhost:3000/docs/x', context)?.href, '/developer-portal/docs/x');
  });

  it('allows site-relative links', () => {
    assert.deepEqual(resolveLink('/developer-portal/docs/x?a=1#y', context), { href: '/developer-portal/docs/x?a=1#y', internalPath: '/docs/x?a=1#y' });
  });

  it('treats portal links without the baseUrl, as the Corpus stores them, as pages of the site', () => {
    assert.deepEqual(resolveLink('/docs/MapColonies/authentication', context), {
      href: '/developer-portal/docs/MapColonies/authentication',
      internalPath: '/docs/MapColonies/authentication',
    });
    assert.deepEqual(resolveLink('/docs/x', { ...context, baseUrl: '/' }), { href: '/docs/x', internalPath: '/docs/x' });
    assert.deepEqual(resolveLink('/docs/x#a', { ...context, baseUrl: '/developer-portal' }), { href: '/developer-portal/docs/x#a', internalPath: '/docs/x#a' });
  });

  it('never produces a protocol-relative internal path from repeated slashes', () => {
    const rootContext = { ...context, baseUrl: '/' };
    for (const [href, ctx] of [
      ['/developer-portal//evil.example/x', context],
      ['/developer-portal///evil.example/x', context],
      ['http://localhost:3000/developer-portal//evil.example/x', context],
      ['/developer-portal/..//evil.example/x', context],
      ['/docs/..//evil.example/x', context],
      ['/.//evil.example/x', context],
      ['http://localhost:3000//evil.example/x', rootContext],
      ['http://localhost:3000///evil.example/x', rootContext],
    ] as const) {
      const link = resolveLink(href, ctx);
      assert.ok(link, href);
      assert.ok(link.internalPath !== undefined && /^\/(?![/\\])/.test(link.internalPath), `${href} -> ${link.internalPath}`);
      assert.ok(!link.href.startsWith('//'), `${href} -> ${link.href}`);
    }
    assert.equal(resolveLink('/developer-portal//evil.example/x', context)?.internalPath, '/evil.example/x');
    assert.equal(resolveLink('http://localhost:3000//evil.example/x', { ...context, baseUrl: '/' })?.internalPath, '/evil.example/x');
  });

  it('rejects paths that become unsafe once percent-decoded (history runs decodeURI on <Link to>)', () => {
    const origin = 'http://localhost:3000';
    for (const ctx of [{ ...context, baseUrl: '/' }, context]) {
      for (const href of [
        '/%5Cevil.example/x',
        '/%5c%5cevil.example/x',
        '/%09/evil.example/x',
        '/%0a/evil.example/x',
        '/%00evil.example',
        '/%255Cevil.example/x', // double-encoded
        '/docs/%5C..%5Cevil.example',
        `${origin}/%5Cevil.example/d`,
        '/developer-portal/%5Cevil.example/x',
        '/%C2%80/evil.example/x',
      ]) {
        assert.equal(resolveLink(href, ctx), null, `${ctx.baseUrl} ${href}`);
      }
    }
  });

  it('rejects double-encoded dot segments that would climb out of the baseUrl once decoded', () => {
    const origin = 'http://localhost:3000';
    for (const ctx of [{ ...context, baseUrl: '/' }, context]) {
      for (const href of [
        '/%252e%252e/x',
        '/%252E%252E/x',
        '/%252e%252e/%252e%252e/x',
        '/docs/%252e%252e/%252e%252e/x',
        '/docs/%252e/x',
        '/%252e./x',
        '/.%252e/x',
        '/developer-portal/%252e%252e/x',
        '/%25252e%25252e/x', // triple-encoded
        `${origin}/%252e%252e/x`,
        `${origin}/developer-portal/%252e%252e/x`,
      ]) {
        assert.equal(resolveLink(href, ctx), null, `${ctx.baseUrl} ${href}`);
      }
    }
  });

  it('resolves single-encoded dot segments in the URL parser, so they never reach the router', () => {
    for (const ctx of [{ ...context, baseUrl: '/' }, context]) {
      assert.equal(resolveLink('/%2e%2e/x', ctx)?.internalPath, '/x', ctx.baseUrl);
      assert.equal(resolveLink('/docs/%2E/x', ctx)?.internalPath, '/docs/x', ctx.baseUrl);
    }
  });

  it('still allows dots that are not whole path segments', () => {
    for (const ctx of [{ ...context, baseUrl: '/' }, context]) {
      for (const href of ['/docs/v1.2/x', '/docs/a..b/x', '/docs/.hidden/x', '/docs/x.', '/docs/x?next=..#a.b']) {
        assert.ok(resolveLink(href, ctx), `${ctx.baseUrl} ${href}`);
      }
    }
  });

  it('keeps every allowed link on the origin after the rendering <Link> decodes it', () => {
    const origin = 'http://localhost:3000';
    const hrefs = ['/docs/x', '/docs/a%20b', '/docs/x?q=%5C#%5C', '/developer-portal//evil.example/x', '/docs/%E2%9C%93', '/docs/x%2Fy', `${origin}//evil.example/x`];
    for (const baseUrl of ['/', '/developer-portal/']) {
      for (const href of hrefs) {
        const link = resolveLink(href, { ...context, baseUrl });
        assert.ok(link, `${baseUrl} ${href}`);
        if (link.internalPath === undefined) {
          continue;
        }
        // what Docusaurus <Link> + react-router do: prefix the baseUrl, createLocation (decodeURI), createPath
        const rendered = createPath(createLocation(`${baseUrl}${link.internalPath.slice(1)}`));
        assert.equal(new URL(rendered, origin).origin, origin, `${baseUrl} ${href} -> ${rendered}`);
      }
    }
  });

  it('renders files that are not routes as plain links', () => {
    assert.deepEqual(resolveLink('/developer-portal/openapi/dem/elevation-openapi.yaml', context), { href: '/developer-portal/openapi/dem/elevation-openapi.yaml' });
    assert.deepEqual(resolveLink('/azimuth-corpus.json', context), { href: '/developer-portal/azimuth-corpus.json' });
    assert.equal(resolveLink('/docs/v1.2/x', context)?.internalPath, '/docs/v1.2/x');
  });

  it('offers client-side routing only for pages of the running site under the base URL', () => {
    assert.equal(resolveLink('https://mapcolonies.github.io/developer-portal/docs/x', context)?.internalPath, undefined);
    assert.equal(resolveLink('https://mapcolonies.github.io/developer-portal/docs/x', context)?.href, 'https://mapcolonies.github.io/developer-portal/docs/x');
    assert.equal(resolveLink('http://localhost:3000/developer-portal/docs/x#a', context)?.internalPath, '/docs/x#a');
    assert.equal(resolveLink('http://localhost:3000/developer-portal', context)?.internalPath, '/');
  });

  it('rejects other origins, lookalikes and non-http schemes', () => {
    for (const href of [
      'https://evil.example/x',
      'https://mapcolonies.github.io.evil.example/x',
      'https://mapcolonies.github.io@evil.example/x',
      'http://mapcolonies.github.io/x', // same host, different scheme = different origin
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'mailto:a@b.c',
      '//evil.example/x',
      '/\\evil.example/x',
      '\\\\evil.example/x',
      ' https://mapcolonies.github.io/x',
      'java\tscript:alert(1)',
      'docs/relative',
      '#anchor',
      '',
      undefined,
    ]) {
      assert.equal(resolveLink(href, context), null, String(href));
    }
  });

  it('classifies site-relative paths', () => {
    assert.equal(isSiteRelative('/docs'), true);
    assert.equal(isSiteRelative('//docs'), false);
    assert.equal(isSiteRelative('docs'), false);
  });
});

describe('linkCitationMarkers', () => {
  const sources = [SOURCE, SOURCE_2];

  it('links known markers to their source', () => {
    assert.equal(
      linkCitationMarkers('Use the elevation API [1] and its spec [2].', sources),
      `Use the elevation API [\\[1\\]](<${SOURCE.url}>) and its spec [\\[2\\]](<${SOURCE_2.url}>).`
    );
  });

  it('converts adjacent markers and leaves unknown numbers alone', () => {
    assert.equal(linkCitationMarkers('x [1][2] y [3]', sources), `x [\\[1\\]](<${SOURCE.url}>)[\\[2\\]](<${SOURCE_2.url}>) y [3]`);
  });

  it('leaves code, existing links, escapes and images alone', () => {
    const text = ['inline `a[1]` here', '```js', 'const x = a[1];', '```', '[1](https://x.example) \\[1] ![1](img.png)', '~~~', 'b[2]', '~~~'].join('\n');
    assert.equal(linkCitationMarkers(text, sources), text);
  });

  it('keeps going after a fence closes and handles longer fences', () => {
    const text = ['````', '```', 'a[1]', '```', '````', 'after [1]'].join('\n');
    assert.equal(linkCitationMarkers(text, sources), ['````', '```', 'a[1]', '```', '````', `after [\\[1\\]](<${SOURCE.url}>)`].join('\n'));
  });

  it('is a no-op without sources and does not touch a half-streamed marker', () => {
    assert.equal(linkCitationMarkers('see [1]', []), 'see [1]');
    assert.equal(linkCitationMarkers('see [', sources), 'see [');
    assert.equal(linkCitationMarkers('see [1', sources), 'see [1');
  });

  it('leaves an index right after a word alone', () => {
    const text = 'Set x to values[1] first, then rows_2[2] and a9[1].';
    assert.equal(linkCitationMarkers(text, sources), text);
  });

  it('still links markers after punctuation, a space, another marker or Hebrew text', () => {
    const one = `[\\[1\\]](<${SOURCE.url}>)`;
    const two = `[\\[2\\]](<${SOURCE_2.url}>)`;
    assert.equal(linkCitationMarkers('Done.[1] Next [2]', sources), `Done.${one} Next ${two}`);
    assert.equal(linkCitationMarkers('(see [1])[2]', sources), `(see ${one})${two}`);
    assert.equal(linkCitationMarkers('[1] first', sources), `${one} first`);
    assert.equal(linkCitationMarkers('השתמשו בגובה[1]', sources), `השתמשו בגובה${one}`);
  });

  it('leaves a marker inside a link label alone, so the outer link survives', () => {
    const text = 'Read [the guide [1]](https://docs.example/b) and [nested [x] [2]](/docs/api).';
    assert.equal(linkCitationMarkers(text, sources), text);
  });

  it('leaves a marker alone in a link label that has inline code or wraps onto the next line', () => {
    const code = 'Read [the `x` guide [1]](https://docs.example/b).';
    assert.equal(linkCitationMarkers(code, sources), code);
    const wrapped = 'Read [the long\nguide [1]](https://docs.example/b) and [more\n[2]](/docs/api).';
    assert.equal(linkCitationMarkers(wrapped, sources), wrapped);
  });

  it('does not carry a bracket across a paragraph break or out of inline code', () => {
    const one = `[\\[1\\]](<${SOURCE.url}>)`;
    assert.equal(linkCitationMarkers('a [note\n\nsee [1] then](x)', sources), `a [note\n\nsee ${one} then](x)`);
    assert.equal(linkCitationMarkers('Use `a[` then [1] and `](x)`.', sources), `Use \`a[\` then ${one} and \`](x)\`.`);
  });

  it('closes a code span only with a backtick run as long as the opening one', () => {
    const one = `[\\[1\\]](<${SOURCE.url}>)`;
    const text = 'Use `` a ` [1] `` here.';
    assert.equal(linkCitationMarkers(text, sources), text);
    assert.equal(linkCitationMarkers('Use `` a ` b `` and [1].', sources), `Use \`\` a \` b \`\` and ${one}.`);
  });

  it('does not pair a backtick or bracket across list items, headings, table rows or quotes', () => {
    const one = `[\\[1\\]](<${SOURCE.url}>)`;
    const list = '- press ` to open\n- run `see [1]` now';
    assert.equal(linkCitationMarkers(list, sources), list);
    const ordered = '1. press ` to open\n2. run `see [1]` now';
    assert.equal(linkCitationMarkers(ordered, sources), ordered);
    assert.equal(linkCitationMarkers('# Guide [\nsee [1] then](x)', sources), `# Guide [\nsee ${one} then](x)`);
    const table = '| a ` b |\n| `see [1]` |';
    assert.equal(linkCitationMarkers(table, sources), table);
    assert.equal(linkCitationMarkers('press ` to open\n> run `see [1]` now', sources), 'press ` to open\n> run `see [1]` now');
  });

  it('links a quote as Markdown of its own, so a label or code span wrapped across quoted lines stays whole', () => {
    const one = `[\\[1\\]](<${SOURCE.url}>)`;
    const wrapped = '> Read [the long\n> guide [1]](https://docs.example/b).';
    assert.equal(linkCitationMarkers(wrapped, sources), wrapped);
    assert.equal(linkCitationMarkers('> - press ` to open\n> - run `see [1]` now', sources), '> - press ` to open\n> - run `see [1]` now');
    assert.equal(linkCitationMarkers('> quoted [1]\n\nafter [1]', sources), `> quoted ${one}\n\nafter ${one}`);
  });

  it('keeps a label wrapped inside one list item whole', () => {
    const text = '- Read [the long\n  guide [1]](https://docs.example/b).\n- next';
    assert.equal(linkCitationMarkers(text, sources), text);
  });

  it('still links a marker after a link or after an unclosed bracket', () => {
    const one = `[\\[1\\]](<${SOURCE.url}>)`;
    assert.equal(linkCitationMarkers('Read [the guide](https://docs.example/b) [1].', sources), `Read [the guide](https://docs.example/b) ${one}.`);
    assert.equal(linkCitationMarkers('a [note [1] b', sources), `a [note ${one} b`);
    assert.equal(linkCitationMarkers('[x] [1]', sources), `[x] ${one}`);
  });

  it('escapes characters that would break the link destination', () => {
    const odd: Source = { ...SOURCE, url: 'https://mapcolonies.github.io/a b>c' };
    assert.equal(linkCitationMarkers('[1]', [odd]), '[\\[1\\]](<https://mapcolonies.github.io/a%20b%3Ec>)');
  });
});

describe('error messages', () => {
  it('maps HTTP failures to friendly kinds', () => {
    assert.equal(errorFromHttp(429, 'rate_limited').kind, 'busy');
    assert.match(errorFromHttp(429, 'rate_limited').message, /busy, try again in a minute/);
    assert.equal(errorFromHttp(429, 'budget_exhausted').kind, 'budget');
    assert.equal(errorFromHttp(503, 'not_ready').kind, 'unavailable');
    assert.equal(errorFromHttp(502).kind, 'unavailable');
    assert.equal(errorFromHttp(413, 'question_too_long').kind, 'too_long');
    assert.equal(errorFromHttp(400, 'invalid_request').kind, 'invalid');
    assert.equal(errorFromHttp(500).kind, 'internal');
    const expired = errorFromHttp(404, 'conversation_not_found');
    assert.equal(expired.kind, 'conversation_expired');
    assert.equal(expired.resetConversation, true);
  });

  it('says how long to wait when the engine sends Retry-After', () => {
    assert.equal(errorFromHttp(429, 'rate_limited', 120).message, 'AzimuthAI is busy, try again in about 2 minutes.');
    assert.equal(errorFromHttp(429, 'rate_limited', 20).message, 'AzimuthAI is busy, try again in about 1 minute.');
    assert.equal(errorFromHttp(429, 'rate_limited', 61).message, 'AzimuthAI is busy, try again in about 2 minutes.');
    assert.equal(errorFromHttp(429, 'rate_limited').message, 'AzimuthAI is busy, try again in a minute.');
    assert.equal(errorFromHttp(429, undefined, 30).kind, 'busy');
    const budget = errorFromHttp(429, 'budget_exhausted', 5 * 3600);
    assert.equal(budget.kind, 'budget');
    assert.equal(budget.message, 'AzimuthAI has reached its daily limit. Please try again in about 5 hours.');
    assert.equal(errorFromHttp(429, 'budget_exhausted').message, 'AzimuthAI has reached its daily limit. Please try again tomorrow.');
    assert.match(errorFromHttp(429, 'budget_exhausted', 90 * 3600).message, /tomorrow/);
  });

  it('tells a busy engine from an exhausted budget and from a too long question', () => {
    const kinds = [errorFromHttp(429, 'rate_limited', 60), errorFromHttp(429, 'budget_exhausted', 60), errorFromHttp(413, 'question_too_long')].map((e) => e.kind);
    assert.deepEqual(kinds, ['busy', 'budget', 'too_long']);
    assert.match(errorFromHttp(413, 'question_too_long').message, /too long.*shorten/);
    assert.equal(errorFromHttp(413).kind, 'too_long');
  });

  it('maps stream error events', () => {
    assert.equal(errorFromStreamEvent('llm_unavailable').kind, 'unavailable');
    assert.equal(errorFromStreamEvent('budget_exhausted').kind, 'budget');
    assert.equal(errorFromStreamEvent('internal').kind, 'internal');
    assert.equal(errorFromStreamEvent('something_new').kind, 'internal');
  });

  it('has a note for every non-answer outcome', () => {
    assert.equal(outcomeNote('answered'), undefined);
    for (const outcome of ['not_covered', 'refused', 'handoff'] as const) {
      assert.ok(outcomeNote(outcome));
    }
  });
});

describe('question length limit', () => {
  it("defaults to the engine's default limit and takes a positive whole number from config", () => {
    assert.equal(DEFAULT_MAX_QUESTION_CHARS, 4000);
    assert.equal(resolveMaxQuestionChars(undefined), 4000);
    assert.equal(resolveMaxQuestionChars(''), 4000);
    assert.equal(resolveMaxQuestionChars('abc'), 4000);
    assert.equal(resolveMaxQuestionChars(0), 4000);
    assert.equal(resolveMaxQuestionChars(-5), 4000);
    assert.equal(resolveMaxQuestionChars(2.5), 4000);
    assert.equal(resolveMaxQuestionChars(6000), 6000);
    assert.equal(resolveMaxQuestionChars('6000'), 6000);
  });

  it('warns about a configured value that is not a positive whole number, but not about an unset one', () => {
    const warnings: string[] = [];
    const warn = (message: string): number => warnings.push(message);
    assert.equal(resolveMaxQuestionChars('6,000', warn), 4000);
    assert.equal(resolveMaxQuestionChars('4k', warn), 4000);
    assert.equal(resolveMaxQuestionChars('0', warn), 4000);
    assert.equal(warnings.length, 3);
    assert.match(warnings[0], /AZIMUTH_MAX_QUESTION_CHARS="6,000".*4000/);
    assert.equal(resolveMaxQuestionChars(undefined, warn), 4000);
    assert.equal(resolveMaxQuestionChars(' ', warn), 4000);
    assert.equal(resolveMaxQuestionChars('6000', warn), 6000);
    assert.equal(warnings.length, 3);
  });

  it('says nothing for a short question', () => {
    assert.deepEqual(questionLength('How do I query heights?', 4000), { over: false });
    assert.deepEqual(questionLength('x'.repeat(3199), 4000), { over: false });
  });

  it('shows the count near the limit, measured like the engine on the trimmed question', () => {
    assert.deepEqual(questionLength('x'.repeat(3200), 4000), { over: false, counter: '3,200 / 4,000' });
    assert.deepEqual(questionLength(`  ${'x'.repeat(4000)}\n\n`, 4000), { over: false, counter: '4,000 / 4,000' });
  });

  it('stops a question over the limit with a friendly message', () => {
    const result = questionLength('x'.repeat(20000), 4000);
    assert.equal(result.over, true);
    assert.equal(result.counter, '20,000 / 4,000');
    assert.match(result.message ?? '', /too long.*4,000 characters.*shorten/);
    assert.equal(questionLength('x'.repeat(4001), 4000).over, true);
  });
});

describe('Retry-After', () => {
  it('reads delta-seconds and HTTP dates', () => {
    assert.equal(parseRetryAfter('90'), 90);
    assert.equal(parseRetryAfter(' 7 '), 7);
    const now = Date.parse('2026-10-29T12:00:00Z');
    assert.equal(parseRetryAfter('Thu, 29 Oct 2026 12:05:00 GMT', now), 300);
    assert.equal(parseRetryAfter('Thu, 29 Oct 2026 11:00:00 GMT', now), undefined);
  });

  it('ignores a missing, zero or unreadable value', () => {
    for (const value of [null, undefined, '', '0', '-5', 'soon', '1.5']) {
      assert.equal(parseRetryAfter(value), undefined, String(value));
    }
  });

  it('formats a wait in minutes, then hours', () => {
    assert.equal(formatWait(1), 'about 1 minute');
    assert.equal(formatWait(3540), 'about 59 minutes');
    assert.equal(formatWait(3599), 'about 1 hour');
    assert.equal(formatWait(3600), 'about 1 hour');
    assert.equal(formatWait(10 * 3600), 'about 10 hours');
    assert.equal(formatWait(undefined), undefined);
    assert.equal(formatWait(0), undefined);
  });
});

const encoder = new TextEncoder();

/** a fetch answering with an SSE body delivered in the given chunks */
const sseFetch =
  (chunks: string[], init: ResponseInit = { status: 200 }): typeof fetch =>
  async () =>
    new Response(
      new ReadableStream({
        start(controller) {
          for (const chunk of chunks) {
            controller.enqueue(encoder.encode(chunk));
          }
          controller.close();
        },
      }),
      { ...init, headers: { 'Content-Type': 'text/event-stream' } }
    );

describe('detectDirection', () => {
  it('is rtl for Hebrew and other right-to-left scripts, ltr for everything else', () => {
    assert.equal(detectDirection('איך מקבלים טוקן?'), 'rtl');
    assert.equal(detectDirection('كيف أحصل على رمز؟'), 'rtl');
    assert.equal(detectDirection('How do I get a token?'), 'ltr');
    assert.equal(detectDirection('Как получить токен?'), 'ltr');
    assert.equal(detectDirection('漢字'), 'ltr');
  });

  it('decides on the first strong character, ignoring digits, punctuation, spaces and emoji before it', () => {
    assert.equal(detectDirection('  (1) "שלום" hello'), 'rtl');
    assert.equal(detectDirection('123 - hello שלום'), 'ltr');
    assert.equal(detectDirection('🙂 !? 42 שלום'), 'rtl');
    assert.equal(detectDirection('WMTS לא מחזיר תמונות'), 'rtl');
    assert.equal(detectDirection('GetCapabilities מחזיר את רשימת השכבות'), 'rtl');
    assert.equal(detectDirection('Hello שלום'), 'ltr');
    assert.equal(detectDirection('Use the get_layer_list endpoint, שלום'), 'ltr');
    assert.equal(detectDirection('ה-API לא עובד'), 'rtl');
  });

  it('treats Hebrew with points and presentation forms as rtl, and explicit marks as strong', () => {
    assert.equal(detectDirection('\u05E9\u05B8\u05C1\u05DC\u05D5\u05B9\u05DD'), 'rtl');
    assert.equal(detectDirection('\uFB2A'), 'rtl');
    assert.equal(detectDirection('\u200F123 hello'), 'rtl');
    assert.equal(detectDirection('\u200E\u05E9'), 'ltr');
  });

  it('is ltr when there is no strong character', () => {
    assert.equal(detectDirection(''), 'ltr');
    assert.equal(detectDirection('123 ... !'), 'ltr');
    assert.equal(detectDirection('٣٤٥'), 'ltr');
  });
});

describe('detectMessageDirection', () => {
  it('ignores code, links and citation markers that come before the prose', () => {
    assert.equal(detectMessageDirection('```bash\ncurl https://x.test\n```\nכדי לקבל טוקן'), 'rtl');
    assert.equal(detectMessageDirection('`GET /layers` מחזיר רשימה'), 'rtl');
    assert.equal(detectMessageDirection('[1] https://mapcolonies.github.io/developer-portal/docs שלום'), 'rtl');
    assert.equal(detectMessageDirection('[Elevation API](https://x.test/docs) מתאר זאת'), 'ltr');
    assert.equal(detectMessageDirection('```bash\ncurl x\n```\nHere is how'), 'ltr');
  });

  it('keeps a half-streamed answer stable: an open fence hides the code, not the prose before it', () => {
    assert.equal(detectMessageDirection('שלום\n\n```http\nGET /x HTTP/1.1\nHost: api'), 'rtl');
    assert.equal(detectMessageDirection('```http\nGET /x'), 'ltr');
    assert.equal(detectMessageDirection(''), 'ltr');
  });

  it('weighs the words of an answer that opens with English inside Markdown markup', () => {
    assert.equal(detectMessageDirection('**WMTS** הוא שירות אריחים [1]'), 'rtl');
    assert.equal(detectMessageDirection('> **Note:** הערה חשובה לכולם'), 'rtl');
    assert.equal(detectMessageDirection('[WMTS](/docs/x) הוא שירות אריחים'), 'rtl');
    assert.equal(detectMessageDirection('**WMTS** is a tile service, see שירות'), 'ltr');
  });

  it('ignores indented code like fenced code', () => {
    assert.equal(detectMessageDirection('    GET /layers HTTP/1.1\n\nהבקשה מחזירה רשימה'), 'rtl');
    assert.equal(detectMessageDirection('WMTS מחזיר את השכבות:\n\n    GET /layers HTTP/1.1\n    Host: api.example.test'), 'rtl');
    assert.equal(detectMessageDirection('הנה הבקשה:\n\n\tGET /layers HTTP/1.1'), 'rtl');
    assert.equal(proseOf('Here is how:\n\n    GET /layers\n\nDone').replace(/\s+/g, ' ').trim(), 'Here is how: Done');
  });

  it('keeps an indented line that continues a paragraph', () => {
    assert.equal(proseOf('first line\n    second line').replace(/\s+/g, ' ').trim(), 'first line second line');
  });

  it('does not let tilde or longer fences end early', () => {
    assert.equal(proseOf('~~~\nא\n```\nב\n~~~\nok').trim(), 'ok');
    assert.equal(proseOf('````\nא\n```\nב\n````\nok').trim(), 'ok');
  });

  it('leaves the citation markers and URLs out of the prose', () => {
    assert.equal(proseOf('see [1] and https://a.test/b, [2]').replace(/\s+/g, ' ').trim(), 'see and');
  });

  // the engine's format: a bold label line, then the request as a fenced block
  const label = '**Suggested request (not checked: built from a documented example)**';
  const request = '```text\nhttps://example.test/wmts?SERVICE=WMTS&REQUEST=GetTile\n```';

  it('does not count the Suggested request label as prose', () => {
    assert.equal(detectMessageDirection(`WMTS לא מחזיר תמונות\n\n${label}\n\n${request}`), 'rtl');
    assert.equal(
      detectMessageDirection(`WMTS לא מחזיר תמונות\n\n**Suggested request (checked against the WMTS OpenAPI spec)**\n\n${request}`),
      'rtl',
    );
    assert.equal(detectMessageDirection(`WMTS returns no tiles\n\n${label}\n\n${request}`), 'ltr');
  });

  it('does not flip a streaming answer when the Suggested request label arrives', () => {
    assert.equal(detectMessageDirection(`WMTS לא מחזיר תמונות\n\n${label}`), 'rtl');
    assert.equal(detectMessageDirection(`WMTS לא מחזיר תמונות\n\n${label}\n\n\`\`\`text\nhttps://exa`), 'rtl');
  });
});

describe('answers that open with a list or a table', () => {
  const hebrewAfterList = '- WMTS endpoint\n- WMS GetMap\n- XYZ tiles\n\nאלה השירותים הנתמכים';

  it('weighs the prose after an English list or table, not the list items or cells', () => {
    assert.equal(detectMessageDirection(hebrewAfterList), 'rtl');
    assert.equal(detectMessageDirection('1. WMTS endpoint\n2) WMS GetMap\n\nאלה השירותים הנתמכים'), 'rtl');
    assert.equal(detectMessageDirection('* WMTS endpoint\n  returns map tiles\n\nאלה השירותים הנתמכים'), 'rtl');
    assert.equal(detectMessageDirection('| Service | Use |\n|---|---|\n| WMTS | map tiles |\n\nאלה השירותים הנתמכים'), 'rtl');
  });

  it('stays ltr for an English answer around a Hebrew list', () => {
    assert.equal(detectMessageDirection('- שירות אריחים\n- שירות מפות\n\nThese are the supported services'), 'ltr');
  });

  it('weighs the list itself when the answer is only a list', () => {
    assert.equal(detectMessageDirection('- WMTS endpoint\n- WMS GetMap'), 'ltr');
    assert.equal(detectMessageDirection('- שירות אריחים\n- WMS שירות מפות'), 'rtl');
  });

  it('keeps Hebrew text that opens with an English identifier rtl', () => {
    assert.equal(detectMessageDirection('WMTS לא מחזיר תמונות'), 'rtl');
    assert.equal(detectMessageDirection('- WMTS\n\nWMTS לא מחזיר תמונות'), 'rtl');
  });
});

/** the text after each word, the way a streamed answer or a typed question grows */
const wordByWord = (text: string): string[] => {
  const prefixes: string[] = [];
  const word = /\S+/g;
  for (let match = word.exec(text); match; match = word.exec(text)) {
    prefixes.push(text.slice(0, match.index + match[0].length));
  }
  return prefixes;
};

describe('direction while text arrives', () => {
  const hebrew = 'WMTS הוא שירות אריחים סטנדרטי שמחזיר תמונות';
  const directions = (prefixes: string[], fallback: TextDirection | undefined, partial: boolean): TextDirection[] =>
    prefixes.map((text) => detectMessageDirection(text, { fallback, partial }));

  it('keeps a Hebrew answer to a Hebrew question rtl from the first word, also when it opens with English', () => {
    const steps = wordByWord(hebrew);
    assert.deepEqual(directions(steps, 'rtl', true), steps.map(() => 'rtl'));
    assert.equal(detectMessageDirection(hebrew, { fallback: 'rtl' }), 'rtl');
  });

  it('keeps an English answer to an English question ltr from the first word', () => {
    const steps = wordByWord('Use the get_layer_list endpoint, it returns every layer');
    assert.deepEqual(directions(steps, 'ltr', true), steps.map(() => 'ltr'));
  });

  it('keeps a Hebrew answer rtl while an English list at its start streams in', () => {
    const steps = wordByWord('- WMTS endpoint\n- WMS GetMap\n- XYZ tiles\n\nאלה השירותים הנתמכים');
    assert.deepEqual(directions(steps, 'rtl', true), steps.map(() => 'rtl'));
  });

  it('keeps a streaming Hebrew answer rtl once Hebrew appears, even while English words lead', () => {
    const steps = wordByWord('Elevation API v2 מחזיר גובה לכל נקודה');
    assert.deepEqual(directions(steps, 'rtl', true), steps.map(() => 'rtl'));
  });

  it('turns ltr once an answer to a Hebrew question is clearly English', () => {
    assert.equal(detectMessageDirection('Use the get_layer_list endpoint', { fallback: 'rtl', partial: true }), 'ltr');
    assert.equal(detectMessageDirection('Use the get_layer_list endpoint, see שירות', { fallback: 'rtl' }), 'ltr');
  });

  it('lets a finished text with a clear majority decide, and the fallback only break a tie', () => {
    assert.equal(detectMessageDirection('What is WMS?', { fallback: 'rtl' }), 'ltr');
    assert.equal(detectMessageDirection('WMTS לא עובד?', { fallback: 'ltr' }), 'rtl');
    assert.equal(detectMessageDirection('WMTS שירות', { fallback: 'rtl' }), 'rtl');
    assert.equal(detectMessageDirection('WMTS שירות', { fallback: 'ltr' }), 'ltr');
    assert.equal(detectMessageDirection('', { fallback: 'rtl' }), 'rtl');
  });

  it('decides as before when there is no question to fall back on', () => {
    assert.equal(detectMessageDirection('Hello שלום'), 'ltr');
    assert.equal(detectMessageDirection('WMTS'), 'ltr');
  });
});

describe('chatDirections', () => {
  const question = (id: string, text: string): ChatMessage => ({ id, role: 'user', text });
  const answer = (id: string, text: string, status: AssistantMessage['status'] = 'done'): ChatMessage => ({
    id,
    role: 'assistant',
    text,
    status,
    sources: [],
    citations: [],
  });

  it('gives the question, the answer (and so its Sources) and the question box their directions', () => {
    const directions = chatDirections([question('q1', 'מה זה WMTS?'), answer('a1', 'WMTS הוא שירות אריחים סטנדרטי')], 'ואיך מקבלים טוקן?');
    assert.equal(directions.messages.get('q1'), 'rtl');
    assert.equal(directions.messages.get('a1'), 'rtl');
    assert.equal(directions.draft, 'rtl');
  });

  it('keeps a streaming answer in its question direction from the first word', () => {
    for (const text of wordByWord('WMTS הוא שירות אריחים סטנדרטי שמחזיר תמונות')) {
      const directions = chatDirections([question('q1', 'מה זה WMTS?'), answer('a1', text, 'streaming')], '');
      assert.equal(directions.messages.get('a1'), 'rtl', text);
    }
    const english = chatDirections([question('q1', 'What is WMTS?'), answer('a1', 'WMTS', 'streaming')], '');
    assert.equal(english.messages.get('a1'), 'ltr');
  });

  it('matches the sent bubble while a question is typed, keeping the last question direction on a tie', () => {
    const before = [question('q1', 'מה זה WMTS?'), answer('a1', 'WMTS הוא שירות אריחים')];
    const steps = wordByWord('WMTS GetCapabilities מחזיר את רשימת השכבות');
    const drafts = steps.map((draft) => chatDirections(before, draft).draft);
    assert.deepEqual(drafts, ['ltr', 'ltr', 'ltr', 'rtl', 'rtl', 'rtl']);
    steps.forEach((draft, i) => {
      assert.equal(chatDirections([...before, question('q2', draft)], '').messages.get('q2'), drafts[i], draft);
    });
    assert.equal(chatDirections(before, '').draft, 'rtl');
  });

  it('gives a short English question after a Hebrew exchange ltr, and the reverse rtl', () => {
    const hebrew = [question('q1', 'מה זה WMTS?'), answer('a1', 'WMTS הוא שירות')];
    assert.equal(chatDirections([...hebrew, question('q2', 'What is WMS?')], '').messages.get('q2'), 'ltr');
    assert.equal(chatDirections(hebrew, 'What is WMS?').draft, 'ltr');
    const english = [question('q1', 'What is WMTS?'), answer('a1', 'A tile service.')];
    assert.equal(chatDirections([...english, question('q2', 'WMTS לא עובד?')], '').messages.get('q2'), 'rtl');
  });

  it('is ltr for an English conversation and an empty question box', () => {
    const directions = chatDirections([question('q1', 'What is WMTS?'), answer('a1', 'A tile service.')], '');
    assert.equal(directions.messages.get('q1'), 'ltr');
    assert.equal(directions.messages.get('a1'), 'ltr');
    assert.equal(directions.draft, 'ltr');
    assert.equal(chatDirections([], '').draft, 'ltr');
  });
});

describe('Suggested request label', () => {
  it('recognises the two labels the engine writes', () => {
    assert.ok(isSuggestedRequestLabel('Suggested request (checked against the Elevation OpenAPI spec)'));
    assert.ok(isSuggestedRequestLabel('Suggested request (not checked: built from a documented example)'));
    assert.ok(isSuggestedRequestLabel('  Suggested request (checked against the X OpenAPI spec):  '));
  });

  it('does not match ordinary prose', () => {
    assert.ok(!isSuggestedRequestLabel('Suggested request'));
    assert.ok(!isSuggestedRequestLabel('A Suggested request (see below) is shown'));
    assert.ok(!isSuggestedRequestLabel('Suggested request (a)\nmore text'));
  });
});

describe('outcome notes', () => {
  it('shows a note only when the message has no text of its own, so the user sees one message', () => {
    assert.equal(noteForMessage('not_covered', 'Sorry, this is not covered by the docs.'), undefined);
    assert.equal(noteForMessage('handoff', 'Please contact the team.'), undefined);
    assert.equal(noteForMessage('refused', 'I can only help with MapColonies.'), undefined);
    assert.equal(noteForMessage('refused', ''), outcomeNote('refused'));
    assert.equal(noteForMessage('handoff', '  \n'), outcomeNote('handoff'));
    assert.equal(noteForMessage('answered', ''), undefined);
    assert.equal(noteForMessage(undefined, ''), undefined);
  });
});

describe('streamChat', () => {
  const collect = async (fetchImpl: typeof fetch, extra: Partial<Parameters<typeof streamChat>[0]> = {}): Promise<ChatEvent[]> => {
    const events: ChatEvent[] = [];
    await streamChat({ endpoint: 'http://engine.test/', message: 'hi', fetchImpl, ...extra }, (e) => events.push(e));
    return events;
  };

  const full = [
    sse('sources', { conversationId: 'c1', messageId: 'm1', sources: [SOURCE] }),
    sse('text', { delta: 'Hello ' }),
    sse('text', { delta: 'wörld [1]' }),
    sse('done', { conversationId: 'c1', messageId: 'm1', citations: [SOURCE], outcome: 'answered' }),
  ].join('');

  it('builds the URL without doubling slashes', () => {
    assert.equal(chatUrl('http://engine.test/'), 'http://engine.test/v1/chat');
    assert.equal(chatUrl('http://engine.test'), 'http://engine.test/v1/chat');
  });

  it('streams events in order, decoding multi-byte characters split across chunks', async () => {
    const bytes = encoder.encode(full);
    const cut = bytes.indexOf(0xc3) + 1; // between the two bytes of "ö"
    assert.ok(cut > 0);
    const chunks: Uint8Array[] = [bytes.slice(0, cut), bytes.slice(cut)];
    const fetchImpl: typeof fetch = async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            chunks.forEach((c) => controller.enqueue(c));
            controller.close();
          },
        }),
        { status: 200 }
      );
    const events = await collect(fetchImpl);
    assert.deepEqual(
      events.map((e) => e.type),
      ['sources', 'text', 'text', 'done']
    );
    assert.equal(events.filter((e): e is Extract<ChatEvent, { type: 'text' }> => e.type === 'text').map((e) => e.delta).join(''), 'Hello wörld [1]');
  });

  it('posts the message and the conversation id as JSON', async () => {
    let seen: { url: string; init?: RequestInit } | undefined;
    const fetchImpl: typeof fetch = async (url, init) => {
      seen = { url: String(url), init };
      return sseFetch([full])(url, init);
    };
    await collect(fetchImpl, { conversationId: 'c9' });
    assert.equal(seen?.url, 'http://engine.test/v1/chat');
    assert.equal(seen?.init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(seen?.init?.body)), { message: 'hi', conversationId: 'c9' });
    await collect(fetchImpl);
    assert.deepEqual(JSON.parse(String(seen?.init?.body)), { message: 'hi' });
  });

  it('reports a pre-stream HTTP error with its friendly message', async () => {
    const fetchImpl: typeof fetch = async () => new Response(JSON.stringify({ code: 'rate_limited', message: 'x' }), { status: 429, headers: { 'Content-Type': 'application/json' } });
    await assert.rejects(collect(fetchImpl), (error: unknown) => error instanceof ChatRequestError && error.info.kind === 'busy');
  });

  it('passes the Retry-After header on to the friendly message', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ code: 'rate_limited', message: 'x' }), { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '180' } });
    await assert.rejects(collect(fetchImpl), (error: unknown) => error instanceof ChatRequestError && /about 3 minutes/.test(error.info.message));
    const tooLong: typeof fetch = async () => new Response(JSON.stringify({ code: 'question_too_long', message: 'x' }), { status: 413 });
    await assert.rejects(collect(tooLong), (error: unknown) => error instanceof ChatRequestError && error.info.kind === 'too_long');
  });

  it('treats 503 and a non-JSON proxy error as unavailable', async () => {
    await assert.rejects(collect(async () => new Response('{"code":"not_ready"}', { status: 503 })), (e: unknown) => e instanceof ChatRequestError && e.info.kind === 'unavailable');
    await assert.rejects(collect(async () => new Response('<html>bad gateway</html>', { status: 502 })), (e: unknown) => e instanceof ChatRequestError && e.info.kind === 'unavailable');
  });

  it('treats a network failure as engine unavailable', async () => {
    const fetchImpl: typeof fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    await assert.rejects(collect(fetchImpl), (e: unknown) => e instanceof ChatRequestError && e.info.kind === 'unavailable');
  });

  it('reports a stream that ends without a terminal event as interrupted', async () => {
    const partial = full.slice(0, full.indexOf('event: done'));
    await assert.rejects(collect(sseFetch([partial])), (e: unknown) => e instanceof ChatRequestError && e.info.kind === 'interrupted');
  });

  it('delivers an in-stream error event and ignores anything after the terminal event', async () => {
    const events = await collect(sseFetch([sse('text', { delta: 'a' }), sse('error', { code: 'llm_unavailable', message: 'down' }), sse('text', { delta: 'late' })]));
    assert.deepEqual(
      events.map((e) => e.type),
      ['text', 'error']
    );
  });

  it('joins a multi-line data event and skips keep-alive comments', async () => {
    const done = sse('done', { conversationId: 'c1', messageId: 'm1', citations: [], outcome: 'answered' });
    const events = await collect(sseFetch([': ping\n\n', 'event: text\ndata: {"delta":\ndata: "line one\\nline two"}\n\n', ': ping\n\n', done]));
    assert.deepEqual(events, [
      { type: 'text', delta: 'line one\nline two' },
      { type: 'done', conversationId: 'c1', messageId: 'm1', citations: [], outcome: 'answered' },
    ]);
  });

  it('delivers a terminal event whose closing blank line is a lone CR at the end of the stream', async () => {
    const donePayload = JSON.stringify({ conversationId: 'c', messageId: 'm', outcome: 'answered', citations: [] });
    const events = await collect(sseFetch([`event: done\ndata: ${donePayload}\r\r`]));
    assert.deepEqual(
      events.map((e) => e.type),
      ['done']
    );
  });

  it('settles right after the terminal event even if the server keeps the connection open', async () => {
    let cancelled = false;
    const fetchImpl: typeof fetch = async () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(encoder.encode(full)); // never closed
          },
          cancel() {
            cancelled = true;
          },
        }),
        { status: 200 }
      );
    const events = await Promise.race([
      collect(fetchImpl),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('still waiting on the open connection')), 2000)),
    ]);
    assert.equal(events[events.length - 1]?.type, 'done');
    assert.ok(cancelled);
  });

  it('rethrows the AbortError, not a ChatRequestError, when the caller aborts', async () => {
    const controller = new AbortController();
    const fetchImpl: typeof fetch = async (_url, init) =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(encoder.encode(sse('text', { delta: 'a' })));
            init?.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')));
          },
        }),
        { status: 200 }
      );
    const events: ChatEvent[] = [];
    const run = streamChat({ endpoint: 'http://engine.test', message: 'hi', fetchImpl, signal: controller.signal }, (e) => {
      events.push(e);
      controller.abort();
    });
    await assert.rejects(run, (e: unknown) => !(e instanceof ChatRequestError) && (e as Error).name === 'AbortError');
    assert.equal(events.length, 1);
  });
});

describe('conversation', () => {
  const ENDPOINT = 'http://engine.test';
  const asked = (n: number): ConversationAction => ({ type: 'asked', userId: `u${n}`, assistantId: `a${n}`, text: `question ${n}` });
  const assistant = (state: Conversation, id: string): AssistantMessage | undefined =>
    state.messages.find((m): m is AssistantMessage => m.id === id && m.role === 'assistant');

  /** a fetch that records each request body, answering with the given responses in turn */
  const recordingFetch = (responses: (typeof fetch)[]): { fetchImpl: typeof fetch; bodies: unknown[] } => {
    const bodies: unknown[] = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      const next = responses.shift();
      assert.ok(next, 'unexpected request');
      return next(url, init);
    };
    return { fetchImpl, bodies };
  };

  /** a stream that delivers `chunk` and then stays open until the request is aborted */
  const openStreamFetch =
    (chunk: string): typeof fetch =>
    async (_url, init) =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(encoder.encode(chunk));
            init?.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')));
          },
        }),
        { status: 200 }
      );

  it('takes the conversation id from the sources and done events', () => {
    let state = conversationReducer(NEW_CONVERSATION, asked(1));
    state = conversationReducer(state, { type: 'event', assistantId: 'a1', event: { type: 'sources', conversationId: 'c1', messageId: 'm1', sources: [SOURCE] } });
    assert.equal(state.conversationId, 'c1');
    state = conversationReducer(state, { type: 'event', assistantId: 'a1', event: { type: 'done', conversationId: 'c2', messageId: 'm1', citations: [], outcome: 'answered' } });
    assert.equal(state.conversationId, 'c2');
  });

  it('sends the conversation id of the last answer with the next question', async () => {
    const answer = [
      sse('sources', { conversationId: 'c1', messageId: 'm1', sources: [SOURCE] }),
      sse('text', { delta: 'Hello' }),
      sse('done', { conversationId: 'c1', messageId: 'm1', citations: [SOURCE], outcome: 'answered' }),
    ];
    const { fetchImpl, bodies } = recordingFetch([sseFetch(answer), sseFetch(answer)]);
    let state = NEW_CONVERSATION;
    const dispatch = (action: ConversationAction): void => {
      state = conversationReducer(state, action);
    };

    dispatch(asked(1));
    await ask({ endpoint: ENDPOINT, message: 'question 1', conversationId: state.conversationId, fetchImpl, signal: new AbortController().signal, assistantId: 'a1' }, dispatch);
    assert.equal(state.conversationId, 'c1');
    assert.deepEqual(assistant(state, 'a1'), { id: 'a1', role: 'assistant', text: 'Hello', status: 'done', sources: [SOURCE], citations: [SOURCE], outcome: 'answered' });

    dispatch(asked(2));
    await ask({ endpoint: ENDPOINT, message: 'question 2', conversationId: state.conversationId, fetchImpl, signal: new AbortController().signal, assistantId: 'a2' }, dispatch);
    assert.deepEqual(bodies, [{ message: 'question 1' }, { message: 'question 2', conversationId: 'c1' }]);
  });

  it('forgets an expired conversation and says so, so the next question starts a new one', async () => {
    const expired: typeof fetch = async () =>
      new Response(JSON.stringify({ code: 'conversation_not_found', message: 'gone' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    const { fetchImpl, bodies } = recordingFetch([expired, sseFetch([sse('done', { conversationId: 'c2', messageId: 'm2', citations: [], outcome: 'answered' })])]);
    let state: Conversation = { ...conversationReducer(NEW_CONVERSATION, asked(1)), conversationId: 'c-old' };
    const dispatch = (action: ConversationAction): void => {
      state = conversationReducer(state, action);
    };

    await ask({ endpoint: ENDPOINT, message: 'question 1', conversationId: state.conversationId, fetchImpl, signal: new AbortController().signal, assistantId: 'a1' }, dispatch);
    assert.equal(state.conversationId, undefined);
    assert.equal(assistant(state, 'a1')?.status, 'error');
    assert.equal(assistant(state, 'a1')?.error?.message, 'This conversation has expired. Your next question starts a new one.');

    dispatch(asked(2));
    await ask({ endpoint: ENDPOINT, message: 'question 2', conversationId: state.conversationId, fetchImpl, signal: new AbortController().signal, assistantId: 'a2' }, dispatch);
    assert.deepEqual(bodies, [{ message: 'question 1', conversationId: 'c-old' }, { message: 'question 2' }]);
    assert.equal(state.conversationId, 'c2');
  });

  it('ignores stream data read after Stop', async () => {
    const chunk = sse('sources', { conversationId: 'c1', messageId: 'm1', sources: [SOURCE] }) + sse('text', { delta: 'Hel' }) + sse('text', { delta: 'lo' });
    const controller = new AbortController();
    let state = conversationReducer(NEW_CONVERSATION, asked(1));
    const dispatch = (action: ConversationAction): void => {
      state = conversationReducer(state, action);
      if (action.type === 'event' && action.event.type === 'text') {
        controller.abort();
      }
    };

    await ask({ endpoint: ENDPOINT, message: 'question 1', fetchImpl: openStreamFetch(chunk), signal: controller.signal, assistantId: 'a1' }, dispatch);
    assert.equal(assistant(state, 'a1')?.text, 'Hel');
    assert.equal(assistant(state, 'a1')?.status, 'stopped');
  });

  it('ignores stream data read after New chat, so the old conversation does not come back', async () => {
    const chunk =
      sse('sources', { conversationId: 'c1', messageId: 'm1', sources: [SOURCE] }) +
      sse('text', { delta: 'late' }) +
      sse('done', { conversationId: 'c1', messageId: 'm1', citations: [], outcome: 'answered' });
    const controller = new AbortController();
    let state = conversationReducer(NEW_CONVERSATION, asked(1));
    const dispatch = (action: ConversationAction): void => {
      state = conversationReducer(state, action);
      if (action.type === 'event' && action.event.type === 'sources') {
        controller.abort();
        state = conversationReducer(state, { type: 'reset' });
      }
    };

    await ask({ endpoint: ENDPOINT, message: 'question 1', fetchImpl: openStreamFetch(chunk), signal: controller.signal, assistantId: 'a1' }, dispatch);
    assert.deepEqual(state, NEW_CONVERSATION);
  });
});
