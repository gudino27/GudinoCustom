// The embed page for an Instagram post, built from its permalink. Used instead
// of inserting the HTML that oEmbed returns, so no outside markup reaches the page.
export const instagramEmbedUrl = (permalink) => {
  try {
    const url = new URL(permalink);
    if (url.hostname !== 'instagram.com' && !url.hostname.endsWith('.instagram.com')) return null;
    const match = url.pathname.match(/^\/(p|reel|tv)\/([A-Za-z0-9_-]+)/);
    return match ? `https://www.instagram.com/${match[1]}/${match[2]}/embed` : null;
  } catch {
    return null;
  }
};
