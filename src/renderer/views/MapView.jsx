// Where residencies are: one numbered marker per place (nearby places merge when you zoom out).
// Click a number to see the opportunities there. Online opportunities are listed separately.
import { useEffect, useRef, useState } from 'preact/hooks';
import L from 'leaflet';
import { Globe, MapPin, Crosshair, X, Loader } from 'lucide-preact';
import { data, go, call, meta, appByOpp, toast, uiPrefs, setUiPref } from '../lib/store.js';
import { oppName, fieldText, FOCUS_FILTERS, matchesFocus, isResidencyLike } from '../../shared/schema.mjs';
import { Button, DeadlineBadge, Select } from '../components/Common.jsx';
import { OppCard } from '../components/OppCard.jsx';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const SHOW_OPTIONS = [
  { value: 'residencies', label: 'All residencies' },
  { value: 'saved', label: 'Saved and applying' },
  { value: 'new', label: 'New in Discover' },
  { value: 'all', label: 'Everything, including grants' },
];

function shows(o, show, apps) {
  if (show === 'all') return true;
  if (!isResidencyLike(o)) return false;
  const mine = o.status === 'saved' || apps.get(o.id);
  if (show === 'saved') return Boolean(mine);
  if (show === 'new') return !mine && o.status === 'new';
  return true;
}

const placeKey = (o) => `${o.geo.lat.toFixed(3)},${o.geo.lon.toFixed(3)}`;

/** Opportunities at the same spot, as one place. */
function groupPlaces(placed) {
  const by = new Map();
  for (const o of placed) {
    const k = placeKey(o);
    if (!by.has(k)) by.set(k, { key: k, lat: o.geo.lat, lon: o.geo.lon, opps: [] });
    by.get(k).opps.push(o);
  }
  return [...by.values()];
}

/** What to call a place: the location as the listing wrote it, else the start of the map's name for it. */
function placeName(place) {
  const fromText = place.opps.map((o) => fieldText('location', o.fields?.location)).find(Boolean);
  if (fromText) return fromText.length > 70 ? `${fromText.slice(0, 69)}…` : fromText;
  return (place.opps[0].geo.label || '').split(',').slice(0, 3).join(',').trim() || 'This place';
}

/** Merges places that would overlap on screen at the current zoom. */
function clusterPlaces(map, places) {
  const zoom = map.getZoom();
  const out = [];
  for (const p of places) {
    const pt = map.project([p.lat, p.lon], zoom);
    const near = out.find((c) => c.pt.distanceTo(pt) < 42);
    if (near) {
      const n = near.places.length;
      near.pt = L.point((near.pt.x * n + pt.x) / (n + 1), (near.pt.y * n + pt.y) / (n + 1));
      near.places.push(p);
    } else {
      out.push({ pt, places: [p] });
    }
  }
  return out.map((c) => ({ latlng: map.unproject(c.pt, zoom), places: c.places, count: c.places.reduce((n, p) => n + p.opps.length, 0) }));
}

function placementNote(o) {
  const g = o.geo || {};
  if (g.source === 'manual') return 'Placed by you';
  if (g.from === 'text' && g.phrase) return `${g.approximate ? 'Placed roughly, from' : 'Placed from'} the page text: “${g.phrase}”`;
  if (g.from === 'name') return `Placed roughly, from the name (${g.query})`;
  if (g.approximate) return `Placed roughly (${g.query}): the listing doesn’t say exactly where`;
  return '';
}

