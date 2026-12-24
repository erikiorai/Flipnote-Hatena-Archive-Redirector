(() => {
  'use strict';
  if (location.origin !== 'https://www.nintendolife.com' || !location.pathname.startsWith('/forums/')) return;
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

  function embed(fsid, filename, token) {
    const box = element('span', 'fna-card');
    box.dataset.flipnoteArchive = '';
    box.dataset.state = 'loading';
    const header = element('span', 'fna-header');
    header.append(element('span', 'fna-brand', 'FLIPNOTE ARCHIVE'));
    const badge = element('span', 'fna-badge', 'CHECKING');
    header.append(badge);
    const panel = element('span', 'fna-panel');
    const icon = element('span', 'fna-icon', '…');
    icon.setAttribute('aria-hidden', 'true');
    const heading = element('span', 'fna-heading', 'Finding this Flipnote');
    const message = element('span', 'fna-message', 'Checking the archive link. Your original tag is saved below.');
    panel.append(icon, heading, message);
    const frame = element('iframe', 'fna-player');
    frame.title = `Flipnote Archive: ${filename}`;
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
    original.append(element('summary', '', 'Original Flipnote tag'), element('span', 'fna-token', token));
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
        const response = await api.runtime.sendMessage({ type: 'forum-embed', fsid, filename });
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

  function replace(node) {
    if (!node.parentElement || node.parentElement.closest(excluded)) return;
    const text = node.nodeValue;
    pattern.lastIndex = 0;
    const matches = [...text.matchAll(pattern)];
    if (!matches.length) return;
    const fragment = document.createDocumentFragment();
    let offset = 0;
    for (const match of matches) {
      fragment.append(document.createTextNode(text.slice(offset, match.index)),
        embed(match[1].toUpperCase(), match[2].toUpperCase(), match[0]));
      offset = match.index + match[0].length;
    }
    fragment.append(document.createTextNode(text.slice(offset)));
    node.replaceWith(fragment);
  }
  function scan(root) {
    if (root.nodeType === Node.TEXT_NODE) return replace(root);
    if (root.nodeType !== Node.ELEMENT_NODE || root.closest(excluded)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(replace);
  }
  scan(document.body);
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') scan(record.target);
      else record.addedNodes.forEach(scan);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
})();
