// This file contains all analytics-related API endpoints
//
// Collected per page view: the page, the visit (a per-tab session id, nothing
// that follows a person across days), where the visit came from, language,
// device, and the country and state Cloudflare reports. No IP address is
// stored. Bots are not recorded. Visitors who opt out send nothing.
// REQUIRED IMPORTS
const express = require("express");
const router = express.Router();
const rateLimit = require("express-rate-limit");
const { analyticsDb, getDb } = require("../db-helpers");
const { authenticateUser, requireRole } = require("../middleware/auth");
const { handleError } = require("../utils/error-handler");
const { isBot, classifySource, deviceFrom } = require("../utils/analytics-source");
const { identifyCrawler, crawledPath } = require("../utils/crawlers");

const TIMEZONE = "America/Los_Angeles";

// Rate limiter for analytics tracking (300 per 15 minutes per IP)
const analyticsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300,
  message: { error: 'Too many analytics requests. Please slow down.' },
  standardHeaders: true,
  legacyHeaders: false,
  validate: { trustProxy: false } // Trust proxy configured at app level
});

const EVENT_NAME = /^[a-z][a-z0-9_]{1,39}$/;

const clean = (value, max) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);

async function withDb(operation) {
  const db = await getDb();
  try {
    return await operation(db);
  } finally {
    await db.close();
  }
}

// Bot page fetches arrive as nginx mirror requests, all from the web container,
// so one shared cap keeps a flood (or forged hits) from filling the table
const crawlerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3000,
  keyGenerator: () => "crawler-hits",
  standardHeaders: false,
  legacyHeaders: false,
  validate: false,
});

// POST /api/analytics/crawler-hit - nginx mirrors page requests from bots here
// (kitchen-designer/nginx.conf). Anyone could post one, so treat bot numbers as
// a guide: they only ever add rows to the bot table, never to visitor numbers.
router.post("/crawler-hit", crawlerLimiter, async (req, res) => {
  try {
    if (req.headers["x-crawler-mirror"] !== "1") return res.status(204).end();
    const crawler = identifyCrawler(req.headers["user-agent"]);
    if (!crawler) return res.status(204).end();

    await withDb((db) =>
      db.run(`INSERT INTO crawler_hits (category, name, path) VALUES (?, ?, ?)`, [
        crawler.category,
        crawler.name,
        crawledPath(req.headers["x-crawler-path"]),
      ])
    );
    res.status(204).end();
  } catch (error) {
    handleError(error, "Failed to record crawler hit", res, 500);
  }
});