export function MapView() {
  const el = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const fitted = useRef('');
  const show = uiPrefs.value.mapShow || 'residencies';
  const focus = uiPrefs.value.mapFocus || '';
  const [selected, setSelected] = useState(null); // place keys
  const [moving, setMoving] = useState(null); // an opportunity being placed by hand
  const [zoom, setZoom] = useState(2);
  const [placing, setPlacing] = useState(false);
  const [placeError, setPlaceError] = useState('');
  const tiles = useRef(null);
  const [tileNotice, setTileNotice] = useState('');
  const ms = data.value.settings.map || {};
  const tileSig = `${ms.style || 'osm'}|${ms.customUrl || ''}|${ms.customAttribution || ''}|${meta.value.secrets?.carto ? 1 : 0}`;
  const apps = appByOpp.value;
  const lookupsOn = data.value.settings.map?.geocode !== false;

  const visible = data.value.opportunities.filter((o) => o.status !== 'dismissed' && matchesFocus(o, focus) && shows(o, show, apps));
  const online = visible.filter((o) => o.fields?.mode?.value === 'Online');
  const placed = visible.filter((o) => o.geo?.lat != null && o.fields?.mode?.value !== 'Online');
  const unplaced = visible.filter((o) => o.fields?.mode?.value !== 'Online' && o.geo?.lat == null);
  const waiting = unplaced.filter((o) => !o.geo && lookupsOn);
  const notPlaced = unplaced.filter((o) => !waiting.includes(o));
  const places = groupPlaces(placed);
  const placesSig = places.map((p) => `${p.key}:${p.opps.map((o) => o.id).join(',')}`).join('|');

  // Place anything new as soon as the map opens (one lookup a second; markers appear as they're found).
  useEffect(() => {
    if (!lookupsOn) return;
    let live = true;
    setPlacing(true);
    call('opp:geocodeMissing').then((r) => {
      if (!live) return;
      setPlacing(false);
      setPlaceError(r?.error || '');
    });
    return () => { live = false; };
  }, [lookupsOn, waiting.length > 0]);

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { worldCopyJump: true, zoomControl: true, attributionControl: true }).setView([30, -20], 2);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    m.on('zoomend', () => setZoom(m.getZoom()));
    return () => { m.remove(); map.current = null; };
  }, []);

  // The background map, from the source chosen in Settings › Map (OpenStreetMap by default).
  useEffect(() => {
    let live = true;
    call('map:tiles').then((t) => {
      const m = map.current;
      if (!live || !m || !t?.url) return;
      tiles.current?.remove();
      tiles.current = L.tileLayer(t.url, {
        attribution: t.attribution,
        maxZoom: t.maxZoom || 19,
        className: `tiles-${t.style}`,
        ...(t.subdomains ? { subdomains: t.subdomains } : {}),
      }).addTo(m);
      setTileNotice(t.notice || '');
    });
    return () => { live = false; };
  }, [tileSig]);

  // Clicking the map: places an opportunity by hand, or clears the selection.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const onClick = async (e) => {
      if (!moving) { setSelected(null); return; }
      const id = moving;
      await call('opp:update', id, { geo: { lat: e.latlng.lat, lon: e.latlng.lng, source: 'manual', label: 'Placed by you' } });
      setMoving(null);
      setSelected([`${e.latlng.lat.toFixed(3)},${e.latlng.lng.toFixed(3)}`]);
      toast('Position saved', 'success');
    };
    m.on('click', onClick);
    el.current.classList.toggle('placing', Boolean(moving));
    return () => m.off('click', onClick);
  }, [moving]);

  // The numbered markers.
  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    const sel = new Set(selected || []);
    for (const c of clusterPlaces(m, places)) {
      const isSel = c.places.some((p) => sel.has(p.key));
      const size = c.count < 10 ? 30 : c.count < 100 ? 36 : 42;
      const names = c.places.map(placeName);
      const title = `${c.count} opportunit${c.count === 1 ? 'y' : 'ies'} · ${names.slice(0, 3).join(' · ')}${names.length > 3 ? ` and ${names.length - 3} more places` : ''}`;
      const icon = L.divIcon({
        className: 'num-pin-wrap',
        html: `<span class="num-pin${isSel ? ' selected' : ''}" style="width:${size}px;height:${size}px">${c.count}</span>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });
      const mk = L.marker(c.latlng, { icon, title, keyboard: true, riseOnHover: true, zIndexOffset: isSel ? 1000 : 0 }).addTo(g);
      mk.on('click', () => {
        setSelected(c.places.map((p) => p.key));
        if (c.places.length > 1) {
          const b = L.latLngBounds(c.places.map((p) => [p.lat, p.lon]));
          m.fitBounds(b, { padding: [60, 60], maxZoom: Math.max(m.getZoom() + 2, 6) });
        }
      });
    }
    // Fit the view to the places when the filters change, or as new places are found.
    const fitSig = `${show}|${focus}`;
    if (places.length && (fitted.current.split('#')[0] !== fitSig || places.length > Number(fitted.current.split('#')[1] || 0))) {
      m.fitBounds(places.map((p) => [p.lat, p.lon]), { padding: [50, 50], maxZoom: 6 });
      fitted.current = `${fitSig}#${places.length}`;
    }
  }, [placesSig, zoom, (selected || []).join('|'), show, focus]);

  const selPlaces = selected ? places.filter((p) => selected.includes(p.key)) : [];
  const selCount = selPlaces.reduce((n, p) => n + p.opps.length, 0);
  const movingOpp = moving && data.value.opportunities.find((o) => o.id === moving);

  return (
    <div class="page page-wide map-page">
      <header class="page-head">
        <div><h1>Map</h1><p class="page-sub">Each number is how many opportunities are at that place. Click one to see them.</p></div>
        <div class="page-actions">
          <Select value={focus} onChange={(v) => { setUiPref('mapFocus', v); setSelected(null); }} options={FOCUS_FILTERS} />
          <Select value={show} onChange={(v) => { setUiPref('mapShow', v); setSelected(null); }} options={SHOW_OPTIONS} />
        </div>
      </header>
      <div class={`map-layout${selPlaces.length ? ' has-selection' : ''}`}>
        <div class="map-wrap">
          <div ref={el} class="map" />
          {tileNotice && <div class="map-notice">{tileNotice} <button type="button" class="link" onClick={() => go('settings', { section: 'map' })}>Open Settings</button></div>}
          {placing && waiting.length > 0 && <div class="map-status"><Loader size={13} class="spin" /> Finding places for {waiting.length} opportunit{waiting.length === 1 ? 'y' : 'ies'}…</div>}
          {movingOpp && <div class="map-placing">Click the map where “{oppName(movingOpp)}” is. <button type="button" class="link" onClick={() => setMoving(null)}>Cancel</button></div>}
        </div>
        <aside class="map-side">
          {selPlaces.length > 0 ? (
            <div class="map-selection">
              <div class="map-selection-head">
                <h4>{selCount} opportunit{selCount === 1 ? 'y' : 'ies'}{selPlaces.length > 1 ? ` in ${selPlaces.length} places` : ''}</h4>
                <button type="button" class="icon-btn" title="Close" aria-label="Close" onClick={() => setSelected(null)}><X size={15} /></button>
              </div>
              {selPlaces.map((p) => (
                <section class="map-place">
                  <div class="map-place-name"><MapPin size={13} /> {placeName(p)}</div>
                  {p.opps.map((o) => (
                    <div class="map-opp">
                      <OppCard opp={o} compact />
                      <div class="map-opp-foot">
                        <span class="muted small">{placementNote(o)}</span>
                        <button type="button" class="link small" onClick={() => setMoving(o.id)}><Crosshair size={12} /> Move</button>
                      </div>
                    </div>
                  ))}
                </section>
              ))}
            </div>
          ) : (
            <>
              <p class="muted small map-hint">{places.length ? 'Click a number on the map to see the opportunities there.' : waiting.length ? 'Finding places…' : 'Nothing to place yet. Opportunities appear here once they have a location.'}</p>
              {placeError && <p class="small tone-warn">{placeError}</p>}
              <h4><Globe size={14} /> Online ({online.length})</h4>
              <ul class="map-list">
                {online.map((o) => <li><button type="button" class="link" onClick={() => go('opportunity', { id: o.id })}>{oppName(o)}</button> <DeadlineBadge opp={o} /></li>)}
                {!online.length && <li class="muted small">None</li>}
              </ul>
              <h4><MapPin size={14} /> Not on the map ({notPlaced.length})</h4>
              <ul class="map-list">
                {notPlaced.map((o) => (
                  <li>
                    <button type="button" class="link" onClick={() => go('opportunity', { id: o.id })}>{oppName(o)}</button>
                    <div class="muted small">{o.geo?.notFound ? `“${o.geo.query}” wasn’t found` : fieldText('location', o.fields?.location) || 'No location in the listing'}</div>
                    <Button small kind="ghost" icon={Crosshair} onClick={() => setMoving(o.id)}>Place by hand</Button>
                  </li>
                ))}
                {!notPlaced.length && <li class="muted small">None</li>}
              </ul>
              <p class="muted small">{lookupsOn
                ? 'Places are looked up from each listing’s location (or its page text when there isn’t one). Only that place name is sent to OpenStreetMap. Turn this off in Settings › Map.'
                : 'Automatic placement is off (Settings › Map). Place opportunities by hand.'}</p>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
