import { useEffect, useRef } from 'react';

const API_BASE = process.env.REACT_APP_API_URL || 'https://api.gudinocustom.com';

// A visit is one browser tab session. Nothing here follows a person across days.
const SESSION_KEY = 'analytics_session_id';
const ENTRY_KEY = 'analytics_entry_sent';

// Generate a unique session ID
const generateSessionId = () => {
  // Use crypto.randomUUID if available (modern browsers)
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  // Fallback for older browsers
  return 'session_' + Math.random().toString(36).substr(2, 9) + '_' + Date.now();
};

// Get or create session ID
const getSessionId = () => {
  try {
    let sessionId = sessionStorage.getItem(SESSION_KEY);
    if (!sessionId) {
      sessionId = generateSessionId();
      sessionStorage.setItem(SESSION_KEY, sessionId);
    }
    return sessionId;
  } catch (e) {
    return generateSessionId();
  }
};

// Check if user has explicitly opted out of analytics
const isOptedOut = () => {
  try {
    return localStorage.getItem('analytics_opt_out') === 'true';
  } catch (e) {
    // If there's an error checking opt-out status, default to tracking
    return false;
  }
};

const currentLanguage = () =>
  /^\/es(\/|$)/.test(window.location.pathname) || document.documentElement.lang === 'es' ? 'es' : 'en';

// The page without the language prefix, so /es/faq and /faq count together
const currentPath = () => window.location.pathname.replace(/^\/es(?=\/|$)/, '') || '/';

// Fire and forget, and still delivered while the page is closing. text/plain
// keeps it a simple request, so the browser needs no preflight for it.
const send = (path, body) => {
  const data = JSON.stringify(body);
  try {
    if (navigator.sendBeacon && navigator.sendBeacon(`${API_BASE}${path}`, new Blob([data], { type: 'text/plain' }))) {
      return;
    }
  } catch (e) {
    // fall through to fetch
  }
  fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: data,
    keepalive: true,
  }).catch(() => { });
};

// Record something a visitor did, such as starting the quote form
export const trackEvent = (eventName, label) => {
  if (isOptedOut()) return;
  send('/api/analytics/event', {
    event_name: eventName,
    label: label ? String(label).slice(0, 80) : undefined,
    session_id: getSessionId(),
    page_path: currentPath(),
  });
};

// Once per visit, for steps like "started the quote form"
export const trackOnce = (eventName, label) => {
  try {
    const key = `analytics_once_${eventName}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch (e) {
    // still track
  }
  trackEvent(eventName, label);
};

// Clicks to call, email, get directions or download, on any page
const installClickTracking = () => {
  if (window.__analyticsClicks) return;
  window.__analyticsClicks = true;
  document.addEventListener('click', (event) => {
    const target = event.target.closest && event.target.closest('a[href], [data-track]');
    if (!target) return;
    const named = target.getAttribute('data-track');
    if (named) {
      trackEvent(named, target.getAttribute('data-track-label'));
      return;
    }
    const href = target.getAttribute('href') || '';
    if (href.startsWith('tel:')) trackEvent('call_click', href.slice(4));
    else if (href.startsWith('mailto:')) trackEvent('email_click');
    else if (/google\.[a-z.]+\/maps|maps\.google\.|maps\.apple\.com|goo\.gl\/maps|maps\.app\.goo\.gl/.test(href)) trackEvent('directions_click');
    else if (/\.pdf($|[?#])/i.test(href)) trackEvent('download', href.split('/').pop().split(/[?#]/)[0]);
  }, true);
};

export const useAnalytics = (pagePath) => {
  const viewId = useRef(null);
  const visibleSince = useRef(null);
  const visibleMs = useRef(0);

  useEffect(() => {
    if (!pagePath || isOptedOut()) return undefined;
    installClickTracking();

    viewId.current = null;
    visibleMs.current = 0;
    visibleSince.current = document.visibilityState === 'visible' ? Date.now() : null;

    // Only time the page is actually on screen counts
    const secondsOnPage = () => {
      const running = visibleSince.current ? Date.now() - visibleSince.current : 0;
      return Math.round((visibleMs.current + running) / 1000);
    };
    const sendTime = () => {
      if (viewId.current) send('/api/analytics/time', { viewId: viewId.current, timeSpent: secondsOnPage() });
    };

    let cancelled = false;
    const trackPageView = async () => {
      let entry = false;
      try {
        entry = !sessionStorage.getItem(ENTRY_KEY);
        if (entry) sessionStorage.setItem(ENTRY_KEY, '1');
      } catch (e) {
        entry = false;
      }
      const params = new URLSearchParams(window.location.search);
      try {
        const response = await fetch(`${API_BASE}/api/analytics/pageview`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            page_path: pagePath,
            session_id: getSessionId(),
            language: currentLanguage(),
            entry,
            // Where the visit came from, sent only with its first page
            referrer: entry ? document.referrer : undefined,
            utm_source: entry ? params.get('utm_source') || undefined : undefined,
            utm_campaign: entry ? params.get('utm_campaign') || undefined : undefined,
          }),
        });
        if (response.ok && !cancelled) {
          viewId.current = (await response.json()).viewId;
        }
      } catch (error) {
        // Silently fail - don't interrupt user experience
      }
    };
    trackPageView();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (visibleSince.current) visibleMs.current += Date.now() - visibleSince.current;
        visibleSince.current = null;
        sendTime();
      } else if (!visibleSince.current) {
        visibleSince.current = Date.now();
      }
    };
    const handlePageHide = () => sendTime();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      cancelled = true;
      sendTime();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [pagePath]);

  return { sessionId: getSessionId() };
};

// Hook for tracking custom events
export const useEventTracking = () => ({ trackEvent });
