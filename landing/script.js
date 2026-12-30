/* ==========================================================================
   ClipMesh Product Landing Page — Interactions
   ========================================================================== */

(function () {
  'use strict';

  // ── Sticky header shadow on scroll ───────────────────────────────────────
  const header = document.getElementById('site-header');
  const onScroll = () => {
    if (header) header.classList.toggle('scrolled', window.scrollY > 12);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // ── Mobile navigation drawer ─────────────────────────────────────────────
  const mobileBtn = document.getElementById('mobile-menu-btn');
  const mobileDrawer = document.getElementById('mobile-drawer');
  if (mobileBtn && mobileDrawer) {
    mobileBtn.addEventListener('click', () => {
      const isOpen = !mobileDrawer.hidden;
      mobileDrawer.hidden = isOpen;
      mobileBtn.setAttribute('aria-expanded', String(!isOpen));
    });
    mobileDrawer.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        mobileDrawer.hidden = true;
        mobileBtn.setAttribute('aria-expanded', 'false');
      });
    });
  }

  // ── Scroll reveal animations ─────────────────────────────────────────────
  const revealEls = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -30px 0px' },
    );
    revealEls.forEach((el) => observer.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add('is-visible'));
  }

  // ── Interactive Desktop App Preview ──────────────────────────────────────
  const pageTitles = {
    connection: 'Connection',
    history: 'Clipboard History',
    settings: 'Settings',
  };

  const mockNavBtns = document.querySelectorAll('[data-mock-tab]');
  const mockTitle = document.getElementById('mock-topbar-title');

  function switchMockTab(target) {
    mockNavBtns.forEach((btn) => {
      const active = btn.dataset.mockTab === target;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    ['connection', 'history', 'settings'].forEach((name) => {
      const panel = document.getElementById(`mock-panel-${name}`);
      if (panel) panel.hidden = name !== target;
    });
    if (mockTitle && pageTitles[target]) {
      mockTitle.textContent = pageTitles[target];
    }
  }

  mockNavBtns.forEach((btn) => {
    btn.addEventListener('click', () => switchMockTab(btn.dataset.mockTab));
  });

  // Wi-Fi / Internet switcher inside Connection mock panel
  const connModeBtns = document.querySelectorAll('[data-conn-mode]');
  const wifiPanel = document.getElementById('mock-conn-wifi');
  const internetPanel = document.getElementById('mock-conn-internet');
  connModeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.connMode;
      connModeBtns.forEach((b) => b.classList.toggle('active', b === btn));
      if (wifiPanel) wifiPanel.hidden = mode !== 'wifi';
      if (internetPanel) internetPanel.hidden = mode !== 'internet';
    });
  });

  // Toggle switches inside Settings mock panel
  document.querySelectorAll('.toggle').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      const checked = toggle.classList.toggle('checked');
      toggle.setAttribute('aria-checked', String(checked));
    });
  });

  // Pause / Start Sync button inside mock sidebar
  let isSyncing = true;
  const syncBtn = document.getElementById('mock-toggle-sync');
  const syncBtnLabel = document.getElementById('mock-toggle-sync-label');
  const syncIcon = document.getElementById('mock-sync-icon');
  const syncIndicator = document.getElementById('mock-sync-indicator');
  const statusPill = document.getElementById('mock-status-pill');
  const statusLabel = document.getElementById('mock-status-label');

  if (syncBtn) {
    syncBtn.addEventListener('click', () => {
      isSyncing = !isSyncing;
      syncBtn.classList.toggle('is-syncing', isSyncing);
      if (syncBtnLabel) syncBtnLabel.textContent = isSyncing ? 'Pause Sync' : 'Start Sync';
      if (syncIcon) {
        syncIcon.innerHTML = isSyncing
          ? '<rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" />'
          : '<polygon points="6 4 20 12 6 20 6 4" />';
      }
      if (syncIndicator) {
        syncIndicator.classList.toggle('is-paused', !isSyncing);
        const span = syncIndicator.querySelector('span:last-child');
        if (span) span.textContent = isSyncing ? 'Active Syncing' : 'Sync Paused';
      }
      if (statusPill) statusPill.classList.toggle('is-online', isSyncing);
      if (statusLabel) statusLabel.textContent = isSyncing ? 'In Sync' : 'Paused';
      showToast(isSyncing ? 'Live sync resumed' : 'Sync paused on this device');
    });
  }

  // Toast helper for mock window
  const toastEl = document.getElementById('mock-toast');
  const toastText = document.getElementById('mock-toast-text');
  let toastTimer = null;

  function showToast(message) {
    if (!toastEl || !toastText) return;
    toastText.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2400);
  }

  // Simulate incoming clipboard item
  const simulatedClips = [
    {
      kind: 'code',
      title: 'cd relay-server && PORT=3001 npm start',
      body: 'cd relay-server\nPORT=3001 npm start\n# Listening on ws://0.0.0.0:3001',
      device: 'MacBook-Pro',
      copy: 'cd relay-server\nPORT=3001 npm start\n# Listening on ws://0.0.0.0:3001',
    },
    {
      kind: 'url',
      title: 'https://github.com/features/actions',
      body: 'https://github.com/features/actions',
      device: 'Studio-Win11',
      copy: 'https://github.com/features/actions',
    },
    {
      kind: 'text',
      title: 'Meeting summary: ship v0.1.0 landing page',
      body: 'Meeting summary: ship v0.1.0 landing page first, then publish AppImage and DMG builds.',
      device: 'ThinkPad-Linux',
      copy: 'Meeting summary: ship v0.1.0 landing page first, then publish AppImage and DMG builds.',
    },
  ];
  let simIndex = 0;

  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function simulateIncomingClip() {
    if (!isSyncing) {
      switchMockTab('history');
      showToast('Sync is paused — press Start Sync first');
      return;
    }

    switchMockTab('history');
    const clip = simulatedClips[simIndex % simulatedClips.length];
    simIndex += 1;

    const activeSlot = document.getElementById('mock-active-slot');
    const activeTime = document.getElementById('mock-active-time');
    if (!activeSlot) return;

    const now = new Date();
    const hhmm = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const iconLabel = clip.kind === 'code' ? '&lt;/&gt;' : clip.kind === 'url' ? '&#8599;' : '&para;';
    const bodyHtml =
      clip.kind === 'code'
        ? `<pre class="clip-code">${escapeHtml(clip.body)}</pre>`
        : clip.kind === 'url'
          ? `<p class="clip-url">${escapeHtml(clip.body)}</p>`
          : `<p class="clip-quote">"${escapeHtml(clip.body)}"</p>`;

    activeSlot.classList.remove('just-synced');
    // Force reflow so animation replays cleanly
    void activeSlot.offsetWidth;
    activeSlot.classList.add('just-synced');
    activeSlot.innerHTML = `
      <div class="clip-card-head">
        <div class="clip-card-title-wrap">
          <span class="clip-type-icon clip-type-${clip.kind}" aria-hidden="true">${iconLabel}</span>
          <span class="clip-card-title">${escapeHtml(clip.title)}</span>
        </div>
        <button type="button" class="clip-copy-btn" data-copy="${escapeHtml(clip.copy)}" aria-label="Copy clip">Copy</button>
      </div>
      ${bodyHtml}
      <div class="clip-card-foot">
        <span>Copied from ${escapeHtml(clip.device)} &middot; ${hhmm}</span>
        <div class="clip-badges">
          <span class="badge badge-blue">text</span>
          <span class="badge badge-gray">${clip.copy.length} chars</span>
        </div>
      </div>
    `;

    bindCopyButtons(activeSlot);
    if (activeTime) activeTime.textContent = 'Updated just now';
    showToast(`Synced from ${clip.device}`);
  }

  const simBtn = document.getElementById('mock-simulate-btn');
  if (simBtn) simBtn.addEventListener('click', simulateIncomingClip);

  const heroTryBtn = document.getElementById('hero-try-demo');
  if (heroTryBtn) {
    heroTryBtn.addEventListener('click', () => {
      const preview = document.querySelector('.app-preview-wrap');
      if (preview) {
        preview.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      setTimeout(simulateIncomingClip, 380);
    });
  }

  // ── Developer Workbench Tabs ─────────────────────────────────────────────
  const codeTabs = document.querySelectorAll('[data-code-tab]');
  codeTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.codeTab;
      codeTabs.forEach((t) => {
        const active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
      });
      ['relay', 'build', 'protocol'].forEach((name) => {
        const panel = document.getElementById(`code-panel-${name}`);
        if (panel) panel.hidden = name !== target;
      });
    });
  });

  // ── Reusable Copy Buttons ────────────────────────────────────────────────
  function bindCopyButtons(root = document) {
    root.querySelectorAll('[data-copy]').forEach((btn) => {
      if (btn.dataset.copyBound) return;
      btn.dataset.copyBound = '1';
      btn.addEventListener('click', () => {
        const text = btn.getAttribute('data-copy') || '';
        const original = btn.textContent;
        const done = () => {
          btn.textContent = 'Copied!';
          btn.classList.add('copied');
          setTimeout(() => {
            btn.textContent = original;
            btn.classList.remove('copied');
          }, 1600);
        };

        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(done);
        } else {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          try { document.execCommand('copy'); } catch {}
          document.body.removeChild(ta);
          done();
        }
      });
    });
  }
  bindCopyButtons(document);

  // ── Live Flow Visualization Snippet Cycling ──────────────────────────────
  const flowSource = document.getElementById('flow-source-snippet');
  const flowTarget = document.getElementById('flow-target-snippet');
  const flowSamples = [
    'npm run tauri dev',
    'https://clipmesh.local/docs',
    'PORT=3001 node server.js',
    'Room code: 8J2K5L',
  ];
  let flowIdx = 0;

  if (flowSource && flowTarget) {
    setInterval(() => {
      flowIdx = (flowIdx + 1) % flowSamples.length;
      const sample = flowSamples[flowIdx];
      flowSource.style.opacity = '0';
      flowTarget.style.opacity = '0';
      setTimeout(() => {
        flowSource.textContent = sample;
        flowSource.style.opacity = '1';
      }, 180);
      setTimeout(() => {
        flowTarget.textContent = `Ready to paste → ${sample}`;
        flowTarget.style.opacity = '1';
      }, 520);
    }, 3200);
  }
})();
