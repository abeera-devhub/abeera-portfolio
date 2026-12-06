/* ==========================================================
   "Sculpted Light": depth, motion and micro-interactions.
   Pure progressive enhancement, no libraries. The contact form, gallery,
   mobile menu and active-nav logic all stay in main.js, untouched.
   - Visitors who prefer reduced motion get the still page (only the star is drawn, standing still).
   - Pointer effects (tilt, spotlight, magnetic buttons) only run with a mouse or trackpad.
   - One shared requestAnimationFrame loop for everything that follows the scroll.
   ========================================================== */
(() => {
  const root = document.documentElement;
  const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const fineQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
  const wideQuery = window.matchMedia('(min-width: 1024px)');
  const reduced = () => reduceQuery.matches;
  const fine = () => fineQuery.matches && !reduced();
  const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));

  const header = document.querySelector('.site-header');
  const hero = document.getElementById('home');

  buildStar();
  fitHeroGradient();
  setupNavPill();

  /* ---------- 3D star: stacked copies of the logo star; the back layers are darker (the sides), the front one glossy ---------- */
  function buildStar() {
    const holder = document.querySelector('[data-star]');
    if (!holder) return;
    const layers = window.innerWidth < 640 ? 12 : 18;
    const depth = window.innerWidth < 640 ? 1.2 : 1.6; // px between layers
    const shape = 'M50 0C54 30 70 46 100 50 70 54 54 70 50 100 46 70 30 54 0 50 30 46 46 30 50 0Z';
    let html = `<svg viewBox="0 0 100 100" width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>
      <path id="hero-star-shape" d="${shape}"/>
      <linearGradient id="hero-star-face" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FDE047"/><stop offset=".45" stop-color="#F472B6"/><stop offset="1" stop-color="#BE185D"/></linearGradient>
      <radialGradient id="hero-star-shine" cx=".35" cy=".3" r=".5"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    </defs></svg>`;
    for (let i = 0; i < layers; i += 1) {
      const t = i / (layers - 1);
      const z = ((i - layers / 2) * depth).toFixed(2);
      const front = i === layers - 1;
      const side = `hsl(${(330 + t * 8).toFixed(0)} ${(62 + t * 10).toFixed(0)}% ${(26 + t * 14).toFixed(0)}%)`;
      html += `<svg viewBox="0 0 100 100" style="transform:translateZ(${z}px)" focusable="false">${
        front
          ? '<use href="#hero-star-shape" fill="url(#hero-star-face)"/><use href="#hero-star-shape" fill="url(#hero-star-shine)"/>'
          : `<use href="#hero-star-shape" fill="${side}"/>`
      }</svg>`;
    }
    holder.innerHTML = html;

    // Pause the sway while the hero is off screen
    const star = holder.closest('.hero-star');
    if (star && hero && 'IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => star.classList.toggle('is-paused', !entry.isIntersecting)).observe(hero);
    }
  }

  /* ---------- Hero name: one continuous gradient across the separately animated words ---------- */
  function fitHeroGradient() {
    const box = document.querySelector('.hero-name-words');
    if (!box) return;
    const words = [...box.querySelectorAll('.hero-word > span')];
    const fit = () => {
      const area = box.getBoundingClientRect();
      words.forEach((word) => {
        const rect = word.getBoundingClientRect();
        word.style.setProperty('--hn-w', `${area.width.toFixed(1)}px`);
        word.style.setProperty('--hn-x', `${(area.left - rect.left).toFixed(1)}px`);
      });
    };
    fit();
    document.fonts?.ready.then(fit);
    window.addEventListener('resize', fit);
  }

  /* ---------- Header: soft pill under the active link ---------- */
  function setupNavPill() {
    const nav = header?.querySelector('nav');
    if (!nav) return;
    const pill = document.createElement('span');
    pill.className = 'nav-pill';
    pill.setAttribute('aria-hidden', 'true');
    nav.prepend(pill);
    nav.classList.add('has-pill');

    const place = () => {
      const link = nav.querySelector('.nav-link[aria-current="true"]');
      if (!link || !link.offsetWidth) { pill.style.opacity = '0'; return; }
      pill.style.width = `${link.offsetWidth}px`;
      pill.style.transform = `translateX(${link.offsetLeft}px)`;
      pill.style.opacity = '1';
    };
    // main.js sets aria-current; follow it instead of computing the active section twice
    new MutationObserver(place).observe(nav, { subtree: true, attributes: true, attributeFilter: ['aria-current'] });
    window.addEventListener('resize', place);
    document.fonts?.ready.then(place);
    place();
  }

  /* ---------- Scroll progress line ---------- */
  const progress = document.createElement('span');
  progress.className = 'scroll-progress';
  progress.setAttribute('aria-hidden', 'true');
  header?.append(progress);

  /* ---------- Reveals: added here and removed again once played, so hover styles keep their own timing ---------- */
  const revealGroups = [
    '.section-head',
    '.about-lead ~ p, .approach-card',
    '.skill-card',
    '.project-card',
    '.education-card',
    '.coursework li',
    '.contact-info, .contact-form-card',
  ];
  const lit = [...document.querySelectorAll('[data-lit]')];
  const wave = document.querySelector('.wave-divider');

  if (!reduced() && 'IntersectionObserver' in window) {
    const settle = (el) => {
      if (el.classList.contains('section-head')) return; // the head keeps .in; its parts have no hover styles
      const delay = 950 + (Number(el.style.getPropertyValue('--i')) || 0) * 70;
      window.setTimeout(() => { el.classList.remove('reveal', 'in'); el.style.removeProperty('--i'); }, delay);
    };
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('in');
        observer.unobserve(entry.target);
        settle(entry.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });

    revealGroups.forEach((selector) => {
      // Stagger siblings inside the same parent (skills grid, coursework, contact cards)
      const counters = new Map();
      document.querySelectorAll(selector).forEach((el) => {
        const index = counters.get(el.parentElement) || 0;
        counters.set(el.parentElement, index + 1);
        el.style.setProperty('--i', String(Math.min(index, 8)));
        el.classList.add('reveal');
        observer.observe(el);
      });
    });

    if (wave) {
      wave.classList.add('js-draw');
      observer.observe(wave);
    }

    // Split scroll-lit text into words (the text itself stays the same for screen readers)
    lit.forEach((el) => {
      const walk = (node) => [...node.childNodes].forEach((child) => {
        if (child.nodeType !== Node.TEXT_NODE) { walk(child); return; }
        const fragment = document.createDocumentFragment();
        child.textContent.split(/(\s+)/).forEach((part) => {
          if (!part) return;
          if (/^\s+$/.test(part)) { fragment.append(part); return; }
          const word = document.createElement('span');
          word.className = 'lit-word';
          word.textContent = part;
          fragment.append(word);
        });
        child.replaceWith(fragment);
      });
      walk(el);
      el.litWords = [...el.querySelectorAll('.lit-word')];
    });
  }

  /* ---------- Projects: stacked sheets on large screens, only if every card fits on screen ---------- */
  const projectList = document.querySelector('.project-list');
  const cards = projectList ? [...projectList.querySelectorAll('.project-card')] : [];
  cards.forEach((card, index) => card.style.setProperty('--n', String(index)));
  let stacking = false;

  function updateStacking() {
    const remPx = parseFloat(getComputedStyle(root).fontSize) || 16;
    const fits = cards.every((card, index) => card.offsetHeight + (6.5 + index) * remPx + remPx <= window.innerHeight);
    stacking = Boolean(projectList) && wideQuery.matches && !reduced() && cards.length > 1 && fits;
    projectList?.classList.toggle('is-stacking', stacking);
    if (!stacking) cards.forEach((card) => { card.style.transform = ''; });
  }

  /* ---------- One scroll loop ---------- */
  const glows = hero ? [...hero.querySelectorAll('.glow-blob-pink, .glow-blob-yellow')] : [];
  glows.forEach((glow) => { glow.style.willChange = 'transform'; });
  let ticking = false;

  function frame() {
    ticking = false;
    const y = window.scrollY;
    const vh = window.innerHeight;
    const max = Math.max(1, document.documentElement.scrollHeight - vh);
    progress.style.setProperty('--progress', clamp(y / max).toFixed(4));
    header?.classList.toggle('is-condensed', y > 24);
    if (reduced()) return;

    // Hero glows drift slower than the page (depth)
    if (y < vh * 1.2) glows.forEach((glow, i) => { glow.style.transform = `translate3d(0, ${(y * (i ? 0.12 : 0.22)).toFixed(1)}px, 0)`; });

    // Scroll-lit words: fully lit by the time the text reaches the upper third of the screen
    lit.forEach((el) => {
      if (!el.litWords) return;
      const top = el.getBoundingClientRect().top;
      const amount = clamp((vh * 0.88 - top) / (vh * 0.5));
      const count = el.litWords.length;
      el.litWords.forEach((word, i) => {
        // starts at 0.65 so even unlit words keep WCAG AA contrast (4.5:1) on the cream background
        word.style.setProperty('--o', (0.65 + clamp(amount * count - i) * 0.35).toFixed(3));
      });
    });

    // Stacked project sheets: the card underneath eases back a little
    if (stacking) {
      cards.forEach((card, i) => {
        const next = cards[i + 1];
        if (!next) return;
        const gap = next.getBoundingClientRect().top - card.getBoundingClientRect().top;
        const covered = clamp(1 - gap / card.offsetHeight);
        card.style.transform = covered > 0 ? `scale(${(1 - covered * 0.05).toFixed(4)})` : '';
      });
    }
  }
  const onScroll = () => {
    if (!ticking) { ticking = true; window.requestAnimationFrame(frame); }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', () => { updateStacking(); onScroll(); });
  window.addEventListener('load', () => { updateStacking(); onScroll(); });
  updateStacking();
  frame();

  /* ---------- Pointer effects (mouse and trackpad only) ---------- */
  // Portrait stage: tilts up to about 6 degrees towards the pointer
  const stage = document.querySelector('.hero-stage-inner');
  if (hero && stage) {
    hero.addEventListener('pointermove', (event) => {
      if (!fine()) return;
      const rect = stage.getBoundingClientRect();
      const dx = (event.clientX - (rect.left + rect.width / 2)) / window.innerWidth;
      const dy = (event.clientY - (rect.top + rect.height / 2)) / window.innerHeight;
      stage.style.setProperty('--ry', `${clamp(dx * 12, -6, 6).toFixed(2)}deg`);
      stage.style.setProperty('--rx', `${clamp(-dy * 10, -5, 5).toFixed(2)}deg`);
    });
    hero.addEventListener('pointerleave', () => {
      stage.style.setProperty('--ry', '0deg');
      stage.style.setProperty('--rx', '0deg');
    });
  }

  // Project screenshots: tilt up to 5 degrees with a soft light sheen
  document.querySelectorAll('.project-frame').forEach((frameEl) => {
    frameEl.addEventListener('pointermove', (event) => {
      if (!fine()) return;
      const rect = frameEl.getBoundingClientRect();
      const px = (event.clientX - rect.left) / rect.width;
      const py = (event.clientY - rect.top) / rect.height;
      frameEl.style.setProperty('--ry', `${((px - 0.5) * 10).toFixed(2)}deg`);
      frameEl.style.setProperty('--rx', `${((0.5 - py) * 8).toFixed(2)}deg`);
      frameEl.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
      frameEl.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
    });
    frameEl.addEventListener('pointerleave', () => {
      frameEl.style.setProperty('--ry', '0deg');
      frameEl.style.setProperty('--rx', '0deg');
    });
  });

  // Skill cards: spotlight follows the pointer
  document.querySelectorAll('.skill-card').forEach((card) => {
    card.addEventListener('pointermove', (event) => {
      if (!fine()) return;
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${(event.clientX - rect.left).toFixed(0)}px`);
      card.style.setProperty('--my', `${(event.clientY - rect.top).toFixed(0)}px`);
    });
  });

  // Magnetic buttons: drift at most 6px towards the pointer; the berry button also gets a soft light
  document.querySelectorAll('[data-magnetic]').forEach((button) => {
    button.addEventListener('pointermove', (event) => {
      if (!fine()) return;
      const rect = button.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      button.style.translate = `${((x / rect.width - 0.5) * 12).toFixed(1)}px ${((y / rect.height - 0.5) * 8).toFixed(1)}px`;
      button.style.setProperty('--bx', `${x.toFixed(0)}px`);
      button.style.setProperty('--by', `${y.toFixed(0)}px`);
    });
    button.addEventListener('pointerleave', () => { button.style.translate = ''; });
  });
})();
