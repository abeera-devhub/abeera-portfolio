/* ==========================================================
   SITE SETTINGS - edit these values, nothing else needs to change
   ========================================================== */
const SITE = {
  email: 'abeera.devhub@gmail.com',
  githubUrl: 'https://github.com/abeera-devhub',
  linkedinUrl: 'https://www.linkedin.com/in/abeera-mustafa-87b50b41a', // LinkedIn links are hidden if this is empty

  // Contact form: get a free access key at https://web3forms.com (enter your email, the key is emailed to you).
  // Each message is sent two ways at once: emailed through Web3Forms and saved in the admin dashboard (/admin/).
  // While this key is empty, messages are only saved in the dashboard. The form never fakes a success.
  web3formsAccessKey: '31a9037f-5469-4886-8daa-23aa25147afc',
};

const FORM_ENDPOINT = 'https://api.web3forms.com/submit';
const SAVE_ENDPOINT = '/api/contact';                    // saves the message in the dashboard database
const EMAIL_STATUS_ENDPOINT = '/api/contact-email-status'; // tells the dashboard whether Web3Forms accepted the email
const REQUEST_TIMEOUT_MS = 15000;

document.addEventListener('DOMContentLoaded', () => {
  applySiteLinks();
  setupMobileMenu();
  setupActiveNav();
  setupContactForm();
  setupGallery();
  setupTypewriter();
});

/* ---------- Social & email links ---------- */
function applySiteLinks() {
  const urls = {
    github: SITE.githubUrl,
    linkedin: SITE.linkedinUrl,
    email: SITE.email ? `mailto:${SITE.email}` : '',
  };

  document.querySelectorAll('[data-link]').forEach((link) => {
    const url = urls[link.dataset.link];
    link.hidden = !url; // no URL yet = no broken link on the page
    if (url) link.href = url;
  });

  // Wrapper text such as " and LinkedIn" only shows when that link exists
  document.querySelectorAll('[data-link-wrap]').forEach((wrap) => {
    wrap.hidden = !urls[wrap.dataset.linkWrap];
  });

  document.querySelectorAll('[data-email-text]').forEach((el) => {
    el.textContent = SITE.email;
  });
}

