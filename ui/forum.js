(() => {
  'use strict';
  if (!['http:', 'https:'].includes(location.protocol) || location.hostname === 'archive.sudomemo.net') return;
  const forumPage = window.top === window && location.origin === 'https://www.nintendolife.com'
    && location.pathname.startsWith('/forums/');
  const api = globalThis.browser ?? globalThis.chrome;
  const origin = 'https://archive.sudomemo.net';
  const pattern = /\[(?:flipnote|ugomemo):([0-9a-f]{16}):([0-9a-f]{6}_[0-9a-f]{13}_\d{3})\]/gi;
  const excluded = 'a,script,style,noscript,textarea,input,select,button,pre,code,iframe,[contenteditable]:not([contenteditable="false"]),[data-flipnote-archive]';
  const jobs = new WeakMap();
  const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      observer.unobserve(entry.target);
      jobs.get(entry.target)?.();
      jobs.delete(entry.target);
    }
  }, { rootMargin: '200px' }) : null;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  function link(text, href, primary = false) {
    const node = element('a', 'fna-button' + (primary ? ' fna-primary' : ''), text);
    node.href = href;
    node.target = '_blank';
    node.rel = 'noopener noreferrer';
    return node;
  }

  function embed(fsid, filename, token, reaction = '', initialResult = null) {
    const box = element('span', 'fna-card');
    box.dataset.flipnoteArchive = '';
    box.dataset.state = 'loading';
    const header = element('span', 'fna-header');
    const brand = element('span', 'fna-brand', 'FLIPNOTE ARCHIVE');
    if (reaction) {
      const face = element('span', 'fna-reaction', reaction);
      face.title = 'Reaction from the original forum tag';
      face.setAttribute('role', 'img');
      face.setAttribute('aria-label', 'Reaction from the original forum tag');
      brand.append(face);
    }
    header.append(brand);
    const badge = element('span', 'fna-badge', 'CHECKING');
    header.append(badge);
    const panel = element('span', 'fna-panel');
    const icon = element('span', 'fna-icon', '…');
    icon.setAttribute('aria-hidden', 'true');
    const heading = element('span', 'fna-heading', 'Finding this Flipnote');
    const message = element('span', 'fna-message', 'Checking the archive link. Your original tag is saved below.');
    panel.append(icon, heading, message);
    const frame = element('iframe', 'fna-player');
    frame.title = `${reaction ? reaction + ' ' : ''}Flipnote Archive: ${filename}`;
    frame.width = '512';
    frame.height = '429';
    frame.setAttribute('scrolling', 'no');
    frame.setAttribute('frameborder', '0');
    frame.setAttribute('allowfullscreen', '');
    frame.referrerPolicy = 'no-referrer';
    frame.loading = 'lazy';
    frame.hidden = true;
    const status = element('small', 'fna-note');
    status.setAttribute('role', 'status');
    const actions = element('span', 'fna-actions');
    const creator = link('Creator archive', `${origin}/user/${fsid}@DSi`);
    actions.append(creator);
    const original = element('details', 'fna-original');
    original.append(element('summary', '', initialResult ? 'Recovered Flash identifiers' : 'Original Flipnote tag'),
      element('span', 'fna-token', token));
    box.append(header, panel, frame, status, actions, original);

    function showFallback(state, title, explanation) {
      box.dataset.state = state;
      badge.textContent = state === 'not-found' ? 'NOT FOUND' : state === 'blocked' ? 'OPEN IN NEW TAB' : 'ARCHIVE LINK';
      icon.textContent = state === 'not-found' ? '?' : '↗';
      heading.textContent = title;
      message.textContent = explanation;
      panel.hidden = false;
      frame.hidden = true;
      frame.removeAttribute('src');
    }
    const load = async () => {
      try {
        const response = initialResult ? { ok: true, value: initialResult }
          : await api.runtime.sendMessage({ type: 'forum-embed', fsid, filename });
        if (!box.isConnected) return;
        if (!response?.ok) throw new Error(response?.error ?? 'Extension unavailable');
        const result = response.value;
        if (result.fsid !== fsid || result.filename !== filename) throw new Error('Unexpected identifiers');
        const validEmbed = typeof result.embedUrl === 'string'
          && /^https:\/\/archive\.sudomemo\.net\/watch\/embed\/[cwmfjordvegbalksnthpyxquiz012345]{28}$/.test(result.embedUrl);
        if (validEmbed) actions.prepend(link('Open Flipnote ↗', result.embedUrl.replace('/watch/embed/', '/watch/'), true));
        status.textContent = result.confidence === 'experimental'
          ? 'Calculated link · Confirm this is the Flipnote you remember.' : '';
        if (result.status === 'available' && validEmbed) {
          box.dataset.state = 'available';
          badge.textContent = result.confidence === 'verified' ? 'VERIFIED LINK' : 'CALCULATED LINK';
          frame.src = result.embedUrl;
          frame.hidden = false;
          panel.hidden = true;
        } else if (result.status === 'not-found') {
          showFallback('not-found', 'This Flipnote was not found', 'The archive link returned 404. You can still look through the creator’s archive.');
        } else if (result.status === 'blocked') {
          showFallback('blocked', 'Watch this one on the archive', 'This archive response doesn’t allow embedding here. Open the Flipnote in a new tab to continue.');
        } else if (result.status === 'unavailable') {
          showFallback('unavailable', 'The archive couldn’t be checked', 'The archive may be busy or asking for a browser check. Open the Flipnote in a new tab, or browse the creator’s archive.');
        } else {
          showFallback(result.status, 'Let’s look in the creator’s archive', result.reason ?? 'An exact archive link is not available for this tag.');
        }
      } catch {
        if (box.isConnected) showFallback('unavailable', 'The lookup couldn’t finish', 'Reload the page to try again, or open the creator’s archive.');
      }
    };
    jobs.set(box, load);
    if (observer) observer.observe(box);
    else queueMicrotask(load);
    return box;
  }

  // The forum turns the separator + D in ":D22EE7" into a smiley. Read inline
  // DOM runs with a reversible smiley representation, rather than flattening posts.
  const grin = /^(?:😀|😃|😄)\uFE0F?$/u;
  const blockTags = new Set(('ADDRESS ARTICLE ASIDE BLOCKQUOTE BR DD DIV DL DT FIGCAPTION FIGURE FOOTER FORM '
    + 'H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P SECTION TABLE TBODY TD TH THEAD TR UL').split(' '));
  const scopes = 'p,li,blockquote,dd,dt,td,th,div,article,section';
  function smileyText(node) {
    const labels = ['alt', 'title', 'aria-label', 'data-emoticon', 'data-original', 'data-emoji']
      .map(attribute => node.getAttribute(attribute)?.trim()).filter(Boolean);
    if (node.tagName === 'IMG') {
      if (labels.some(label => /^:d$/i.test(label) || grin.test(label))) return ':D';
    } else if (['SPAN', 'I'].includes(node.tagName)) {
      const text = node.textContent.trim();
      // Nintendo Life uses an empty Twemoji element with a CSS background image.
      if (!text && node.childElementCount === 0 && node.classList.contains('twa')
          && (node.classList.contains('twa-grinning') || labels.some(label => label.toLowerCase() === ':grinning:')))
        return ':D';
      if (grin.test(text) && node.childElementCount === 0) return ':D';
      if (/emoji|emoticon|smiley/i.test(node.className)
          && labels.some(label => /^:d$/i.test(label)) && (!text || grin.test(text))) return ':D';
    }
    return null;
  }
  function scan(root) {
    if (!root?.isConnected || root.nodeType !== Node.ELEMENT_NODE || root.closest(excluded)) return;
    const replacements = [];
    let segments = [], length = 0;
    function append(node, text, sourceStart = 0, sourceEnd = sourceStart + text.length, atomic = false) {
      if (!text) return;
      segments.push({ node, text, start: length, end: length + text.length, sourceStart, sourceEnd, atomic });
      length += text.length;
    }
    function position(range, start, segment, offset) {
      if (segment.node.nodeType !== Node.TEXT_NODE) {
        if (start) range.setStartBefore(segment.node);
        else range.setEndAfter(segment.node);
      } else {
        const index = segment.atomic ? (start ? segment.sourceStart : segment.sourceEnd)
          : segment.sourceStart + offset;
        if (start) range.setStart(segment.node, index);
        else range.setEnd(segment.node, index);
      }
    }
    function flush() {
      const text = segments.map(segment => segment.text).join('');
      pattern.lastIndex = 0;
      for (const match of text.matchAll(pattern)) {
        const end = match.index + match[0].length;
        const first = segments.find(segment => segment.end > match.index);
        const last = segments.find(segment => segment.end >= end);
        const range = document.createRange();
        position(range, true, first, match.index - first.start);
        position(range, false, last, end - last.start);
        const reaction = segments.filter(segment => segment.atomic && segment.start >= match.index && segment.end <= end)
          .map(segment => {
            if (segment.node.nodeType === Node.TEXT_NODE)
              return segment.node.nodeValue.slice(segment.sourceStart, segment.sourceEnd);
            const labels = [segment.node.textContent, segment.node.getAttribute('alt'),
              segment.node.getAttribute('title'), segment.node.getAttribute('aria-label')];
            return labels.find(label => label && grin.test(label.trim()))?.trim() ?? '😀';
          }).join(' ');
        replacements.push({ range, match, reaction });
      }
      segments = [];
      length = 0;
    }
    function walk(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.nodeValue;
        let offset = 0;
        for (const match of text.matchAll(/[😀😃😄]\uFE0F?/gu)) {
          append(node, text.slice(offset, match.index), offset);
          append(node, ':D', match.index, match.index + match[0].length, true);
          offset = match.index + match[0].length;
        }
        append(node, text.slice(offset), offset);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.matches(excluded)) { flush(); return; }
      const smiley = smileyText(node);
      if (smiley) { append(node, smiley, 0, 0, true); return; }
      if (['IMG', 'SVG', 'VIDEO', 'AUDIO', 'OBJECT', 'EMBED', 'RUFFLE-OBJECT', 'RUFFLE-EMBED']
        .includes(node.tagName.toUpperCase())) { flush(); return; }
      const boundary = blockTags.has(node.tagName);
      if (boundary) flush();
      node.childNodes.forEach(walk);
      if (boundary) flush();
    }
    walk(root);
    flush();
    // Replace from the end so earlier text offsets and adjacent formatting survive.
    for (const { range, match, reaction } of replacements.reverse()) {
      range.deleteContents();
      range.insertNode(embed(match[1].toUpperCase(), match[2].toUpperCase(), match[0], reaction));
    }
  }
  function scanScope(node) {
    const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!element || element.closest(excluded)) return null;
    return element.closest(scopes) ?? element.parentElement;
  }
  const legacySelector = 'object,embed,ruffle-object,ruffle-embed,aside.object-flipnote';
  const legacySeen = new WeakMap();
  function legacySettings(node) {
    const sources = [], flashvars = [];
    const attributes = candidate => {
      for (const name of ['data', 'src']) if (candidate.getAttribute(name)) sources.push(candidate.getAttribute(name));
      if (candidate.getAttribute('flashvars')) flashvars.push(candidate.getAttribute('flashvars'));
    };
    attributes(node);
    for (const child of node.children) {
      if (child.tagName === 'PARAM') {
        const name = child.getAttribute('name')?.toLowerCase();
        if (name === 'movie') sources.push(child.getAttribute('value') ?? '');
        if (name === 'flashvars') flashvars.push(child.getAttribute('value') ?? '');
      } else if (child.matches('embed,ruffle-embed')) attributes(child);
    }
    return { sources, flashvars };
  }
  function hasHatenaSource(settings) {
    return settings.sources.length <= 8 && settings.flashvars.length <= 8 && settings.sources.some(source => {
      try {
        if (source.length > 4096) return false;
        const url = new URL(source, document.baseURI);
        return ['http:', 'https:'].includes(url.protocol)
          && ['flipnote.hatena.com', 'ugomemo.hatena.ne.jp'].includes(url.hostname)
          && !url.username && !url.password && !url.port
          && /^\/js\/flipplayer(?:_[a-z0-9]+)?\.swf$/i.test(url.pathname);
      } catch { return false; }
    });
  }
  function scanLegacy(root) {
    if (root?.nodeType !== Node.ELEMENT_NODE || !root.isConnected || root.closest(excluded)) return;
    const candidates = [...(root.matches(legacySelector) ? [root] : []), ...root.querySelectorAll(legacySelector)];
    for (const node of candidates) {
      if (node.closest(excluded)) continue;
      const ufo = node.matches('aside.object-flipnote');
      const settings = ufo ? {
        scripts:[...node.querySelectorAll('script:not([src])')].map(script=>script.textContent),
        targetIds:[...node.querySelectorAll('.swf[id]')].map(target=>target.id)
      } : legacySettings(node);
      if (ufo) {
        if (!settings.targetIds.length || settings.targetIds.length > 8 || settings.scripts.length > 8
            || settings.scripts.some(script=>script.length>65536) || !settings.scripts.some(script=>/UFO\s*\.\s*create\s*\(/.test(script))) continue;
      } else if (!hasHatenaSource(settings) || settings.flashvars.some(value => value.length > 4096)) continue;
      const parent = node.parentElement?.closest(legacySelector);
      if (parent && hasHatenaSource(legacySettings(parent))) continue;
      const fingerprint = JSON.stringify(settings);
      if (legacySeen.get(node) === fingerprint) continue;
      legacySeen.set(node, fingerprint);
      const load = async () => {
        if (!node.isConnected) return;
        try {
          // Resolve relative sources in the document (which may have a <base> tag).
          const request = ufo ? {type:'legacy-ufo',...settings} : {type:'legacy-embed',player:{...settings,
            sources:settings.sources.map(source=>new URL(source,document.baseURI).href)}};
          const response = await api.runtime.sendMessage(request);
          if (!node.isConnected || legacySeen.get(node) !== fingerprint || !response?.ok || !response.value) return;
          const result = response.value;
          if (ufo && ![...node.querySelectorAll('.swf[id]')].some(target=>target.id===result.targetId)) return;
          const token = `[flipnote:${result.fsid}:${result.filename}]`;
          const replacement = embed(result.fsid, result.filename, token, '', result);
          replacement.dataset.source = 'legacy-flash';
          node.replaceWith(replacement);
        } catch { /* Leave unrecognized or unavailable extension requests untouched. */ }
      };
      jobs.set(node, load);
      const rect = node.getBoundingClientRect();
      if (observer && rect.width && rect.height) observer.observe(node);
      else queueMicrotask(load); // Empty Ruffle custom elements may have no layout box yet.
    }
  }
  if (forumPage) scan(document.body);
  scanLegacy(document.body);
  new MutationObserver(records => {
    const changed = new Set();
    const legacyChanged = new Set();
    for (const record of records) {
      // Include the parent: a new smiley may complete a tag in existing siblings.
      if (forumPage) changed.add(scanScope(record.target));
      const target = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
      const player = target?.closest(legacySelector);
      if (player) legacyChanged.add(player);
      if (record.type === 'childList') for (const added of record.addedNodes) {
        if (added.nodeType === Node.ELEMENT_NODE) legacyChanged.add(added);
      }
    }
    changed.forEach(scan);
    legacyChanged.forEach(scanLegacy);
  }).observe(document.body, { childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ['alt', 'title', 'class', 'aria-label', 'data-emoticon', 'data-original', 'data-emoji',
      'data', 'src', 'flashvars', 'name', 'value'] });
})();
