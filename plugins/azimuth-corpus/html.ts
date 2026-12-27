import type { Element, ElementContent } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { matches, select, selectAll } from 'hast-util-select';
import { defaultHandlers, toMdast, type Handle, type State } from 'hast-util-to-mdast';
import { toString } from 'hast-util-to-string';
import type { Code, Heading, Image, Link, Node, Paragraph, PhrasingContent, Root, RootContent, TableCell, Text } from 'mdast';
import { gfmToMarkdown } from 'mdast-util-gfm';
import { toString as mdastText } from 'mdast-util-to-string';
import { toMarkdown, type Options as MarkdownOptions } from 'mdast-util-to-markdown';
import { SKIP, visit } from 'unist-util-visit';
import { stripBaseUrl } from './paths';
import type { CorpusBlock, CorpusSection } from './types';

/**
 * Turns the server-rendered HTML of a Docusaurus doc page into corpus sections.
 *
 * The HTML is converted with hast-util-to-mdast and serialized with mdast-util-to-markdown; the handlers below cover
 * the Docusaurus markup. Docusaurus renders every `<TabItem>` panel at build time (non-selected ones just carry
 * `hidden`), so all tab text is in the HTML. Selectors were checked against real Docusaurus 3.5.2 output; the
 * CSS-module class names (`codeBlockTitle_xxxx`) are matched by their stable prefix.
 */

export interface ExtractOptions {
  baseUrl: string;
  siteUrl: string;
  /**
   * The page's title (front matter or first H1, as the docs plugin resolved it). Docusaurus renders the first
   * content `# heading` inside the article `<header>`; when its text differs from this title it is kept as a
   * level-1 heading so it is not lost.
   */
  title?: string;
}

/** A Docusaurus tab group. It is never serialized: `toItems` walks its panels with their labels. */
interface CorpusTabs extends Node {
  type: 'corpusTabs';
  panels: { label: string; children: RootContent[] }[];
}

declare module 'mdast' {
  interface RootContentMap {
    corpusTabs: CorpusTabs;
  }
  interface BlockContentMap {
    corpusTabs: CorpusTabs;
  }
  interface HeadingData {
    id?: string;
    text?: string;
  }
}

/** The flat stream `toItems` produces; `buildSections` folds it into sections. */
type Item =
  | { kind: 'heading'; level: number; text: string; id?: string }
  | { kind: 'text'; md: string; tabs: string[] }
  | { kind: 'code'; language: string | null; code: string; title?: string; tabs: string[] };

/** Returns the page sections, or `null` when the HTML has no doc article. */
export function extractSections(html: string, options: ExtractOptions): CorpusSection[] | null {
  const article = select('article .theme-doc-markdown', fromHtml(html));
  if (!article) {
    return null;
  }
  // Before hast-util-to-mdast collapses whitespace: zero-width spaces (one is in every heading anchor) are dropped and
  // non-breaking spaces become plain ones, outside code. React leaves empty comments between text nodes.
  visit(article, (node, index, parent) => {
    if (node.type === 'comment') {
      parent!.children.splice(index!, 1);
      return index;
    }
    if (node.type === 'text') {
      node.value = node.value.replace(/\u200B/g, '').replace(/\s+/g, ' ');
    }
    return node.type === 'element' && node.tagName === 'pre' ? SKIP : undefined;
  });
  // A heading inside a container would open a section that runs on past the container's end, so it becomes bold text.
  for (const heading of selectAll(':is(li, blockquote, details, [role=tabpanel], .theme-admonition) :is(h1, h2, h3, h4, h5, h6)', article)) {
    Object.assign(heading, { tagName: 'p', properties: {}, children: [{ type: 'element', tagName: 'strong', properties: {}, children: [{ type: 'text', value: plainText(heading) }] }] });
  }
  // An empty `<i></i>` would otherwise be written as `**`.
  selectAll(':is(em, i, strong, b, del, s):blank', article).forEach((element) => (element.tagName = 'span'));

  const mdast = toMdast({ type: 'root', children: article.children }, { handlers: createHandlers(options) }) as Root;
  const items: Item[] = [];
  toItems(mdast.children, [], items);
  return buildSections(items);
}

