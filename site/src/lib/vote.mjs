import { pagesOrigin, reasons } from './feedback.mjs';

const storageKey = 'p95-feedback';
const endpoint = location.origin === pagesOrigin ? 'https://p95.qainsights.com/api/feedback' : '/api/feedback';
const thumbs = document.querySelectorAll('[data-vote]');
const editors = document.querySelectorAll('[data-edit-reason]');
const panel = document.createElement('div');
panel.className = 'vote-panel';
const status = document.createElement('span');
status.setAttribute('role', 'status');
const close = document.createElement('button');
close.type = 'button';
close.className = 'leader-icon-btn';
close.setAttribute('aria-label', 'Dismiss feedback');
close.textContent = '×';
const choices = document.createElement('div');
choices.setAttribute('role', 'group');
choices.setAttribute('aria-label', 'Optional reason');
panel.append(status, close, choices);

let busy = false;
let current;
let storageUnavailable = false;
let dismissal;
let trigger;

function cancelDismissal() {
  if (!dismissal) return;
  dismissal.onfinish = null;
  dismissal.cancel();
  dismissal = null;
}

function dismiss() {
  cancelDismissal();
  if (panel.contains(document.activeElement)) {
    trigger.focus({ preventScroll: true });
    trigger.dataset.dismissed = '';
  }
  panel.remove();
}

function scheduleDismissal() {
  const choosingReason = current.vote && !current.reason;
  dismissal = panel.animate({ opacity: [1, 0] }, {
    delay: choosingReason ? 8000 : 3000,
    duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220,
    easing: 'ease-out',
    fill: 'forwards',
  });
  dismissal.onfinish = dismiss;
  if (panel.querySelector(':focus-visible')) dismissal.pause();
}

close.addEventListener('click', dismiss);
panel.addEventListener('keydown', event => {
  if (event.key === 'Escape') dismiss();
});
panel.addEventListener('pointermove', () => {
  if (dismissal) dismissal.currentTime = 0;
});
panel.addEventListener('focusin', event => {
  if (event.target.matches(':focus-visible')) dismissal?.pause();
});
panel.addEventListener('focusout', () => {
  if (dismissal?.playState === 'paused') dismissal.play();
});

function restore() {
  try {
    if (!storageUnavailable) {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved?.id && (saved.vote === null || ['up', 'down'].includes(saved.vote))) return saved;
    }
  } catch {
    storageUnavailable = true;
  }
  // Only reuse memory when storage is disabled. Clearing storage must forget the old ID.
  if (storageUnavailable && current) return current;
  return { id: crypto.randomUUID(), vote: null };
}

function remember(response) {
  current = response;
  try {
    localStorage.setItem(storageKey, JSON.stringify(response));
  } catch {
    storageUnavailable = true;
  }
}

function sync() {
  current = restore();
  dismiss();
  updateThumbs();
}

function updateThumbs() {
  for (const thumb of thumbs) {
    thumb.setAttribute('aria-pressed', String(thumb.dataset.vote === current.vote));
  }
  for (const editor of editors) {
    const { feedback, board } = editor.closest('[data-feedback]').dataset;
    editor.hidden = !current.vote || current.section !== feedback || current.board !== board;
  }
}

function openPanel(group) {
  cancelDismissal();
  const anchor = group.closest('.section-head') ?? group;
  if (anchor.nextElementSibling !== panel) anchor.after(panel);
}

for (const editor of editors) {
  editor.addEventListener('click', () => {
    if (busy) return;
    const group = editor.closest('[data-feedback]');
    trigger = editor;
    openPanel(group);
    status.textContent = 'Edit feedback reason';
    showReasons(group);
    const selected = choices.querySelector('[aria-pressed="true"]');
    (selected ?? choices.querySelector('button'))?.focus();
  });
}

function showReasons(group) {
  choices.replaceChildren();
  if (!current.vote) return;
  choices.append('Why? (optional)');
  for (const label of reasons[current.vote]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.setAttribute('aria-pressed', String(label === current.reason));
    button.addEventListener('click', () => submit(group, { reason: label }));
    choices.append(button);
  }
}

function nextResponse(group, { vote, reason }) {
  const { id } = current;
  if (reason) {
    // Another tab may have changed the vote while this tab waited for the lock.
    if (!reasons[current.vote]?.includes(reason)) return null;
    return { ...current, reason: current.reason === reason ? null : reason };
  }
  if (vote === current.vote) return { id, vote: null };
  return { id, vote, section: group.dataset.feedback, board: group.dataset.board, reason: null };
}

async function save(group, action) {
  current = restore();
  const next = nextResponse(group, action);
  if (!next) return sync();
  // Persist the ID before sending so a retry targets the same row even if the response is lost.
  remember(current);
  if (action.vote) trigger = group.querySelector(`[data-vote="${action.vote}"]`);
  openPanel(group);
  status.textContent = 'Saving…';
  close.disabled = true;
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
      referrerPolicy: 'no-referrer',
      keepalive: true,
    });
    if (response.status !== 204) throw new Error('Vote not saved');
    remember(next);
    updateThumbs();
    status.textContent = 'Thanks! Vote saved. Select the same thumb to undo.';
    if (next.reason) status.textContent = 'Thanks! Vote and reason saved.';
    if (!next.vote) status.textContent = 'Vote removed.';
  } catch {
    status.textContent = 'Couldn’t save your change. Please try again.';
    return;
  } finally {
    close.disabled = false;
    const focused = choices.contains(document.activeElement) ? document.activeElement.textContent : null;
    showReasons(group);
    if (focused) Array.from(choices.children).find(button => button.textContent === focused)?.focus();
  }
  if (panel.isConnected) scheduleDismissal();
}

async function submit(group, action) {
  if (busy) return;
  busy = true;
  try {
    if (navigator.locks) await navigator.locks.request(storageKey, () => save(group, action));
    else await save(group, action);
  } finally {
    busy = false;
  }
}

for (const thumb of thumbs) {
  thumb.addEventListener('click', () => {
    thumb.dataset.dismissed = '';
    submit(thumb.closest('[data-feedback]'), thumb.dataset);
  });
  const positionTip = () => {
    delete thumb.dataset.dismissed;
    thumb.toggleAttribute('data-below', thumb.getBoundingClientRect().top < 110);
  };
  thumb.addEventListener('pointerenter', positionTip);
  thumb.addEventListener('focus', positionTip);
}
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    for (const thumb of thumbs) thumb.dataset.dismissed = '';
  }
});
window.addEventListener('storage', event => {
  if (event.key === storageKey || event.key === null) sync();
});
window.addEventListener('pageshow', sync);
sync();
