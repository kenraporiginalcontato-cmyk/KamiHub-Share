// KamiHub v1.5.0 — Salas Salvas, Favoritas & Amigos (Celular / Web)
// Armazenamento local em `kh.guest.savedRooms.1` com migração automática
// não-destrutiva de `kh.phone.rooms.1`. Construção de DOM 100% segura.

export const SAVED_ROOMS_KEY = 'kh.guest.savedRooms.1';
export const LEGACY_ROOMS_KEY = 'kh.phone.rooms.1';
export const MAX_SAVED_ROOMS = 20;

const SVG_NS = 'http://www.w3.org/2000/svg';
const VALID_AVATAR_RE = /^[a-z0-9_-]{1,32}$/i;
const UNSAFE_TEXT_RE = /[\u0000-\u001f\u007f-\u009f<>\u202a-\u202e\u2066-\u2069]/gu;

/**
 * Normaliza e valida código de sala de 6 caracteres alfanuméricos.
 * Retorna string maiúscula `[A-Z0-9]{6}` ou `''` quando inválido.
 */
export function sanitizeRoomCode(code) {
  if (typeof code !== 'string' && typeof code !== 'number') return '';
  const cleaned = String(code)
    .trim()
    .replace(/^#/, '')
    .replace(/[\s-]+/g, '')
    .toUpperCase();
  return /^[A-Z0-9]{6}$/.test(cleaned) ? cleaned : '';
}

function sanitizeText(raw, maxLen) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  const cleaned = String(raw)
    .replace(UNSAFE_TEXT_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(cleaned).slice(0, maxLen).join('');
}

function sanitizeAvatar(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().toLowerCase();
  return VALID_AVATAR_RE.test(trimmed) ? trimmed : '';
}

function sanitizeTimestamp(raw, fallback = 0) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? Math.floor(num) : fallback;
}

function normalizeEntry(raw, fallbackTs = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const code = sanitizeRoomCode(raw.code);
  if (!code) return null;
  return {
    code,
    label: sanitizeText(raw.label, 32),
    hostName: sanitizeText(raw.hostName, 24),
    avatarId: sanitizeAvatar(raw.avatarId),
    star: raw.star === true,
    lastVisitedAt: sanitizeTimestamp(raw.lastVisitedAt, fallbackTs),
  };
}

function sortAndCap(entries) {
  return entries
    .slice()
    .sort((a, b) => {
      const starDiff = Number(b.star === true) - Number(a.star === true);
      if (starDiff !== 0) return starDiff;
      const tsDiff = (b.lastVisitedAt || 0) - (a.lastVisitedAt || 0);
      if (tsDiff !== 0) return tsDiff;
      return a.code.localeCompare(b.code);
    })
    .slice(0, MAX_SAVED_ROOMS);
}

function normalizeList(list) {
  if (!Array.isArray(list)) return [];
  const byCode = new Map();
  for (const raw of list) {
    const entry = normalizeEntry(raw, 0);
    if (!entry) continue;
    const prev = byCode.get(entry.code);
    if (!prev) {
      byCode.set(entry.code, entry);
    } else {
      byCode.set(entry.code, {
        code: entry.code,
        label: entry.label || prev.label,
        hostName: entry.hostName || prev.hostName,
        avatarId: entry.avatarId || prev.avatarId,
        star: prev.star || entry.star,
        lastVisitedAt: Math.max(prev.lastVisitedAt, entry.lastVisitedAt),
      });
    }
  }
  return sortAndCap(Array.from(byCode.values()));
}

/**
 * Insere ou atualiza uma sala salva na lista sem mutar o array original.
 * Ordena por `star` desc, depois `lastVisitedAt` desc, e limita a 20 itens.
 */
