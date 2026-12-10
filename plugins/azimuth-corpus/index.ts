import fs from 'node:fs';
import path from 'node:path';
import logger from '@docusaurus/logger';
import type { LoadContext, Plugin, Props } from '@docusaurus/types';
import { assembleCorpus } from './corpus';
import { extractSections } from './html';
import { loadOpenApiSpecs, type RedocPluginLike } from './openapi';
import { normalizePath, stripBaseUrl } from './paths';
import type { AzimuthCorpus, CorpusPage } from './types';

export const CORPUS_FILE_NAME = 'azimuth-corpus.json';

const DOCS_PLUGIN_NAME = 'docusaurus-plugin-content-docs';

/** The part of a loaded doc that we read (docusaurus-plugin-content-docs `LoadedContent`). */
interface DocLike {
  title: string;
  permalink: string;
  draft?: boolean;
  unlisted?: boolean;
  frontMatter: { description?: unknown };
}

interface DocsContentLike {
  loadedVersions: { docs: DocLike[] }[];
}

/** A string that must be in a block of the page at `path`, inside the tab panel `tab` when one is given. */
export interface RequiredContent {
  path: string;
  tab?: string;
  text: string;
}

export interface AzimuthCorpusOptions {
  requiredContent?: readonly RequiredContent[];
}

/**
 * Content that Docusaurus's lunr index drops. The build fails when it is missing, so a Docusaurus or theme markup
 * change cannot publish a corpus without it.
 */
export const REQUIRED_CONTENT: readonly RequiredContent[] = [
  { path: '/docs/MapColonies/Raster/Guides/raster-getting-started', tab: 'Fetch All Layers (Pagination)', text: 'You can enquire all raster products' },
  { path: '/docs/MapColonies/3D/Guides/3d-getting-started', tab: 'Fetch All Layers (Pagination)', text: 'maxRecords="200"' },
];

/** Describes each entry of `required` that is not in the corpus. */
export function findMissingContent(corpus: AzimuthCorpus, required: readonly RequiredContent[]): string[] {
  return required
    .filter(({ path: pagePath, tab, text }) => {
      const page = corpus.pages.find((p) => p.path === pagePath);
      return !page?.sections.some((section) =>
        section.blocks.some((block) => (tab === undefined || block.tabs?.includes(tab) === true) && (block.type === 'text' ? block.text : block.code).includes(text)),
      );
    })
    .map(({ path: pagePath, tab, text }) => `${JSON.stringify(text)} on ${pagePath}${tab === undefined ? '' : ` in tab "${tab}"`}`);
}

/**
 * Writes `azimuth-corpus.json` (contract v1, see ./types.ts) into the build output, so GitHub Pages serves it at
 * `<site url><baseUrl>azimuth-corpus.json`. Used by the AzimuthAI chatbot instead of Docusaurus's lunr index.
 */
export default function azimuthCorpusPlugin(_context: LoadContext, pluginOptions: AzimuthCorpusOptions = {}): Plugin {
  const requiredContent = pluginOptions.requiredContent ?? REQUIRED_CONTENT;
  return {
    name: 'azimuth-corpus',

    async postBuild(props: Props) {
      const { outDir, baseUrl, siteDir, siteConfig, plugins } = props;
      const options = { baseUrl, siteUrl: siteConfig.url };

      const docs = plugins
        .filter((plugin) => plugin.name === DOCS_PLUGIN_NAME)
        .flatMap((plugin) => (plugin.content as DocsContentLike | undefined)?.loadedVersions ?? [])
        .flatMap((version) => version.docs);
      if (docs.length === 0) {
        throw new Error('[azimuth-corpus] the docs plugin loaded no documents');
      }

      const pages: CorpusPage[] = [];
      for (const doc of docs) {
        if (doc.draft || doc.unlisted) {
          continue;
        }
        const pagePath = normalizePath(stripBaseUrl(doc.permalink, baseUrl));
        const htmlFile = path.join(outDir, pagePath, 'index.html');
        if (!fs.existsSync(htmlFile)) {
          throw new Error(`[azimuth-corpus] no built HTML for ${doc.permalink} (expected ${htmlFile})`);
        }
        const sections = extractSections(fs.readFileSync(htmlFile, 'utf8'), { ...options, title: doc.title });
        if (sections === null) {
          throw new Error(`[azimuth-corpus] ${htmlFile} has no "article .theme-doc-markdown", did the theme markup change?`);
        }

        const page: CorpusPage = { path: pagePath, title: doc.title, sections };
        if (typeof doc.frontMatter.description === 'string' && doc.frontMatter.description.trim()) {
          page.description = doc.frontMatter.description.trim();
        }
        pages.push(page);
      }

      const staticDirs = siteConfig.staticDirectories;
      const openapi = loadOpenApiSpecs(plugins as unknown as RedocPluginLike[], siteDir, staticDirs, baseUrl);

      const corpus = assembleCorpus(pages, openapi, new Date());
      const missing = findMissingContent(corpus, requiredContent);
      if (missing.length > 0) {
        throw new Error(`[azimuth-corpus] known content is missing from the corpus: ${missing.join('; ')}`);
      }
      const target = path.join(outDir, CORPUS_FILE_NAME);
      fs.writeFileSync(target, JSON.stringify(corpus));

      const kib = (fs.statSync(target).size / 1024).toFixed(0);
      logger.success`[azimuth-corpus] wrote ${CORPUS_FILE_NAME}: ${corpus.pages.length} pages, ${corpus.openapi.length} OpenAPI specs, ${kib} KiB, version ${corpus.version.slice(0, 12)}`;
    },
  };
}
