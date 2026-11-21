import React, { useState, useEffect } from 'react';
import { ArrowDownRight, ArrowUpRight, Info, Minus } from 'lucide-react';
import ShareLinks from './ShareLinks';

const API_BASE = process.env.REACT_APP_API_URL || 'https://api.gudinocustom.com';

// One hue for magnitude; the heat map steps it from light to dark
const BAR = '#2a78d6';
const TRACK = '#e5e7eb';
const HEAT = ['#f3f4f6', '#dbe8f8', '#a9c9ef', '#6fa3e3', '#2a78d6', '#1b4f91'];

const RANGE_LABEL = { '7d': '7 days', '30d': '30 days', '90d': '90 days', '1y': 'year' };
const PAGE_NAMES = {
  '/': 'Home', '/portfolio': 'Portfolio', '/about': 'About', '/contact': 'Contact', '/faq': 'FAQ',
  '/designer': 'Kitchen designer', '/hardware-catalog': 'Hardware catalog', '/cabinet-care': 'Cabinet care',
  '/why-choose-us': 'Why choose us', '/quick-quote': 'Quote form', '/book-appointment': 'Booking', '/showroom': 'Showroom',
};
const CLICK_NAMES = { call_click: 'Tapped to call', email_click: 'Tapped to email', directions_click: 'Got directions', download: 'Downloaded a PDF' };
const DAY_NAMES = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' };