function buildSections(items: Item[]): CorpusSection[] {
  const sections: CorpusSection[] = [];
  const stack: { level: number; text: string }[] = [];
  let current: CorpusSection = { headingPath: [], blocks: [] };
  let currentLevel = 0;

  /**
   * A section without blocks is kept (headingPath and anchor only) unless it is the text-before-the-first-heading
   * placeholder, or `nested`: its heading is then the parent of the next section and already in that section's headingPath.
   */
  const close = (nested = false) => {
    if (current.blocks.length > 0 || (current.headingPath.length > 0 && !nested)) {
      sections.push(current);
    }
  };

  for (const item of items) {
    if (item.kind === 'heading') {
      close(item.level > currentLevel);
      currentLevel = item.level;
      while (stack.length > 0 && stack[stack.length - 1]!.level >= item.level) {
        stack.pop();
      }
      stack.push({ level: item.level, text: item.text });
      current = item.id ? { headingPath: stack.map((h) => h.text), anchor: item.id, blocks: [] } : { headingPath: stack.map((h) => h.text), blocks: [] };
    } else if (item.kind === 'text') {
      const last = current.blocks[current.blocks.length - 1];
      if (last?.type === 'text' && (last.tabs ?? []).join('\0') === item.tabs.join('\0')) {
        last.text += `\n\n${item.md}`;
      } else {
        current.blocks.push(withTabs({ type: 'text', text: item.md }, item.tabs));
      }
    } else {
      const block: CorpusBlock = { type: 'code', language: item.language, code: item.code };
      if (item.title) {
        block.title = item.title;
      }
      current.blocks.push(withTabs(block, item.tabs));
    }
  }
  close();
  return sections;
}

function withTabs<T extends CorpusBlock>(block: T, tabs: string[]): T {
  if (tabs.length > 0) {
    block.tabs = [...tabs];
  }
  return block;
}

const PLACEHOLDER = /\uE000(\d+)\uE000/;
const MARKER_LINE = /(?:^|\n)[ >]*(?:(?:[-*+]|\d+[.)])[ >]*)*$/;

/**
 * Headings, code blocks and tab panels become items of their own; everything else is serialized to Markdown. Code
 * blocks and tab groups inside a list or a quote are written as placeholders and the Markdown is cut there, so an
 * ordered list keeps its numbering and text after a code block stays in its list item.
 */
function toItems(nodes: RootContent[], tabs: string[], items: Item[]): void {
  for (const node of nodes) {
    if (node.type === 'heading') {
      items.push({ kind: 'heading', level: node.depth, text: node.data!.text!, id: node.data!.id });
      continue;
    }
    const detached: (Code | CorpusTabs)[] = [];
    const detach = (child: Code | CorpusTabs) => `\uE000${detached.push(child) - 1}\uE000`;
    const parts = toMarkdown(node, { ...MARKDOWN_OPTIONS, handlers: { ...MARKDOWN_OPTIONS.handlers, code: detach, corpusTabs: detach } }).split(PLACEHOLDER);
    parts.forEach((part, i) => {
      const child = detached[Number(part)];
      if (i % 2 === 0) {
        // A cut leaves the list marker or quote prefix of the placeholder's line behind, on a line of its own or, when
        // the item or quote starts with the placeholder, as the whole last line (`- `, `3. `, `> `).
        const head = part.replace(/^(?:[ >]*\n)+/, '');
        const md = (i < parts.length - 1 ? head.replace(MARKER_LINE, '') : head).replace(/(?:\n[ >]*)+$/, '').trim();
        if (md) {
          items.push({ kind: 'text', md, tabs });
        }
      } else if (child?.type === 'code') {
        items.push({ kind: 'code', language: child.lang ?? null, code: child.value, title: child.meta ?? undefined, tabs });
      } else {
        child?.panels.forEach((panel) => toItems(panel.children, panel.label ? [...tabs, panel.label] : tabs, items));
      }
    });
  }
}

