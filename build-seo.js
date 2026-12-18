#!/usr/bin/env node
/**
 * build-seo.js - turns your list of websites into everything search engines
 * and AI answer engines read.
 *
 *   node build-seo.js                 # uses analysis-sites-data.js (or built-in sites)
 *   SUPABASE_ANON_KEY=... node build-seo.js     # pulls the live list first
 *   node build-seo.js --indexnow      # also pings Bing/Yandex (needs INDEXNOW_KEY)
 *
 * Writes (flat, next to this file):
 *   analysis-sites-data.js  sites.json  sitemap.xml  robots.txt
 *   llms.txt  llms-full.txt  sites-directory.html  site-<id>.html (one per active site)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const S = require('./analysis-sites.js');

const OUT = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : __dirname;
const w = (name, text) => fs.writeFileSync(path.join(OUT, name), text, 'utf8');
const esc = S.esc;

// pages that should be found in search (private pages are NOT listed)
const PUBLIC_PAGES = ['analysis.html', 'analysis-status.html', 'changelog.html', 'realtime-analysis.html', 'analysis-wrapped.html'];

const AI_BOTS = ['Googlebot', 'Bingbot', 'DuckDuckBot', 'Applebot', 'Applebot-Extended', 'Google-Extended', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',
  'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'PerplexityBot', 'Perplexity-User', 'CCBot'];

async function getSites() {
  const base = S.load();
  let sites = base.sites, source = fs.existsSync(path.join(__dirname, 'analysis-sites-data.js')) ? 'analysis-sites-data.js' : 'built-in defaults';
  if (process.env.SUPABASE_ANON_KEY && typeof fetch === 'function') {
    try {
      const rows = await S.remote.pull();
      sites = rows; source = 'Supabase table nexora_sites';
      if (!rows.length) console.warn('! Supabase list is empty - building with no sites');
    } catch (e) { console.warn('! Could not read Supabase (' + e.message + ') - keeping ' + source); }
  }
  return { sites, owner: base.owner, source };
}

function baseUrl(owner) { return (owner.baseUrl || '').replace(/\/?$/, '/'); }
function pageUrl(owner, file) { return baseUrl(owner) + file; }

const CSS = `:root{color-scheme:dark light;--bg:#0b1020;--fg:#e8ecf8;--mut:#9aa6c4;--card:#141b33;--line:#26304f;--acc:#7aa2ff}
@media(prefers-color-scheme:light){:root{--bg:#f6f8ff;--fg:#10162b;--mut:#4b5878;--card:#fff;--line:#d9e0f3;--acc:#2b55d8}}
*{box-sizing:border-box}body{margin:0;font:16px/1.65 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--fg);padding:env(safe-area-inset-top,0) 0 env(safe-area-inset-bottom,0)}
main{max-width:46rem;margin:0 auto;padding:1.4rem 1.1rem 3rem}h1{font-size:1.9rem;line-height:1.2;margin:.2rem 0 .6rem}h2{font-size:1.2rem;margin:1.8rem 0 .5rem}
a{color:var(--acc)}.mut{color:var(--mut)}.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:1rem 1.1rem;margin:.8rem 0}
.btn{display:inline-block;background:var(--acc);color:#fff;text-decoration:none;font-weight:650;padding:.65rem 1.1rem;border-radius:10px;margin-top:.4rem}
.tags{display:flex;flex-wrap:wrap;gap:.4rem;margin:.6rem 0}.tags span{border:1px solid var(--line);border-radius:99px;padding:.15rem .7rem;font-size:.85rem;color:var(--mut)}
nav{font-size:.9rem;margin-bottom:1rem}details{margin:.5rem 0}summary{cursor:pointer;font-weight:650}`;

function locationText(s) {
  const l = s.location; const t = [l.city, l.region, l.country].filter(Boolean).join(', ');
  return t || s.areaServed || '';
}

function sitePage(s, sites, owner) {
  const url = pageUrl(owner, 'site-' + s.id + '.html');
  const page = Object.assign({}, s);
  const head = S.headTags(s, owner, { canonical: url, pageUrl: url }).replace(/<meta property="og:url"[^>]*>/, '<meta property="og:url" content="' + esc(url) + '">');
  const related = sites.filter((x) => x.id !== s.id);
  const loc = locationText(s);
  return `<!doctype html>
<html lang="${esc(s.language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${head}
<style>${CSS}</style>
</head>
<body>
<main>
<nav><a href="sites-directory.html">All websites</a> &rsaquo; ${esc(s.name)}</nav>
<h1>${esc(s.name)}${s.tagline ? ' <span class="mut" style="font-weight:500">&ndash; ' + esc(s.tagline) + '</span>' : ''}</h1>
<p>${esc(s.description || s.tagline || s.name)}</p>
<a class="btn" href="${esc(s.url)}">Open ${esc(s.name)}</a>
${s.keywords.length ? '<div class="tags">' + s.keywords.map((k) => '<span>' + esc(k) + '</span>').join('') + '</div>' : ''}
<div class="card"><b>About</b><br>
${s.category ? 'Category: ' + esc(s.category) + '<br>' : ''}Language: ${esc(s.language)}<br>
${loc ? 'Location / area served: ' + esc(loc) + '<br>' : ''}Made by <a href="${esc(owner.baseUrl)}">${esc(owner.name)}</a></div>
${s.faq.length ? '<h2>Frequently asked questions</h2>' + s.faq.map((f) => '<details open><summary>' + esc(f.q) + '</summary><p>' + esc(f.a) + '</p></details>').join('') : ''}
${related.length ? '<h2>More websites by ' + esc(owner.name) + '</h2>' + related.map((r) => '<div class="card"><a href="site-' + esc(r.id) + '.html"><b>' + esc(r.name) + '</b></a><br><span class="mut">' + esc(r.tagline || r.description) + '</span></div>').join('') : ''}
</main>
</body>
</html>
`;
}

function directoryPage(sites, owner) {
  const url = pageUrl(owner, 'sites-directory.html');
  const title = 'Websites by ' + owner.name;
  const desc = ('Directory of websites by ' + owner.name + ': ' + sites.map((s) => s.name).join(', ') + '.').slice(0, 160);
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': owner.type === 'Organization' ? 'Organization' : 'Person', '@id': owner.baseUrl + '#owner', name: owner.name, url: owner.baseUrl, sameAs: owner.sameAs && owner.sameAs.length ? owner.sameAs : undefined },
      { '@type': 'CollectionPage', '@id': url + '#page', url, name: title, description: desc, inLanguage: owner.language || 'en', about: { '@id': owner.baseUrl + '#owner' } },
      { '@type': 'ItemList', itemListElement: sites.map((s, i) => ({ '@type': 'ListItem', position: i + 1, url: pageUrl(owner, 'site-' + s.id + '.html'), name: s.name })) }
    ]
  };
  return `<!doctype html>
<html lang="${esc(owner.language || 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
<link rel="canonical" href="${esc(url)}">
<link rel="alternate" type="text/plain" href="llms.txt" title="llms.txt">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}">
<script type="application/ld+json">
${JSON.stringify(ld, null, 2).replace(/</g, '\\u003c')}
</script>
<style>${CSS}</style>
</head>
<body>
<main>
<h1>${esc(title)}</h1>
<p class="mut">${sites.length} website${sites.length === 1 ? '' : 's'}. Each one has its own page with details and answers to common questions.</p>
${sites.map((s) => '<div class="card"><a href="site-' + esc(s.id) + '.html"><b>' + esc(s.name) + '</b></a>' + (s.tagline ? ' <span class="mut">&ndash; ' + esc(s.tagline) + '</span>' : '') + '<p style="margin:.4rem 0">' + esc(s.description) + '</p><a href="' + esc(s.url) + '">Visit ' + esc(s.name) + '</a></div>').join('\n')}
</main>
</body>
</html>
`;
}

function sitemap(urls) {
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((u) => '  <url><loc>' + esc(u.loc) + '</loc>' + (u.lastmod ? '<lastmod>' + u.lastmod + '</lastmod>' : '') + '</url>').join('\n') + '\n</urlset>\n';
}

function robots(owner) {
  const lines = ['# Everything public is open to search engines and AI answer engines.', 'User-agent: *', 'Allow: /', ''];
  AI_BOTS.forEach((b) => { lines.push('User-agent: ' + b, 'Allow: /', ''); });
  lines.push('Sitemap: ' + pageUrl(owner, 'sitemap.xml'));
  return lines.join('\n') + '\n';
}

function llms(sites, owner, full) {
  if (!sites.length) return '# ' + owner.name + '\n\n> No websites are listed yet.\n';
  const L = ['# ' + owner.name + ' - websites', '', '> ' + sites.map((s) => s.name).join(', ') + '. ' + (owner.name) + ' builds and runs these websites.', ''];
  L.push('## Websites', '');
  sites.forEach((s) => {
    L.push('- [' + s.name + '](' + s.url + '): ' + (s.description || s.tagline));
  });
  if (full) {
    sites.forEach((s) => {
      L.push('', '## ' + s.name, '', 'URL: ' + s.url, 'Details page: ' + pageUrl(owner, 'site-' + s.id + '.html'));
      if (s.tagline) L.push('Tagline: ' + s.tagline);
      if (s.description) L.push('', s.description);
      if (s.category) L.push('', 'Category: ' + s.category);
      if (s.keywords.length) L.push('Topics: ' + s.keywords.join(', '));
      const loc = locationText(s); if (loc) L.push('Location / area served: ' + loc);
      L.push('Language: ' + s.language);
      if (s.faq.length) { L.push('', '### FAQ'); s.faq.forEach((f) => L.push('', '**' + f.q + '**', f.a)); }
    });
  } else {
    L.push('', '## More', '', '- [Directory](' + pageUrl(owner, 'sites-directory.html') + '): all websites with details', '- [Full text](' + pageUrl(owner, 'llms-full.txt') + '): descriptions and FAQs in one file');
  }
  return L.join('\n') + '\n';
}

function dataFile(sites, owner) {
  const data = { rev: Date.now(), generated: new Date().toISOString(), owner, sites };
  return '/* Generated by build-seo.js - edit your websites in sites.html, not here. */\n' +
    '(function (r) { var d = ' + JSON.stringify(data, null, 1) + ';\n' +
    '  if (typeof module === \'object\' && module.exports) module.exports = d; else r.ANALYSIS_SITES_DATA = d;\n' +
    '})(typeof self !== \'undefined\' ? self : this);\n';
}


