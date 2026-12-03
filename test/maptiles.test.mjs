// Map images: OpenStreetMap by default, CARTO with a key, or a custom tile address.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tileLayerConfig, tileHostPatterns, validTileUrl, MAP_STYLES } from '../src/shared/maptiles.mjs';
import config, { DEFAULT_SETTINGS } from '../src/config.mjs';

test('OpenStreetMap is the default and needs no key', () => {
  assert.equal(DEFAULT_SETTINGS.map.style, 'osm');
  const t = tileLayerConfig(DEFAULT_SETTINGS.map);
  assert.equal(t.style, 'osm');
  assert.equal(t.url, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  assert.match(t.attribution, /OpenStreetMap/);
  assert.equal(t.notice, undefined);
  assert.equal(t.subdomains, undefined, 'the policy asks for the single tile.openstreetmap.org host');
  assert.deepEqual(MAP_STYLES.map((s) => s.value), ['osm', 'carto', 'custom']);
});

test('CARTO is used only with a key, otherwise the map falls back and says why', () => {
  const none = tileLayerConfig({ style: 'carto' });
  assert.equal(none.style, 'osm');
  assert.match(none.notice, /CARTO needs an API key/);
  const keyed = tileLayerConfig({ style: 'carto' }, { cartoKey: 'abc 123' });
  assert.equal(keyed.style, 'carto');
  assert.equal(keyed.url, 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=abc%20123');
  assert.match(keyed.attribution, /CARTO/);
});

test('a custom tile address must be https with {z}, {x} and {y}', () => {
  assert.ok(validTileUrl('https://tiles.example.org/{z}/{x}/{y}.png'));
  assert.ok(validTileUrl('http://127.0.0.1:8080/tiles/{z}/{x}/{y}.png'), 'local test servers');
  assert.ok(!validTileUrl('http://tiles.example.org/{z}/{x}/{y}.png'));
  assert.ok(!validTileUrl('https://tiles.example.org/map.png'));
  assert.ok(!validTileUrl(''));
  const bad = tileLayerConfig({ style: 'custom', customUrl: 'tiles.example.org' });
  assert.equal(bad.style, 'osm');
  assert.match(bad.notice, /custom tile address/);
  const ok = tileLayerConfig({ style: 'custom', customUrl: 'https://{s}.tiles.example.org/{z}/{x}/{y}.png', customAttribution: '© Example' });
  assert.deepEqual([ok.style, ok.subdomains, ok.attribution], ['custom', 'abc', '© Example']);
});

test('tile requests are matched by host so Atelier can identify itself', () => {
  assert.deepEqual(tileHostPatterns('https://tile.openstreetmap.org/{z}/{x}/{y}.png'), ['https://tile.openstreetmap.org/*']);
  assert.deepEqual(tileHostPatterns('https://{s}.tiles.example.org/{z}/{x}/{y}.png'), ['https://*.tiles.example.org/*']);
  assert.deepEqual(tileHostPatterns('http://127.0.0.1:4321/tiles/{z}/{x}/{y}.png'), ['http://127.0.0.1:4321/*']);
  assert.deepEqual(tileHostPatterns('not a url'), []);
  assert.equal(config.map.userAgent('1.1.1'), 'Atelier/1.1.1 (+https://github.com/guitarherofree/atelier)');
});