export function upsertSavedRoom(list, entry) {
  const base = normalizeList(list);
  if (!entry || typeof entry !== 'object') return base;
  const code = sanitizeRoomCode(entry.code);
  if (!code) return base;

  const incomingLabel = entry.label !== undefined ? sanitizeText(entry.label, 32) : '';
  const incomingHost = entry.hostName !== undefined ? sanitizeText(entry.hostName, 24) : '';
  const incomingAvatar = entry.avatarId !== undefined ? sanitizeAvatar(entry.avatarId) : '';
  const hasExplicitStar = typeof entry.star === 'boolean';
  const hasExplicitTs =
    entry.lastVisitedAt !== undefined &&
    entry.lastVisitedAt !== null &&
    Number.isFinite(Number(entry.lastVisitedAt)) &&
    Number(entry.lastVisitedAt) >= 0;

  const idx = base.findIndex((item) => item.code === code);
  if (idx >= 0) {
    const existing = base[idx];
    const merged = {
      code,
      label: incomingLabel || existing.label,
      hostName: incomingHost || existing.hostName,
      avatarId: incomingAvatar || existing.avatarId,
      star: hasExplicitStar ? entry.star : existing.star,
      lastVisitedAt: hasExplicitTs
        ? Math.floor(Number(entry.lastVisitedAt))
        : existing.lastVisitedAt || Date.now(),
    };
    const next = base.slice();
    next[idx] = merged;
    return sortAndCap(next);
  }

  const created = {
    code,
    label: incomingLabel,
    hostName: incomingHost,
    avatarId: incomingAvatar,
    star: hasExplicitStar ? entry.star : false,
    lastVisitedAt: hasExplicitTs ? Math.floor(Number(entry.lastVisitedAt)) : Date.now(),
  };
  return sortAndCap([created, ...base]);
}

/**
 * Alterna o estado de favorito (`star`) de uma sala pelo código e reordena.
 */
export function toggleStarSavedRoom(list, code) {
  const base = normalizeList(list);
  const norm = sanitizeRoomCode(code);
  if (!norm) return base;
  let changed = false;
  const next = base.map((item) => {
    if (item.code !== norm) return { ...item };
    changed = true;
    return { ...item, star: !item.star };
  });
  return changed ? sortAndCap(next) : base;
}

/**
 * Renomeia o apelido de uma sala salva (sanitizado e limitado a 32 caracteres).
 */
export function renameSavedRoom(list, code, newLabel) {
  const base = normalizeList(list);
  const norm = sanitizeRoomCode(code);
  if (!norm) return base;
  const cleanLabel = sanitizeText(newLabel, 32);
  let changed = false;
  const next = base.map((item) => {
    if (item.code !== norm) return { ...item };
    changed = true;
    return { ...item, label: cleanLabel };
  });
  return changed ? sortAndCap(next) : base;
}

/**
 * Remove uma sala salva correspondente ao código informado.
 */
export function removeSavedRoom(list, code) {
  const base = normalizeList(list);
  const norm = sanitizeRoomCode(code);
  if (!norm) return base;
  return base.filter((item) => item.code !== norm);
}

/**
 * Mescla entradas legadas (`kh.phone.rooms.1`, formato `[{ code, star }]`)
 * sem duplicar códigos já presentes na lista atual.
 */
export function migrateLegacyRooms(currentList, legacyList) {
  const base = normalizeList(currentList);
  if (!Array.isArray(legacyList) || !legacyList.length) return base;
  const seen = new Set(base.map((item) => item.code));
  const merged = base.map((item) => ({ ...item }));

  for (const raw of legacyList) {
    if (!raw || typeof raw !== 'object') continue;
    const code = sanitizeRoomCode(raw.code);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    merged.push({
      code,
      label: sanitizeText(raw.label, 32),
      hostName: sanitizeText(raw.hostName, 24),
      avatarId: sanitizeAvatar(raw.avatarId),
      star: raw.star === true,
      lastVisitedAt: sanitizeTimestamp(raw.lastVisitedAt, 0),
    });
  }
  return sortAndCap(merged);
}

// -------------------- Armazenamento seguro --------------------

function readStorageJson(key) {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (raw === null || raw === undefined) return { exists: false, data: null };
    return { exists: true, data: JSON.parse(raw) };
  } catch {
    return { exists: false, data: null };
  }
}

function writeStorageJson(key, data) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

function loadRoomsWithMigration() {
  const saved = readStorageJson(SAVED_ROOMS_KEY);
  if (saved.exists && Array.isArray(saved.data)) {
    return normalizeList(saved.data);
  }
  const legacy = readStorageJson(LEGACY_ROOMS_KEY);
  if (legacy.exists && Array.isArray(legacy.data) && legacy.data.length) {
    // Migração apenas na primeira carga, mantendo `kh.phone.rooms.1` intacto.
    const migrated = migrateLegacyRooms([], legacy.data);
    writeStorageJson(SAVED_ROOMS_KEY, migrated);
    return migrated;
  }
  return [];
}

// -------------------- Ícone pixel 16-bit de fallback --------------------

const FALLBACK_PALETTES = [
  ['#68E1FD', '#1A3B6E', '#F5C84C'],
  ['#8CF5A2', '#1B4B36', '#FFE37A'],
  ['#FFB46B', '#5A2A1A', '#FFF4DC'],
  ['#FF88A8', '#521B3A', '#FFE37A'],
  ['#C5A3FF', '#352063', '#68E1FD'],
];