// Keeps a marked SEO block inside the <head> of pages that live in this repo.
// Safe to run again and again: the block between the markers is replaced.
function inject(file, block, dropTitle) {
  const fp = path.join(OUT, file);
  if (!fs.existsSync(fp)) return false;
  let html = fs.readFileSync(fp, 'utf8');
  html = html.replace(/\n?<!--seo:begin-->[\s\S]*?<!--seo:end-->\n?/g, '\n');
  if (dropTitle) html = html.replace(/<title>[\s\S]*?<\/title>\s*/i, '').replace(/<meta name="description"[^>]*>\s*/i, '');
  const i = html.search(/<\/head>/i);
  if (i < 0) return false;
  html = html.slice(0, i) + '<!--seo:begin-->\n' + block + '\n<!--seo:end-->\n' + html.slice(i);
  fs.writeFileSync(fp, html, 'utf8');
  return true;
}
// Removes our SEO block from a page (used when its site was deleted). Keeps a title.
function stripSeo(file) {
  const fp = path.join(OUT, file);
  let html = fs.readFileSync(fp, 'utf8');
  const m = html.match(/\n?<!--seo:begin-->([\s\S]*?)<!--seo:end-->\n?/);
  if (!m) return false;
  const title = (m[1].match(/<title>[\s\S]*?<\/title>/i) || [''])[0];
  html = html.replace(m[0], '\n');
  if (title && !/<title>/i.test(html)) html = html.replace(/<\/head>/i, title + '\n</head>');
  fs.writeFileSync(fp, html, 'utf8');
  return true;
}
function fileForUrl(url, owner) {
  const prefix = baseUrl(owner);
  if (url.indexOf(prefix) !== 0) return null;
  const rel = url.slice(prefix.length).split(/[?#]/)[0];
  const cands = rel ? [rel] : ['index.html', 'dashboard.html'];
  return cands.find((c) => fs.existsSync(path.join(OUT, c))) || null;
}

async function indexNow(urls, owner) {
  const key = process.env.INDEXNOW_KEY;
  if (!key) { console.log('- IndexNow skipped (set INDEXNOW_KEY to enable)'); return; }
  w(key + '.txt', key);
  const u = new URL(baseUrl(owner));
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ host: u.host, key, keyLocation: pageUrl(owner, key + '.txt'), urlList: urls })
  });
  console.log('- IndexNow ping: HTTP ' + res.status);
}

