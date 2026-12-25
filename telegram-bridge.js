'use strict';
// Optional official Telegram SDK, requested only on a Mini App launch.
// This bridge never reads, stores, forwards or logs Telegram initData,
// user identifiers, chat details, credentials, or bot tokens.
(function () {
  const root = document.documentElement;
  let initialized = false;
  function appearsTelegram() {
    // Check platform launch markers only; never parse the signed user payload.
    return Boolean(window.Telegram && window.Telegram.WebApp) ||
      Boolean(window.TelegramWebviewProxy || window.TelegramWebviewProxyProto) ||
      /(?:^|[#&?])tgWebAppVersion=/.test(location.hash) ||
      /(?:^|[#&?])tgWebAppPlatform=/.test(location.hash);
  }
  function whenDOM(fn) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn, {once:true});
    } else {
      fn();
    }
  }
  function px(value, max) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(Math.max(0, n), max) + 'px' : '0px';
  }
  function applyViewport(webApp) {
    const safe = webApp.safeAreaInset || {};
    const content = webApp.contentSafeAreaInset || {};
    for (const edge of ['top', 'right', 'bottom', 'left']) {
      const values = [safe[edge],content[edge]].map(Number).filter(Number.isFinite);
      // Insets describe overlapping physical/client areas; use larger, not sum.
      root.style.setProperty('--nocturne-tg-' + edge, px(Math.max(0,...values),160));
    }
    const height=Number(webApp.viewportStableHeight || webApp.viewportHeight);
    if (Number.isFinite(height) && height > 0) {
      root.style.setProperty('--nocturne-viewport-height', px(height,3000));
    }
  }
  function setup() {
    if(initialized) return;
    const webApp=window.Telegram && window.Telegram.WebApp;
    if(!webApp) return;
    initialized=true;
    root.classList.add('telegram-mini-app');
    whenDOM(() => {
      const notice=document.getElementById('telegramNotice');
      if(notice) notice.hidden=false;
      try { applyViewport(webApp); } catch {}
      try { webApp.ready(); } catch {}
      try { webApp.expand(); } catch {}
      try { if(webApp.setHeaderColor) webApp.setHeaderColor('#11111b'); } catch {}
      try { if(webApp.setBackgroundColor) webApp.setBackgroundColor('#0e0e16'); } catch {}
      try { if(webApp.setBottomBarColor) webApp.setBottomBarColor('#14141f'); } catch {}
      for(const event of ['viewportChanged','safeAreaChanged','contentSafeAreaChanged']) {
        try { webApp.onEvent(event,()=>{try{applyViewport(webApp);}catch{}}); } catch {}
      }
      document.addEventListener('click', event => {
        if(event.defaultPrevented || event.button > 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        const anchor=event.target?.closest?.('a[target="_blank"]');
        if(!anchor || typeof webApp.openLink !== 'function') return;
        try {
          const url=new URL(anchor.href);
          if(url.protocol!=='https:' || url.origin===location.origin) return;
          webApp.openLink(url.href);
          event.preventDefault();
        } catch { /* ordinary browser behavior remains available */ }
      });
    });
  }
  if(!appearsTelegram()) return;
  if(window.Telegram?.WebApp) { setup(); return; }
  // An official HTTPS script. Never part of the shell cache.
  const sdk=document.createElement('script');
  sdk.src='https://telegram.org/js/telegram-web-app.js';
  sdk.async=true;
  sdk.referrerPolicy='no-referrer';
  sdk.onload=setup;
  sdk.onerror=()=>whenDOM(()=>{
    const notice=document.getElementById('telegramNotice');
    if(notice) notice.hidden=false;
  });
  document.head.append(sdk);
})();