/* ---------- Mobile menu ---------- */
function setupMobileMenu() {
  const toggle = document.querySelector('.menu-toggle');
  const menu = document.getElementById('mobile-menu');
  if (!toggle || !menu) return;

  const desktopQuery = window.matchMedia('(min-width: 1024px)');

  function openMenu() {
    menu.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-label', 'Close menu');
    document.documentElement.style.overflow = 'hidden'; // stop the page scrolling behind the menu
    menu.querySelector('a')?.focus({ preventScroll: true });
  }

  function closeMenu({ returnFocus = false } = {}) {
    if (menu.hidden) return;
    menu.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Open menu');
    document.documentElement.style.overflow = '';
    // preventScroll: without it the browser scrolls the page up to the sticky header's button
    if (returnFocus) toggle.focus({ preventScroll: true });
  }

  toggle.addEventListener('click', () => {
    if (menu.hidden) openMenu();
    else closeMenu({ returnFocus: true });
  });

  // Close before the browser jumps to the section, so scrolling is unlocked
  menu.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => closeMenu());
  });

  document.addEventListener('keydown', (event) => {
    if (menu.hidden) return;

    if (event.key === 'Escape') {
      closeMenu({ returnFocus: true });
      return;
    }

    // Keep Tab inside the menu button + menu links while open
    if (event.key === 'Tab') {
      const focusable = [toggle, ...menu.querySelectorAll('a')];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  // If the screen grows to desktop size, the mobile menu is no longer needed
  desktopQuery.addEventListener('change', (event) => {
    if (event.matches) closeMenu();
  });
}

/* ---------- Highlight the nav link for the section on screen ---------- */
function setupActiveNav() {
  const links = [...document.querySelectorAll('.nav-link[href^="#"]')];
  const sectionIds = [...new Set(links.map((link) => link.getAttribute('href').slice(1)))];
  const sections = sectionIds.map((id) => document.getElementById(id)).filter(Boolean);
  if (!sections.length) return;

  let currentId;
  let ticking = false;

  function updateActiveLink() {
    ticking = false;
    const line = window.scrollY + 140; // just below the fixed header
    const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;

    let activeId = null; // nothing highlighted while you're in the hero
    if (atBottom) {
      activeId = sections[sections.length - 1].id;
    } else {
      sections.forEach((section) => {
        if (section.getBoundingClientRect().top + window.scrollY <= line) activeId = section.id;
      });
    }

    if (activeId === currentId) return;
    currentId = activeId;
    links.forEach((link) => {
      if (link.getAttribute('href') === `#${activeId}`) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
  }

  function onScroll() {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(updateActiveLink);
    }
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  updateActiveLink();
}

/* ---------- Contact form ---------- */
function setupContactForm() {
  const form = document.getElementById('contact-form');
  if (!form) return;

  const popup = document.getElementById('form-popup');
  const submitButton = form.querySelector('button[type="submit"]');
  const submitLabel = form.querySelector('[data-submit-label]');

  const fields = {
    name: form.elements.name,
    email: form.elements.email,
    subject: form.elements.subject,
    message: form.elements.message,
  };

  const rules = {
    name: (value) => (value ? '' : 'Enter your name.'),
    email: (value) => {
      if (!value) return 'Enter your email address.';
      // Simple check: something@something.something, no spaces
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) ? '' : 'Enter a valid email address, like name@example.com.';
    },
    subject: (value) => (value ? '' : 'Add a subject.'),
    message: (value) => {
      if (!value) return 'Write a message.';
      return value.length < 10 ? 'Add a few more details (at least 10 characters).' : '';
    },
  };

  function validateField(name) {
    const input = fields[name];
    const error = rules[name](input.value.trim());
    const errorEl = document.getElementById(`${input.id}-error`);
    errorEl.textContent = error;
    errorEl.hidden = !error;
    if (error) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    return !error;
  }

  // Re-check a field once its error is showing, so the message clears as it's fixed
  Object.keys(fields).forEach((name) => {
    fields[name].addEventListener('blur', () => {
      if (fields[name].value.trim()) validateField(name);
    });
    fields[name].addEventListener('input', () => {
      if (fields[name].hasAttribute('aria-invalid')) validateField(name);
    });
  });

  /* ---------- Result popup (success or error) ---------- */
  const popupTitle = document.getElementById('form-popup-title');
  const popupText = document.getElementById('form-popup-text');
  const popupButton = popup?.querySelector('[data-popup-close]');
  const copyButton = popup?.querySelector('[data-popup-copy]');
  const canUsePopup = popup && typeof popup.showModal === 'function';

  if (canUsePopup) {
    popupButton.addEventListener('click', () => popup.close());
    // Clicking the dark area outside the popup closes it
    popup.addEventListener('click', (event) => {
      if (event.target === popup) popup.close();
    });
    // Escape closes the dialog natively; this runs for every way of closing
    popup.addEventListener('close', () => submitButton.focus({ preventScroll: true }));

    // "Copy message" (only shown when sending failed): copies the message so it can be pasted into an email
    copyButton?.addEventListener('click', async () => {
      const copied = await copyText(`Subject: ${fields.subject.value.trim()}\n\n${fields.message.value.trim()}`);
      copyButton.textContent = copied ? 'Copied!' : 'Couldn’t copy';
      copyButton.focus();
    });
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Older or stricter browsers: copy through a hidden text box inside the popup
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
      popup.append(area);
      area.select();
      let copied = false;
      try { copied = document.execCommand('copy'); } catch { copied = false; }
      area.remove();
      return copied;
    }
  }

  // mailto link with the visitor's subject and message already filled in
  function emailLink() {
    const subject = encodeURIComponent(fields.subject.value.trim());
    const body = encodeURIComponent(fields.message.value.trim().slice(0, 1500));
    return `mailto:${SITE.email}?subject=${subject}&body=${body}`;
  }

  function showPopup(type, title, text, { linkEmail = false, offerCopy = false, buttonText = 'Close' } = {}) {
    if (!canUsePopup) {
      // Very old browsers without <dialog>: a plain alert still tells the visitor what happened
      window.alert(`${title}\n\n${text}${linkEmail ? ` ${SITE.email}` : ''}`);
      return;
    }
    popup.dataset.type = type;
    popupTitle.textContent = title;
    popupText.textContent = text;
    if (linkEmail) {
      const link = document.createElement('a');
      link.href = emailLink();
      link.textContent = SITE.email;
      popupText.append(' ', link, '.');
    }
    popupButton.textContent = buttonText;
    if (copyButton) {
      copyButton.hidden = !offerCopy;
      copyButton.textContent = 'Copy message';
    }
    popup.showModal();
    popupButton.focus();
  }

  /* ---------- Sending ---------- */

  // One id per message. If the visitor presses Send again (e.g. after an error), the database
  // recognises the same id and never saves the message twice. Editing the form starts a new message.
  let submissionId = null;
  form.addEventListener('input', () => { submissionId = null; });

  function newSubmissionId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    const bytes = window.crypto.getRandomValues(new Uint8Array(16)); // older browsers
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  // Stops waiting after REQUEST_TIMEOUT_MS so one slow service can't hold up the other
  function timeoutSignal() {
    return typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined;
  }

  // 1) Save in the dashboard database (through our Vercel function)
  async function saveToDatabase(id) {
    const response = await fetch(SAVE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        submissionId: id,
        name: fields.name.value.trim(),
        email: fields.email.value.trim(),
        subject: fields.subject.value.trim(),
        message: fields.message.value.trim(),
        botcheck: form.elements.botcheck?.checked || false,
      }),
      signal: timeoutSignal(),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) throw new Error(result.error || `Save failed (${response.status})`);
  }

  // 2) Email through Web3Forms (same request as before the dashboard existed)
  async function sendEmail() {
    if (!SITE.web3formsAccessKey) throw new Error('Web3Forms access key is not set');
    const data = new FormData(form);
    data.append('access_key', SITE.web3formsAccessKey);
    data.append('from_name', 'Portfolio contact form');
    const response = await fetch(FORM_ENDPOINT, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: data,
      signal: timeoutSignal(),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.success === false) {
      throw new Error(result.message || `Request failed (${response.status})`);
    }
  }

  // Lets the dashboard show "Accepted by Web3Forms" or the email error next to the saved message
  function reportEmailStatus(id, accepted, error) {
    fetch(EMAIL_STATUS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ submissionId: id, status: accepted ? 'accepted' : 'failed', error: accepted ? undefined : String(error || '') }),
      keepalive: true, // finishes even if the visitor closes the page
    }).catch(() => {}); // only bookkeeping: the visitor's message is already safe
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const results = Object.keys(fields).map(validateField);
    if (results.includes(false)) {
      Object.values(fields).find((input) => input.hasAttribute('aria-invalid')).focus();
      return;
    }

    const senderName = fields.name.value.trim();
    const senderEmail = fields.email.value.trim();
    if (!submissionId) submissionId = newSubmissionId();
    const id = submissionId;

    submitButton.disabled = true;
    submitLabel.textContent = 'Sending…';

    // Both at the same time; neither waits for or depends on the other
    const [save, email] = await Promise.allSettled([saveToDatabase(id), sendEmail()]);
    const saved = save.status === 'fulfilled';
    const emailed = email.status === 'fulfilled';

    // The exact reasons show in the browser console: press F12 > Console
    if (!saved) console.error('Contact form: not saved in the dashboard:', save.reason?.message);
    if (!emailed) console.error('Contact form: email not accepted by Web3Forms:', email.reason?.message);
    if (saved) reportEmailStatus(id, emailed, email.reason?.message);

    submitButton.disabled = false;
    submitLabel.textContent = 'Send Message';

    if (saved || emailed) {
      // At least one way worked, so the message reached me
      submissionId = null;
      form.reset();
      showPopup('success', 'Message sent!', `Thank you, ${senderName}. I’ve received your message and will get back to you at ${senderEmail} as soon as I can.`, { buttonText: 'Done' });
      return;
    }

    // Both failed: keep everything in the form and offer other ways to reach me
    const offline = !navigator.onLine;
    const reason = offline
      ? 'It looks like you’re offline. Check your internet connection and try again. Your message is still in the form.'
      : 'Something went wrong while sending your message. Your message is still in the form, so please try again in a moment, or email me directly at';
    showPopup('error', 'Message not sent', reason, { linkEmail: !offline, offerCopy: true, buttonText: 'Try again' });
  });
}