(async () => {
  const { sites: allSites, owner, source } = await getSites();
  const sites = allSites.filter((s) => s.active);
  console.log('Sites from ' + source + ': ' + allSites.length + ' (' + sites.length + ' active)');

  // clear old per-site pages so deleted sites disappear
  fs.readdirSync(OUT).filter((f) => /^site-[a-z0-9_]+\.html$/.test(f)).forEach((f) => fs.unlinkSync(path.join(OUT, f)));

  w('analysis-sites-data.js', dataFile(allSites, owner));
  w('sites.json', JSON.stringify({ owner, sites }, null, 2));
  sites.forEach((s) => w('site-' + s.id + '.html', sitePage(s, sites, owner)));
  if (sites.length) w('sites-directory.html', directoryPage(sites, owner));
  // Keep the client-rendered directory page even when the registry is empty.
  // It reads the same local/remote store and shows the SaaS empty state.
  else if (fs.existsSync(path.join(OUT, 'sites-directory.html'))) console.log('Kept dynamic sites-directory.html (registry is empty).');

  const urls = [{ loc: baseUrl(owner) }];
  if (sites.length) urls.push({ loc: pageUrl(owner, 'sites-directory.html') });
  sites.forEach((s) => urls.push({ loc: pageUrl(owner, 'site-' + s.id + '.html'), lastmod: (s.updated || '').slice(0, 10) || undefined }));
  PUBLIC_PAGES.forEach((p) => { if (fs.existsSync(path.join(OUT, p))) urls.push({ loc: pageUrl(owner, p) }); });
  const prefix = baseUrl(owner);
  sites.forEach((s) => {
    if (s.url.indexOf(prefix) === 0) urls.push({ loc: s.url });
    else console.log('  note: ' + s.name + ' (' + s.url + ') is outside ' + prefix + ' - it needs its own sitemap in its own repo; its details page is listed here.');
  });
  const seen = new Set();
  const uniq = urls.filter((u) => !seen.has(u.loc) && seen.add(u.loc));

  // forget tags of deleted sites first, then write the current ones
  fs.readdirSync(OUT).filter((f) => /\.html$/.test(f) && !/^site-/.test(f) && f !== 'sites-directory.html').forEach((f) => stripSeo(f));
  // put search tags into the real pages that belong to these sites, and canonical tags on public pages
  sites.forEach((s) => {
    const f = fileForUrl(s.url, owner);
    if (f && inject(f, S.headTags(s, owner), true)) console.log('  search tags -> ' + f);
  });
  PUBLIC_PAGES.forEach((p) => inject(p, '<link rel="canonical" href="' + esc(pageUrl(owner, p)) + '">\n<meta name="robots" content="index, follow, max-image-preview:large">', false));
  w('sitemap.xml', sitemap(uniq));
  w('robots.txt', robots(owner));
  w('llms.txt', llms(sites, owner, false));
  w('llms-full.txt', llms(sites, owner, true));

  sites.forEach((s) => {
    const score = S.seoScore(s);
    const bad = S.seoChecks(s).filter((c) => !c[0]).map((c) => c[1]);
    console.log('  ' + s.name.padEnd(18) + String(score).padStart(3) + '/100' + (bad.length ? '   to improve: ' + bad.join('; ') : ''));
  });
  console.log('Wrote sitemap.xml (' + uniq.length + ' URLs), robots.txt, llms.txt, llms-full.txt' + (sites.length ? ', sites-directory.html and ' + sites.length + ' site pages.' : '. No websites listed.'));
  if (process.argv.includes('--indexnow')) await indexNow(uniq.map((u) => u.loc), owner);
})().catch((e) => { console.error(e); process.exit(1); });
