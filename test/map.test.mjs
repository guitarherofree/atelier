// Placing opportunities on the map from their text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanLocation, locationFromText, regionFromText, queriesFor, needsPlacing, Geocoder } from '../src/main/geocode.mjs';
import { isResidencyLike } from '../src/shared/schema.mjs';

const opp = (location, extra = {}) => ({ status: 'new', fields: { ...(location ? { location: { value: location } } : {}), ...(extra.fields || {}) }, ...extra, fields: { ...(location ? { location: { value: location } } : {}), ...(extra.fields || {}) } });
const qs = (o) => queriesFor(o).map((x) => x.q);

test('location text is cleaned before it is looked up', () => {
  assert.equal(cleanLocation('Berlin, Germany'), 'Berlin, Germany');
  assert.equal(cleanLocation('Studio 4 (rural), Hudson Valley, New York — or online'), 'Studio 4, Hudson Valley, New York');
  assert.equal(cleanLocation('Hybrid · Lisbon, Portugal'), 'Lisbon, Portugal');
  assert.equal(cleanLocation('Online / Berlin, Germany'), 'Berlin, Germany');
  assert.equal(cleanLocation('The residency takes place in Bergen, Norway.'), 'Bergen, Norway');
  assert.equal(cleanLocation('Location: Banff, Alberta, Canada'), 'Banff, Alberta, Canada');
  assert.equal(cleanLocation('In person: Marfa, Texas; online sessions'), 'Marfa, Texas');
  for (const nothing of ['Online', 'Remote', 'Various locations', 'TBA', '']) assert.equal(cleanLocation(nothing), '', nothing);
});

test('each place gets broader fallbacks: the last parts, then the state or country', () => {
  assert.deepEqual(qs(opp('Kreuzberg, Berlin, Germany')), ['Kreuzberg, Berlin, Germany', 'Berlin, Germany', 'Germany']);
  assert.deepEqual(qs(opp('Asheville, NC')), ['Asheville, NC', 'North Carolina, United States']);
  assert.deepEqual(qs(opp('Tbilisi, Georgia')), ['Tbilisi, Georgia', 'Georgia']);
  assert.deepEqual(qs(opp('Germany')), ['Germany']);
});

test('with no location recorded, the page text is read (but not eligibility wording)', () => {
  assert.deepEqual(locationFromText('Housed in a converted barn in Marfa, Texas, the residency offers…'), { q: 'Marfa, Texas', phrase: 'in Marfa, Texas' });
  assert.equal(locationFromText('Open to artists based in Lagos, Nigeria. The studio is in Accra, Ghana.').q, 'Accra, Ghana');
  assert.equal(locationFromText('We welcome artists from anywhere in the world.'), null);
  assert.equal(locationFromText('Meet us in Room 4, Building B.'), null, 'only real states and countries count');
  const fromPage = queriesFor({ fields: { name: { value: 'Spring Residency' } }, pageExcerpt: 'Our studios are located in Asheville, North Carolina, in the mountains.' });
  assert.deepEqual(fromPage[0], { q: 'Asheville, North Carolina', precision: 'place', from: 'text', phrase: 'located in Asheville, North Carolina' });
  // Last resort: a state or country in the name.
  assert.deepEqual(queriesFor({ fields: { name: { value: 'Vermont Studio Center Fellowship' } } }), [{ q: 'Vermont, United States', precision: 'region', from: 'name' }]);
  assert.deepEqual(queriesFor({ fields: { name: { value: 'Spring Residency' } } }), []);
  // Or a state or country the page says it's in (not who may apply).
  const hills = queriesFor({ fields: { name: { value: 'Spring 2027 Residency Open Call' } }, pageExcerpt: 'Hillside Studios offers month-long residencies in the mountains of North Carolina for artists working in any discipline. Open to artists from Canada.' });
  assert.deepEqual(hills.map((x) => [x.q, x.precision, x.from]), [['North Carolina, United States', 'region', 'text']]);
  assert.equal(regionFromText('Open to artists from Canada and Mexico.'), null);
  assert.equal(regionFromText('We celebrate Japanese printmaking traditions.'), null);
});

