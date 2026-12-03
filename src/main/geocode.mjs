// Placing opportunities on the map from their text. Location names (never anything about you) are
// looked up with OpenStreetMap's Nominatim service, at most one request per second, and cached on
// this Mac. Turn this off in Settings › Map and set positions by hand instead.
import path from 'node:path';
import { JsonFile } from './store.mjs';
import config from '../config.mjs';
import { fieldText } from '../shared/schema.mjs';
import { findPlaces, US_STATES } from '../shared/geo.mjs';

/** "Studio 4 (rural), Hudson Valley, New York — or online" → "Studio 4, Hudson Valley, New York" */
export function cleanLocation(text) {
  let t = String(text || '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/^\s*(?:residency|location|address|where|venue|place|site)\s*:\s*/i, '')
    .replace(/\s+(?:and|or|&|\+|\/)\s+(?:online|virtually|virtual|remotely|remote)\b/gi, ' ')
    .replace(/\b(?:online|virtually|virtual|remotely|remote|hybrid|in[- ]person|on[- ]site|onsite|various locations|tbc|tba|tbd)\b/gi, ' ')
    .replace(/^\s*(?:the\s+)?(?:residency|program(?:me)?|fellowship|studio|retreat|it)?\s*(?:is\s+|takes place\s+|will take place\s+|will be\s+|located\s+|based\s+|held\s+|situated\s+)*(?:in|at|near)\s+/i, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s+,/g, ',');
  // Several places or extra notes: keep the first that names somewhere.
  t = t.split(/\s*(?:;|\n|\s\|\s|\s\/\s|•|·|—|–|\.\s)\s*/).map((x) => x.replace(/^[,\s.:-]+|[,\s.:-]+$/g, '').trim()).find((x) => /\p{L}{2}/u.test(x)) || '';
  return /\p{L}{2}/u.test(t) && t.length >= 3 ? t.slice(0, 120) : '';
}

const ELIGIBILITY_BEFORE = /\b(?:artists?|applicants?|residents?|citizens?|people|those|creatives?|makers?|writers?|musicians?|candidates?)\s+(?:who\s+(?:are|live|work)\s+)?(?:living|based|residing|born|working|located|who live|who work)?\s*$/i;

/** "…a converted barn in Marfa, Texas…" → { q: 'Marfa, Texas', phrase } (skips "artists based in X"). */
export function locationFromText(text) {
  const s = String(text || '').slice(0, 6000);
  const re = /\b(?:in|at|near|outside(?: of)?|located in|based in|situated in)\s+((?:[A-Z][\p{L}'’.-]+)(?:[ -](?:[A-Z][\p{L}'’.-]+|de|del|des|du|la|le|sur|am|an|im|upon|on|di|da)){0,4}),\s*([A-Z][\p{L}.]+(?:\s[A-Z][\p{L}.]+){0,2}|[A-Z]{2}\b)/gu;
  let m;
  while ((m = re.exec(s))) {
    if (ELIGIBILITY_BEFORE.test(s.slice(Math.max(0, m.index - 40), m.index))) continue;
    const where = m[2].replace(/\.+$/, '');
    const place = findPlaces(where)[0];
    if (!place || place.index !== 0) continue;
    return { q: `${m[1]}, ${where}`, phrase: m[0] };
  }
  return null;
}

const ELIGIBILITY_SENTENCE = /\b(?:open to|eligib\w*|citizens?|nationals?|applicants?|artists? (?:from|based|living|residing|who live)|residents of|must (?:live|reside|be based))\b/i;
const LOCATIVE_BEFORE = /\b(?:in|at|near|located|based|situated|nestled|overlooking|outside|set)\b[^.]{0,40}$/i;

/** A state or country the page says the residency is in ("in the mountains of North Carolina"). */
export function regionFromText(text) {
  const sentences = String(text || '').slice(0, 4000).split(/(?<=[.!?])\s+|\n+/);
  for (const sentence of sentences) {
    if (ELIGIBILITY_SENTENCE.test(sentence)) continue;
    for (const p of findPlaces(sentence)) {
      if (!LOCATIVE_BEFORE.test(sentence.slice(Math.max(0, p.index - 45), p.index))) continue;
      const state = p.kind === 'state' || US_STATES.some(([n]) => n === p.name);
      const phrase = sentence.trim().replace(/\s+/g, ' ');
      return { q: state ? `${p.name}, United States` : p.name.replace(' (country)', ''), precision: state ? 'region' : 'country', phrase: phrase.length > 120 ? `${phrase.slice(0, 119)}…` : phrase };
    }
  }
  return null;
}

/**
 * What to look up for an opportunity, most precise first.
 * @returns {{ q: string, precision: 'place'|'region'|'country', from: 'location'|'text'|'name', phrase?: string }[]}
 */