/* ---------- Project screenshot gallery ---------- */
function setupGallery() {
  const dialog = document.getElementById('gallery-dialog');
  if (!dialog || typeof dialog.showModal !== 'function') return; // very old browsers: thumbnails just stay as images

  const image = document.getElementById('gallery-image');
  const caption = document.getElementById('gallery-caption');
  const count = document.getElementById('gallery-count');
  let items = [];
  let current = 0;
  let opener = null;

  function show(index) {
    current = (index + items.length) % items.length; // wrap around at both ends
    const item = items[current];
    image.src = item.dataset.full;
    image.alt = item.dataset.caption;
    caption.textContent = item.dataset.caption;
    count.textContent = `${current + 1} / ${items.length}`;
  }

  document.querySelectorAll('[data-gallery]').forEach((gallery) => {
    const thumbs = [...gallery.querySelectorAll('.gallery-thumb')];
    gallery.querySelectorAll('[data-gallery-index]').forEach((button) => {
      button.addEventListener('click', () => {
        items = thumbs;
        opener = button;
        show(Number(button.dataset.galleryIndex));
        dialog.showModal();
        document.documentElement.style.overflow = 'hidden';
      });
    });
  });

  dialog.querySelector('.gallery-prev').addEventListener('click', () => show(current - 1));
  dialog.querySelector('.gallery-next').addEventListener('click', () => show(current + 1));
  dialog.querySelector('.gallery-close').addEventListener('click', () => dialog.close());

  // Clicking the dark area outside the picture closes the viewer
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });

  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') show(current - 1);
    if (event.key === 'ArrowRight') show(current + 1);
  });

  // Escape closes the dialog natively; this runs for every way of closing
  dialog.addEventListener('close', () => {
    document.documentElement.style.overflow = '';
    opener?.focus();
  });
}

/* ---------- Hero role: typed out one letter at a time ---------- */
function setupTypewriter() {
  const target = document.querySelector('[data-typewriter]');
  if (!target) return;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion) return; // the full text is already in the page

  const text = target.textContent;
  target.textContent = '';
  let index = 0;

  function typeNext() {
    index += 1;
    target.textContent = text.slice(0, index);
    if (index < text.length) window.setTimeout(typeNext, 55);
    else target.classList.add('is-done');
  }
  window.setTimeout(typeNext, 400);
}