const MARKDOWN_OPTIONS: MarkdownOptions = {
  extensions: [gfmToMarkdown({ tablePipeAlign: false })],
  bullet: '-',
  rule: '-',
  resourceLink: true,
  // Lists are written tight: hast-util-to-mdast marks an item loose when it holds a nested list or two paragraphs.
  join: [(_left, _right, parent) => (parent.type === 'list' || parent.type === 'listItem' ? 0 : undefined)],
  // Prose and image alt text are written verbatim, without Markdown escaping: the engine and the chat widget show
  // this text to people, and placeholders such as `<TOKEN>` must stay readable.
  handlers: { text: (node: Text) => node.value, image: (node: Image) => `![${node.alt ?? ''}](${node.url})`, break: () => '\n' },
};

const CELL_OPTIONS: MarkdownOptions = {
  ...MARKDOWN_OPTIONS,
  bullet: '+',
  handlers: { ...MARKDOWN_OPTIONS.handlers, code: (node: Code, parent, state, info) => state.handle({ type: 'inlineCode', value: node.value.replace(/\s+/g, ' ') }, parent, state, info) },
};

/**
 * A GFM table row must stay on one line, so a cell is written as Markdown on its own and its lines are joined with
 * `<br>`, list items marked `•` (written as the rarer `+` first) or `1.`. `|` is escaped everywhere in the cell, as GFM splits the row before anything else.
 */
const tableCell: Handle = (state, element) => {
  const cell = defaultHandlers.td!(state, element) as TableCell;
  const md = toMarkdown({ type: 'root', children: state.toFlow(cell.children as RootContent[]) }, CELL_OPTIONS);
  const lines = md.split('\n').map((line) => line.trim().replace(/^\+ /, '• '));
  cell.children = [{ type: 'html', value: lines.filter(Boolean).join('<br>').replace(/\|/g, '\\|') }];
  return cell;
};

/** hast-util-to-mdast flattens a table nested in a cell to bare text; breaks keep it apart from the cell's own text. */
const table: Handle = (state, element) => {
  const nested = state.inTable;
  const node = defaultHandlers.table!(state, element);
  return nested ? [{ type: 'break' }, node as Text, { type: 'break' }] : node;
};

function createHandlers(options: ExtractOptions): Record<string, Handle> {
  const title = options.title === undefined ? undefined : normalizeSpace(options.title);
  const path = (url: string) => stripBaseUrl(url, options.baseUrl, options.siteUrl);

  const heading = (state: State, element: Element): Heading | undefined => {
    const text = plainText(element);
    if (!text) {
      return undefined;
    }
    const result = defaultHandlers.h1!(state, element) as Heading;
    const id = element.properties.id;
    result.data = typeof id === 'string' && id ? { id, text } : { text };
    return result;
  };
  const ignore = () => undefined;
  // Authors sometimes wrap list items in inline tags (`<ul><i><li>`), which the HTML parser keeps as wrappers and
  // hast-util-to-mdast would turn into one item, so the wrappers are dropped.
  const list: Handle = (state, element) => defaultHandlers[element.tagName]!(state, { ...element, children: listChildren(element.children) });

  return {
    h1: heading,
    h2: heading,
    h3: heading,
    h4: heading,
    h5: heading,
    h6: heading,

    // The article header holds the page's first content H1. When it merely repeats the page title it is dropped (the
    // title is stored as `title`); otherwise it is a real heading, e.g. `# General` or a disambiguating title.
    header: (state, element) => selectAll('h1', element).flatMap((h1) => (plainText(h1) === title ? [] : (heading(state, h1) ?? []))),

    div: (state, element) => {
      if (matches('.tabs-container', element)) {
        return tabs(state, element);
      }
      if (matches('.theme-code-block', element)) {
        return codeBlock(element);
      }
      if (matches('.theme-admonition', element)) {
        return admonition(state, element);
      }
      return defaultHandlers.div!(state, element);
    },

    pre: (_state, element) => code(element, null, null),
    button: ignore,
    nav: ignore,
    ul: list,
    ol: list,
    summary: (_state, element) => (plainText(element) ? paragraph([strong(plainText(element))]) : undefined),

    a: (state, element) => {
      const link = defaultHandlers.a!(state, element) as Link;
      if (!link.url || !mdastText(link).trim()) {
        return link.children;
      }
      return { ...link, url: path(link.url), title: null };
    },

    img: (_state, element) => {
      const alt = normalizeSpace(String(element.properties.alt ?? ''));
      const src = String(element.properties.src ?? '');
      if (!alt || !src) {
        return undefined;
      }
      // Inlined `data:` images (base64 icons) are payload, not text: keep only the alt text.
      return src.startsWith('data:') ? text(alt) : ({ type: 'image', url: path(src), alt, title: null } satisfies Image);
    },

    table,
    td: tableCell,
    th: tableCell,
  };
}