export function queriesFor(opp) {
  const out = [];
  const add = (q, precision, from, phrase) => {
    q = String(q || '').trim();
    if (q && !out.some((x) => x.q.toLowerCase() === q.toLowerCase())) out.push({ q, precision, from, ...(phrase ? { phrase } : {}) });
  };
  const broad = (text, from) => {
    for (const p of findPlaces(text)) {
      if (p.kind === 'state' || US_STATES.some(([n]) => n === p.name)) add(`${p.name}, United States`, 'region', from);
      else add(p.name.replace(' (country)', ''), 'country', from);
      break;
    }
  };
  const loc = cleanLocation(fieldText('location', opp.fields?.location));
  if (loc) {
    add(loc, 'place', 'location');
    const parts = loc.split(/\s*,\s*/).filter(Boolean);
    if (parts.length > 2) add(parts.slice(-2).join(', '), 'place', 'location');
    broad(loc, 'location');
    return out;
  }
  // No location recorded: look for one in what the page says.
  for (const text of [opp.fields?.description?.value, opp.pageExcerpt]) {
    const hit = locationFromText(text);
    if (hit) { add(hit.q, 'place', 'text', hit.phrase); break; }
  }
  broad([oppText(opp, 'name'), oppText(opp, 'organization')].join(' · '), 'name');
  if (!out.length) {
    for (const text of [opp.fields?.description?.value, opp.pageExcerpt]) {
      const hit = regionFromText(text);
      if (hit) { add(hit.q, hit.precision, 'text', hit.phrase); break; }
    }
  }
  return out;
}

function oppText(opp, key) {
  return fieldText(key, opp.fields?.[key]) || '';
}

/** Whether Atelier should (re)place this opportunity on the map. */
export function needsPlacing(opp) {
  if (!opp || opp.status === 'dismissed') return false;
  if (opp.fields?.mode?.value === 'Online') return false;
  if (opp.geo?.source === 'manual') return false;
  if (!opp.geo) return true;
  // The location text changed since it was placed (or it was placed by an older version).
  return (queriesFor(opp)[0]?.q || null) !== (opp.geo.key ?? null);
}

export class Geocoder {
  constructor({ dir, fetchImpl = globalThis.fetch, minIntervalMs = 1100 }) {
    this.cache = new JsonFile(path.join(dir, 'geocache.json'), { version: 1, entries: {} });
    this.fetchImpl = fetchImpl;
    this.minIntervalMs = minIntervalMs;
    this.last = 0;
    this.queue = Promise.resolve();
  }

  static queryFor(opp) {
    return queriesFor(opp)[0]?.q || null;
  }

  lookup(query) {
    const key = query.toLowerCase();
    if (key in this.cache.data.entries) return Promise.resolve(this.cache.data.entries[key]);
    // One request at a time, one per second (Nominatim's usage policy).
    this.queue = this.queue.catch(() => null).then(async () => {
      if (key in this.cache.data.entries) return this.cache.data.entries[key];
      const wait = this.last + this.minIntervalMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.last = Date.now();
      const url = `${process.env.ATELIER_GEOCODE_ENDPOINT || config.geocoding.endpoint}?format=jsonv2&limit=1&addressdetails=0&q=${encodeURIComponent(query)}`;
      const res = await this.fetchImpl(url, { headers: { 'User-Agent': config.geocoding.userAgent, 'Accept-Language': 'en' } });
      if (!res.ok) throw new Error(`Map lookup failed (${res.status})`);
      const list = await res.json();
      const hit = list?.[0];
      const entry = hit ? { lat: Number(hit.lat), lon: Number(hit.lon), label: hit.display_name, type: hit.addresstype || hit.type, at: new Date().toISOString() } : null;
      this.cache.data.entries[key] = entry;
      this.cache.save();
      return entry;
    });
    return this.queue;
  }

  /**
   * Works out where an opportunity is: tries each query, most precise first.
   * Returns the record to store as opp.geo. Network errors are thrown.
   */
  async place(opp) {
    const qs = queriesFor(opp);
    const at = new Date().toISOString();
    if (!qs.length) return { noLocation: true, key: null, at };
    for (const c of qs) {
      const hit = await this.lookup(c.q);
      if (!hit) continue;
      const broadHit = /^(country|state|region|province|county|continent)$/.test(hit.type || '');
      return {
        lat: hit.lat, lon: hit.lon, label: hit.label, type: hit.type, query: c.q, key: qs[0].q,
        source: 'lookup', from: c.from, ...(c.phrase ? { phrase: c.phrase } : {}),
        approximate: c.precision !== 'place' || broadHit || undefined, at,
      };
    }
    return { notFound: true, query: qs[0].q, key: qs[0].q, at };
  }

  flush() {
    if (this.cache.pending) this.cache.flush();
  }
}
