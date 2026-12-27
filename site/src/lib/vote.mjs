import { pagesOrigin, reasons } from './feedback.mjs';

const storageKey = 'p95-feedback';
const endpoint = location.origin === pagesOrigin ? 'https://p95.qainsights.com/api/feedback' : '/api/feedback';
const thumbs = document.querySelectorAll('[data-vote]');
const editors = document.querySelectorAll('[data-edit-reason]');
const panel = document.querySelector('#feedback-panel').content.firstElementChild;
const status = panel.querySelector('.notice strong');
const caption = panel.querySelector('.caption span');
const fold = panel.querySelector('.fold');
const question = panel.querySelector('.question span');
const choices = panel.querySelectorAll('.choices button');
const edit = panel.querySelector('.edit');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let busy = false;
let current;
let storageUnavailable = false;
let dismissal;
let foldTimer;
let trigger;
let group;

function cancelDismissal() {
  clearTimeout(foldTimer);
  if (!dismissal) return;
  dismissal.onfinish = null;
  dismissal.cancel();
  dismissal = null;
}

function dismiss(animate = false) {
  if (!group) return;
  cancelDismissal();
  if (panel.contains(document.activeElement)) {
    trigger.focus({ preventScroll: true });
    trigger.dataset.dismissed = '';
  }
  group.removeAttribute('data-open');
  group = null;
  if (animate && panel.isConnected && !reducedMotion.matches) {
    panel.inert = true;
    scheduleDismissal(0);
  } else {
    panel.remove();
  }
}

function scheduleDismissal(delay) {
  dismissal = panel.animate([
    { opacity: 1, transform: 'none' },
    { opacity: 0, transform: 'translateY(var(--shift)) scale(.97)' },
  ], {
    delay,
    duration: reducedMotion.matches ? 0 : 240,
    easing: 'ease',
    fill: 'forwards',
  });
  dismissal.id = 'dismiss-feedback';
  dismissal.onfinish = () => {
    if (group) dismiss();
    else panel.remove();
  };
  if (panel.querySelector(':focus-visible')) dismissal.pause();
}

function positionPanel() {
  if (!group) return;
  const { top, bottom, right } = group.getBoundingClientRect();
  const below = window.innerHeight - bottom;
  // Reserve room for the expanded grid so folding never changes sides.
  const above = below < 300 && top > below;
  panel.classList.toggle('above', above);
  panel.style.maxWidth = (right - 10) + 'px';
  panel.style.maxHeight = Math.max(0, (above ? top : below) - 20) + 'px';
}

function open(button) {
  const anchor = button.closest('[data-feedback]');
  if (group !== anchor) {
    dismiss();
    panel.remove();
  }
  cancelDismissal();
  panel.inert = false;
  trigger = button;
  group = anchor;
  group.dataset.open = '';
  positionPanel();
}

function compact(value) {
  panel.classList.toggle('compact', value);
  fold.inert = value;
  fold.setAttribute('aria-hidden', String(value));
  edit.hidden = !value || !caption.textContent;
}

function show(state) {
  const { vote, reason } = current;
  panel.dataset.tone = vote;
  panel.classList.toggle('removed', !vote);
  panel.classList.toggle('error', state === 'error');
  panel.classList.toggle('pending', state === 'pending');
  status.textContent = {
    editing: 'Edit your reason',
    error: 'Couldn’t save your change. Please try again.',
    pending: 'Saving…',
    saved: reason ? 'Feedback saved' : 'Vote saved',
    removed: 'Vote removed',
  }[state];
  question.textContent = vote === 'up' ? 'What helped?' : 'What could be better?';
  caption.textContent = '';
  for (const button of choices) {
    button.hidden = button.dataset.for !== vote;
    button.setAttribute('aria-pressed', String(button.value === reason));
    if (button.value === reason && state === 'saved') caption.textContent = button.textContent.trim();
  }
  compact(!vote || state === 'pending');
  if (!panel.isConnected) group.append(panel);
  if (state === 'editing') {
    const selected = panel.querySelector('.choices [aria-pressed="true"]');
    const target = selected ?? panel.querySelector('.choices button:not([hidden])');
    target.focus({ preventScroll: true });
    // Wait for the grid to unfold before scrolling the panel to a lower row.
    Promise.allSettled(fold.getAnimations().map(animation => animation.finished)).then(() => {
      if (target === document.activeElement) target.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    });
    return;
  }
  if (state === 'error' || state === 'pending') return;
  if (reason) {
    // Keep the selected card visible briefly before folding it into the receipt.
    foldTimer = setTimeout(() => {
      const keyboard = fold.querySelector(':focus-visible');
      compact(true);
      if (keyboard) edit.focus({ preventScroll: true });
    }, reducedMotion.matches ? 0 : 460);
  }
  scheduleDismissal(vote && !reason ? 8000 : 3000);
}

function editReason(button) {
  if (busy) return;
  open(button);
  show('editing');
}

for (const editor of editors) {
  editor.addEventListener('click', () => editReason(editor));
}
edit.addEventListener('click', () => editReason(trigger));
for (const button of choices) {
  button.addEventListener('click', () => submit({ reason: button.value }));
}
panel.querySelector('.close').addEventListener('click', () => dismiss(true));
function dismissOutside(event) {
  if (group && !group.contains(event.target)) dismiss(true);
}
document.addEventListener('pointerdown', dismissOutside);
document.addEventListener('focusin', dismissOutside);
window.addEventListener('resize', positionPanel);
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

async function save(anchor, action) {
  current = restore();
  const next = nextResponse(anchor, action);
  if (!next) return sync();
  // Persist the ID before sending so a retry targets the same row even if the response is lost.
  remember(current);
  const pending = setTimeout(() => {
    if (group && action.vote) show('pending');
  }, 300);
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
  } catch {
    if (group) show('error');
    return;
  } finally {
    clearTimeout(pending);
  }
  // Closing the panel while the request was in flight should keep it closed.
  if (!group) return;
  show(next.vote ? 'saved' : 'removed');
}

async function submit(action) {
  if (busy) return;
  busy = true;
  cancelDismissal();
  const anchor = group;
  try {
    if (navigator.locks) await navigator.locks.request(storageKey, () => save(anchor, action));
    else await save(anchor, action);
  } finally {
    busy = false;
  }
}

for (const thumb of thumbs) {
  thumb.addEventListener('click', () => {
    if (busy) return;
    thumb.dataset.dismissed = '';
    open(thumb);
    submit(thumb.dataset);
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
    dismiss(true);
    for (const thumb of thumbs) thumb.dataset.dismissed = '';
  }
});
window.addEventListener('storage', event => {
  if (event.key === storageKey || event.key === null) sync();
});
window.addEventListener('pageshow', sync);
sync();
