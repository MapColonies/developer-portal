import React, { isValidElement, useMemo, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import CodeBlock from '@theme/CodeBlock';
import { linkCitationMarkers } from './citations';
import { buildAllowedOrigins, resolveLink, type LinkContext } from './links';
import SiteLink from './SiteLink';
import { isSuggestedRequestLabel } from './suggested';
import type { Source } from './types';
import styles from './styles.module.css';

interface MarkdownProps {
  text: string;
  /** the passages offered to the LLM; `[n]` markers in `text` link to the matching one */
  sources: Source[];
  /** siteConfig.url */
  siteUrl: string;
  /** siteConfig.baseUrl */
  baseUrl: string;
}

const remarkPlugins = [remarkGfm];

const CITATION_TEXT = /^\[\d+\]$/;

/** Undoes percent-encoding, so a source URL matches the link react-markdown encoded from it. */
function decoded(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(textOf).join('');
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return textOf(node.props.children);
  }
  return '';
}

/**
 * Renders the model's Markdown. No raw HTML is ever interpreted (react-markdown escapes it, and no rehype-raw
 * is installed). Links survive only when resolveLink() allows them; images are never fetched.
 */
export default function Markdown({ text, sources, siteUrl, baseUrl }: MarkdownProps): JSX.Element {
  const linkContext = useMemo<LinkContext>(() => {
    const locationOrigin = typeof window === 'undefined' ? '' : window.location.origin;
    return { allowedOrigins: buildAllowedOrigins(siteUrl, locationOrigin), locationOrigin, baseUrl };
  }, [siteUrl, baseUrl]);

  const components = useMemo<Components>(
    () => ({
      a({ href, children }) {
        const link = resolveLink(href, linkContext);
        if (link === null) {
          return <span>{children}</span>;
        }
        const source = href === undefined ? undefined : sources.find((s) => decoded(s.url) === decoded(href));
        const isMarker = CITATION_TEXT.test(textOf(children));
        const props = {
          className: isMarker ? styles.citationMarker : undefined,
          // "[1]" is one left-to-right unit, whatever the direction of the text around it
          dir: isMarker ? ('ltr' as const) : undefined,
          'aria-label': isMarker && source ? `Source ${source.id}: ${source.title}` : undefined,
          title: isMarker && source ? source.title : undefined,
        };
        return (
          <SiteLink link={link} {...props}>
            {children}
          </SiteLink>
        );
      },
      p({ children }) {
        if (isSuggestedRequestLabel(textOf(children))) {
          // an English label, and the request below it is code: left-to-right inside a right-to-left message
          return (
            <p dir="ltr" className={styles.suggestedLabel}>
              {children}
            </p>
          );
        }
        return <p>{children}</p>;
      },
      code({ children }) {
        // only inline code gets here (fenced code is rendered by `pre`)
        return (
          <code dir="ltr" className={styles.inlineCode}>
            {children}
          </code>
        );
      },
      img({ alt }) {
        return <span>{alt}</span>;
      },
      pre({ children }) {
        const code = React.Children.toArray(children).find((child) => isValidElement(child));
        const props = isValidElement<{ className?: string; children?: ReactNode }>(code) ? code.props : {};
        const language = /language-([^\s]+)/.exec(props.className ?? '')?.[1];
        return (
          // code is always left-to-right, even inside a right-to-left message
          <div dir="ltr" className={styles.code}>
            <CodeBlock language={language}>{textOf(props.children).replace(/\n$/, '')}</CodeBlock>
          </div>
        );
      },
      table({ children }) {
        return (
          <div className={styles.tableWrap}>
            <table>{children}</table>
          </div>
        );
      },
    }),
    [linkContext, sources]
  );

  const markdown = useMemo(() => linkCitationMarkers(text, sources), [text, sources]);

  return (
    <ReactMarkdown remarkPlugins={remarkPlugins} components={components}>
      {markdown}
    </ReactMarkdown>
  );
}
