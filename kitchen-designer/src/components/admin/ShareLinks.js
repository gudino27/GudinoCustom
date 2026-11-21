import React, { useState, useEffect, useCallback } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Link2, QrCode, Trash2 } from 'lucide-react';

const API_BASE = process.env.REACT_APP_API_URL || 'https://api.gudinocustom.com';
const SITE_URL = 'https://gudinocustom.com';

const PLACES = [
  'Instagram bio', 'Instagram post', 'Facebook page', 'Facebook post', 'Google Business Profile', 'Nextdoor',
  'Flyer', 'Business card', 'Yard sign', 'Truck', 'Email signature', 'Text message',
];
const PAGES = [
  ['/', 'Home'], ['/portfolio', 'Portfolio'], ['/quick-quote', 'Quote form'], ['/book-appointment', 'Book an appointment'],
  ['/design', 'Kitchen designer'], ['/contact', 'Contact'], ['/about', 'About'], ['/faq', 'FAQ'],
];
const PAGE_NAMES = Object.fromEntries(PAGES);

// Same rule as the server, so the preview matches the saved link
const slug = (text) =>
  String(text || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

const previewUrl = ({ source, campaign, page, language }) => {
  const params = new URLSearchParams({ utm_source: slug(source) || 'where_it_goes' });
  if (slug(campaign)) params.set('utm_campaign', slug(campaign));
  const prefix = language === 'es' ? '/es' : '';
  return `${SITE_URL}${page === '/' ? prefix || '/' : `${prefix}${page}`}?${params.toString()}`;
};

// Links tagged with where they were put, so each place shows up as its own source
const ShareLinks = ({ range, authHeaders }) => {
  const [links, setLinks] = useState([]);
  const [place, setPlace] = useState(PLACES[0]);
  const [otherPlace, setOtherPlace] = useState('');
  const [page, setPage] = useState('/');
  const [language, setLanguage] = useState('en');
  const [campaign, setCampaign] = useState('');
  const [copied, setCopied] = useState(null);
  const [error, setError] = useState(null);

  const source = place === 'other' ? otherPlace : place;

  const load = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE}/api/analytics/share-links?range=${range}`, { headers: authHeaders });
      const data = await response.json();
      if (data.success) setLinks(data.links);
    } catch (e) {
      setError('Could not load share links.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range]);

  useEffect(() => {
    load();
  }, [load]);

  const create = async (e) => {
    e.preventDefault();
    setError(null);
    const response = await fetch(`${API_BASE}/api/analytics/share-links`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: source, source, campaign, page, language }),
    });
    const data = await response.json();
    if (!data.success) {
      setError(data.message || 'Could not save the link.');
      return;
    }
    setCampaign('');
    setOtherPlace('');
    await load();
  };

  const copy = async (link) => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(link.id);
      setTimeout(() => setCopied(null), 2000);
    } catch (e) {
      window.prompt('Copy this link:', link.url);
    }
  };

  // A large PNG that stays sharp when printed on a flyer or sign
  const downloadQr = async (link) => {
    const dataUrl = await QRCode.toDataURL(link.url, { width: 1200, margin: 2, errorCorrectionLevel: 'M' });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `gudino-qr-${link.source_key}${link.campaign ? `-${link.campaign}` : ''}.png`;
    a.click();
  };

  const remove = async (link) => {
    if (!window.confirm(`Remove the "${link.label}" link? Visits it already brought stay counted.`)) return;
    await fetch(`${API_BASE}/api/analytics/share-links/${link.id}`, { method: 'DELETE', headers: authHeaders });
    await load();
  };

  const inputClass = 'w-full p-2 border border-gray-300 rounded-lg text-sm';

  return (
    <section className="bg-white rounded-lg shadow p-4 md:p-6 mb-6">
      <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
        <Link2 size={20} aria-hidden="true" /> Share links
      </h3>
      <p className="text-sm text-gray-600 mb-4">
        Make one link for each place you post or print the site. Visits from it show up as their own source above, for
        example "Yard Sign (tagged link)".
      </p>

      <form onSubmit={create} className="grid gap-3 md:grid-cols-2 lg:grid-cols-4 items-end mb-3">
        <div>
          <label htmlFor="share-place" className="block text-sm font-medium text-gray-800 mb-1">Where will it go?</label>
          <select id="share-place" className={inputClass} value={place} onChange={(e) => setPlace(e.target.value)}>
            {PLACES.map((p) => <option key={p} value={p}>{p}</option>)}
            <option value="other">Somewhere else…</option>
          </select>
          {place === 'other' && (
            <input
              aria-label="Where the link will go"
              className={`${inputClass} mt-2`}
              placeholder="For example: Home show booth"
              value={otherPlace}
              onChange={(e) => setOtherPlace(e.target.value)}
              required
            />
          )}
        </div>
        <div>
          <label htmlFor="share-page" className="block text-sm font-medium text-gray-800 mb-1">Opens</label>
          <select id="share-page" className={inputClass} value={page} onChange={(e) => setPage(e.target.value)}>
            {PAGES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="share-language" className="block text-sm font-medium text-gray-800 mb-1">Language</label>
          <select id="share-language" className={inputClass} value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="en">English</option>
            <option value="es">Spanish</option>
          </select>
        </div>
        <div>
          <label htmlFor="share-campaign" className="block text-sm font-medium text-gray-800 mb-1">Campaign (optional)</label>
          <input id="share-campaign" className={inputClass} placeholder="For example: Fall 2026" value={campaign} onChange={(e) => setCampaign(e.target.value)} />
        </div>
        <div className="md:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-3">
          <code className="text-xs bg-gray-100 rounded px-2 py-1 break-all text-gray-800">{previewUrl({ source, campaign, page, language })}</code>
          <button type="submit" className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-blue-700">Save link</button>
        </div>
      </form>
      {error && <p role="alert" className="text-sm text-red-700 mb-3">{error}</p>}

      {links.length === 0 ? (
        <p className="text-sm text-gray-600">No saved links yet.</p>
      ) : (
        <ul>
          {links.map((link) => (
            <li key={link.id} className="py-3 border-t border-gray-200">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium text-gray-900">
                  {link.label}
                  <span className="text-gray-600 font-normal">
                    {' '}· {PAGE_NAMES[link.page] || link.page}{link.language === 'es' ? ' (Spanish)' : ''}
                    {link.campaign ? ` · ${link.campaign.replace(/_/g, ' ')}` : ''}
                  </span>
                </span>
                <span className="text-sm text-gray-800 tabular-nums">
                  {link.visits} visit{link.visits === 1 ? '' : 's'} · {link.leads} request{link.leads === 1 ? '' : 's'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <code className="text-xs text-gray-700 break-all">{link.url}</code>
                <button type="button" onClick={() => copy(link)} className="text-sm text-blue-700 hover:underline inline-flex items-center gap-1">
                  {copied === link.id ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {copied === link.id ? 'Copied' : 'Copy'}
                </button>
                <button type="button" onClick={() => downloadQr(link)} className="text-sm text-blue-700 hover:underline inline-flex items-center gap-1">
                  <QrCode size={14} aria-hidden="true" /> QR code
                </button>
                <button type="button" onClick={() => remove(link)} className="text-sm text-gray-600 hover:text-red-700 inline-flex items-center gap-1">
                  <Trash2 size={14} aria-hidden="true" /> Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default ShareLinks;