// Analytics endpoints
router.post("/pageview", analyticsLimiter, async (req, res) => {
  try {
    const userAgent = req.headers["user-agent"] || "";
    if (isBot(userAgent)) return res.json({ success: true, viewId: null });

    const { page_path, referrer, session_id, entry, utm_source, utm_campaign, language } = req.body || {};
    const path = clean(page_path, 200);
    const session = clean(session_id, 80);
    if (!path || !session) return res.status(400).json({ error: "page_path and session_id are required" });

    // Only the first page of a visit says where the visit came from
    const isEntry = entry === true;
    const viewId = await withDb(async (db) => {
      const result = await db.run(
        `INSERT INTO page_analytics (
          page_path, user_agent, referrer, session_id, viewed_at,
          is_entry, source, campaign, language, device, country, region
        ) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?, ?, ?, ?, ?, ?)`,
        [
          path,
          userAgent.slice(0, 300),
          isEntry ? clean(referrer, 300) : null,
          session,
          isEntry ? 1 : 0,
          isEntry ? classifySource(clean(referrer, 300), clean(utm_source, 40)) : null,
          isEntry ? clean(utm_campaign, 60) : null,
          language === "es" ? "es" : "en",
          deviceFrom(userAgent),
          clean(req.headers["cf-ipcountry"], 2),
          clean(req.headers["cf-region"] || req.headers["cf-region-code"], 60),
        ]
      );
      return result.lastID;
    });
    res.json({ success: true, viewId });
  } catch (error) {
    handleError(error, "Failed to record page view", res, 500);
  }
});
router.post("/time", analyticsLimiter, async (req, res) => {
  try {
    // Validate request body
    if (!req.body || typeof req.body !== "object") {
      return res.status(400).json({ error: "Invalid request body" });
    }
    const { viewId, timeSpent } = req.body;
    // Validate required fields
    if (!viewId || typeof timeSpent !== "number") {
      return res
        .status(400)
        .json({ error: "viewId and timeSpent are required" });
    }
    // Validate timeSpent is a reasonable value (0 to 24 hours in seconds)
    if (timeSpent < 0 || timeSpent > 86400) {
      return res
        .status(400)
        .json({ error: "timeSpent must be between 0 and 86400 seconds" });
    }
    await analyticsDb.updateTimeSpent(viewId, Math.round(timeSpent));
    res.json({ success: true });
  } catch (error) {
    handleError(error, "Failed to update time spent", res, 500);
  }
});
// Analytics event tracking endpoint: clicks to call, quote and booking steps and so on
router.post("/event", analyticsLimiter, async (req, res) => {
  try {
    if (isBot(req.headers["user-agent"])) return res.json({ success: true });

    const { event_name, label, session_id, page_path } = req.body || {};
    if (!event_name || !EVENT_NAME.test(event_name)) {
      return res.status(400).json({ error: "Event name is required" });
    }
    const session = clean(session_id, 80);
    if (!session) return res.status(400).json({ error: "session_id is required" });

    await withDb((db) =>
      db.run(
        `INSERT INTO analytics_events (session_id, page_path, name, label) VALUES (?, ?, ?, ?)`,
        [session, clean(page_path, 200), event_name, clean(label, 80)]
      )
    );
    res.json({ success: true });
  } catch (error) {
    handleError(error, "Failed to track event", res, 500);
  }
});
// Analytics dashboard endpoints (super admin only)
router.get("/stats",authenticateUser,requireRole("super_admin"),async (req, res) => {
    try {
      const dateRange = parseInt(req.query.days) || 30;
      const stats = await analyticsDb.getPageViewStats(dateRange);
      res.json(stats);
    } catch (error) {
      handleError(error, "Failed to fetch analytics stats", res, 500);
    }
  }
);
router.get("/realtime",authenticateUser,requireRole("super_admin"),async (req, res) => {
    try {
      const stats = await analyticsDb.getRealtimeStats();
      res.json(stats);
    } catch (error) {
      handleError(error, "Failed to fetch realtime stats", res, 500);
    }
  }
);

const RANGE_DAYS = { "7d": 7, "30d": 30, "90d": 90, "1y": 365 };

// SQLite timestamps for the chosen range and the same length just before it
function rangeBounds(range) {
  const days = RANGE_DAYS[range] || 30;
  const sql = (date) => date.toISOString().slice(0, 19).replace("T", " ");
  const now = new Date();
  const start = new Date(now.getTime() - days * 86400000);
  const previous = new Date(start.getTime() - days * 86400000);
  return { days, now: sql(now), start: sql(start), previous: sql(previous) };
}

// Sessions that reached each step, in order; a step counts only if the visit also reached the one before
async function funnel(db, from, to, firstPage, eventSteps) {
  const visits = await db.all(
    `SELECT DISTINCT session_id FROM page_analytics WHERE page_path = ? AND viewed_at >= ? AND viewed_at < ?`,
    [firstPage.path, from, to]
  );
  let reached = new Set(visits.map((v) => v.session_id));
  const steps = [{ step: firstPage.label, visits: reached.size }];
  for (const { name, label } of eventSteps) {
    const rows = await db.all(
      `SELECT DISTINCT session_id FROM analytics_events WHERE name = ? AND created_at >= ? AND created_at < ?`,
      [name, from, to]
    );
    reached = new Set(rows.map((r) => r.session_id).filter((id) => reached.has(id)));
    steps.push({ step: label, visits: reached.size });
  }
  return steps;
}

const LEAD_EVENTS = ["quote_submitted", "booking_submitted", "design_submitted"];
const CONTACT_EVENTS = ["call_click", "email_click", "directions_click"];

async function headline(db, from, to) {
  const visits = await db.get(
    `SELECT COUNT(DISTINCT session_id) AS n, COUNT(*) AS views FROM page_analytics WHERE viewed_at >= ? AND viewed_at < ?`,
    [from, to]
  );
  const time = await db.get(
    `SELECT AVG(MIN(time_spent_seconds, 1800)) AS avg FROM page_analytics
     WHERE time_spent_seconds > 0 AND viewed_at >= ? AND viewed_at < ?`,
    [from, to]
  );
  const leads = await db.get(
    `SELECT COUNT(DISTINCT session_id) AS n FROM analytics_events
     WHERE name IN (${LEAD_EVENTS.map(() => "?").join(",")}) AND created_at >= ? AND created_at < ?`,
    [...LEAD_EVENTS, from, to]
  );
  const contacts = await db.get(
    `SELECT COUNT(*) AS n FROM analytics_events
     WHERE name IN (${CONTACT_EVENTS.map(() => "?").join(",")}) AND created_at >= ? AND created_at < ?`,
    [...CONTACT_EVENTS, from, to]
  );
  return {
    visits: visits.n || 0,
    pageViews: visits.views || 0,
    avgSecondsOnPage: Math.round(time.avg || 0),
    leads: leads.n || 0,
    contactClicks: contacts.n || 0,
  };
}