test('what needs placing', () => {
  assert.equal(needsPlacing(opp('Berlin, Germany')), true);
  assert.equal(needsPlacing(opp('Berlin, Germany', { status: 'dismissed' })), false);
  assert.equal(needsPlacing(opp('Berlin, Germany', { fields: { mode: { value: 'Online' } } })), false);
  assert.equal(needsPlacing(opp('Berlin, Germany', { geo: { lat: 1, lon: 2, source: 'manual' } })), false, 'never moves what you placed');
  assert.equal(needsPlacing(opp('Berlin, Germany', { geo: { lat: 52.5, lon: 13.4, key: 'Berlin, Germany' } })), false);
  assert.equal(needsPlacing(opp('Leipzig, Germany', { geo: { lat: 52.5, lon: 13.4, key: 'Berlin, Germany' } })), true, 'location changed');
  assert.equal(needsPlacing(opp('Berlin, Germany', { geo: { lat: 52.5, lon: 13.4, query: 'Berlin, Germany' } })), true, 'placed by 1.0: once more');
  assert.equal(needsPlacing(opp('', { geo: { noLocation: true, key: null } })), false);
  assert.equal(needsPlacing(opp('Berlin, Germany', { geo: { noLocation: true, key: null } })), true, 'a location was added');
  assert.equal(needsPlacing(opp('Atlantis', { geo: { notFound: true, key: 'Atlantis' } })), false, 'not looked up again');
});

test('placing tries the most precise query first and says when it is approximate', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-map-'));
  const asked = [];
  const known = { 'germany': [51.1, 10.4, 'country'], 'berlin, germany': [52.52, 13.4, 'city'] };
  const fetchImpl = async (url) => {
    const q = new URL(url).searchParams.get('q');
    asked.push(q);
    if (q === 'boom') return { ok: false, status: 503 };
    const k = known[q.toLowerCase()];
    return { ok: true, json: async () => (k ? [{ lat: String(k[0]), lon: String(k[1]), display_name: q, addresstype: k[2] }] : []) };
  };
  const g = new Geocoder({ dir, fetchImpl, minIntervalMs: 0 });
  const exact = await g.place(opp('Kreuzberg Studios, Berlin, Germany'));
  assert.deepEqual(asked, ['Kreuzberg Studios, Berlin, Germany', 'Berlin, Germany']);
  assert.equal(exact.lat, 52.52);
  assert.equal(exact.query, 'Berlin, Germany');
  assert.equal(exact.key, 'Kreuzberg Studios, Berlin, Germany');
  assert.equal(exact.approximate, undefined);
  const rough = await g.place(opp('Somewhere rural, Germany'));
  assert.equal(rough.query, 'Germany');
  assert.equal(rough.approximate, true);
  assert.equal((await g.place(opp('Germany'))).approximate, true, 'a whole country is approximate');
  const none = await g.place(opp('Atlantis'));
  assert.deepEqual([none.notFound, none.key], [true, 'Atlantis']);
  assert.deepEqual(await g.place(opp('')), { noLocation: true, key: null, at: (await g.place(opp(''))).at });
  // Answers are cached: asking again sends nothing.
  const before = asked.length;
  await g.place(opp('Kreuzberg Studios, Berlin, Germany'));
  assert.equal(asked.length, before);
  await assert.rejects(g.place(opp('boom')), /Map lookup failed \(503\)/);
});

test('which opportunities count as residencies on the map', () => {
  assert.ok(isResidencyLike({ fields: { type: { value: 'Residency' } } }));
  assert.ok(isResidencyLike({ fields: {} }));
  assert.ok(isResidencyLike({ fields: { type: { value: 'Fellowship' } } }));
  assert.ok(!isResidencyLike({ fields: { type: { value: 'Grant' }, name: { value: 'Project Grant' } } }));
  assert.ok(isResidencyLike({ fields: { type: { value: 'Grant' }, name: { value: 'Residency Travel Grant' } } }));
});
