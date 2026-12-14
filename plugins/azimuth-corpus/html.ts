import type { Element, ElementContent, Root as HastRoot, RootContent as HastRootContent } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { defaultHandlers, toMdast, type Handle, type State } from 'hast-util-to-mdast';
import type { Code, Heading, Image, Link, Node, Paragraph, Parents, PhrasingContent, RootContent, TableCell, Text } from 'mdast';
import { gfmToMarkdown } from 'mdast-util-gfm';
import { toMarkdown, type Handle as MarkdownHandle, type Options as MarkdownOptions } from 'mdast-util-to-markdown';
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
  interface CodeData {
    title?: string;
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

const DROPPED_TAGS = new Set(['svg', 'button', 'script', 'style', 'noscript', 'template', 'nav']);

/** Returns the page sections, or `null` when the HTML has no doc article. */
export function extractSections(html: string, options: ExtractOptions): CorpusSection[] | null {
  const article = findArticle(fromHtml(html), false);
  if (!article) {
    return null;
  }
  prepare(article, false);
  const mdast = toMdast({ type: 'root', children: article.children }, { handlers: createHandlers(options) });
  const nodes = mdast.type === 'root' ? mdast.children : [mdast as RootContent];
  nodes.forEach((node) => tidy(node, false));
  const items: Item[] = [];
  toItems(nodes, [], items);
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
      if (last?.type === 'text' && sameTabs(last.tabs, item.tabs)) {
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

function sameTabs(a: string[] | undefined, b: string[]): boolean {
  const left = a ?? [];
  return left.length === b.length && left.every((tab, i) => tab === b[i]);
}

/** Headings, code blocks and tab panels become their own items; everything else is serialized to Markdown. */
function toItems(nodes: RootContent[], tabs: string[], items: Item[]): void {
  for (const node of nodes) {
    if (node.type === 'heading') {
      items.push({ kind: 'heading', level: node.depth, text: node.data?.text ?? '', id: node.data?.id });
    } else if (node.type === 'code') {
      const item: Item = { kind: 'code', language: node.lang ?? null, code: node.value, tabs };
      if (node.data?.title) {
        item.title = node.data.title;
      }
      items.push(item);
    } else if (node.type === 'corpusTabs') {
      for (const panel of node.panels) {
        toItems(panel.children, panel.label ? [...tabs, panel.label] : tabs, items);
      }
    } else if (containsDetached(node)) {
      toItems(splitAtDetached(node as Parents), tabs, items);
    } else {
      const md = toMarkdown(node, MARKDOWN_OPTIONS).trim();
      if (md) {
        items.push({ kind: 'text', md, tabs });
      }
    }
  }
}

/** Code blocks and tab groups are corpus blocks of their own, so they are lifted out of lists and quotes. */
const isDetached = (node: Node) => node.type === 'code' || node.type === 'corpusTabs';

function containsDetached(node: Node): boolean {
  return 'children' in node && (node as Parents).children.some((child) => isDetached(child) || containsDetached(child));
}

/**
 * Splits a container around the code blocks and tab groups inside it, e.g. a list item holding a code block becomes
 * the list up to that item, the code block, then the rest of the list. An ordered list keeps its numbering.
 */
function splitAtDetached(node: Parents): RootContent[] {
  const out: RootContent[] = [];
  let run: Node[] = [];
  let runStart = 0;

  const flush = () => {
    if (run.length > 0) {
      const fragment = { ...node, children: run } as Parents;
      if (fragment.type === 'list' && fragment.ordered) {
        fragment.start = (node.type === 'list' ? (node.start ?? 1) : 1) + runStart;
      }
      out.push(fragment as RootContent);
      run = [];
    }
  };

  node.children.forEach((child, index) => {
    const parts: Node[] = isDetached(child) || !containsDetached(child) ? [child] : splitAtDetached(child as Parents);
    for (const part of parts) {
      if (isDetached(part)) {
        flush();
        out.push(part as RootContent);
      } else {
        if (run.length === 0) {
          runStart = index;
        }
        run.push(part);
      }
    }
  });
  flush();
  return out;
}

/**
 * Prose and image alt text are written verbatim, without Markdown escaping: the engine and the chat widget show this
 * text to people, and placeholders such as `<TOKEN>` must stay readable. Only `|` is escaped in table cells, where it
 * would end the cell.
 */
const verbatimText: MarkdownHandle = (node: Text, _parent, state) => (state.stack.includes('tableCell') ? node.value.replace(/\|/g, '\\|') : node.value);
const verbatimImage: MarkdownHandle = (node: Image) => `![${node.alt ?? ''}](${node.url})`;

/** A table row must stay on one line, so a break in a cell is written as `<br>`. */
const lineBreak: MarkdownHandle = (_node, _parent, state) => (state.stack.includes('tableCell') ? '<br>' : '\n');

const MARKDOWN_OPTIONS: MarkdownOptions = {
  extensions: [gfmToMarkdown({ tablePipeAlign: false })],
  bullet: '-',
  rule: '-',
  resourceLink: true,
  handlers: { text: verbatimText, image: verbatimImage, break: lineBreak },
};

function createHandlers(options: ExtractOptions): Record<string, Handle> {
  const title = options.title === undefined ? undefined : normalizeSpace(options.title);
  const path = (url: string) => stripBaseUrl(url, options.baseUrl, options.siteUrl);

  const heading: Handle = (state, element) => {
    const text = plainText(element);
    if (!text) {
      return undefined;
    }
    const result = defaultHandlers.h1!(state, element) as Heading;
    const id = element.properties.id;
    result.data = typeof id === 'string' && id ? { id, text } : { text };
    return result;
  };

  return {
    h1: heading,
    h2: heading,
    h3: heading,
    h4: heading,
    h5: heading,
    h6: heading,

    // The article header holds the page's first content H1. When it merely repeats the page title it is dropped (the
    // title is stored as `title`); otherwise it is a real heading, e.g. `# General` or a disambiguating title.
    header: (state, element) =>
      findAll(element, (el) => el.tagName === 'h1')
        .filter((h1) => plainText(h1) !== title)
        .map((h1) => heading(state, h1, element) as Heading),

    div: (state, element) => {
      if (hasClass(element, 'tabs-container')) {
        return tabs(state, element);
      }
      if (hasClass(element, 'theme-code-block')) {
        return codeBlock(element);
      }
      if (hasClass(element, 'theme-admonition')) {
        return admonition(state, element);
      }
      return defaultHandlers.div!(state, element);
    },

    pre: (_state, element) => code(element, null, undefined),

    details: (state, element) => {
      const summary = element.children.find((child): child is Element => isElement(child, 'summary'));
      const body = state.toFlow(state.all({ ...element, children: element.children.filter((child) => child !== summary) }));
      const label = summary ? plainText(summary) : '';
      return label ? [paragraph([strong(label)]), ...body] : body;
    },

    a: (state, element) => {
      const link = defaultHandlers.a!(state, element) as Link;
      if (!link.url || !phrasingText(link.children).trim()) {
        return link.children;
      }
      trimEdges(link.children);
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

    td: tableCell,
    th: tableCell,
  };
}

function tabs(state: State, container: Element): CorpusTabs {
  const tablist = container.children.find((child): child is Element => isElement(child, 'ul') && child.properties.role === 'tablist');
  const labels = (tablist?.children ?? []).filter((li): li is Element => isElement(li, 'li')).map(plainText);
  const panels = container.children
    .filter((child): child is Element => isElement(child, 'div'))
    .flatMap((div) => div.children.filter((child): child is Element => isElement(child) && child.properties.role === 'tabpanel'));
  return {
    type: 'corpusTabs',
    panels: panels.map((panel, i) => ({ label: labels[i] ?? '', children: state.toFlow(state.all(panel)) })),
  };
}

function codeBlock(container: Element): Code {
  const language = classNames(container)
    .map((name) => /^language-(.+)$/.exec(name)?.[1])
    .find((lang) => lang !== undefined);
  const titleElement = findAll(container, (el) => hasClassPrefix(el, 'codeBlockTitle'))[0];
  const pre = findAll(container, (el) => el.tagName === 'pre')[0];
  return code(pre ?? container, language ?? null, titleElement ? plainText(titleElement) : undefined);
}

function code(pre: Element, language: string | null, title: string | undefined): Code {
  const lines = findAll(pre, (el) => hasClass(el, 'token-line'));
  const value = lines.length > 0 ? lines.map(textContent).join('\n') : textContent(pre);
  const result: Code = { type: 'code', lang: language, meta: null, value };
  if (title) {
    result.data = { title };
  }
  return result;
}

/** An admonition becomes its content, led by `**Label:**`, e.g. `**Info:** Mind the token.` */
function admonition(state: State, element: Element): RootContent[] {
  const headingText = findAll(element, (el) => hasClassPrefix(el, 'admonitionHeading')).map(plainText)[0] ?? '';
  const label = headingText ? headingText.charAt(0).toUpperCase() + headingText.slice(1) : 'Note';
  const content = findAll(element, (el) => hasClassPrefix(el, 'admonitionContent'))[0];
  const body = content ? state.toFlow(state.all(content)) : [];
  const first = body[0];
  if (first?.type === 'paragraph') {
    first.children.unshift(strong(`${label}:`), text(' '));
  } else {
    body.unshift(paragraph([strong(`${label}:`)]));
  }
  return body;
}

/**
 * A GFM table cell holds phrasing only: each paragraph ends with a break and list items become `•` or `1.` lines, so
 * the cell keeps its line structure as `<br>`.
 */
const tableCell: Handle = (state, element) => {
  const cell = defaultHandlers.td!(state, element) as TableCell;
  cell.children = tidyBreaks(cellPhrasing(cell.children as RootContent[]));
  return cell;
};

function cellPhrasing(nodes: RootContent[]): PhrasingContent[] {
  const out: PhrasingContent[] = [];
  for (const node of nodes) {
    if (node.type === 'list') {
      out.push({ type: 'break' });
      node.children.forEach((item, i) => {
        out.push(text(`${node.ordered ? `${i + 1}.` : '•'} `), ...cellPhrasing(item.children), { type: 'break' });
      });
    } else if (node.type === 'code') {
      out.push({ type: 'inlineCode', value: node.value.replace(/\s+/g, ' ') });
    } else if (PHRASING.has(node.type)) {
      out.push(node as PhrasingContent);
    } else if ('children' in node) {
      out.push(...cellPhrasing(node.children as RootContent[]), { type: 'break' });
    }
  }
  return out;
}

const EMPHASIS = new Set(['emphasis', 'strong', 'delete']);
const PHRASING = new Set(['text', 'emphasis', 'strong', 'delete', 'inlineCode', 'break', 'link', 'image', 'html', 'linkReference', 'imageReference', 'footnoteReference']);

/** Drops breaks at the edges, repeated breaks, and the spaces around each break. */
function tidyBreaks(nodes: PhrasingContent[]): PhrasingContent[] {
  const out: PhrasingContent[] = [];
  for (const node of nodes) {
    if (node.type !== 'break' || (out.length > 0 && out[out.length - 1]!.type !== 'break')) {
      out.push(node);
    }
  }
  while (out[out.length - 1]?.type === 'break') {
    out.pop();
  }
  return trimAroundBreaks(out);
}

/**
 * Lists are written tight (hast-util-to-mdast marks an item loose when it holds a nested list), and a heading inside a
 * list or a quote becomes bold text: it opens no section there.
 */
function tidy(node: Node, nested: boolean): void {
  if (node.type === 'list' || node.type === 'listItem') {
    (node as { spread?: boolean }).spread = false;
  }
  if (node.type === 'corpusTabs') {
    (node as CorpusTabs).panels.forEach((panel) => panel.children.forEach((child) => tidy(child, nested)));
  }
  if (!('children' in node)) {
    return;
  }
  const parent = node as Parents;
  const inner = nested || node.type === 'list' || node.type === 'blockquote';
  if (inner) {
    parent.children = parent.children.map((child) => (child.type === 'heading' ? paragraph([strong(child.data?.text ?? '')]) : child)) as typeof parent.children;
  }
  // An empty `<i></i>` would otherwise be written as `**`.
  parent.children = parent.children
    .map((child) => {
      const content = EMPHASIS.has(child.type) ? phrasingText((child as Parents).children as PhrasingContent[]) : undefined;
      return content === undefined || content.trim() ? child : text(content ? ' ' : '');
    })
    .filter((child) => child.type !== 'text' || child.value !== '') as typeof parent.children;
  if (node.type === 'paragraph') {
    (node as Paragraph).children = trimAroundBreaks((node as Paragraph).children);
  }
  parent.children.forEach((child) => tidy(child, inner));
}

function trimAroundBreaks(nodes: PhrasingContent[]): PhrasingContent[] {
  nodes.forEach((node, i) => {
    if (node.type !== 'text') {
      return;
    }
    if (i === 0 || nodes[i - 1]!.type === 'break') {
      node.value = node.value.trimStart();
    }
    if (i === nodes.length - 1 || nodes[i + 1]!.type === 'break') {
      node.value = node.value.trimEnd();
    }
  });
  return nodes.filter((node) => node.type !== 'text' || node.value !== '');
}

function trimEdges(nodes: PhrasingContent[]): void {
  const first = nodes[0];
  if (first?.type === 'text') {
    first.value = first.value.trimStart();
  }
  const last = nodes[nodes.length - 1];
  if (last?.type === 'text') {
    last.value = last.value.trimEnd();
  }
}

function phrasingText(nodes: PhrasingContent[]): string {
  return nodes.map((node) => ('value' in node ? node.value : 'children' in node ? phrasingText(node.children as PhrasingContent[]) : 'alt' in node ? (node.alt ?? '') : '')).join('');
}

/** Finds `article .theme-doc-markdown`. */
function findArticle(node: HastRoot | Element, inArticle: boolean): Element | undefined {
  for (const child of node.children) {
    if (child.type !== 'element') {
      continue;
    }
    if (inArticle && hasClass(child, 'theme-doc-markdown')) {
      return child;
    }
    const found = findArticle(child, inArticle || child.tagName === 'article');
    if (found) {
      return found;
    }
  }
  return undefined;
}

/**
 * Removes markup that is not content (icons, copy buttons, heading anchors, the comments React leaves between text
 * nodes) and zero-width spaces, and turns non-breaking and other Unicode spaces outside code into plain spaces.
 */
function prepare(node: Element, inPre: boolean): void {
  node.children = node.children.filter(keep);
  if (node.tagName === 'ul' || node.tagName === 'ol') {
    node.children = listChildren(node.children);
  }
  for (const child of node.children) {
    if (child.type === 'text') {
      child.value = child.value.replace(/​/g, '');
      if (!inPre) {
        child.value = child.value.replace(/\s+/g, ' ');
      }
    } else if (child.type === 'element') {
      prepare(child, inPre || child.tagName === 'pre');
    }
  }
}

/**
 * Authors sometimes wrap list items in inline tags (`<ul><i><li>`), which the HTML parser keeps as wrappers and
 * hast-util-to-mdast would turn into one item, so the wrappers are dropped.
 */
function listChildren(nodes: ElementContent[]): ElementContent[] {
  return nodes.flatMap((child) => (child.type === 'element' && !['li', 'ul', 'ol'].includes(child.tagName) ? listChildren(child.children) : [child]));
}

function keep(node: ElementContent): boolean {
  if (node.type === 'comment') {
    return false;
  }
  return node.type !== 'element' || !(DROPPED_TAGS.has(node.tagName) || hasClass(node, 'hash-link'));
}

function isElement(node: ElementContent | HastRootContent, tagName?: string): node is Element {
  return node.type === 'element' && (tagName === undefined || node.tagName === tagName);
}

function classNames(element: Element): string[] {
  const value = element.properties.className;
  return Array.isArray(value) ? value.map(String) : [];
}

const hasClass = (element: Element, name: string) => classNames(element).includes(name);
const hasClassPrefix = (element: Element, prefix: string) => classNames(element).some((name) => name.startsWith(prefix));

function findAll(node: Element, test: (element: Element) => boolean, found: Element[] = []): Element[] {
  for (const child of node.children) {
    if (child.type === 'element') {
      if (test(child)) {
        found.push(child);
      }
      findAll(child, test, found);
    }
  }
  return found;
}

function textContent(node: Element): string {
  return node.children.map((child) => (child.type === 'text' ? child.value : child.type === 'element' ? textContent(child) : '')).join('');
}

const plainText = (element: Element) => normalizeSpace(textContent(element));

function normalizeSpace(value: string): string {
  return value.replace(/​/g, '').replace(/\s+/g, ' ').trim();
}

const text = (value: string): Text => ({ type: 'text', value });
const strong = (value: string): PhrasingContent => ({ type: 'strong', children: [text(value)] });
const paragraph = (children: PhrasingContent[]): Paragraph => ({ type: 'paragraph', children });
