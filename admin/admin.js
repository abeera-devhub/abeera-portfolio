/* ==========================================================
   Admin dashboard: sign in (password + authenticator app), read and manage contact form messages.
   Security lives in the database (Row Level Security in supabase/schema.sql): even if someone
   changed this file, they could not read messages without your password AND your authenticator code.
   All message content is shown with textContent (never innerHTML), so it is always plain text.
   ========================================================== */
(() => {
  'use strict';

  const IDLE_SIGN_OUT_MINUTES = 30;
  const LEAD_COLUMNS = 'id, created_at, updated_at, name, email, subject, message, status, notes, email_status, email_error';
  const STATUS_LABELS = { new: 'New', read: 'Read', replied: 'Replied', archived: 'Archived' };
  const VIEWS = ['loading', 'setup', 'login', 'enroll', 'verify', 'denied', 'inbox'];

  const $ = (id) => document.getElementById(id);
  const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });

  let db = null;          // Supabase client
  let leads = [];         // all messages, newest first
  let selectedId = null;
  let notesDirty = false;
  let enrollFactorId = null;
  let verifyFactorId = null;
  let idleTimer = null;

  document.addEventListener('DOMContentLoaded', start);

  /* ---------- Start-up ---------- */
  async function start() {
    let config;
    try {
      const response = await fetch('/api/admin-config', { cache: 'no-store' });
      if (!response.ok) throw new Error(`admin-config ${response.status}`);
      config = await response.json();
    } catch (error) {
      console.error('Dashboard settings missing:', error.message);
      showView('setup');
      return;
    }

    db = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: {
        storage: window.sessionStorage, // closing the tab ends the session
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });

    db.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') resetInbox();
    });

    bindEvents();
    await route();
  }

  function showView(name) {
    VIEWS.forEach((view) => { $(`view-${view}`).hidden = view !== name; });
    $('account').hidden = !['enroll', 'verify', 'denied', 'inbox'].includes(name);
    const firstField = { login: 'login-email', enroll: 'enroll-code', verify: 'verify-code' }[name];
    if (firstField) $(firstField).focus();
  }

  // Decides which screen to show for the current sign-in state
  async function route() {
    const { data: { session } } = await db.auth.getSession();
    if (!session) {
      showView('login');
      return;
    }
    $('account-email').textContent = session.user?.email || '';
    startIdleTimer();

    const { data: level, error } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) {
      await signOut();
      return;
    }

    if (level.currentLevel === 'aal2') {
      const { data: isAdmin, error: adminError } = await db.rpc('is_admin');
      if (adminError || isAdmin !== true) {
        showView('denied');
        return;
      }
      showView('inbox');
      await loadLeads();
      return;
    }

    if (level.nextLevel === 'aal2') await startVerify();
    else await startEnroll();
  }

  /* ---------- Sign in, MFA, sign out ---------- */
  async function onLogin(event) {
    event.preventDefault();
    const email = $('login-email').value.trim();
    const password = $('login-password').value;
    if (!email || !password) {
      showMessage('login-error', 'Enter your email and password.');
      return;
    }
    const button = event.submitter;
    button.disabled = true;
    const { error } = await db.auth.signInWithPassword({ email, password });
    button.disabled = false;
    $('login-password').value = '';
    if (error) {
      showMessage('login-error', error.status === 429 ? 'Too many attempts. Please wait a few minutes.' : 'Email or password is incorrect.');
      return;
    }
    showMessage('login-error', '');
    await route();
  }

  async function startEnroll() {
    // Remove any half-finished setup from an earlier visit, then start a fresh one
    const { data: factors } = await db.auth.mfa.listFactors();
    for (const factor of factors?.all || []) {
      if (factor.factor_type === 'totp' && factor.status !== 'verified') await db.auth.mfa.unenroll({ factorId: factor.id });
    }
    const { data, error } = await db.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: `Authenticator ${new Date().toISOString().slice(0, 16)}`,
      issuer: 'Abeera Portfolio',
    });
    if (error) {
      console.error('MFA setup failed:', error.message);
      await signOut();
      showMessage('login-error', 'Couldn’t start the authenticator setup. Please sign in again.');
      return;
    }
    enrollFactorId = data.id;
    $('enroll-qr').src = data.totp.qr_code;
    $('enroll-secret').textContent = data.totp.secret;
    $('enroll-code').value = '';
    showMessage('enroll-error', '');
    showView('enroll');
  }

  async function startVerify() {
    const { data: factors } = await db.auth.mfa.listFactors();
    const factor = factors?.totp?.[0];
    if (!factor) {
      await startEnroll();
      return;
    }
    verifyFactorId = factor.id;
    $('verify-code').value = '';
    showMessage('verify-error', '');
    showView('verify');
  }

  async function submitCode(event, factorId, inputId, errorId) {
    event.preventDefault();
    const code = $(inputId).value.replace(/\s/g, '');
    if (!/^\d{6}$/.test(code)) {
      showMessage(errorId, 'Enter the 6-digit code from your app.');
      return;
    }
    const button = event.submitter;
    button.disabled = true;
    const { error } = await db.auth.mfa.challengeAndVerify({ factorId, code });
    button.disabled = false;
    if (error) {
      $(inputId).value = '';
      $(inputId).focus();
      showMessage(errorId, 'That code didn’t work. Codes change every 30 seconds, so try the newest one.');
      return;
    }
    await route();
  }

  async function signOut() {
    const { error } = await db.auth.signOut();
    if (error) await db.auth.signOut({ scope: 'local' }); // offline: at least forget the session here
    resetInbox();
  }

  function resetInbox() {
    leads = [];
    selectedId = null;
    notesDirty = false;
    clearTimeout(idleTimer);
    $('lead-list').replaceChildren();
    $('detail').hidden = true;
    $('detail-empty').hidden = false;
    $('account-email').textContent = '';
    showView('login');
  }

  // Signs out after a period without any clicks or typing
  function startIdleTimer() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(async () => {
      await signOut();
      showMessage('login-error', 'You were signed out after being inactive.');
    }, IDLE_SIGN_OUT_MINUTES * 60 * 1000);
  }

  /* ---------- Loading and showing messages ---------- */
  async function loadLeads() {
    $('refresh-button').disabled = true;
    const { data, error } = await db.from('leads').select(LEAD_COLUMNS).order('created_at', { ascending: false });
    $('refresh-button').disabled = false;
    if (error) {
      if (isSessionError(error)) return route();
      showMessage('inbox-error', 'Couldn’t load messages. Check your connection and press Refresh.');
      console.error('Load failed:', error.message);
      return undefined;
    }
    showMessage('inbox-error', '');
    leads = data;
    if (selectedId && !leads.some((lead) => lead.id === selectedId)) selectedId = null;
    renderList();
    renderDetail();
    return undefined;
  }

  function isSessionError(error) {
    return error?.code === 'PGRST301' || error?.code === 'PGRST303' || error?.status === 401;
  }

  function visibleLeads() {
    const query = $('search').value.trim().toLowerCase();
    const filter = $('filter-status').value;
    const list = leads.filter((lead) => {
      if (filter === 'active' && lead.status === 'archived') return false;
      if (STATUS_LABELS[filter] && lead.status !== filter) return false;
      if (filter === 'email-failed' && lead.email_status !== 'failed') return false;
      if (!query) return true;
      return [lead.name, lead.email, lead.subject, lead.message, lead.notes].some((value) => (value || '').toLowerCase().includes(query));
    });
    return $('sort').value === 'oldest' ? list.reverse() : list;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function statusBadge(status) {
    return el('span', `status-badge status-${status}`, STATUS_LABELS[status] || status);
  }

  function renderList() {
    const list = visibleLeads();
    const newCount = leads.filter((lead) => lead.status === 'new').length;
    $('inbox-summary').textContent = `${leads.length} ${leads.length === 1 ? 'message' : 'messages'} · ${newCount} new${list.length !== leads.length ? ` · showing ${list.length}` : ''}`;

    const items = list.map((lead) => {
      const button = el('button', 'lead-row');
      button.type = 'button';
      button.dataset.id = lead.id;
      button.dataset.status = lead.status;
      if (lead.id === selectedId) button.setAttribute('aria-current', 'true');

      const top = el('span', 'lead-row-top');
      top.append(el('span', 'lead-name', lead.name), el('span', 'lead-date', shortDate.format(new Date(lead.created_at))));
      const badges = el('span', 'lead-badges');
      badges.append(statusBadge(lead.status));
      if (lead.email_status === 'failed') badges.append(el('span', 'status-badge status-email-failed', 'Email failed'));

      button.append(top, el('span', 'lead-email block', lead.email), el('span', 'lead-subject block', lead.subject), badges);
      button.addEventListener('click', () => selectLead(lead.id));
      const item = el('li');
      item.append(button);
      return item;
    });
    $('lead-list').replaceChildren(...items);

    const empty = $('list-empty');
    empty.hidden = list.length > 0;
    empty.textContent = leads.length ? 'No messages match this search or filter.' : 'No messages yet. New ones from the contact form will appear here.';
  }

  function selectedLead() {
    return leads.find((lead) => lead.id === selectedId) || null;
  }

  async function selectLead(id) {
    if (notesDirty && id !== selectedId && !window.confirm('You have unsaved notes. Leave them without saving?')) return;
    selectedId = id;
    notesDirty = false;
    renderList();
    renderDetail({ newSelection: true });
    document.querySelector('.inbox-grid').dataset.showing = 'detail';
    if (window.matchMedia('(max-width: 1023px)').matches) window.scrollTo({ top: 0 });

    const lead = selectedLead();
    if (lead?.status === 'new') await updateLead(lead.id, { status: 'read' }); // opening a message marks it as read
  }

  function renderDetail({ newSelection = false } = {}) {
    const lead = selectedLead();
    $('detail').hidden = !lead;
    $('detail-empty').hidden = Boolean(lead);
    if (!lead) {
      document.querySelector('.inbox-grid').dataset.showing = 'list';
      return;
    }

    $('detail-subject').textContent = lead.subject;
    $('detail-status-badge').replaceWith(Object.assign(statusBadge(lead.status), { id: 'detail-status-badge' }));
    $('detail-name').textContent = lead.name;
    $('detail-email').textContent = lead.email;
    $('detail-email').href = `mailto:${encodeURIComponent(lead.email)}`;
    $('detail-date').textContent = dateFormat.format(new Date(lead.created_at));
    $('detail-message').textContent = lead.message;
    $('detail-status').value = lead.status;
    $('reply-link').href = `mailto:${encodeURIComponent(lead.email)}?subject=${encodeURIComponent(`Re: ${lead.subject}`)}`;

    const emailStatus = $('detail-email-status');
    emailStatus.replaceChildren();
    if (lead.email_status === 'accepted') {
      emailStatus.append(el('span', 'email-ok', 'Accepted by Web3Forms'));
    } else if (lead.email_status === 'failed') {
      emailStatus.append(el('span', 'email-failed', 'Email failed'), ` (${lead.email_error || 'no details'}). This message is only here, so check it regularly.`);
    } else {
      emailStatus.append(el('span', 'status-badge status-email-pending', 'Unknown'), ' The visitor’s browser didn’t report back. Check your inbox, too.');
    }

    if (newSelection || !notesDirty) {
      $('detail-notes').value = lead.notes || '';
      $('notes-state').textContent = '';
      notesDirty = false;
    }
  }

  /* ---------- Changing messages ---------- */
  async function updateLead(id, changes) {
    const { data, error } = await db.from('leads').update(changes).eq('id', id).select(LEAD_COLUMNS);
    if (error || !data?.length) {
      if (isSessionError(error)) await route();
      showMessage('inbox-error', 'Couldn’t save the change. Press Refresh and try again.');
      console.error('Update failed:', error?.message || 'no row updated');
      return false;
    }
    const index = leads.findIndex((lead) => lead.id === id);
    if (index !== -1) leads[index] = data[0];
    showMessage('inbox-error', '');
    renderList();
    if (id === selectedId) renderDetail();
    return true;
  }

  async function onStatusChange() {
    const lead = selectedLead();
    if (!lead) return;
    const previous = lead.status;
    const ok = await updateLead(lead.id, { status: $('detail-status').value });
    if (!ok) $('detail-status').value = previous;
  }

  async function onSaveNotes() {
    const lead = selectedLead();
    if (!lead) return;
    $('save-notes').disabled = true;
    $('notes-state').textContent = 'Saving…';
    const notes = $('detail-notes').value;
    notesDirty = false;
    const ok = await updateLead(lead.id, { notes });
    $('save-notes').disabled = false;
    if (!ok) notesDirty = true;
    $('notes-state').textContent = ok ? 'Saved' : 'Not saved';
  }

  function onDeleteClick() {
    const lead = selectedLead();
    if (!lead) return;
    $('delete-text').textContent = `The message from ${lead.name} (“${lead.subject}”) will be deleted for good. This can’t be undone.`;
    $('delete-dialog').returnValue = '';
    $('delete-dialog').showModal();
  }

  async function onDeleteDialogClose() {
    if ($('delete-dialog').returnValue !== 'delete') return;
    const lead = selectedLead();
    if (!lead) return;
    const { data, error } = await db.from('leads').delete().eq('id', lead.id).select('id');
    if (error || data?.length !== 1) {
      showMessage('inbox-error', 'Couldn’t delete the message. Press Refresh and try again.');
      console.error('Delete failed:', error?.message || 'no row deleted');
      return;
    }
    leads = leads.filter((item) => item.id !== lead.id);
    selectedId = null;
    notesDirty = false;
    renderList();
    renderDetail();
    $('search').focus();
  }

  /* ---------- CSV export (the messages currently shown) ---------- */
  function csvCell(value) {
    let text = value === null || value === undefined ? '' : String(value);
    // Stop spreadsheet apps from running text that starts like a formula (=, +, -, @)
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  function exportCsv() {
    const header = ['Received', 'Name', 'Email', 'Subject', 'Message', 'Status', 'Email (Web3Forms)', 'Email error', 'Notes'];
    const emailLabels = { accepted: 'Accepted by Web3Forms', failed: 'Failed', pending: 'Unknown' };
    const rows = visibleLeads().map((lead) => [
      new Date(lead.created_at).toLocaleString('sv-SE'), // 2026-12-06 14:30:00, sorts correctly in spreadsheets
      lead.name, lead.email, lead.subject, lead.message,
      STATUS_LABELS[lead.status], emailLabels[lead.email_status], lead.email_error, lead.notes,
    ]);
    const csv = `﻿${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = el('a');
    link.href = url;
    link.download = `portfolio-messages-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------- Small helpers and wiring ---------- */
  function showMessage(id, text) {
    $(id).textContent = text;
    $(id).hidden = !text;
  }

  function bindEvents() {
    $('login-form').addEventListener('submit', onLogin);
    $('enroll-form').addEventListener('submit', (event) => submitCode(event, enrollFactorId, 'enroll-code', 'enroll-error'));
    $('verify-form').addEventListener('submit', (event) => submitCode(event, verifyFactorId, 'verify-code', 'verify-error'));
    document.querySelectorAll('[data-sign-out]').forEach((button) => button.addEventListener('click', signOut));

    $('refresh-button').addEventListener('click', loadLeads);
    $('export-button').addEventListener('click', exportCsv);
    ['search', 'filter-status', 'sort'].forEach((id) => $(id).addEventListener('input', renderList));

    $('detail-status').addEventListener('change', onStatusChange);
    $('save-notes').addEventListener('click', onSaveNotes);
    $('detail-notes').addEventListener('input', () => {
      notesDirty = true;
      $('notes-state').textContent = 'Unsaved changes';
    });
    $('delete-button').addEventListener('click', onDeleteClick);
    $('delete-dialog').addEventListener('close', onDeleteDialogClose);
    $('back-button').addEventListener('click', () => {
      document.querySelector('.inbox-grid').dataset.showing = 'list';
      document.querySelector(`.lead-row[data-id="${selectedId}"]`)?.focus();
    });

    // Any activity keeps the session alive; inactivity signs out
    ['pointerdown', 'keydown'].forEach((type) => document.addEventListener(type, () => {
      if (!$('account').hidden) startIdleTimer();
    }, { passive: true }));

    window.addEventListener('beforeunload', (event) => {
      if (notesDirty) event.preventDefault();
    });
  }
})();
