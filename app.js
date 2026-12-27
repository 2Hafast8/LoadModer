(() => {
  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  // Scroll progress bar
  const progressBar = document.querySelector('.scroll-progress');
  if (progressBar) {
    let ticking = false;
    const updateProgress = () => {
      const scrollTop = window.scrollY || document.documentElement.scrollTop;
      const docHeight = document.documentElement.scrollHeight - document.documentElement.clientHeight;
      const ratio = docHeight > 0 ? Math.min(1, Math.max(0, scrollTop / docHeight)) : 0;
      progressBar.style.transform = `scaleX(${ratio})`;
      ticking = false;
    };
    window.addEventListener('scroll', () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateProgress);
      }
    }, { passive: true });
    updateProgress();
  }

  // Mobile nav toggle
  const mobileToggle = document.getElementById('mobile-toggle');
  const mobileNav = document.getElementById('mobile-nav');
  if (mobileToggle && mobileNav) {
    mobileToggle.addEventListener('click', () => {
      const open = mobileNav.classList.toggle('is-open');
      mobileToggle.setAttribute('aria-expanded', String(open));
    });
    mobileNav.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        mobileNav.classList.remove('is-open');
        mobileToggle.setAttribute('aria-expanded', 'false');
      });
    });
  }

  // Active nav scrollspy
  const navLinks = Array.from(document.querySelectorAll('.nav-links a[href^="#"]'));
  if ('IntersectionObserver' in window && navLinks.length > 0) {
    const sections = navLinks.map((a) => document.querySelector(a.getAttribute('href'))).filter(Boolean);
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const id = `#${entry.target.id}`;
        navLinks.forEach((a) => a.classList.toggle('is-active', a.getAttribute('href') === id));
      });
    }, { rootMargin: '-32% 0px -56% 0px', threshold: 0 });
    sections.forEach((sec) => spy.observe(sec));
  }

  // Clipboard copy buttons
  const fallbackCopy = (text) => {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
    return ok;
  };

  document.querySelectorAll('[data-copy]').forEach((btn) => {
    const label = btn.querySelector('span') || btn;
    const original = label.textContent;
    let timer = null;
    btn.addEventListener('click', async () => {
      const text = btn.getAttribute('data-copy') || '';
      if (!text) return;
      let ok = false;
      if (navigator.clipboard && window.isSecureContext) {
        try { await navigator.clipboard.writeText(text); ok = true; } catch { ok = fallbackCopy(text); }
      } else {
        ok = fallbackCopy(text);
      }
      if (!ok) return;
      label.textContent = 'Copied!';
      btn.classList.add('is-copied');
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        label.textContent = original;
        btn.classList.remove('is-copied');
      }, 1700);
    });
  });

  // Cascade scroll reveal + count-up
  const animateCount = (el) => {
    const target = Number(el.getAttribute('data-count'));
    if (!Number.isFinite(target)) return;
    if (prefersReduced) { el.textContent = String(target); return; }
    const duration = 900;
    const start = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = String(Math.round(target * eased));
      if (p < 1) window.requestAnimationFrame(step);
    };
    window.requestAnimationFrame(step);
  };

  document.querySelectorAll('.cards, .figures, .faq-grid').forEach((grid) => {
    grid.querySelectorAll('[data-reveal]').forEach((el, idx) => {
      el.style.setProperty('--stagger', `${Math.min(idx * 55, 280)}ms`);
    });
  });

  const revealEls = document.querySelectorAll('[data-reveal]');
  if (!('IntersectionObserver' in window) || prefersReduced) {
    revealEls.forEach((el) => {
      el.classList.add('is-visible');
      el.querySelectorAll('[data-count]').forEach(animateCount);
    });
  } else {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        el.classList.add('is-visible');
        el.querySelectorAll('[data-count]').forEach((counter) => {
          if (counter.dataset.counted) return;
          counter.dataset.counted = '1';
          animateCount(counter);
        });
        observer.unobserve(el);
      });
    }, { threshold: 0.12 });
    revealEls.forEach((el) => observer.observe(el));
  }

  // Pointer-tracking emerald spotlight on Obsidian cards
  if (finePointer && !prefersReduced) {
    document.querySelectorAll('.spotlight').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
        card.style.setProperty('--my', `${e.clientY - rect.top}px`);
      }, { passive: true });
    });
  }

  // Live Interactive Stage (Desktop Client Simulator)
  const simMods = [
    { id: 'sodium', abbr: 'SD', color: '#34d399', name: 'Sodium', file: 'sodium-fabric-0.6.5+mc1.21.1.jar', size: 4.8, active: true },
    { id: 'iris', abbr: 'IR', color: '#2dd4bf', name: 'Iris Shaders', file: 'iris-fabric-1.8.4+mc1.21.1.jar', size: 5.2, active: true },
    { id: 'lithium', abbr: 'LT', color: '#fbbf24', name: 'Lithium', file: 'lithium-fabric-0.14.7+mc1.21.1.jar', size: 1.6, active: true },
    { id: 'fabric-api', abbr: 'FA', color: '#38bdf8', name: 'Fabric API', file: 'fabric-api-0.114.0+1.21.1.jar', size: 2.8, active: true },
    { id: 'ferrite', abbr: 'FC', color: '#c084fc', name: 'FerriteCore', file: 'ferritecore-7.0.0-fabric.jar', size: 2.0, active: true },
  ];

  const modListEl = document.getElementById('sim-mod-list');
  const activeCountEl = document.getElementById('sim-active-count');
  const storageEl = document.getElementById('sim-storage');
  const barEl = document.getElementById('sim-bar');

  const renderSimMods = () => {
    if (!modListEl) return;
    modListEl.innerHTML = simMods.map((m) => `
      <div class="mod-row ${m.active ? '' : 'is-disabled'}">
        <div class="mod-info">
          <div class="mod-avatar" style="color:${m.color}">${m.abbr}</div>
          <div style="min-width:0">
            <div class="mod-name-line">
              <span class="mod-name">${m.name}</span>
              <span class="pill ${m.active ? '' : 'pill--off'}">${m.active ? 'Active' : 'Disabled'}</span>
            </div>
            <div class="mod-file">${m.file} · ${m.size.toFixed(1)} MB</div>
          </div>
        </div>
        <button type="button" class="mini-btn ${m.active ? '' : 'mini-btn--em'}" data-toggle-mod="${m.id}">${m.active ? 'Disable' : 'Enable'}</button>
      </div>
    `).join('');

    const active = simMods.filter((m) => m.active);
    const totalMb = active.reduce((s, m) => s + m.size, 0);
    if (activeCountEl) activeCountEl.textContent = String(active.length);
    if (storageEl) storageEl.textContent = `${totalMb.toFixed(1)} MB`;
    if (barEl) barEl.style.width = `${Math.min(100, Math.round((totalMb / 40) * 100))}%`;

    modListEl.querySelectorAll('[data-toggle-mod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mod = simMods.find((m) => m.id === btn.getAttribute('data-toggle-mod'));
        if (!mod) return;
        mod.active = !mod.active;
        renderSimMods();
      });
    });
  };
  renderSimMods();

  const simUpdateBtn = document.getElementById('sim-update-btn');
  if (simUpdateBtn) {
    simUpdateBtn.addEventListener('click', () => {
      simUpdateBtn.disabled = true;
      simUpdateBtn.textContent = 'Updating...';
      window.setTimeout(() => {
        simUpdateBtn.textContent = 'All mods up to date';
        simUpdateBtn.classList.remove('mini-btn--em');
      }, 950);
    });
  }

  // CLI Preset Console
  const cliConsole = document.getElementById('cli-console');
  const cliSamples = {
    install: [
      ['c-dim', '# Resolving packages and required libraries via Modrinth API v2'],
      ['c-cmd', '$ lm install sodium iris'],
      ['', '  Checking sodium and iris...'],
      ['', '  Required dependency found: fabric-api (2.8 MB)'],
      ['', '  Downloading 3 files and verifying SHA-512 checksums...'],
      ['c-ok', '  ✔ Done! 3 mods installed to your Fabric 1.21.1 instance.'],
    ],
    diagnose: [
      ['c-dim', '# Scanning latest crash-reports and latest.log'],
      ['c-cmd', '$ lm diagnose'],
      ['', '  Reading crash-2026-12-20.txt...'],
      ['c-warn', '  ! Conflict detected between optifine-old.jar and Iris Shaders.'],
      ['c-ok', '  ✔ Suggestion: run lm disable optifine-old.jar and relaunch.'],
    ],
    switch: [
      ['c-dim', '# Switching modpack profiles safely'],
      ['c-cmd', '$ lm modpack switch "fabulously"'],
      ['', '  Saving active profile into .loadmoder/profiles/...'],
      ['', '  Keeping original Golden Baseline backup intact.'],
      ['c-ok', '  ✔ Profile "fabulously" is ready to play.'],
    ],
  };

  const renderCliSample = (key) => {
    if (!cliConsole || !cliSamples[key]) return;
    cliConsole.innerHTML = cliSamples[key].map(([cls, text]) => `<div class="${cls}">${text}</div>`).join('');
  };
  renderCliSample('install');

  document.querySelectorAll('[data-cli]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-cli]').forEach((b) => b.classList.toggle('mini-btn--em', b === btn));
      renderCliSample(btn.getAttribute('data-cli'));
    });
  });

  // Interactive Stage Tabs
  const stageTitle = document.getElementById('stage-title');
  document.querySelectorAll('[data-stage-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const mode = tab.getAttribute('data-stage-tab');
      document.querySelectorAll('[data-stage-tab]').forEach((t) => {
        const active = t === tab;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', String(active));
      });
      const gui = document.getElementById('stage-gui');
      const cli = document.getElementById('stage-cli');
      if (gui) gui.hidden = mode !== 'gui';
      if (cli) cli.hidden = mode !== 'cli';
      if (stageTitle) {
        stageTitle.textContent = mode === 'gui'
          ? 'LoadModer — Instance: Fabulously Optimized (Fabric 1.21.1)'
          : 'LoadModer CLI — PowerShell ~/minecraft';
      }
    });
  });

  // Crash Bisect Simulator
  const bisectDotsEl = document.getElementById('bisect-dots');
  const bisectStepEl = document.getElementById('bisect-step');
  const bisectLeftEl = document.getElementById('bisect-left');
  const bisectNoteEl = document.getElementById('bisect-note');
  const bisectBtn = document.getElementById('bisect-btn');
  let bisectStep = 1;
  const bisectStates = [
    { left: 32, note: '32 active mods split in half. Launch Minecraft to check if it still crashes.' },
    { left: 16, note: 'Crash reproduced in the first half. Candidates narrow down to 16 mods.' },
    { left: 8, note: 'Half disabled again. Only 8 candidate mods remain to test.' },
    { left: 4, note: 'Almost there — down to the final 4 candidate mods.' },
    { left: 1, note: 'Found it! Mod #14 is the suspected crash culprit and can be disabled immediately.' },
  ];

  const renderBisect = () => {
    if (!bisectDotsEl) return;
    const st = bisectStates[bisectStep - 1];
    bisectDotsEl.innerHTML = Array.from({ length: 32 }, (_, i) => {
      if (bisectStep === 5 && i === 13) return '<div class="bisect-dot is-culprit">!</div>';
      if (i < st.left && bisectStep < 5) return `<div class="bisect-dot">${i + 1}</div>`;
      return '<div class="bisect-dot is-out">×</div>';
    }).join('');
    if (bisectStepEl) bisectStepEl.textContent = `${bisectStep} / 5`;
    if (bisectLeftEl) bisectLeftEl.textContent = bisectStep === 5 ? '1 culprit found' : `${st.left} mods`;
    if (bisectNoteEl) bisectNoteEl.textContent = st.note;
    if (bisectBtn) bisectBtn.textContent = bisectStep === 5 ? 'Reset ↺' : 'Next step →';
  };
  renderBisect();

  if (bisectBtn) {
    bisectBtn.addEventListener('click', () => {
      bisectStep = bisectStep >= 5 ? 1 : bisectStep + 1;
      renderBisect();
    });
  }

  // DAG Highlight
  const dagTrigger = document.getElementById('dag-trigger');
  if (dagTrigger) {
    dagTrigger.addEventListener('click', () => {
      const sodium = document.getElementById('dag-sodium');
      const fabric = document.getElementById('dag-fabric');
      if (sodium) sodium.classList.add('is-lit');
      window.setTimeout(() => { if (fabric) fabric.classList.add('is-lit'); }, 180);
      window.setTimeout(() => {
        if (sodium) sodium.classList.remove('is-lit');
        if (fabric) fabric.classList.remove('is-lit');
      }, 1500);
    });
  }

  // Download Hub Tabs
  document.querySelectorAll('[data-dl-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.getAttribute('data-dl-tab');
      document.querySelectorAll('[data-dl-tab]').forEach((t) => {
        const active = t === tab;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', String(active));
      });
      ['setup', 'portable', 'cli'].forEach((k) => {
        const panel = document.getElementById(`dl-${k}`);
        if (panel) panel.hidden = k !== target;
      });
    });
  });

  // Changelog drawer
  const clToggle = document.getElementById('changelog-toggle');
  const clBody = document.getElementById('changelog-body');
  const clArrow = document.getElementById('changelog-arrow');
  if (clToggle && clBody) {
    clToggle.addEventListener('click', () => {
      const isHidden = clBody.hidden;
      clBody.hidden = !isHidden;
      clToggle.setAttribute('aria-expanded', String(isHidden));
      if (clArrow) clArrow.textContent = isHidden ? '↑' : '↓';
    });
  }

  // FAQ Accordion
  document.querySelectorAll('.faq-item').forEach((item) => {
    const btn = item.querySelector('.faq-q');
    const icon = item.querySelector('.faq-icon');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const next = item.getAttribute('data-open') !== 'true';
      item.setAttribute('data-open', String(next));
      btn.setAttribute('aria-expanded', String(next));
      if (icon) icon.textContent = next ? '–' : '+';
    });
  });

  // Lightbox for real app screenshots
  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightbox-img');
  if (lightbox && lightboxImg) {
    document.querySelectorAll('img[data-zoom]').forEach((img) => {
      img.addEventListener('click', () => {
        lightboxImg.src = img.src;
        lightboxImg.alt = img.alt;
        lightbox.hidden = false;
      });
    });
    lightbox.addEventListener('click', () => { lightbox.hidden = true; lightboxImg.src = ''; });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !lightbox.hidden) { lightbox.hidden = true; lightboxImg.src = ''; }
    });
  }
})();