function createFallbackAvatar(code, starred) {
  let hash = 0;
  for (const ch of String(code || 'KH')) hash = (hash * 31 + ch.charCodeAt(0)) % FALLBACK_PALETTES.length;
  const [screen, body, accent] = FALLBACK_PALETTES[hash];

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'mc-avatar-fallback');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '26');
  svg.setAttribute('height', '26');
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('aria-hidden', 'true');

  // Mini monitor arcade 16-bit com estrela quando favorito
  const rects = [
    [2, 2, 12, 9, '#080B14'],
    [3, 3, 10, 7, body],
    [4, 4, 8, 5, screen],
    [5, 5, 2, 1, '#FFFFFF'],
    [6, 11, 4, 2, '#080B14'],
    [4, 13, 8, 2, '#080B14'],
    [5, 13, 6, 1, body],
  ];
  if (starred) {
    rects.push([10, 4, 2, 2, accent], [11, 3, 1, 1, '#FFFFFF']);
  } else {
    rects.push([9, 7, 2, 1, accent]);
  }
  for (const [x, y, w, h, fill] of rects) {
    const r = document.createElementNS(SVG_NS, 'rect');
    r.setAttribute('x', String(x));
    r.setAttribute('y', String(y));
    r.setAttribute('width', String(w));
    r.setAttribute('height', String(h));
    r.setAttribute('fill', fill);
    svg.appendChild(r);
  }
  return svg;
}

function buildAvatarNode(getAvatarElement, entry) {
  if (typeof getAvatarElement === 'function') {
    const targetId = entry.avatarId || '';
    if (targetId) {
      try {
        const el = getAvatarElement(targetId);
        if (el && typeof el === 'object' && typeof el.nodeType === 'number') {
          return el;
        }
      } catch {
        // Usa emblema 16-bit de fallback se o catálogo de avatares falhar.
      }
    }
  }
  return createFallbackAvatar(entry.code, entry.star);
}

// -------------------- Montagem da Interface --------------------

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function displayTitleForEntry(entry) {
  if (entry.label) return entry.label;
  if (entry.hostName) return entry.hostName;
  return `Sala ${entry.code}`;
}

/**
 * Monta a lista de Amigos & Salas Salvas abaixo do formulário de entrada
 * e o botão compacto "★ Salvar" dentro da sala ativa.
 */
