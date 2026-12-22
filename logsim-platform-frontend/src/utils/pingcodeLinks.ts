/** PingCode work-item detail URL template. */
export const PINGCODE_ITEM_BASE = 'https://pingcode.deepway.com/pjm/items';

/**
 * Build a PingCode item URL when {@code issueId} looks like a work-item key
 * (e.g. {@code L4-20725}). Bag-name fallbacks are left as plain text.
 */
export function buildPingCodeItemUrl(issueId?: string | null): string | null {
  const id = issueId?.trim();
  if (!id) return null;
  const match = id.match(/^([A-Za-z][A-Za-z0-9]*)-(\d+)/);
  if (!match) return null;
  const ticket = `${match[1]}-${match[2]}`;
  return `${PINGCODE_ITEM_BASE}/${encodeURIComponent(ticket)}`;
}
