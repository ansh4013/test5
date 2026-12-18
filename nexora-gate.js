/**
 * nexora-gate.js
 * --------------
 * Forces first-time visitors through the Nexora login page.
 *
 * Usage (add near the top of <body> on the main Nexora site):
 *
 *   <script
 *     src="https://YOUR-HOST/nexora-gate.js"
 *     data-login-url="https://YOUR-HOST/nexora-login-supabase.html"
 *     defer>
 *   </script>
 */

(function () {
  'use strict';

  const script = document.currentScript;
  const LOGIN_URL = (script && script.dataset.loginUrl) ||
    'https://YOUR-HOST/nexora-login-supabase.html';
  const SESSION_KEY = 'nexora_logged_in';

  // Let search engines and AI crawlers read the page. Without this they are
  // redirected to the login page and the real site is never indexed.
  // (Opt out with data-allow-bots="false".)  Best practice: keep public pages
  // open and gate only the parts that really need a login.
  const ALLOW_BOTS = !(script && script.dataset.allowBots === 'false');
  if (ALLOW_BOTS && /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|quora link preview|whatsapp|telegram|discord|google-inspectiontool|lighthouse|gptbot|claude|perplexity|duckduckgo|applebot/i.test(navigator.userAgent)) return;

  // Already passed the gate this session
  if (sessionStorage.getItem(SESSION_KEY)) return;

  // Avoid loop if we are already on a login page
  const href = location.href.toLowerCase();
  if (href.includes('login') || href.includes('nexora-login')) return;

  window.location.replace(
    LOGIN_URL + (LOGIN_URL.includes('?') ? '&' : '?') +
    'return=' + encodeURIComponent(location.href)
  );
})();
