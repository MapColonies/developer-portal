interface SiteConfig {
  url: string;
  baseUrl: string;
  customFields?: Record<string, unknown>;
}

let siteConfig: SiteConfig = { url: 'https://mapcolonies.github.io', baseUrl: '/developer-portal/' };

/** Tests set the site config that components read through useDocusaurusContext(). */
export function setSiteConfig(next: Partial<SiteConfig>): void {
  siteConfig = { ...siteConfig, ...next };
}

export default function useDocusaurusContext(): { siteConfig: SiteConfig } {
  return { siteConfig };
}