// GET /api/analytics/insights - Sources, drop-off, content and timing for the dashboard
router.get("/insights", authenticateUser, requireRole(["admin", "super_admin"]), async (req, res) => {
  try {
    const { start, now, previous } = rangeBounds(req.query.range);

    await withDb(async (db) => {
      const [current, before] = [await headline(db, start, now), await headline(db, previous, start)];

      // Where visits started, and how many of those visits became a lead
      const sources = await db.all(
        `SELECT p.source AS source,
                COUNT(DISTINCT p.session_id) AS visits,
                COUNT(DISTINCT e.session_id) AS leads
         FROM page_analytics p
         LEFT JOIN analytics_events e
           ON e.session_id = p.session_id AND e.name IN (${LEAD_EVENTS.map(() => "?").join(",")})
         WHERE p.is_entry = 1 AND p.viewed_at >= ? AND p.viewed_at < ?
         GROUP BY p.source ORDER BY visits DESC LIMIT 15`,
        [...LEAD_EVENTS, start, now]
      );
      const campaigns = await db.all(
        `SELECT source, campaign, COUNT(*) AS visits FROM page_analytics
         WHERE is_entry = 1 AND campaign IS NOT NULL AND viewed_at >= ? AND viewed_at < ?
         GROUP BY source, campaign ORDER BY visits DESC LIMIT 10`,
        [start, now]
      );

      const funnels = {
        quote: await funnel(db, start, now, { path: "/quick-quote", label: "Opened the quote form" }, [
          { name: "quote_started", label: "Started filling it in" },
          { name: "quote_submitted", label: "Sent the request" },
        ]),
        booking: await funnel(db, start, now, { path: "/book-appointment", label: "Opened booking" }, [
          { name: "booking_type_chosen", label: "Picked a visit type" },
          { name: "booking_time_chosen", label: "Picked a date and time" },
          { name: "booking_submitted", label: "Booked" },
        ]),
        designer: await funnel(db, start, now, { path: "/designer", label: "Opened the designer" }, [
          { name: "designer_started", label: "Added a cabinet" },
          { name: "design_submitted", label: "Sent the design" },
        ]),
      };

      const contactClicks = await db.all(
        `SELECT name, page_path AS page, COUNT(*) AS clicks FROM analytics_events
         WHERE name IN (${[...CONTACT_EVENTS, "download"].map(() => "?").join(",")}) AND created_at >= ? AND created_at < ?
         GROUP BY name, page_path ORDER BY clicks DESC`,
        [...CONTACT_EVENTS, "download", start, now]
      );

      // Per page: views, how long people stay, and how often the visit ends there
      const pages = await db.all(
        `WITH views AS (
           SELECT id, page_path, session_id, time_spent_seconds, viewed_at,
                  ROW_NUMBER() OVER (PARTITION BY session_id ORDER BY viewed_at DESC, id DESC) AS from_end
           FROM page_analytics WHERE viewed_at >= ? AND viewed_at < ?
         )
         SELECT page_path AS page,
                COUNT(*) AS views,
                COUNT(DISTINCT session_id) AS visits,
                ROUND(AVG(CASE WHEN time_spent_seconds > 0 THEN MIN(time_spent_seconds, 1800) END)) AS avgSeconds,
                SUM(CASE WHEN from_end = 1 THEN 1 ELSE 0 END) AS exits
         FROM views GROUP BY page_path ORDER BY views DESC LIMIT 25`,
        [start, now]
      );

      const portfolio = await db.all(
        `SELECT label, COUNT(*) AS views FROM analytics_events
         WHERE name = 'portfolio_category' AND label IS NOT NULL AND created_at >= ? AND created_at < ?
         GROUP BY label ORDER BY views DESC`,
        [start, now]
      );

      const language = await db.all(
        `SELECT language, COUNT(DISTINCT session_id) AS visits FROM page_analytics
         WHERE language IS NOT NULL AND viewed_at >= ? AND viewed_at < ? GROUP BY language`,
        [start, now]
      );
      const devices = await db.all(
        `SELECT device, COUNT(DISTINCT session_id) AS visits FROM page_analytics
         WHERE device IS NOT NULL AND viewed_at >= ? AND viewed_at < ? GROUP BY device ORDER BY visits DESC`,
        [start, now]
      );
      const regions = await db.all(
        `SELECT country, region, COUNT(DISTINCT session_id) AS visits FROM page_analytics
         WHERE country IS NOT NULL AND viewed_at >= ? AND viewed_at < ?
         GROUP BY country, region ORDER BY visits DESC LIMIT 12`,
        [start, now]
      );

      // Visits by Pacific weekday and hour (stored times are UTC)
      const hourly = await db.all(
        `SELECT strftime('%Y-%m-%dT%H:00:00Z', viewed_at) AS hour, COUNT(DISTINCT session_id) AS visits
         FROM page_analytics WHERE viewed_at >= ? AND viewed_at < ? GROUP BY hour`,
        [start, now]
      );
      const toPacific = new Intl.DateTimeFormat("en-US", { timeZone: TIMEZONE, weekday: "short", hour: "numeric", hourCycle: "h23" });
      const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
      const heatmap = weekdays.map(() => Array(24).fill(0));
      for (const row of hourly) {
        const parts = Object.fromEntries(toPacific.formatToParts(new Date(row.hour)).map((p) => [p.type, p.value]));
        heatmap[weekdays.indexOf(parts.weekday)][Number(parts.hour) % 24] += row.visits;
      }

      // Bots and crawlers, kept apart from visitor numbers
      const crawlerTotals = await db.get(
        `SELECT COUNT(*) AS hits FROM crawler_hits WHERE created_at >= ? AND created_at < ?`,
        [start, now]
      );
      const crawlerCategories = await db.all(
        `SELECT category, COUNT(*) AS hits FROM crawler_hits
         WHERE created_at >= ? AND created_at < ? GROUP BY category ORDER BY hits DESC`,
        [start, now]
      );
      const crawlerNames = await db.all(
        `SELECT name, category, COUNT(*) AS hits, MAX(created_at) AS lastSeen FROM crawler_hits
         WHERE created_at >= ? AND created_at < ? GROUP BY name, category ORDER BY hits DESC LIMIT 20`,
        [start, now]
      );
      const crawlerPages = await db.all(
        `SELECT path, COUNT(*) AS hits,
                SUM(CASE WHEN category = 'Search engine' THEN 1 ELSE 0 END) AS search,
                SUM(CASE WHEN category = 'AI' THEN 1 ELSE 0 END) AS ai
         FROM crawler_hits WHERE created_at >= ? AND created_at < ?
         GROUP BY path ORDER BY hits DESC LIMIT 15`,
        [start, now]
      );

      res.json({
        crawlers: { hits: crawlerTotals.hits || 0, categories: crawlerCategories, bots: crawlerNames, pages: crawlerPages },
        totals: { current, previous: before },
        sources,
        campaigns,
        funnels,
        contactClicks,
        pages,
        portfolio,
        language,
        devices,
        regions,
        heatmap: { weekdays, cells: heatmap },
      });
    });
  } catch (error) {
    handleError(error, "Failed to fetch analytics insights", res, 500);
  }
});

