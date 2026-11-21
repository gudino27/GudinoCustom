// Where a visit came from, and whether a request is from a bot.
// Only the first page of a visit is classified, so a five-page visit from
// Google counts once.

const BOT_AGENT = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|whatsapp|telegram|discord|curl|wget|python|axios|node-fetch|go-http|java\/|httpclient|monitor|uptime/i;

const SITE_HOSTS = ["gudinocustom.com", "www.gudinocustom.com", "localhost"];

const KNOWN_SOURCES = [
  [/(^|\.)google\./, "Google"],
  [/(^|\.)bing\.com$/, "Bing"],
  [/(^|\.)duckduckgo\.com$/, "DuckDuckGo"],
  [/(^|\.)yahoo\.com$/, "Yahoo"],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|m\.facebook\.com|l\.facebook\.com)$/, "Facebook"],
  [/(^|\.)instagram\.com$/, "Instagram"],
  [/(^|\.)nextdoor\.com$/, "Nextdoor"],
  [/(^|\.)yelp\.com$/, "Yelp"],
  [/(^|\.)houzz\.com$/, "Houzz"],
  [/(^|\.)pinterest\.com$/, "Pinterest"],
  [/(^|\.)(tiktok\.com)$/, "TikTok"],
  [/(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com)$/, "AI assistant"],
];

function isBot(userAgent) {
  return !userAgent || BOT_AGENT.test(userAgent);
}

function titleCase(text) {
  return String(text)
    .trim()
    .slice(0, 40)
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

// A tagged link (?utm_source=flyer) wins over the referrer, so printed QR codes,
// the Instagram bio link and the Google Business Profile can each be told apart
function classifySource(referrer, utmSource) {
  if (utmSource) return `${titleCase(utmSource)} (tagged link)`;
  if (!referrer) return "Direct or app";

  let host;
  try {
    host = new URL(referrer).hostname.toLowerCase();
  } catch {
    return "Direct or app";
  }
  if (SITE_HOSTS.includes(host)) return "Direct or app";

  for (const [pattern, name] of KNOWN_SOURCES) {
    if (pattern.test(host)) return name;
  }
  return `Other site: ${host.replace(/^www\./, "")}`;
}

function deviceFrom(userAgent) {
  if (/iPad|Tablet/i.test(userAgent)) return "Tablet";
  if (/Mobile|Android|iPhone/i.test(userAgent)) return "Phone";
  return "Computer";
}

module.exports = { isBot, classifySource, deviceFrom };