const pageName = (path) => PAGE_NAMES[path] || path;
const percent = (part, whole) => (whole ? Math.round((100 * part) / whole) : 0);
const duration = (seconds) => {
  if (!seconds) return '–';
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
};
const hourLabel = (hour) => `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;

const Card = ({ title, subtitle, children }) => (
  <section className="bg-white rounded-lg shadow p-4 md:p-6 mb-6">
    <h3 className="text-lg font-semibold text-gray-900">{title}</h3>
    {subtitle && <p className="text-sm text-gray-600 mb-4">{subtitle}</p>}
    {children}
  </section>
);

// A bar with its value printed above it, so the number never depends on reading
// the bar; the bar gets the full width, which keeps it readable on a phone
const BarRow = ({ label, value, max, note }) => (
  <div className="py-1.5">
    <div className="flex justify-between items-baseline gap-3 text-sm">
      <span className="text-gray-800 min-w-0">{label}</span>
      <span className="text-gray-900 tabular-nums text-right">
        {value.toLocaleString()}
        {note && <span className="text-gray-600"> · {note}</span>}
      </span>
    </div>
    <div className="h-2.5 rounded mt-1" style={{ background: TRACK }}>
      <div className="h-2.5 rounded" style={{ width: `${max && value ? Math.max(2, (100 * value) / max) : 0}%`, background: BAR }} />
    </div>
  </div>
);

const Change = ({ now, before, label }) => {
  if (!before && !now) return <span className="text-xs text-gray-600">No data yet</span>;
  if (!before) return <span className="text-xs text-gray-600">New this period</span>;
  const change = Math.round((100 * (now - before)) / before);
  const Icon = change > 0 ? ArrowUpRight : change < 0 ? ArrowDownRight : Minus;
  return (
    <span className="text-xs text-gray-700 inline-flex items-center gap-1">
      <Icon size={14} aria-hidden="true" />
      {change > 0 ? '+' : ''}{change}% vs previous {label}
    </span>
  );
};

const Tile = ({ title, value, now, before, rangeLabel, help }) => (
  <div className="bg-white rounded-lg shadow p-4">
    <div className="text-sm text-gray-600" title={help}>{title}</div>
    <div className="text-3xl font-bold text-gray-900 tabular-nums my-1">{value}</div>
    <Change now={now} before={before} label={rangeLabel} />
  </div>
);

const Funnel = ({ title, steps }) => {
  const first = steps[0]?.visits || 0;
  return (
    <div className="mb-5">
      <h4 className="font-medium text-gray-900 mb-1">{title}</h4>
      {steps.map((step, i) => {
        const lost = i > 0 ? steps[i - 1].visits - step.visits : 0;
        const lostShare = i > 0 ? percent(lost, steps[i - 1].visits) : 0;
        return (
          <BarRow
            key={step.step}
            label={step.step}
            value={step.visits}
            max={first}
            note={i === 0 ? 'visits' : `${percent(step.visits, first)}% of visits${lost > 0 ? `, ${lostShare}% stopped here` : ''}`}
          />
        );
      })}
    </div>
  );
};

const Heatmap = ({ heatmap }) => {
  const max = Math.max(1, ...heatmap.cells.flat());
  const step = (v) => (v === 0 ? 0 : Math.min(HEAT.length - 1, 1 + Math.floor(((HEAT.length - 2) * v) / max)));
  let peak = { v: 0 };
  heatmap.cells.forEach((row, d) => row.forEach((v, h) => { if (v > peak.v) peak = { v, d, h }; }));

  return (
    <>
      {peak.v > 0 && (
        <p className="text-sm text-gray-800 mb-3">
          Busiest: <strong>{DAY_NAMES[heatmap.weekdays[peak.d]]} around {hourLabel(peak.h)}</strong> ({peak.v} visits in that hour across the period)
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="border-separate" style={{ borderSpacing: 2 }} aria-label="Visits by weekday and hour, Pacific time">
          <thead>
            <tr>
              <th />
              {Array.from({ length: 24 }, (_, h) => (
                <th key={h} scope="col" className="font-normal text-gray-600 w-5" style={{ fontSize: 10 }}>{h % 3 === 0 ? hourLabel(h).replace(' ', '') : ''}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {heatmap.cells.map((row, d) => (
              <tr key={heatmap.weekdays[d]}>
                <th scope="row" className="text-xs font-normal text-gray-700 pr-2 text-left">{heatmap.weekdays[d]}</th>
                {row.map((v, h) => (
                  <td
                    key={h}
                    title={`${DAY_NAMES[heatmap.weekdays[d]]} ${hourLabel(h)}: ${v} visit${v === 1 ? '' : 's'}`}
                    className="w-5 h-5 rounded-sm"
                    style={{ background: HEAT[step(v)] }}
                  >
                    <span className="sr-only">{v}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-1 mt-2 text-xs text-gray-600">
        Fewer
        {HEAT.map((c) => <span key={c} className="inline-block w-4 h-3 rounded-sm" style={{ background: c }} />)}
        More
      </div>
    </>
  );
};

// Sources, drop-off, content and timing; sits under the existing overview
const AnalyticsInsights = ({ range, authHeaders }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    fetch(`${API_BASE}/api/analytics/insights?range=${range}`, { headers: authHeaders })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('load failed'))))
      .then((json) => { if (!cancelled) setData(json); })
      .catch(() => { if (!cancelled) setError('Could not load the detailed analytics.'); });
    return () => { cancelled = true; };
    // authHeaders is rebuilt on every render; the range is what matters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range]);

  if (error) return <p className="text-red-700 mb-6">{error}</p>;
  if (!data) return <p className="text-gray-600 mb-6">Loading detailed analytics…</p>;

  const { current, previous } = data.totals;
  const rangeLabel = RANGE_LABEL[range] || 'period';
  const maxSource = Math.max(0, ...data.sources.map((s) => s.visits));
  const clicksByType = data.contactClicks.reduce((acc, c) => ({ ...acc, [c.name]: (acc[c.name] || 0) + c.clicks }), {});
  const maxClicks = Math.max(0, ...Object.values(clicksByType));
  const maxPortfolio = Math.max(0, ...data.portfolio.map((p) => p.views));
  const maxRegion = Math.max(0, ...data.regions.map((r) => r.visits));
  const languageTotal = data.language.reduce((a, l) => a + l.visits, 0);
  const deviceTotal = data.devices.reduce((a, l) => a + l.visits, 0);
  const crawlers = data.crawlers || { hits: 0, categories: [], bots: [], pages: [] };
  const maxCategory = Math.max(0, ...crawlers.categories.map((c) => c.hits));
  const lastSeen = (time) => new Date(`${time.replace(' ', 'T')}Z`).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  return (
    <div>
      <p className="text-sm text-gray-700 bg-blue-50 border border-blue-200 rounded-lg p-3 mb-6 flex gap-2">
        <Info size={18} className="flex-shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          Visit sources, form drop-off, clicks to call and time on page are recorded from this update on, so earlier
          periods show page views only. A visit is one browser session. Everything here counts people only;
          bots and crawlers are listed on their own at the bottom.
        </span>
      </p>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
        <Tile title="Visits" value={current.visits.toLocaleString()} now={current.visits} before={previous.visits} rangeLabel={rangeLabel} />
        <Tile title="Page views" value={current.pageViews.toLocaleString()} now={current.pageViews} before={previous.pageViews} rangeLabel={rangeLabel} />
        <Tile title="Time on a page" value={duration(current.avgSecondsOnPage)} now={current.avgSecondsOnPage} before={previous.avgSecondsOnPage} rangeLabel={rangeLabel} help="Average time a page is on screen" />
        <Tile title="Visits that sent a request" value={current.leads.toLocaleString()} now={current.leads} before={previous.leads} rangeLabel={rangeLabel} help="A quote request, booking or design sent in" />
        <Tile title="Taps to call, email or map" value={current.contactClicks.toLocaleString()} now={current.contactClicks} before={previous.contactClicks} rangeLabel={rangeLabel} />
      </div>

      <Card title="Where visits come from" subtitle="Counted once per visit, from the first page. Requests = visits that sent a quote request, booking or design.">
        {data.sources.length === 0 ? <p className="text-gray-600">No visits with a recorded source yet.</p> : data.sources.map((s) => (
          <BarRow key={s.source} label={s.source} value={s.visits} max={maxSource} note={`${s.leads} request${s.leads === 1 ? '' : 's'} (${percent(s.leads, s.visits)}%)`} />
        ))}
        {data.campaigns.length > 0 && (
          <div className="mt-4">
            <h4 className="font-medium text-gray-900 mb-1">Tagged links</h4>
            {data.campaigns.map((c) => (
              <div key={`${c.source}-${c.campaign}`} className="text-sm text-gray-800">{c.source} · {c.campaign}: {c.visits} visits</div>
            ))}
          </div>
        )}
        <p className="text-xs text-gray-600 mt-4">
          Links without a tag show as "Direct or app". Make a share link below for each flyer, sign or profile so they're told apart.
        </p>
      </Card>

      <ShareLinks range={range} authHeaders={authHeaders} />

      <Card title="Where people stop" subtitle="Each step counts visits that also reached the step before it.">
        <Funnel title="Quote request" steps={data.funnels.quote} />
        <Funnel title="Booking an appointment" steps={data.funnels.booking} />
        <Funnel title="Kitchen designer" steps={data.funnels.designer} />
      </Card>

      <Card title="Ways people reached out" subtitle="Taps on phone numbers, email addresses, directions and PDF downloads.">
        {Object.keys(clicksByType).length === 0 ? <p className="text-gray-600">No clicks recorded yet.</p> : (
          <>
            {Object.entries(clicksByType).sort((a, b) => b[1] - a[1]).map(([name, clicks]) => (
              <BarRow key={name} label={CLICK_NAMES[name] || name} value={clicks} max={maxClicks} />
            ))}
            <h4 className="font-medium text-gray-900 mt-4 mb-1">From which pages</h4>
            <ul className="text-sm text-gray-800">
              {data.contactClicks.slice(0, 8).map((c) => (
                <li key={`${c.name}-${c.page}`}>{CLICK_NAMES[c.name] || c.name} on {pageName(c.page)}: {c.clicks}</li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <Card title="Pages" subtitle="Leaves here = share of this page's views that were the last page of the visit.">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-gray-600 border-b">
                <th className="py-2 pr-3 font-medium">Page</th>
                <th className="py-2 px-3 font-medium text-right">Views</th>
                <th className="py-2 px-3 font-medium text-right">Visits</th>
                <th className="py-2 px-3 font-medium text-right">Time on page</th>
                <th className="py-2 pl-3 font-medium text-right">Leaves here</th>
              </tr>
            </thead>
            <tbody>
              {data.pages.map((p) => (
                <tr key={p.page} className="border-b">
                  <td className="py-2 pr-3 text-gray-900">{pageName(p.page)}</td>
                  <td className="py-2 px-3 text-right tabular-nums">{p.views.toLocaleString()}</td>
                  <td className="py-2 px-3 text-right tabular-nums">{p.visits.toLocaleString()}</td>
                  <td className="py-2 px-3 text-right tabular-nums">{duration(p.avgSeconds)}</td>
                  <td className="py-2 pl-3 text-right tabular-nums">{percent(p.exits, p.views)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.portfolio.length > 0 && (
          <div className="mt-5">
            <h4 className="font-medium text-gray-900 mb-1">Portfolio categories people chose</h4>
            {data.portfolio.map((p) => <BarRow key={p.label} label={p.label} value={p.views} max={maxPortfolio} />)}
          </div>
        )}
      </Card>

      <Card title="When people visit" subtitle="Visits by weekday and hour, Pacific time.">
        <Heatmap heatmap={data.heatmap} />
      </Card>

      <Card title="Who visits" subtitle="Language and device per visit; area from Cloudflare (no IP addresses are kept).">
        <div className="grid md:grid-cols-2 gap-6">
          <div>
            <h4 className="font-medium text-gray-900 mb-1">Language</h4>
            {data.language.map((l) => (
              <BarRow key={l.language} label={l.language === 'es' ? 'Spanish' : 'English'} value={l.visits} max={languageTotal} note={`${percent(l.visits, languageTotal)}%`} />
            ))}
            <h4 className="font-medium text-gray-900 mt-4 mb-1">Device</h4>
            {data.devices.map((d) => (
              <BarRow key={d.device} label={d.device} value={d.visits} max={deviceTotal} note={`${percent(d.visits, deviceTotal)}%`} />
            ))}
          </div>
          <div>
            <h4 className="font-medium text-gray-900 mb-1">Area</h4>
            {data.regions.length === 0 ? (
              <p className="text-sm text-gray-600">No area data yet. Cloudflare sends the country by default; for the state, turn on "Add visitor location headers" under Rules, Managed Transforms.</p>
            ) : data.regions.map((r) => (
              <BarRow key={`${r.country}-${r.region}`} label={r.region ? `${r.region}, ${r.country}` : r.country} value={r.visits} max={maxRegion} />
            ))}
          </div>
        </div>
      </Card>

      <Card
        title="Bots and crawlers"
        subtitle="Page requests from search engines, AI tools, link previews and other bots. None of this is counted in the visitor numbers above."
      >
        {crawlers.hits === 0 ? (
          <p className="text-gray-600">No bot requests recorded yet.</p>
        ) : (
          <>
            <p className="text-sm text-gray-800 mb-3">
              <strong>{crawlers.hits.toLocaleString()}</strong> bot page requests, next to{' '}
              <strong>{current.pageViews.toLocaleString()}</strong> page views by people.
            </p>
            {crawlers.categories.map((c) => (
              <BarRow key={c.category} label={c.category} value={c.hits} max={maxCategory} note={`${percent(c.hits, crawlers.hits)}%`} />
            ))}
            <div className="overflow-x-auto mt-4">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-gray-600 border-b">
                    <th className="py-2 pr-3 font-medium">Bot</th>
                    <th className="py-2 px-3 font-medium">Type</th>
                    <th className="py-2 px-3 font-medium text-right">Pages fetched</th>
                    <th className="py-2 pl-3 font-medium text-right">Last seen</th>
                  </tr>
                </thead>
                <tbody>
                  {crawlers.bots.map((b) => (
                    <tr key={`${b.category}-${b.name}`} className="border-b">
                      <td className="py-2 pr-3 text-gray-900">{b.name}</td>
                      <td className="py-2 px-3 text-gray-700">{b.category}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{b.hits.toLocaleString()}</td>
                      <td className="py-2 pl-3 text-right text-gray-700 whitespace-nowrap">{lastSeen(b.lastSeen)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {crawlers.pages.length > 0 && (
              <div className="mt-5">
                <h4 className="font-medium text-gray-900 mb-1">Pages bots fetch most</h4>
                <ul className="text-sm text-gray-800">
                  {crawlers.pages.map((p) => (
                    <li key={p.path} className="py-0.5">
                      {pageName(p.path)}: {p.hits.toLocaleString()}
                      {(p.search > 0 || p.ai > 0) && (
                        <span className="text-gray-600"> ({p.search} search engine, {p.ai} AI)</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-xs text-gray-600 mt-4">
              Bots name themselves, so these are the names they claim. Search engine and AI visits show whether Google and AI
              assistants are reading the site, which is how it shows up in their answers.
            </p>
          </>
        )}
      </Card>
    </div>
  );
};

export default AnalyticsInsights;
