/* ==========================================================================
   ClipMesh Product Landing Page — Interactions
   ========================================================================== */

(function () {
  'use strict';

  // ── Sticky header shadow & scroll progress hairline ──────────────────────
  const header = document.getElementById('site-header');
  const progressBar = document.getElementById('scroll-progress');
  const onScroll = () => {
    if (header) header.classList.toggle('scrolled', window.scrollY > 12);
    if (progressBar) {
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      const pct = scrollable > 0 ? Math.min(100, (window.scrollY / scrollable) * 100) : 0;
      progressBar.style.width = `${pct.toFixed(1)}%`;
    }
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
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !mobileDrawer.hidden) {
        mobileDrawer.hidden = true;
        mobileBtn.setAttribute('aria-expanded', 'false');
      }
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
      { threshold: 0.1, rootMargin: '0px 0px -24px 0px' },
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
    profile: 'Profile & System',
  };

  const mockNavBtns = document.querySelectorAll('[data-mock-tab]');
  const mockTitle = document.getElementById('mock-topbar-title');
  const profileBtn = document.getElementById('mock-profile-btn');

  function switchMockTab(target) {
    mockNavBtns.forEach((btn) => {
      const active = btn.dataset.mockTab === target;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    if (profileBtn) profileBtn.classList.toggle('active', target === 'profile');
    ['connection', 'history', 'settings', 'profile'].forEach((name) => {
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
  if (profileBtn) {
    profileBtn.addEventListener('click', () => switchMockTab('profile'));
  }

  // Clicking status pill in mockup jumps to Connection
  const statusPill = document.getElementById('mock-status-pill');
  if (statusPill) {
    statusPill.addEventListener('click', () => switchMockTab('connection'));
  }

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

  // Host vs Guest preview toggle inside Internet tab
  const roleChips = document.querySelectorAll('[data-role-view]');
  const hostCard = document.getElementById('mock-host-card');
  const guestCard = document.getElementById('mock-guest-card');
  const hostBadge = document.getElementById('mock-host-badge');
  const guestBadge = document.getElementById('mock-guest-badge');
  const hostActive = document.getElementById('mock-host-body-active');
  const hostDim = document.getElementById('mock-host-body-dim');
  const guestDim = document.getElementById('mock-guest-body-dim');
  const guestActive = document.getElementById('mock-guest-body-active');
  const guestTitle = document.getElementById('mock-guest-title');

  roleChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const isHostView = chip.dataset.roleView === 'host';
      roleChips.forEach((c) => c.classList.toggle('active', c === chip));
      if (hostCard) hostCard.classList.toggle('is-dimmed', !isHostView);
      if (guestCard) guestCard.classList.toggle('is-dimmed', isHostView);
      if (hostBadge) hostBadge.hidden = !isHostView;
      if (guestBadge) guestBadge.hidden = isHostView;
      if (hostActive) hostActive.hidden = !isHostView;
      if (hostDim) hostDim.hidden = isHostView;
      if (guestDim) guestDim.hidden = !isHostView;
      if (guestActive) guestActive.hidden = isHostView;
      if (guestTitle) guestTitle.textContent = isHostView ? 'Join a Room' : 'Joined Room';
    });
  });

  // Toggle switches inside Settings mock panel (with real sub-toggle visibility)
  document.querySelectorAll('.toggle').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      const checked = toggle.classList.toggle('checked');
      toggle.setAttribute('aria-checked', String(checked));

      if (toggle.id === 'mock-toggle-autolink') {
        const sub = document.getElementById('mock-sub-prompt-link');
        if (sub) sub.hidden = !checked;
      }
      if (toggle.id === 'mock-toggle-files') {
        const cats = document.getElementById('mock-file-cats');
        if (cats) cats.hidden = !checked;
      }
    });
  });

  // Pause / Start Sync button inside mock sidebar
  let isSyncing = true;
  const syncBtn = document.getElementById('mock-toggle-sync');
  const syncBtnLabel = document.getElementById('mock-toggle-sync-label');
  const syncIcon = document.getElementById('mock-sync-icon');
  const syncIndicator = document.getElementById('mock-sync-indicator');
  const stripDot = document.getElementById('mock-strip-dot');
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
      if (stripDot) {
        stripDot.classList.toggle('syncing', isSyncing);
        stripDot.classList.toggle('offline', !isSyncing);
      }
      if (statusPill) statusPill.classList.toggle('is-online', isSyncing);
      if (statusLabel) statusLabel.textContent = isSyncing ? 'In Sync (2)' : 'Paused';
      showToast(isSyncing ? 'Live sync resumed' : 'Sync paused — sending & receiving stopped');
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
    }, 2600);
  }

  // Interactive deferred file download inside History mockup
  const dlBtn = document.getElementById('mock-file-download-btn');
  const fileBadge = document.getElementById('mock-file-badge');
  const fileProgressWrap = document.getElementById('mock-file-progress');
  const fileProgressFill = document.getElementById('mock-file-progress-fill');
  const fileProgressText = document.getElementById('mock-file-progress-text');
  const fileActions = document.getElementById('mock-file-actions');
  let fileDownloading = false;

  if (dlBtn) {
    dlBtn.addEventListener('click', () => {
      if (fileDownloading) return;
      fileDownloading = true;
      if (fileProgressWrap) fileProgressWrap.hidden = false;
      if (fileBadge) {
        fileBadge.className = 'badge badge-blue';
        fileBadge.textContent = '0%';
      }
      dlBtn.disabled = true;
      dlBtn.textContent = 'Streaming…';
      showToast('Streaming via LAN HTTP (64 KB chunks)');

      let pct = 0;
      const timer = setInterval(() => {
        pct = Math.min(100, pct + 18);
        if (fileProgressFill) fileProgressFill.style.width = `${pct}%`;
        const mb = ((pct / 100) * 1.8).toFixed(1);
        if (fileProgressText) fileProgressText.textContent = `${mb} MB / 1.8 MB · SHA-256`;
        if (fileBadge) fileBadge.textContent = pct < 100 ? `${pct}%` : 'Saved';
        if (pct >= 100) {
          clearInterval(timer);
          if (fileBadge) fileBadge.className = 'badge badge-green';
          if (fileProgressWrap) fileProgressWrap.hidden = true;
          if (fileActions) {
            fileActions.innerHTML =
              '<span class="mock-action-secondary">Folder</span><span class="mock-action-primary">Open</span>';
          }
          showToast('Saved architecture-diagram.png · SHA-256 verified');
        }
      }, 160);
    });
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
      title: 'https://sagar-shetty21.github.io/ClipMesh/',
      body: 'https://sagar-shetty21.github.io/ClipMesh/',
      device: 'TL879',
      copy: 'https://sagar-shetty21.github.io/ClipMesh/',
    },
    {
      kind: 'text',
      title: 'Share files enabled on Wi-Fi (100 MB max)',
      body: 'Share files enabled on Wi-Fi (100 MB max) — declined files stay in History to download later.',
      device: 'ThinkPad-Linux',
      copy: 'Share files enabled on Wi-Fi (100 MB max) — declined files stay in History to download later.',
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
          <span class="badge badge-blue">${clip.kind === 'url' ? 'auto-open' : 'text'}</span>
          <span class="badge badge-gray">${clip.copy.length} chars</span>
        </div>
      </div>
    `;

    bindCopyButtons(activeSlot);
    if (activeTime) activeTime.textContent = 'Updated just now';
    showToast(
      clip.kind === 'url'
        ? `Link from ${clip.device} — native prompt ready`
        : `Synced from ${clip.device}`,
    );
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
      ['build', 'relay', 'protocol', 'files'].forEach((name) => {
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

  // ── Dynamic GitHub Releases Download Wiring (includes pre-releases) ──────
  const REPO_RELEASES_API =
    'https://api.github.com/repos/Sagar-Shetty21/ClipMesh/releases?per_page=1';
  const REPO_RELEASES_PAGE =
    'https://github.com/Sagar-Shetty21/ClipMesh/releases';

  function formatAssetSize(bytes) {
    if (!bytes) return '';
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function detectVisitorOS() {
    const ua = (navigator.userAgent || '').toLowerCase();
    const plat = (navigator.platform || '').toLowerCase();
    if (ua.includes('win') || plat.includes('win')) return 'windows';
    if (ua.includes('mac') || plat.includes('mac')) return 'macos';
    if (ua.includes('linux') || plat.includes('linux')) return 'linux';
    return null;
  }

  function wirePlatformCard(prefix, primary, secondary, fallbackLabel, defaultMeta) {
    const btn = document.getElementById(`dl-${prefix}-primary`);
    const alt = document.getElementById(`dl-${prefix}-secondary`);
    const meta = document.getElementById(`meta-${prefix}`);
    if (!btn) return;

    if (primary) {
      btn.href = primary.url;
      btn.textContent = primary.label;
      if (meta) {
        meta.textContent = primary.size
          ? `${primary.sub} · ${primary.size}`
          : primary.sub;
      }
    } else {
      btn.href = REPO_RELEASES_PAGE;
      btn.textContent = fallbackLabel;
      if (meta) meta.textContent = defaultMeta;
    }

    if (alt) {
      if (secondary) {
        alt.href = secondary.url;
        alt.textContent = secondary.size
          ? `${secondary.label} (${secondary.size})`
          : secondary.label;
        alt.hidden = false;
      } else {
        alt.hidden = true;
      }
    }
  }

  async function hydrateLatestRelease() {
    const visitorOS = detectVisitorOS();
    if (visitorOS) {
      const card = document.getElementById(`card-${visitorOS}`);
      if (card) card.classList.add('is-recommended');
      const primaryBtn = document.getElementById(`dl-${visitorOS}-primary`);
      if (primaryBtn) {
        primaryBtn.classList.remove('btn-secondary');
        primaryBtn.classList.add('btn-primary');
      }
    }

    try {
      const res = await fetch(REPO_RELEASES_API, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) return;
      const releases = await res.json();
      const latest = Array.isArray(releases) ? releases[0] : null;
      if (!latest || !Array.isArray(latest.assets)) return;

      const tag = latest.tag_name || 'v0.1.0';
      const isPre = Boolean(latest.prerelease);
      const releaseUrl = latest.html_url || REPO_RELEASES_PAGE;

      const badge = document.getElementById('release-badge');
      if (badge) {
        badge.textContent = isPre
          ? `Latest Pre-release · ${tag}`
          : `Latest Release · ${tag}`;
      }
      const subtitle = document.getElementById('release-subtitle');
      if (subtitle) {
        subtitle.textContent = `Download ClipMesh ${tag} directly from GitHub Releases — auto-updated on every new release.`;
      }
      const navVersion = document.querySelector('.brand-version');
      if (navVersion) navVersion.textContent = tag;

      const assets = latest.assets;
      const find = (fn) => assets.find((a) => fn((a.name || '').toLowerCase()));

      const appImage = find((n) => n.endsWith('.appimage'));
      const deb = find((n) => n.endsWith('.deb'));
      const dmgArm = find((n) => n.endsWith('.dmg') && (n.includes('aarch64') || n.includes('arm64')));
      const dmgIntel = find((n) => n.endsWith('.dmg') && (n.includes('x64') || n.includes('x86_64')));
      const dmgAny = find((n) => n.endsWith('.dmg'));
      const exe = find((n) => n.endsWith('.exe'));
      const msi = find((n) => n.endsWith('.msi'));

      wirePlatformCard(
        'linux',
        appImage
          ? { url: appImage.browser_download_url, label: 'Download .AppImage', sub: 'AppImage (Linux)', size: formatAssetSize(appImage.size) }
          : deb
            ? { url: deb.browser_download_url, label: 'Download .deb', sub: 'Debian / Ubuntu', size: formatAssetSize(deb.size) }
            : null,
        appImage && deb
          ? { url: deb.browser_download_url, label: 'Also available: .deb', size: formatAssetSize(deb.size) }
          : null,
        'View Linux builds',
        'Build pending on GitHub',
      );

      const macPrimary = dmgArm || dmgAny || dmgIntel;
      const macSecondary = dmgArm && dmgIntel ? dmgIntel : null;
      wirePlatformCard(
        'macos',
        macPrimary
          ? {
              url: macPrimary.browser_download_url,
              label: dmgArm ? 'Download (Apple Silicon)' : 'Download .dmg',
              sub: dmgArm ? 'macOS arm64 .dmg' : 'macOS .dmg',
              size: formatAssetSize(macPrimary.size),
            }
          : null,
        macSecondary
          ? { url: macSecondary.browser_download_url, label: 'Intel Mac (.dmg)', size: formatAssetSize(macSecondary.size) }
          : null,
        'View macOS builds',
        'Build pending on GitHub',
      );

      wirePlatformCard(
        'windows',
        exe
          ? { url: exe.browser_download_url, label: 'Download .exe', sub: 'Windows Installer', size: formatAssetSize(exe.size) }
          : msi
            ? { url: msi.browser_download_url, label: 'Download .msi', sub: 'Windows MSI', size: formatAssetSize(msi.size) }
            : null,
        exe && msi
          ? { url: msi.browser_download_url, label: 'Also available: .msi', size: formatAssetSize(msi.size) }
          : null,
        'View Windows builds',
        'Build pending on GitHub',
      );

      // Upgrade Hero CTA to point straight to the visitor's OS build
      const heroBtn = document.getElementById('hero-download-btn');
      const heroLabel = document.getElementById('hero-download-label');
      if (heroBtn && heroLabel) {
        let best = null;
        let label = `Download ${tag}`;
        if (visitorOS === 'linux') {
          best = appImage || deb;
          label = `Download ${tag} for Linux`;
        } else if (visitorOS === 'macos') {
          best = macPrimary;
          label = `Download ${tag} for macOS`;
        } else if (visitorOS === 'windows') {
          best = exe || msi;
          label = `Download ${tag} for Windows`;
        }
        heroBtn.href = best ? best.browser_download_url : releaseUrl;
        heroLabel.textContent = label;
      }
    } catch {
      // Keep clean static fallback links to the GitHub Releases page
    }
  }

  hydrateLatestRelease();
})();
