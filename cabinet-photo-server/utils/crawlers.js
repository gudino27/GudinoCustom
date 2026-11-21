// Names the bot behind a user agent, grouped by what it is for. Bots say who
// they are themselves, so a name here is what the bot claims, not proof.

const CRAWLERS = [
  // AI crawlers and assistants first: some also contain "Googlebot"-like words
  ['AI', 'GPTBot', /GPTBot/i],
  ['AI', 'ChatGPT', /ChatGPT-User|OAI-SearchBot/i],
  ['AI', 'Claude', /ClaudeBot|Claude-User|Claude-SearchBot|anthropic-ai/i],
  ['AI', 'Perplexity', /PerplexityBot|Perplexity-User/i],
  ['AI', 'Common Crawl', /CCBot/i],
  ['AI', 'Meta AI', /meta-externalagent|meta-externalfetcher/i],
  ['AI', 'Amazon', /Amazonbot/i],
  ['AI', 'ByteDance', /Bytespider/i],
  ['AI', 'Google AI', /Google-Extended|GoogleOther|Google-CloudVertexBot/i],
  ['AI', 'Mistral', /MistralAI-User/i],
  ['Search engine', 'Google', /Googlebot|Google-InspectionTool|Storebot-Google|AdsBot-Google|Mediapartners-Google/i],
  ['Search engine', 'Bing', /bingbot|BingPreview|msnbot/i],
  ['Search engine', 'Apple', /Applebot/i],
  ['Search engine', 'DuckDuckGo', /DuckDuckBot|DuckAssistBot/i],
  ['Search engine', 'Yahoo', /Slurp/i],
  ['Search engine', 'Yandex', /YandexBot/i],
  ['Search engine', 'Baidu', /Baiduspider/i],
  ['Link preview', 'Facebook / Instagram', /facebookexternalhit|facebookcatalog/i],
  ['Link preview', 'X (Twitter)', /Twitterbot/i],
  ['Link preview', 'LinkedIn', /LinkedInBot/i],
  ['Link preview', 'Pinterest', /Pinterestbot|Pinterest\//i],
  ['Link preview', 'Slack', /Slackbot|Slack-ImgProxy/i],
  ['Link preview', 'Discord', /Discordbot/i],
  ['Link preview', 'WhatsApp', /WhatsApp/i],
  ['Link preview', 'Telegram', /TelegramBot/i],
  ['Link preview', 'iMessage', /facebookexternalhit.*Twitterbot|iMessage|AppleNewsBot/i],
  ['SEO tool', 'Ahrefs', /AhrefsBot|AhrefsSiteAudit/i],
  ['SEO tool', 'Semrush', /SemrushBot|SiteAuditBot/i],
  ['SEO tool', 'Majestic', /MJ12bot/i],
  ['SEO tool', 'Moz', /DotBot|rogerbot/i],
  ['SEO tool', 'Screaming Frog', /Screaming Frog/i],
  ['SEO tool', 'DataForSEO', /DataForSeoBot/i],
  ['Monitor', 'UptimeRobot', /UptimeRobot/i],
  ['Monitor', 'Pingdom', /Pingdom/i],
  ['Monitor', 'StatusCake', /StatusCake/i],
  ['Monitor', 'Better Stack', /Better ?Uptime|BetterStack/i],
  ['Monitor', 'Cloudflare', /Cloudflare-(Healthchecks|Diagnostics|Traffic-Manager)/i],
  ['Other', 'Headless browser', /HeadlessChrome|PhantomJS|Puppeteer|Playwright/i],
  ['Other', 'Script or tool', /^(curl|wget|python|Go-http-client|okhttp|axios|node-fetch|Java\/|libwww|HTTPie|Scrapy)/i],
];

const GENERIC = /bot\b|bot\/|crawl|spider|scraper|fetcher|preview|monitor|checker/i;

function identifyCrawler(userAgent) {
  if (!userAgent) return { category: 'Other', name: 'No user agent' };
  for (const [category, name, pattern] of CRAWLERS) {
    if (pattern.test(userAgent)) return { category, name };
  }
  if (GENERIC.test(userAgent)) {
    const named = userAgent.match(/([A-Za-z][\w.-]*(?:bot|crawler|spider))\b/i);
    return { category: 'Other', name: named ? named[1].slice(0, 40) : 'Unnamed bot' };
  }
  return null;
}

// Pages reached through private links are recorded without the link's code
const PRIVATE_PREFIXES = ['/invoice/', '/project/', '/view/', '/testimonial/', '/register/', '/appointment/cancel/', '/reset-password'];

function crawledPath(requestUri) {
  const path = String(requestUri || '/').split(/[?#]/)[0].slice(0, 200) || '/';
  const privatePrefix = PRIVATE_PREFIXES.find((prefix) => path.startsWith(prefix));
  return privatePrefix ? `${privatePrefix.replace(/\/$/, '')}/…` : path;
}

module.exports = { identifyCrawler, crawledPath };
