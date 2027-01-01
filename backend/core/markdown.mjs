import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function convertHtmlToMarkdown(html) {
  let md = html;

  // Nagłówki
  md = md.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '# $1\n\n');
  md = md.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '## $1\n\n');
  md = md.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '### $1\n\n');
  md = md.replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, '#### $1\n\n');
  md = md.replace(/<h5[^>]*>([\s\S]*?)<\/h5>/gi, '##### $1\n\n');
  md = md.replace(/<h6[^>]*>([\s\S]*?)<\/h6>/gi, '###### $1\n\n');

  // Pogrubienia i pochylenia
  md = md.replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**');
  md = md.replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, '**$1**');
  md = md.replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, '*$1*');
  md = md.replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, '*$1*');

  // Bloki kodu i kod liniowy
  md = md.replace(/<pre[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/gi, '```\n$1\n```\n\n');
  md = md.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`');

  // Linki
  md = md.replace(/<a\s+(?:[^>]*?\s+)?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)');

  // Listy
  md = md.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '- $1\n');
  md = md.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, '\n$1\n');
  md = md.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, '\n$1\n');

  // Akapity i przełamania linii
  md = md.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, '$1\n\n');
  md = md.replace(/<br\s*\/?>/gi, '\n');

  // Usuwanie pozostałych tagów HTML
  md = md.replace(/<[^>]+>/g, '');

  // Dekodowanie encji HTML
  md = md.replace(/&lt;/g, '<')
         .replace(/&gt;/g, '>')
         .replace(/&amp;/g, '&')
         .replace(/&quot;/g, '"')
         .replace(/&#39;/g, "'");

  return md.trim();
}

// Funkcja parsująca RSS / Atom (XML) przy użyciu Regex [dodane]
function parseRssFeed(xmlText) {
  const items = [];
  
  // Wyszukiwanie tagów <item> (RSS) lub <entry> (Atom)
  const itemRegex = /<(item|entry)[^>]*>([\s\S]*?)<\/\1>/g;
  let match;
  
  const cleanXmlTags = (str) => {
    if (!str) return '';
    // Wyciąganie zawartości CDATA, jeśli istnieje
    const cdataMatch = str.match(/<!\[CDATA\[([\s\S]*?)\]\]>/);
    if (cdataMatch) return cdataMatch[1].trim();
    return str.replace(/<[^>]+>/g, '').trim();
  };

  const decodeHtmlEntities = (str) => {
    return str
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&apos;/g, "'");
  };

  while ((match = itemRegex.exec(xmlText)) !== null) {
    const itemContent = match[2];
    
    // Parsowanie pól (szuka tagów z lub bez namespace)
    const titleMatch = itemContent.match(/<(title)[^>]*>([\s\S]*?)<\/\1>/);
    const linkMatch = itemContent.match(/<(link)[^>]*>([\s\S]*?)<\/\1>/) || itemContent.match(/<link\s+[^>]*href=["']([^"']+)["']/);
    const pubDateMatch = itemContent.match(/<(pubDate|published|updated)[^>]*>([\s\S]*?)<\/\1>/);
    const descMatch = itemContent.match(/<(description|summary|content)[^>]*>([\s\S]*?)<\/\1>/);
    
    let link = '';
    if (linkMatch) {
      link = linkMatch[2] ? cleanXmlTags(linkMatch[2]) : (linkMatch[1] || '');
    }

    const title = titleMatch ? decodeHtmlEntities(cleanXmlTags(titleMatch[2])) : 'Brak tytułu';
    const pubDate = pubDateMatch ? cleanXmlTags(pubDateMatch[2]) : '';
    const description = descMatch ? decodeHtmlEntities(cleanXmlTags(descMatch[2])) : '';

    items.push({
      title,
      link,
      pubDate,
      description: description.substring(0, 300) + (description.length > 300 ? '...' : '')
    });
  }

  return items;
}


let _serverMarkdownIt = null;
function getServerMarkdownIt() {
  if (_serverMarkdownIt) return _serverMarkdownIt;
  const vendorPath = path.resolve('public/vendor/markdown-it.min.js');
  const code = fs.readFileSync(vendorPath, 'utf8');
  const ctx = { window: {}, self: {}, globalThis: {} };
  ctx.window = ctx;
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(code, ctx);
  if (typeof ctx.markdownit !== 'function') {
    throw new Error('Nie można zainicjalizować markdown-it po stronie serwera.');
  }
  _serverMarkdownIt = ctx.markdownit({ html: false, linkify: true, breaks: true });
  return _serverMarkdownIt;
}

function escapeHtmlServer(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderMarkdownServer(text) {
  if (!text || typeof text !== 'string') return '';
  const normalizedText = text.replace(/^---\s*[\r\n][\s\S]*?[\r\n]---(?:\s*[\r\n]+|$)/, '');
  let html = getServerMarkdownIt().render(normalizedText);

  if (html) {
    html = html.replace(/<script[\s\S]*?<\/script>/gi, '');
    html = html.replace(/<iframe[\s\S]*?<\/iframe>/gi, '');
    html = html.replace(/<object[\s\S]*?<\/object>/gi, '');
    html = html.replace(/<embed[\s\S]*?>/gi, '');
    html = html.replace(/<link[\s\S]*?>/gi, '');
    html = html.replace(/\s+on\w+\s*=\s*["'][^"']*["']/gi, '');
    html = html.replace(/\s+on\w+\s*=\s*[^\s>]*/gi, '');
    html = html.replace(/javascript\s*:/gi, '');
    html = html.replace(/src="[^"]*?media\/(.*?)"/g, 'src="/docs/media/$1"');
    html = html.replace(/<blockquote>([\s\S]*?)<\/blockquote>/gi, (match, content) => {
      const alertMatch = content.match(/\[!(NOTE|WARNING|CAUTION|IMPORTANT|TIP)\](?:[^\S\r\n]+([^\r\n]+?))?(?:\n|<br\s*\/?>|<\/p|$)/i);
      if (alertMatch) {
        const type = alertMatch[1].toUpperCase();
        const customTitle = alertMatch[2] ? alertMatch[2].trim() : '';
        let cleanContent = content.replace(/\[!(NOTE|WARNING|CAUTION|IMPORTANT|TIP)\](?:[^\S\r\n]+[^\r\n]+?)?(?:\n|<br\s*\/?>|<\/p|$)/i, '').trim();
        cleanContent = cleanContent.replace(/^<p>\s*(<br\s*\/?>)?/i, '<p>');
        if (cleanContent.startsWith('<p></p>')) cleanContent = cleanContent.replace('<p></p>', '');

        const alertClass = `markdown-alert markdown-alert-${type.toLowerCase()} callout callout-${type.toLowerCase()}`;
        const defaultTitle = type === 'NOTE' ? 'INFORMACJA' :
                             type === 'WARNING' ? 'OSTRZEŻENIE' :
                             type === 'CAUTION' ? 'UWAGA KRYTYCZNA' :
                             type === 'IMPORTANT' ? 'WAŻNE' :
                             type === 'TIP' ? 'WSKAZÓWKA' : type;

        return `<div class="${alertClass}">
          <div class="markdown-alert-title callout-header">${escapeHtmlServer(customTitle || defaultTitle)}</div>
          <div class="markdown-alert-body callout-body">${cleanContent}</div>
        </div>`;
      }
      return match;
    });
  }
  return html;
}

export { convertHtmlToMarkdown, parseRssFeed, getServerMarkdownIt, escapeHtmlServer, renderMarkdownServer };
