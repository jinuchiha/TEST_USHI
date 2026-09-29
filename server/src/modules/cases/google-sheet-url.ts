/**
 * Turn a Google Sheets link into its CSV export URL, or null if it is not a Google Sheets link.
 * The URL is rebuilt from the sheet id only, so a pasted link can never point the server elsewhere (SSRF).
 */
export function toCsvExportUrl(link: string): string | null {
  let url: URL;
  try {
    url = new URL(String(link).trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com') return null;

  // "Publish to web" link: /spreadsheets/d/e/<pubId>/pubhtml?gid=..
  const published = url.pathname.match(/^\/spreadsheets\/d\/e\/([\w-]+)/);
  if (published) {
    const gid = url.searchParams.get('gid');
    return `https://docs.google.com/spreadsheets/d/e/${published[1]}/pub?output=csv${gid && /^\d+$/.test(gid) ? `&gid=${gid}` : ''}`;
  }

  const shared = url.pathname.match(/^\/spreadsheets\/d\/([\w-]+)/);
  if (!shared) return null;
  // Tab id lives in the hash (#gid=123) on edit links, or in the query on some copies.
  const gid = url.hash.match(/gid=(\d+)/)?.[1] ?? url.searchParams.get('gid')?.match(/^\d+$/)?.[0] ?? '0';
  return `https://docs.google.com/spreadsheets/d/${shared[1]}/export?format=csv&gid=${gid}`;
}