// ==================== SHARE LINKS ====================
// A link to the site tagged with where it was put (?utm_source=yard_sign), so
// visits from it show up as their own source

const SITE_URL = process.env.SITE_URL || "https://gudinocustom.com";
const SHARE_PAGES = ["/", "/portfolio", "/quick-quote", "/book-appointment", "/design", "/contact", "/about", "/faq"];

// "Yard sign" -> "yard_sign": lowercase letters, numbers and underscores only
const slug = (text) =>
  String(text || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);

function shareUrl(link) {
  const params = new URLSearchParams({ utm_source: link.source_key });
  if (link.campaign) params.set("utm_campaign", link.campaign);
  const prefix = link.language === "es" ? "/es" : "";
  const page = link.page === "/" ? (prefix || "/") : `${prefix}${link.page}`;
  return `${SITE_URL}${page}?${params.toString()}`;
}

// GET /api/analytics/share-links?range=30d - Saved links with their visits and requests
router.get("/share-links", authenticateUser, requireRole(["admin", "super_admin"]), async (req, res) => {
  try {
    const { start, now } = rangeBounds(req.query.range);
    await withDb(async (db) => {
      const links = await db.all(`SELECT * FROM share_links ORDER BY created_at DESC`);
      for (const link of links) {
        // The pageview route stores the source exactly as classifySource names it
        const source = classifySource("", link.source_key);
        const stats = await db.get(
          `SELECT COUNT(DISTINCT p.session_id) AS visits, COUNT(DISTINCT e.session_id) AS leads
           FROM page_analytics p
           LEFT JOIN analytics_events e ON e.session_id = p.session_id AND e.name IN (${LEAD_EVENTS.map(() => "?").join(",")})
           WHERE p.is_entry = 1 AND p.source = ? AND COALESCE(p.campaign, '') = ? AND p.viewed_at >= ? AND p.viewed_at < ?`,
          [...LEAD_EVENTS, source, link.campaign || "", start, now]
        );
        link.url = shareUrl(link);
        link.visits = stats.visits || 0;
        link.leads = stats.leads || 0;
      }
      res.json({ success: true, links });
    });
  } catch (error) {
    handleError(error, "Failed to load share links", res, 500);
  }
});

