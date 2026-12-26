(() => {
  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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

  const fallbackCopy = (text) => {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  };

  document.querySelectorAll('.copy[data-copy]').forEach((btn) => {
    const label = btn.querySelector('span') || btn;
    const original = label.textContent;
    let timer = null;

    btn.addEventListener('click', async () => {
      const text = btn.getAttribute('data-copy') || '';
      if (!text) return;
      let ok = false;
      if (navigator.clipboard && window.isSecureContext) {
        try {
          await navigator.clipboard.writeText(text);
          ok = true;
        } catch {
          ok = fallbackCopy(text);
        }
      } else {
        ok = fallbackCopy(text);
      }
      if (!ok) return;
      label.textContent = 'Tersalin!';
      btn.classList.add('is-copied');
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        label.textContent = original;
        btn.classList.remove('is-copied');
      }, 1800);
    });
  });

  const animateCount = (el) => {
    const target = Number(el.getAttribute('data-count'));
    if (!Number.isFinite(target)) return;
    if (prefersReduced) {
      el.textContent = String(target);
      return;
    }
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
    }, { threshold: 0.14 });
    revealEls.forEach((el) => observer.observe(el));
  }

  document.querySelectorAll('.faq-item').forEach((item) => {
    const btn = item.querySelector('.faq-q');
    const icon = item.querySelector('.faq-icon');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const isOpen = item.getAttribute('data-open') === 'true';
      const next = !isOpen;
      item.setAttribute('data-open', String(next));
      btn.setAttribute('aria-expanded', String(next));
      if (icon) icon.textContent = next ? '–' : '+';
    });
  });
})();
