// Where the map’s background images (tiles) come from (used by the app process and Settings). Settings › Map chooses:
//   osm     OpenStreetMap's own tiles. No key. Atelier identifies itself as their policy asks.
//   carto   CARTO Voyager. Since 2026 CARTO needs a free API key (carto.com/basemaps/apikey).
//   custom  Any https tile address with {z}/{x}/{y}.

export const MAP_STYLES = [
  { value: 'osm', label: 'OpenStreetMap (no key needed)' },
  { value: 'carto', label: 'CARTO Voyager (needs a free CARTO key)' },
  { value: 'custom', label: 'Custom tile address' },
];

export const PROVIDERS = {
  osm: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    maxZoom: 19,
  },
  carto: {
    url: 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key={key}',
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors © <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>',
    maxZoom: 20,
  },
};

const TILE_URL = /^https:\/\/(?:\{s\}\.)?[^\s{}/]+\/[^\s]*\{z\}[^\s]*\{x\}[^\s]*\{y\}/i;
const LOCAL_TILE_URL = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/[^\s]*\{z\}[^\s]*\{x\}[^\s]*\{y\}/i;

/** Whether a custom tile address looks usable. */
export function validTileUrl(url) {
  const u = String(url || '').trim();
  return TILE_URL.test(u) || LOCAL_TILE_URL.test(u);
}

/**
 * The tile layer the map should use.
 * @param {{ style?: string, customUrl?: string, customAttribution?: string }} map  settings.map
 * @param {{ cartoKey?: string|null, osmUrl?: string }} opts
 * @returns {{ style: string, url: string, attribution: string, maxZoom: number, subdomains?: string, notice?: string }}
 */
export function tileLayerConfig(map = {}, { cartoKey = null, osmUrl } = {}) {
  const osm = { style: 'osm', ...PROVIDERS.osm, ...(osmUrl ? { url: osmUrl } : {}) };
  const style = map.style || 'osm';
  if (style === 'carto') {
    if (!cartoKey) return { ...osm, notice: 'CARTO needs an API key, so the map is using OpenStreetMap. Add a free key in Settings › Map, or keep OpenStreetMap.' };
    return { style, ...PROVIDERS.carto, url: PROVIDERS.carto.url.replace('{key}', encodeURIComponent(cartoKey)) };
  }
  if (style === 'custom') {
    const url = String(map.customUrl || '').trim();
    if (!validTileUrl(url)) return { ...osm, notice: 'The custom tile address in Settings › Map isn’t a usable https address with {z}, {x} and {y}, so the map is using OpenStreetMap.' };
    return {
      style,
      url,
      attribution: String(map.customAttribution || '').trim() || '© OpenStreetMap contributors',
      maxZoom: 19,
      ...(url.includes('{s}') ? { subdomains: 'abc' } : {}),
    };
  }
  return osm;
}

/** URL patterns (for Electron's request filter) that match a tile address's host. */
export function tileHostPatterns(url) {
  try {
    const u = new URL(String(url).replace(/\{s\}/g, 'a').replace(/\{[a-z]+\}/gi, '0'));
    const host = String(url).includes('{s}') ? `*.${u.hostname.split('.').slice(1).join('.')}` : u.hostname;
    return [`${u.protocol}//${host}${u.port ? `:${u.port}` : ''}/*`];
  } catch {
    return [];
  }
}