// POST /api/analytics/share-links - Save a new share link
router.post("/share-links", authenticateUser, requireRole(["admin", "super_admin"]), async (req, res) => {
  try {
    const label = clean(req.body?.label, 60);
    const sourceKey = slug(req.body?.source || label);
    const campaign = slug(req.body?.campaign) || null;
    const page = SHARE_PAGES.includes(req.body?.page) ? req.body.page : "/";
    const language = req.body?.language === "es" ? "es" : "en";
    if (!label || !sourceKey) {
      return res.status(400).json({ success: false, message: "Say where the link will be used" });
    }

    await withDb(async (db) => {
      const result = await db.run(
        `INSERT INTO share_links (label, source_key, campaign, page, language, created_by) VALUES (?, ?, ?, ?, ?, ?)`,
        [label, sourceKey, campaign, page, language, req.user.id]
      );
      const link = await db.get(`SELECT * FROM share_links WHERE id = ?`, [result.lastID]);
      res.json({ success: true, link: { ...link, url: shareUrl(link), visits: 0, leads: 0 } });
    });
  } catch (error) {
    handleError(error, "Failed to save share link", res, 500);
  }
});

// DELETE /api/analytics/share-links/:id - Remove a saved link (visits it brought stay counted)
router.delete("/share-links/:id", authenticateUser, requireRole(["admin", "super_admin"]), async (req, res) => {
  try {
    await withDb(async (db) => {
      const result = await db.run(`DELETE FROM share_links WHERE id = ?`, [req.params.id]);
      if (!result.changes) return res.status(404).json({ success: false, message: "Link not found" });
      res.json({ success: true });
    });
  } catch (error) {
    handleError(error, "Failed to remove share link", res, 500);
  }
});

// Analytics Dashboard - Comprehensive endpoint for dashboard data
router.get("/dashboard", authenticateUser, requireRole(["admin", "super_admin"]), async (req, res) => {
  try {
    const { range = '30d' } = req.query;

    // Calculate date range
    const now = new Date();
    let startDate = new Date();
    switch (range) {
      case '7d':
        startDate.setDate(now.getDate() - 7);
        break;
      case '30d':
        startDate.setDate(now.getDate() - 30);
        break;
      case '90d':
        startDate.setDate(now.getDate() - 90);
        break;
      case '1y':
        startDate.setFullYear(now.getFullYear() - 1);
        break;
      default:
        startDate.setDate(now.getDate() - 30);
    }

    // Fetch all dashboard data (only real data, no placeholders)
    const [
      overview,
      conversionFunnel,
      leadSources,
      deviceBreakdown,
      pageViews,
      realTime
    ] = await Promise.all([
      analyticsDb.getOverviewStats(startDate),
      analyticsDb.getConversionFunnel(startDate),
      analyticsDb.getLeadSources(startDate),
      analyticsDb.getDeviceBreakdown(startDate),
      analyticsDb.getPageViewTrend(startDate),
      analyticsDb.getRealtimeStats()
    ]);

    res.json({
      overview,
      conversionFunnel,
      leadSources,
      deviceBreakdown,
      pageViews,
      realTime
    });
  } catch (error) {
    handleError(error, "Failed to fetch dashboard data", res, 500);
  }
});

// EXPORTS
module.exports = router;
