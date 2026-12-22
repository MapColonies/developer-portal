// Loads the widget's TS/TSX under node:test. jiti's hooks read their options from the env, so set them first.
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

process.env.JITI_JSX = '1';
// Modules that exist only inside a Docusaurus build (webpack aliases) point at small stubs.
process.env.JITI_ALIAS = JSON.stringify({
  '@docusaurus/Link': path('stubs/Link.tsx'),
  '@docusaurus/ErrorBoundary': path('stubs/ErrorBoundary.tsx'),
  '@docusaurus/useDocusaurusContext': path('stubs/useDocusaurusContext.ts'),
  '@docusaurus/theme-common': path('stubs/theme-common.tsx'),
  '@docusaurus/theme-common/internal': path('stubs/theme-common.tsx'),
  '@theme/CodeBlock': path('stubs/CodeBlock.tsx'),
  '@site': path('..'),
});
await import('jiti/register');

// Registered after jiti so it runs first and keeps CSS imports away from jiti's transform.
register('./css-hooks.mjs', import.meta.url);