function listChildren(nodes: ElementContent[]): ElementContent[] {
  return nodes.flatMap((child) => (child.type === 'element' && !['li', 'ul', 'ol'].includes(child.tagName) ? listChildren(child.children) : [child]));
}

/**
 * Hidden panels are direct children of a `div`. With `lazy`, only the selected panel is rendered, as a direct child of
 * the container, and the others are not in the HTML at all: that fails the build rather than drop them silently.
 */
function tabs(state: State, container: Element): CorpusTabs {
  const labels = selectAll(':scope > [role=tablist] > li', container).map(plainText);
  const panels = selectAll(':scope > div > [role=tabpanel], :scope > [role=tabpanel]', container);
  if (panels.length !== labels.length) {
    throw new Error(`[azimuth-corpus] the tab group "${labels.join(' | ')}" has ${panels.length} panels in the HTML for ${labels.length} tabs; lazy tabs are not supported`);
  }
  return { type: 'corpusTabs', panels: panels.map((panel, i) => ({ label: labels[i]!, children: state.toFlow(state.all(panel)) })) };
}

function codeBlock(container: Element): Code {
  const classes = Array.isArray(container.properties.className) ? container.properties.className.map(String) : [];
  const language = classes.find((name) => name.startsWith('language-'))?.slice('language-'.length) ?? null;
  const title = select('[class*=codeBlockTitle]', container);
  return code(select('pre', container) ?? container, language, title ? plainText(title) : null);
}

/** The code block title is kept in `meta`, where Markdown keeps it too (` ```bash title="..." `). */
function code(pre: Element, lang: string | null, meta: string | null): Code {
  const lines = selectAll('.token-line', pre);
  const value = lines.length > 0 ? lines.map(toString).join('\n') : toString(pre);
  return { type: 'code', lang, meta, value: value.replace(/\u200B/g, '') };
}

/** An admonition becomes its content, led by `**Label:**`, e.g. `**Info:** Mind the token.` */
function admonition(state: State, element: Element): RootContent[] {
  const heading = select('[class*=admonitionHeading]', element);
  const headingText = heading ? plainText(heading) : '';
  const label = headingText ? headingText.charAt(0).toUpperCase() + headingText.slice(1) : 'Note';
  const content = select('[class*=admonitionContent]', element);
  const body = content ? state.toFlow(state.all(content)) : [];
  const first = body[0];
  if (first?.type === 'paragraph') {
    first.children.unshift(strong(`${label}:`), text(' '));
  } else {
    body.unshift(paragraph([strong(`${label}:`)]));
  }
  return body;
}

const plainText = (element: Element) => normalizeSpace(toString(element));

function normalizeSpace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

const text = (value: string): Text => ({ type: 'text', value });
const strong = (value: string): PhrasingContent => ({ type: 'strong', children: [text(value)] });
const paragraph = (children: PhrasingContent[]): Paragraph => ({ type: 'paragraph', children });