export function mountMobileContacts({
  joinForm,
  sidePanel,
  topbarRight,
  getAvatarElement,
  onEnterRoom,
  showToast,
} = {}) {
  const abort = new AbortController();
  const { signal } = abort;

  let listAbort = null;
  let rooms = loadRoomsWithMigration();
  let editingCode = '';
  let currentRoom = { code: '', hostName: '', avatarId: '' };

  function persist() {
    writeStorageJson(SAVED_ROOMS_KEY, rooms);
  }

  function toast(msg) {
    if (typeof showToast === 'function' && msg) showToast(msg);
  }

  // ---- 1. Seção abaixo do formulário de entrada ----
  const targetJoinForm = joinForm || document.getElementById('guest-join-form');
  const existingSection = document.getElementById('guest-saved-rooms');
  if (existingSection) existingSection.remove();

  const section = el('section', 'mc-section');
  section.id = 'guest-saved-rooms';
  section.setAttribute('aria-labelledby', 'mc-heading');

  const head = el('div', 'mc-head');
  const heading = el('h2', 'mc-title', '★ Amigos & Salas Salvas');
  heading.id = 'mc-heading';

  const addToggle = el('button', 'mc-btn mc-add-toggle', '+ Salvar Sala');
  addToggle.type = 'button';
  addToggle.setAttribute('aria-expanded', 'false');
  addToggle.setAttribute('aria-controls', 'mc-add-form');
  head.append(heading, addToggle);

  const addForm = el('form', 'mc-add-form');
  addForm.id = 'mc-add-form';
  addForm.hidden = true;
  addForm.noValidate = true;

  const addFields = el('div', 'mc-add-fields');
  const codeInput = el('input', 'mc-input mc-code-input');
  codeInput.type = 'text';
  codeInput.maxLength = 6;
  codeInput.autocomplete = 'off';
  codeInput.autocapitalize = 'characters';
  codeInput.spellcheck = false;
  codeInput.placeholder = 'Código (ex.: AB12CD)';
  codeInput.setAttribute('aria-label', 'Código da sala de 6 caracteres');

  const labelInput = el('input', 'mc-input mc-label-input');
  labelInput.type = 'text';
  labelInput.maxLength = 32;
  labelInput.autocomplete = 'off';
  labelInput.placeholder = 'Apelido do amigo ou PC';
  labelInput.setAttribute('aria-label', 'Apelido do amigo ou PC');

  addFields.append(codeInput, labelInput);

  const addError = el('p', 'mc-form-err');
  addError.setAttribute('role', 'alert');
  addError.hidden = true;

  const addActions = el('div', 'mc-add-actions');
  const addSubmit = el('button', 'mc-btn mc-btn-primary', 'Salvar ★');
  addSubmit.type = 'submit';
  const addCancel = el('button', 'mc-btn', 'Cancelar');
  addCancel.type = 'button';
  addActions.append(addSubmit, addCancel);

  addForm.append(addFields, addError, addActions);

  const listEl = el('ul', 'mc-list');
  listEl.setAttribute('aria-label', 'Lista de amigos e salas salvas');

  const emptyEl = el(
    'p',
    'mc-empty',
    'Nenhuma sala salva ainda. Toque em "+ Salvar Sala" para guardar o PC de um amigo em 1 toque.',
  );

  section.append(head, addForm, listEl, emptyEl);

  if (targetJoinForm && targetJoinForm.parentNode) {
    targetJoinForm.after(section);
  } else {
    const fallbackParent =
      document.querySelector('#guest-join-view .guest-join-card') ||
      document.getElementById('guest-join-view');
    if (fallbackParent) fallbackParent.append(section);
  }

  function setAddFormOpen(open) {
    addForm.hidden = !open;
    addToggle.setAttribute('aria-expanded', String(open));
    addToggle.textContent = open ? 'Fechar' : '+ Salvar Sala';
    addError.hidden = true;
    addError.textContent = '';
    if (open) {
      codeInput.focus();
    } else {
      codeInput.value = '';
      labelInput.value = '';
    }
  }

  addToggle.addEventListener('click', () => {
    setAddFormOpen(addForm.hidden);
  }, { signal });

  addCancel.addEventListener('click', () => {
    setAddFormOpen(false);
    addToggle.focus();
  }, { signal });

  codeInput.addEventListener('input', () => {
    const filtered = codeInput.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
    if (codeInput.value !== filtered) codeInput.value = filtered;
    if (!addError.hidden) {
      addError.hidden = true;
      addError.textContent = '';
    }
  }, { signal });

  addForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = sanitizeRoomCode(codeInput.value);
    if (!code) {
      addError.textContent = 'Digite um código válido com 6 letras ou números.';
      addError.hidden = false;
      codeInput.focus();
      return;
    }
    const label = sanitizeText(labelInput.value, 32);
    rooms = upsertSavedRoom(rooms, {
      code,
      label,
      star: true,
      lastVisitedAt: Date.now(),
    });
    persist();
    setAddFormOpen(false);
    render();
    toast(`Sala ${label || code} salva nos favoritos ★`);
  }, { signal });

  // ---- 2. Botão compacto "★ Salvar" dentro da sala ativa ----
  const existingSaveBtn = document.getElementById('guest-save-room-btn');
  if (existingSaveBtn) existingSaveBtn.remove();

  const saveBtn = el('button', 'guest-btn guest-btn-xs mc-save-room-btn', '★ Salvar');
  saveBtn.id = 'guest-save-room-btn';
  saveBtn.type = 'button';
  saveBtn.hidden = true;
  saveBtn.setAttribute('aria-pressed', 'false');
  saveBtn.title = 'Salvar e favoritar esta sala';

  const targetTopbar = topbarRight || document.querySelector('.guest-topbar-right');
  const targetSidePanel = sidePanel || document.getElementById('guest-side-panel');
  if (targetTopbar) {
    targetTopbar.prepend(saveBtn);
  } else if (targetSidePanel) {
    const headRow = targetSidePanel.querySelector('.guest-section-head');
    if (headRow) headRow.append(saveBtn);
    else targetSidePanel.prepend(saveBtn);
  }

  function syncSaveButton() {
    const code = currentRoom.code;
    if (!code) {
      saveBtn.hidden = true;
      return;
    }
    const found = rooms.find((item) => item.code === code);
    const starred = Boolean(found?.star);
    saveBtn.hidden = false;
    saveBtn.classList.toggle('is-saved', starred);
    saveBtn.setAttribute('aria-pressed', String(starred));
    saveBtn.textContent = starred ? '★ Salva' : '★ Salvar';
    saveBtn.title = starred
      ? 'Sala favoritada (toque para remover estrela)'
      : 'Salvar e favoritar esta sala';
  }

  saveBtn.addEventListener('click', () => {
    const code = currentRoom.code;
    if (!code) return;
    const found = rooms.find((item) => item.code === code);
    if (found && found.star) {
      rooms = toggleStarSavedRoom(rooms, code);
      persist();
      render();
      toast(`Sala ${displayTitleForEntry(found)} removida dos favoritos.`);
      return;
    }
    rooms = upsertSavedRoom(rooms, {
      code,
      hostName: currentRoom.hostName,
      avatarId: currentRoom.avatarId,
      star: true,
      lastVisitedAt: Date.now(),
    });
    persist();
    render();
    const updated = rooms.find((item) => item.code === code);
    toast(`Sala ${displayTitleForEntry(updated || { code })} salva nos favoritos ★`);
  }, { signal });

  // ---- 3. Renderização da lista de cartões 16-bit ----
  function renderCard(entry, cardSignal) {
    const li = el('li', entry.star ? 'mc-card is-starred' : 'mc-card');
    li.dataset.code = entry.code;

    const mainRow = el('div', 'mc-card-row');

    const avatarWrap = el('span', 'mc-avatar');
    avatarWrap.append(buildAvatarNode(getAvatarElement, entry));

    const info = el('div', 'mc-info');
    const title = el('strong', 'mc-label', displayTitleForEntry(entry));
    const meta = el('div', 'mc-meta');
    const codeBadge = el('span', 'mc-code', entry.code);
    meta.append(codeBadge);

    if (
      entry.label &&
      entry.hostName &&
      entry.label.toLowerCase() !== entry.hostName.toLowerCase()
    ) {
      meta.append(el('span', 'mc-host', `Host: ${entry.hostName}`));
    }
    info.append(title, meta);

    const actions = el('div', 'mc-actions');

    const starBtn = el('button', entry.star ? 'mc-icon-btn mc-star-btn is-starred' : 'mc-icon-btn mc-star-btn', entry.star ? '★' : '☆');
    starBtn.type = 'button';
    starBtn.setAttribute('aria-pressed', String(entry.star));
    starBtn.setAttribute('aria-label', entry.star ? `Remover ${entry.code} dos favoritos` : `Favoritar sala ${entry.code}`);
    starBtn.title = entry.star ? 'Remover dos favoritos' : 'Favoritar';
    starBtn.addEventListener('click', () => {
      rooms = toggleStarSavedRoom(rooms, entry.code);
      persist();
      render();
    }, { signal: cardSignal });

    const enterBtn = el('button', 'mc-btn mc-btn-primary mc-enter-btn', 'Entrar');
    enterBtn.type = 'button';
    enterBtn.setAttribute('aria-label', `Entrar na sala ${displayTitleForEntry(entry)}`);
    enterBtn.addEventListener('click', () => {
      if (typeof onEnterRoom === 'function') {
        onEnterRoom(entry.code, entry.label || entry.hostName || '');
      }
    }, { signal: cardSignal });

    const renameBtn = el('button', 'mc-icon-btn mc-rename-btn', '✎');
    renameBtn.type = 'button';
    renameBtn.setAttribute('aria-label', `Renomear sala ${entry.code}`);
    renameBtn.setAttribute('aria-expanded', String(editingCode === entry.code));
    renameBtn.title = 'Renomear sala';

    const removeBtn = el('button', 'mc-icon-btn mc-remove-btn', '×');
    removeBtn.type = 'button';
    removeBtn.setAttribute('aria-label', `Remover sala ${entry.code}`);
    removeBtn.title = 'Remover da lista';
    removeBtn.addEventListener('click', () => {
      if (editingCode === entry.code) editingCode = '';
      rooms = removeSavedRoom(rooms, entry.code);
      persist();
      render();
      toast(`Sala ${entry.code} removida.`);
    }, { signal: cardSignal });

    actions.append(starBtn, enterBtn, renameBtn, removeBtn);
    mainRow.append(avatarWrap, info, actions);

    // Mini-formulário inline de renomear (sem window.prompt, compatível com Android WebView)
    const renameForm = el('form', 'mc-rename-row');
    renameForm.hidden = editingCode !== entry.code;
    renameForm.noValidate = true;

    const renameInput = el('input', 'mc-input mc-rename-input');
    renameInput.type = 'text';
    renameInput.maxLength = 32;
    renameInput.autocomplete = 'off';
    renameInput.placeholder = `Sala ${entry.code}`;
    renameInput.value = entry.label || '';
    renameInput.setAttribute('aria-label', `Novo apelido para a sala ${entry.code}`);

    const renameSave = el('button', 'mc-btn mc-btn-primary mc-rename-save', 'OK');
    renameSave.type = 'submit';
    const renameCancel = el('button', 'mc-btn mc-rename-cancel', 'Cancelar');
    renameCancel.type = 'button';

    renameForm.append(renameInput, renameSave, renameCancel);

    renameBtn.addEventListener('click', () => {
      editingCode = editingCode === entry.code ? '' : entry.code;
      render();
      if (editingCode === entry.code) {
        const activeInput = listEl.querySelector(`.mc-card[data-code="${entry.code}"] .mc-rename-input`);
        activeInput?.focus();
        activeInput?.select();
      }
    }, { signal: cardSignal });

    renameCancel.addEventListener('click', () => {
      editingCode = '';
      render();
    }, { signal: cardSignal });

    renameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        editingCode = '';
        render();
      }
    }, { signal: cardSignal });

    renameForm.addEventListener('submit', (e) => {
      e.preventDefault();
      rooms = renameSavedRoom(rooms, entry.code, renameInput.value);
      editingCode = '';
      persist();
      render();
      toast('Apelido atualizado!');
    }, { signal: cardSignal });

    li.append(mainRow, renameForm);
    return li;
  }

  function render() {
    listAbort?.abort();
    listAbort = new AbortController();
    const cardSignal = listAbort.signal;
    listEl.replaceChildren();
    emptyEl.hidden = rooms.length > 0;
    listEl.hidden = rooms.length === 0;
    for (const entry of rooms) {
      listEl.append(renderCard(entry, cardSignal));
    }
    syncSaveButton();
  }

  // ---- 4. API pública ----
  function recordVisit(entry = {}) {
    const code = sanitizeRoomCode(entry?.code);
    if (!code) return getSavedRooms();
    const hostName = sanitizeText(entry?.hostName, 24);
    const avatarId = sanitizeAvatar(entry?.avatarId);
    const label = entry?.label !== undefined ? sanitizeText(entry.label, 32) : undefined;
    const payload = {
      code,
      hostName,
      avatarId,
      lastVisitedAt: Date.now(),
    };
    if (label !== undefined && label !== '') payload.label = label;
    if (typeof entry?.star === 'boolean') payload.star = entry.star;

    rooms = upsertSavedRoom(rooms, payload);
    if (currentRoom.code === code) {
      if (hostName) currentRoom.hostName = hostName;
      if (avatarId) currentRoom.avatarId = avatarId;
    }
    persist();
    render();
    return getSavedRooms();
  }

  function setCurrentRoom(codeOrObj, hostName = '', avatarId = '') {
    let rawCode = codeOrObj;
    let rawHost = hostName;
    let rawAvatar = avatarId;
    if (codeOrObj && typeof codeOrObj === 'object') {
      rawCode = codeOrObj.code;
      rawHost = codeOrObj.hostName ?? '';
      rawAvatar = codeOrObj.avatarId ?? '';
    }
    const cleanCode = sanitizeRoomCode(rawCode);
    const cleanHost = sanitizeText(rawHost, 24);
    const cleanAvatar = sanitizeAvatar(rawAvatar);
    currentRoom = {
      code: cleanCode,
      hostName: cleanHost,
      avatarId: cleanAvatar,
    };

    if (cleanCode) {
      const existing = rooms.find((item) => item.code === cleanCode);
      if (existing && (cleanHost || cleanAvatar)) {
        rooms = upsertSavedRoom(rooms, {
          code: cleanCode,
          hostName: cleanHost || existing.hostName,
          avatarId: cleanAvatar || existing.avatarId,
          lastVisitedAt: existing.lastVisitedAt,
        });
        persist();
      }
    }
    render();
  }

  function getSavedRooms() {
    return rooms.map((item) => ({ ...item }));
  }

  function refresh() {
    rooms = loadRoomsWithMigration();
    render();
  }

  function destroy() {
    if (signal.aborted) return;
    listAbort?.abort();
    listAbort = null;
    abort.abort();
    section.remove();
    saveBtn.remove();
  }

  render();

  return {
    recordVisit,
    setCurrentRoom,
    getSavedRooms,
    refresh,
    destroy,
  };
}
