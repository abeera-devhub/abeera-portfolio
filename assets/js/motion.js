/* ==========================================================
   "Sculpted Light": depth, motion and micro-interactions.
   Pure progressive enhancement, no libraries. The contact form, gallery,
   mobile menu and active-nav logic all stay in main.js, untouched.
   - Visitors who prefer reduced motion get the still page (the orbit is drawn once, standing still).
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

  fitHeroGradient();
  setupNavPill();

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

  /* ---------- Small spring for pointer-driven motion: eases in, overshoots a little, settles ---------- */
  function spring(onUpdate, { stiffness = 170, damping = 18 } = {}) {
    let value = [0, 0], velocity = [0, 0], target = [0, 0], raf = 0, last = 0;
    const tick = (now) => {
      const dt = Math.min(0.032, (now - last) / 1000 || 0.016);
      last = now;
      let moving = false;
      for (let k = 0; k < 2; k += 1) {
        velocity[k] += ((target[k] - value[k]) * stiffness - velocity[k] * damping) * dt;
        value[k] += velocity[k] * dt;
        if (Math.abs(target[k] - value[k]) > 0.01 || Math.abs(velocity[k]) > 0.01) moving = true;
      }
      if (!moving) value = target.slice();
      onUpdate(value[0], value[1]);
      raf = moving ? requestAnimationFrame(tick) : 0;
    };
    return (x, y) => {
      target = [x, y];
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
    };
  }

  /* ---------- Hero: depth tilt, light over the photo, orbiting skill chips ---------- */
  const stage = document.querySelector('.hero-stage-inner');
  const light = document.querySelector('.photo-light');
  const orbit = document.querySelector('.orbit');
  if (hero && stage) {
    // Tilt: up to 8 degrees toward the pointer, on a spring
    const tilt = spring((ry, rx) => {
      stage.style.transform = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
    }, { stiffness: 60, damping: 13 });
    const glare = spring((gx, gy) => {
      light?.style.setProperty('--gx', `${gx.toFixed(1)}%`);
      light?.style.setProperty('--gy', `${gy.toFixed(1)}%`);
    }, { stiffness: 90, damping: 16 });

    let lastSweep = 0;
    const sweep = () => {
      if (!light || reduced()) return;
      const now = performance.now();
      if (now - lastSweep < 3500) return;
      lastSweep = now;
      light.classList.remove('is-sweeping');
      void light.offsetWidth; // restart the animation
      light.classList.add('is-sweeping');
    };
    light?.addEventListener('animationend', () => light.classList.remove('is-sweeping'));
    if (!reduced()) window.setTimeout(sweep, 1400); // once after the entrance

    hero.addEventListener('pointerenter', () => { if (fine()) { sweep(); light?.style.setProperty('--glare', '1'); } });
    hero.addEventListener('pointermove', (event) => {
      if (!fine()) return;
      const rect = stage.getBoundingClientRect();
      const dx = (event.clientX - (rect.left + rect.width / 2)) / window.innerWidth;
      const dy = (event.clientY - (rect.top + rect.height / 2)) / window.innerHeight;
      tilt(clamp(dx * 16, -8, 8), clamp(-dy * 12, -6, 6));
      glare(clamp(((event.clientX - rect.left) / rect.width) * 100, -20, 120), clamp(((event.clientY - rect.top) / rect.height) * 100, -20, 120));
    });
    hero.addEventListener('pointerleave', () => {
      tilt(0, 0);
      light?.style.setProperty('--glare', '0');
    });
  }

  if (orbit && stage) {
    const chips = [...orbit.querySelectorAll('.orbit-chip')];
    const TAU = Math.PI * 2;
    const TILT = (74 * Math.PI) / 180; // matches .orbit-ring rotateX(74deg)
    const ROLL = (-8 * Math.PI) / 180; // matches rotateZ(-8deg)
    const PERIOD = 32; // seconds per turn
    let radius = 0, angle = 0.5, last = 0, raf = 0, visible = true, start = 0;
    const easeOutBack = (t) => 1 + 2.4 * Math.pow(t - 1, 3) + 1.4 * Math.pow(t - 1, 2);

    const measure = () => {
      // Keep the ring (and the chips riding on it) inside the screen on both sides
      const rect = stage.getBoundingClientRect();
      const centre = rect.left + rect.width / 2;
      radius = Math.max(120, Math.min(stage.offsetWidth * 0.64, centre - 46, window.innerWidth - centre - 46));
      orbit.style.setProperty('--R', `${radius.toFixed(1)}px`);
    };
    const place = (time) => {
      chips.forEach((chip, i) => {
        const a = angle + (i * TAU) / chips.length;
        const px = radius * Math.cos(a), py = radius * Math.sin(a);
        const y1 = py * Math.cos(TILT), z = py * Math.sin(TILT);
        const x = px * Math.cos(ROLL) - y1 * Math.sin(ROLL);
        const y = px * Math.sin(ROLL) + y1 * Math.cos(ROLL);
        const front = (Math.sin(a) + 1) / 2; // 0 = far side, 1 = nearest
        // Entrance: chips pop in one after another, with a little overshoot
        const enter = reduced() ? 1 : easeOutBack(clamp((time - start - i * 90) / 650));
        chip.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) translate(-50%, -50%) scale(${Math.max(0, enter).toFixed(3)})`;
        chip.style.opacity = ((0.5 + front * 0.5) * clamp(enter)).toFixed(3);
      });
    };
    const loop = (now) => {
      raf = 0;
      if (!visible) return;
      angle += (Math.min(50, now - last) / 1000) * (TAU / PERIOD);
      last = now;
      place(now);
      raf = requestAnimationFrame(loop);
    };
    const run = () => {
      if (reduced() || raf || !visible) return;
      last = performance.now();
      raf = requestAnimationFrame(loop);
    };

    measure();
    window.addEventListener('resize', () => { measure(); if (reduced()) place(0); });
    start = performance.now() + (reduced() ? 0 : 900); // after the photo has settled
    place(performance.now());
    orbit.classList.add('is-live');
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible) run();
      }).observe(hero);
    }
    run();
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

  // Skills: the pointer lights the card edges across the grid, and the icon tiles turn to face it
  const skillCards = [...document.querySelectorAll('.skill-card')];
  const skillGrid = skillCards[0]?.parentElement;
  if (skillGrid) {
    const icons = skillCards.map((card) => card.querySelector('.skill-icon'));
    let pending = null, raf = 0;
    const update = () => {
      raf = 0;
      if (!pending) return;
      const { clientX: px, clientY: py } = pending;
      const cardRects = skillCards.map((card) => card.getBoundingClientRect()); // read everything first…
      const iconRects = icons.map((icon) => icon?.getBoundingClientRect());
      skillCards.forEach((card, i) => { // …then write
        card.style.setProperty('--mx', `${(px - cardRects[i].left).toFixed(0)}px`);
        card.style.setProperty('--my', `${(py - cardRects[i].top).toFixed(0)}px`);
        const r = iconRects[i];
        if (!r) return;
        const dx = px - (r.left + r.width / 2), dy = py - (r.top + r.height / 2);
        icons[i].style.setProperty('--iy', `${clamp(dx / 9, -26, 26).toFixed(1)}deg`);
        icons[i].style.setProperty('--ix', `${clamp(-dy / 9, -26, 26).toFixed(1)}deg`);
      });
    };
    skillGrid.addEventListener('pointermove', (event) => {
      if (!fine()) return;
      pending = event;
      skillGrid.classList.add('skills-lit');
      if (!raf) raf = requestAnimationFrame(update);
    });
    skillGrid.addEventListener('pointerleave', () => {
      pending = null;
      skillGrid.classList.remove('skills-lit');
      icons.forEach((icon) => { icon?.style.removeProperty('--ix'); icon?.style.removeProperty('--iy'); });
    });
  }

  // Magnetic buttons: drift up to 8px toward the pointer on a spring; the label follows a little further
  // (secondary action) and both spring back with a small overshoot when the pointer leaves
  document.querySelectorAll('[data-magnetic]').forEach((button) => {
    const label = button.querySelector('.btn-label');
    const pull = spring((x, y) => {
      button.style.translate = x || y ? `${x.toFixed(2)}px ${y.toFixed(2)}px` : '';
      if (label) label.style.translate = x || y ? `${(x * 0.4).toFixed(2)}px ${(y * 0.4).toFixed(2)}px` : '';
    }, { stiffness: 220, damping: 15 });
    button.addEventListener('pointermove', (event) => {
      if (!fine()) return;
      const rect = button.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      pull((x / rect.width - 0.5) * 16, (y / rect.height - 0.5) * 10);
      button.style.setProperty('--bx', `${x.toFixed(0)}px`);
      button.style.setProperty('--by', `${y.toFixed(0)}px`);
    });
    button.addEventListener('pointerleave', () => pull(0, 0));
  });
})();
