// Address-bar input only. Bookmark URLs and page navigation retain strict URL validation.
module.exports = function resolveAddress(value,engine) {
  const input = String(value || '').trim();
  if (!input) throw new Error('请输入网址或 Google 搜索关键词。');
  if (/^https?:\/\//i.test(input)) return input;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(input) || /^(javascript|data|file|about|chrome|blob):/i.test(input)) {
    throw new Error('仅支持 HTTP / HTTPS 网页地址。');
  }
  if (!/\s/.test(input)) {
    try {
      const url = new URL('https://' + input);
      const host = url.hostname;
      if (!url.username && !url.password && (host === 'localhost' || host.startsWith('[') ||
          (host.includes('.') && host.split('.').filter(Boolean).every(part => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(part))))) return url.href;
    } catch { /* Treat non-address input as a search query. */ }
  }
  return (engine||'https://www.google.com/search?q=%s').replace('%s',()=>encodeURIComponent(input));
};
