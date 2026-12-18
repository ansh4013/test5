/**
 * Analysis Sites - the one list of websites every page reads.
 * -----------------------------------------------------------------------------
 * Add or delete websites in sites.html. Nothing else needs editing.
 *
 * Where the list comes from (newest wins):
 *   1. analysis-sites-data.js   built by build-seo.js (published, public)
 *   2. this browser's saved list (what you just changed in sites.html)
 *   3. an empty list (new installations start with no websites)
 *
 * Also holds the SEO / GEO builders (meta tags, JSON-LD) so sites.html and
 * build-seo.js produce identical output.  Works in the browser and in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root, true);
  else root.AnalysisSites = factory(root, false);
})(typeof self !== 'undefined' ? self : this, function (root, NODE) {
  'use strict';

  var LOCAL_KEY = 'an_sites_v2';
  var SB_KEY = 'an_sites_sb';
  var TOKEN_KEY = 'an_sites_token';
  var RESERVED = ['online'];

  var DEFAULT_OWNER = {
    name: 'ansh4013',
    type: 'Person',
    baseUrl: 'https://ansh4013.github.io/test/',
    sameAs: ['https://github.com/ansh4013'],
    language: 'en'
  };

  // Starts empty on purpose: add your websites in sites.html.
  var DEFAULTS = [];
  var subscribers = [];

  /* ------------------------------ helpers ------------------------------ */
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function slug(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);
  }
  function csv(v) {
    if (Array.isArray(v)) return v.map(function (x) { return String(x).trim(); }).filter(Boolean);
    return String(v || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function jsonSafe(o) { return JSON.stringify(o, null, 2).replace(/</g, '\\u003c'); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function normUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    return u;
  }

  function normalize(s) {
    var loc = s.location || {};
    var out = {
      id: slug(s.id || s.name),
      name: String(s.name || '').trim(),
      url: normUrl(s.url),
      tagline: String(s.tagline || '').trim(),
      description: String(s.description || '').trim(),
      keywords: csv(s.keywords),
      category: String(s.category || '').trim(),
      schemaType: ['WebSite', 'WebApplication', 'SoftwareApplication'].indexOf(s.schemaType) >= 0 ? s.schemaType : 'WebSite',
      language: String(s.language || 'en').trim() || 'en',
      location: {
        country: String(loc.country || '').trim().toUpperCase(),
        region: String(loc.region || '').trim(),
        city: String(loc.city || '').trim(),
        lat: loc.lat === '' || loc.lat == null ? '' : Number(loc.lat),
        lng: loc.lng === '' || loc.lng == null ? '' : Number(loc.lng),
        geoRegion: String(loc.geoRegion || '').trim().toUpperCase()
      },
      areaServed: String(s.areaServed || '').trim(),
      image: normUrl(s.image),
      faq: (Array.isArray(s.faq) ? s.faq : []).filter(function (f) { return f && f.q && f.a; }).map(function (f) { return { q: String(f.q).trim(), a: String(f.a).trim() }; }),
      sameAs: csv(s.sameAs),
      alternates: (Array.isArray(s.alternates) ? s.alternates : []).filter(function (a) { return a && a.lang && a.url; }).map(function (a) { return { lang: String(a.lang).trim(), url: normUrl(a.url) }; }),
      hub: !!s.hub,
      active: s.active !== false,
      updated: s.updated || ''
    };
    if (isNaN(out.location.lat)) out.location.lat = '';
    if (isNaN(out.location.lng)) out.location.lng = '';
    out.key = 'ansh4013_' + out.id + '_views';
    return out;
  }

  function validate(s, others) {
    var e = [], n = normalize(s);
    if (!n.name) e.push('Name is required.');
    if (!n.id) e.push('Could not make an ID from that name.');
    if (RESERVED.indexOf(n.id) >= 0) e.push('"' + n.id + '" is a reserved ID.');
    if (!/^https?:\/\/[^\s/]+\.[^\s/]+/.test(n.url) && !/^https?:\/\/localhost/.test(n.url)) e.push('Enter a full website address, like https://example.com');
    (others || []).forEach(function (o) { if (o.id === n.id) e.push('A site with the ID "' + n.id + '" already exists.'); });
    if (n.location.lat !== '' && (n.location.lat < -90 || n.location.lat > 90)) e.push('Latitude must be between -90 and 90.');
    if (n.location.lng !== '' && (n.location.lng < -180 || n.location.lng > 180)) e.push('Longitude must be between -180 and 180.');
    return e;
  }

  /* ------------------------------ storage ------------------------------ */
  function fileData() {
    try {
      var d = NODE ? require('./analysis-sites-data.js') : root.ANALYSIS_SITES_DATA;
      return d && Array.isArray(d.sites) ? d : null;
    } catch (e) { return null; }
  }
  function localData() {
    if (NODE) return null;
    try {
      var d = JSON.parse(root.localStorage.getItem(LOCAL_KEY) || 'null');
      return d && Array.isArray(d.sites) ? d : null;
    } catch (e) { return null; }
  }
  function load() {
    var f = fileData(), l = localData(), pick = null;
    if (f && l) pick = (l.rev || 0) > (f.rev || 0) ? l : f; else pick = f || l;
    if (!pick) pick = { rev: 0, owner: DEFAULT_OWNER, sites: DEFAULTS };
    // The account owner is platform identity, not editable site content. Preserve
    // published URL/profile fields, but always restore the fixed owner name.
    var owner = Object.assign({}, DEFAULT_OWNER, pick.owner || {});
    owner.name = DEFAULT_OWNER.name;
    return {
      rev: pick.rev || 0,
      owner: owner,
      sites: (Array.isArray(pick.sites) ? pick.sites : []).map(normalize)
    };
  }
  function saveLocal(sites, owner) {
    var cur = load();
    var safeOwner = Object.assign({}, cur.owner, owner || {});
    safeOwner.name = DEFAULT_OWNER.name;
    var data = { rev: Date.now(), owner: safeOwner, sites: (sites || []).map(normalize) };
    if (!NODE) {
      try { root.localStorage.setItem(LOCAL_KEY, JSON.stringify(data)); } catch (e) { /* storage full or blocked */ }
      notify(data);
      remoteSave(data);
    }
    return data;
  }
  function resetLocal() { if (!NODE) { try { root.localStorage.removeItem(LOCAL_KEY); } catch (e) { /* ignore */ } } }
  function subscribe(fn) {
    if (NODE || !root.addEventListener) return function () {};
    if (typeof fn === 'function') subscribers.push(fn);
    var onStorage = function (e) { if (e.key === LOCAL_KEY && typeof fn === 'function') fn(load()); };
    root.addEventListener('storage', onStorage);
    return function () { root.removeEventListener('storage', onStorage); subscribers = subscribers.filter(function (x) { return x !== fn; }); };
  }

  function notify(data) { subscribers.slice().forEach(function (fn) { try { fn(data || load()); } catch (e) { /* subscriber must not break registry */ } }); }
  function remoteSave(data) {
    if (NODE || !root.fetch || !root.location || /^file:/i.test(root.location.protocol || '')) return;
    if (root.PMXCloud && root.PMXCloud.save) {
      root.PMXCloud.save({ sites: data.sites, owner: data.owner }, { type: 'sites-updated', detail: 'Site registry saved' });
      return;
    }
    root.fetch('/api/state', { method: 'GET', credentials: 'include' }).then(function (r) { return r.json(); }).then(function (remote) {
      remote = remote && typeof remote === 'object' ? remote : {};
      remote.sites = data.sites; remote.owner = data.owner;
      return root.fetch('/api/state', { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(remote) });
    }).catch(function () { /* offline cache remains usable */ });
  }
  function remoteHydrate() {
    if (NODE || !root.fetch || !root.location || /^file:/i.test(root.location.protocol || '')) return;
    root.fetch('/api/state', { credentials: 'include' }).then(function (r) { if (!r.ok) throw new Error('shared store unavailable'); return r.json(); }).then(function (remote) {
      if (!remote || !Array.isArray(remote.sites)) return;
      var local = localData(), migrated = false;
      try { migrated = root.localStorage.getItem('pmx_sites_migrated_v1') === '1'; } catch (e) { /* ignore */ }
      if (!migrated && remote.sites.length === 0 && local && local.sites && local.sites.length) {
        try { root.localStorage.setItem('pmx_sites_migrated_v1', '1'); } catch (e) { /* ignore */ }
        remoteSave(local); return;
      }
      var next = { rev: Date.now(), owner: Object.assign({}, DEFAULT_OWNER, remote.owner || {}), sites: remote.sites.map(normalize) };
      next.owner.name = DEFAULT_OWNER.name;
      try { root.localStorage.setItem(LOCAL_KEY, JSON.stringify(next)); } catch (e) { /* ignore */ }
      notify(next);
    }).catch(function () { /* offline cache remains usable */ });
  }

  /* ------------------------------ config feed ------------------------------ */
  function all() { return load().sites; }
  function active() { return all().filter(function (s) { return s.active; }); }
  function sites() {
    return active().map(function (s) { return { id: s.id, name: s.name, key: s.key, url: s.url }; });
  }
  function links() {
    var list = active(), out = [];
    list.filter(function (s) { return s.hub; }).forEach(function (hub) {
      list.forEach(function (t) { if (t.id !== hub.id) out.push({ from: hub.id, to: t.id }); });
    });
    return out;
  }
  function owner() { return load().owner; }
  function byId(id) { return all().filter(function (s) { return s.id === id; })[0] || null; }
  function pickSiteId(preferred) {
    var l = active();
    return l.some(function (s) { return s.id === preferred; }) ? preferred : (l[0] ? l[0].id : '');
  }

  /* ------------------------------ SEO / GEO ------------------------------ */
  function pageTitle(s) {
    var t = s.tagline ? s.name + ' \u2013 ' + s.tagline : s.name;
    return t.length > 62 ? t.slice(0, 59).replace(/\s+\S*$/, '') + '\u2026' : t;
  }
  function metaDescription(s) {
    var d = s.description || (s.name + (s.tagline ? ' \u2013 ' + s.tagline : ''));
    return d.length > 160 ? d.slice(0, 157).replace(/\s+\S*$/, '') + '\u2026' : d;
  }
  function placeOf(s) {
    var l = s.location, has = l.country || l.region || l.city || l.lat !== '' || l.lng !== '';
    if (!has) return null;
    var p = { '@type': 'Place' };
    var nm = [l.city, l.region, l.country].filter(Boolean).join(', ');
    if (nm) p.name = nm;
    if (l.city || l.region || l.country) {
      p.address = { '@type': 'PostalAddress' };
      if (l.city) p.address.addressLocality = l.city;
      if (l.region) p.address.addressRegion = l.region;
      if (l.country) p.address.addressCountry = l.country;
    }
    if (l.lat !== '' && l.lng !== '') p.geo = { '@type': 'GeoCoordinates', latitude: l.lat, longitude: l.lng };
    return p;
  }
  function jsonLd(s, own, pageUrl) {
    own = own || DEFAULT_OWNER;
    var ownerId = (own.baseUrl || s.url) + '#owner';
    var siteId = s.url + '#site';
    var graph = [];
    var o = { '@type': own.type === 'Organization' ? 'Organization' : 'Person', '@id': ownerId, name: own.name, url: own.baseUrl };
    if (own.sameAs && own.sameAs.length) o.sameAs = own.sameAs;
    graph.push(o);
    var w = {
      '@type': s.schemaType, '@id': siteId, name: s.name, url: s.url,
      description: s.description || undefined, inLanguage: s.language,
      publisher: { '@id': ownerId }
    };
    if (s.keywords.length) w.keywords = s.keywords.join(', ');
    if (s.image) w.image = s.image;
    if (s.sameAs.length) w.sameAs = s.sameAs;
    if (s.schemaType !== 'WebSite') { w.applicationCategory = s.category || 'WebApplication'; w.operatingSystem = 'Any'; }
    else if (s.category) w.about = s.category;
    var place = placeOf(s);
    if (place) w.contentLocation = place;
    if (s.areaServed) w.areaServed = s.areaServed;
    graph.push(w);
    if (pageUrl) {
      graph.push({ '@type': 'WebPage', '@id': pageUrl + '#page', url: pageUrl, name: pageTitle(s), description: metaDescription(s), inLanguage: s.language, isPartOf: { '@id': siteId }, about: { '@id': siteId } });
    }
    if (s.faq.length) {
      graph.push({ '@type': 'FAQPage', mainEntity: s.faq.map(function (f) { return { '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } }; }) });
    }
    return { '@context': 'https://schema.org', '@graph': graph };
  }
  function headTags(s, own, opts) {
    opts = opts || {};
    var url = opts.canonical || s.url, h = [], l = s.location;
    h.push('<title>' + esc(pageTitle(s)) + '</title>');
    h.push('<meta name="description" content="' + esc(metaDescription(s)) + '">');
    if (s.keywords.length) h.push('<meta name="keywords" content="' + esc(s.keywords.join(', ')) + '">');
    h.push('<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">');
    h.push('<link rel="canonical" href="' + esc(url) + '">');
    h.push('<link rel="alternate" hreflang="' + esc(s.language) + '" href="' + esc(url) + '">');
    s.alternates.forEach(function (a) { h.push('<link rel="alternate" hreflang="' + esc(a.lang) + '" href="' + esc(a.url) + '">'); });
    h.push('<link rel="alternate" hreflang="x-default" href="' + esc(url) + '">');
    h.push('<meta property="og:type" content="website">');
    h.push('<meta property="og:site_name" content="' + esc(s.name) + '">');
    h.push('<meta property="og:title" content="' + esc(pageTitle(s)) + '">');
    h.push('<meta property="og:description" content="' + esc(metaDescription(s)) + '">');
    h.push('<meta property="og:url" content="' + esc(url) + '">');
    if (/^[a-z]{2}-[A-Za-z]{2}$/.test(s.language)) h.push('<meta property="og:locale" content="' + esc(s.language.replace('-', '_')) + '">');
    if (s.image) h.push('<meta property="og:image" content="' + esc(s.image) + '">');
    h.push('<meta name="twitter:card" content="' + (s.image ? 'summary_large_image' : 'summary') + '">');
    h.push('<meta name="twitter:title" content="' + esc(pageTitle(s)) + '">');
    h.push('<meta name="twitter:description" content="' + esc(metaDescription(s)) + '">');
    if (s.image) h.push('<meta name="twitter:image" content="' + esc(s.image) + '">');
    if (l.geoRegion) h.push('<meta name="geo.region" content="' + esc(l.geoRegion) + '">');
    if (l.city) h.push('<meta name="geo.placename" content="' + esc(l.city) + '">');
    if (l.lat !== '' && l.lng !== '') {
      h.push('<meta name="geo.position" content="' + l.lat + ';' + l.lng + '">');
      h.push('<meta name="ICBM" content="' + l.lat + ', ' + l.lng + '">');
    }
    h.push('<script type="application/ld+json">\n' + jsonSafe(jsonLd(s, own, opts.pageUrl)) + '\n</script>');
    return h.join('\n');
  }
  function trackerSnippet(s, base) {
    return '<script src="' + (base || 'https://ansh4013.github.io/dashboard/') + 'tracker.js" data-site="' + s.id + '" data-endpoint="https://pmxadmin-hfmtec7a.manus.space/api/traffic" async></' + 'script>';
  }
  /** Checklist used by sites.html and the build log. Each item: [ok, label, hint, points] */
  function seoChecks(s) {
    var t = pageTitle(s), d = s.description || '', c = [];
    c.push([t.length >= 20 && t.length <= 62, 'Title is 20-62 characters', 'Currently ' + t.length + '. Add or shorten the tagline.', 15]);
    c.push([d.length >= 70 && d.length <= 160, 'Description is 70-160 characters', 'Currently ' + d.length + '. Say what the site is and who it is for.', 20]);
    c.push([/^https:\/\//.test(s.url), 'Address uses https', 'Search engines prefer secure sites.', 10]);
    c.push([s.keywords.length >= 3, 'At least 3 keywords/topics', 'Use the phrases people really search for.', 10]);
    c.push([!!s.image, 'Share image set', 'Gives rich previews on social media and messengers.', 10]);
    c.push([!!(s.location.country || s.location.city || s.areaServed), 'Location / area served set', 'Helps local and geographic results.', 10]);
    c.push([s.faq.length >= 2, 'At least 2 FAQs', 'Question-and-answer content is what AI answer engines quote.', 15]);
    c.push([s.sameAs.length >= 1, 'Linked profiles (GitHub, YouTube...)', 'Helps search engines confirm who owns the site.', 10]);
    return c;
  }
  function seoScore(s) {
    return seoChecks(s).reduce(function (t, c) { return t + (c[0] ? c[3] : 0); }, 0);
  }

  /* ------------------------------ PMX shared persistence ------------------------------ */
  var remote = {
    cfg: function () { return { url: '/api/state', anon: '' }; },
    setCfg: function () {},
    token: function () { return ''; },
    ready: function () { return !!(root.PMXCloud && root.PMXCloud.status && root.PMXCloud.status().ready); },
    signedIn: function () { return true; },
    signIn: function () { return Promise.resolve(true); },
    signOut: function () {},
    pull: function () { return root.fetch('/api/state', { credentials: 'include' }).then(function (r) { if (!r.ok) throw new Error('PMX shared API unavailable'); return r.json(); }).then(function (x) { return (x.sites || []).map(normalize); }); },
    push: function () { return Promise.resolve(true); },
    del: function () { return Promise.resolve(true); }
  };

  return {
    DEFAULTS: DEFAULTS, DEFAULT_OWNER: DEFAULT_OWNER,
    esc: esc, slug: slug, csv: csv, normalize: normalize, validate: validate,
    load: load, saveLocal: saveLocal, resetLocal: resetLocal, subscribe: subscribe, remoteHydrate: remoteHydrate,
    all: all, active: active, sites: sites, links: links, owner: owner, byId: byId, pickSiteId: pickSiteId,
    pageTitle: pageTitle, metaDescription: metaDescription, jsonLd: jsonLd, headTags: headTags,
    trackerSnippet: trackerSnippet, seoChecks: seoChecks, seoScore: seoScore, placeOf: placeOf,
    remote: remote
  };
});
