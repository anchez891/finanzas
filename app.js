/* =========================================================
   ANCHEZ — Aplicación Web de Finanzas Personales
   Lógica principal en JavaScript moderno (ES6+)
   Persistencia total en localStorage + Chart.js + API BCV
   ========================================================= */

(() => {
  'use strict';

  /* -------------------------------------------------------
     Constantes de almacenamiento y categorías
     ------------------------------------------------------- */
  const STORAGE_KEYS = {
    movements: 'anchez_movements',
    theme: 'anchez_theme',
    currency: 'anchez_currency',
    bcv: 'anchez_bcv'
  };

  const BCV_API_URL = 'https://ve.dolarapi.com/v1/dolares/oficial';
  const DEFAULT_BCV_RATE = 50; // Valor inicial de respaldo si nunca hubo conexión

  const CATEGORIES = {
    income: ['Sueldo', 'Ventas', 'Otros ingresos'],
    expense: [
      'Comida',
      'Compra',
      'Servicios',
      'Transporte',
      'Gasolina',
      'Salud',
      'Ahorro',
      'Entretenimiento',
      'Gastos tontos',
      'Otros'
    ]
  };

  const CATEGORY_COLORS = [
    '#00E5FF',
    '#007BFF',
    '#10B981',
    '#F59E0B',
    '#F43F5E',
    '#8B5CF6',
    '#06B6D4',
    '#EC4899',
    '#84CC16',
    '#64748B'
  ];

  const MONTH_NAMES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  /* -------------------------------------------------------
     Estado en memoria
     ------------------------------------------------------- */
  const state = {
    activePanel: 'dashboard',
    theme: 'dark',
    dashCurrency: 'USD',
    movements: [],
    bcv: {
      rate: DEFAULT_BCV_RATE,
      updatedAt: null,
      source: 'default', // 'api' | 'manual' | 'default'
      offlineWarning: false
    },
    deletingId: null,
    charts: {
      categories: null,
      monthly: null
    },
    deferredInstallPrompt: null
  };

  /* -------------------------------------------------------
     Utilidades generales
     ------------------------------------------------------- */
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => document.querySelectorAll(selector);

  function safeParseJSON(raw, fallback) {
    try {
      const parsed = JSON.parse(raw);
      return parsed !== null && parsed !== undefined ? parsed : fallback;
    } catch {
      return fallback;
    }
  }

  function escapeHTML(str = '') {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return `mov_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function formatUSD(value) {
    const num = Number(value) || 0;
    const sign = num < 0 ? '-' : '';
    return `${sign}$${Math.abs(num).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  }

  function formatVES(value) {
    const num = Number(value) || 0;
    const sign = num < 0 ? '-' : '';
    return `${sign}${Math.abs(num).toLocaleString('es-VE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })} Bs`;
  }

  function formatCurrency(value, currency) {
    return currency === 'VES' ? formatVES(value) : formatUSD(value);
  }

  function formatDateDisplay(isoDate) {
    if (!isoDate) return '—';
    const [y, m, d] = isoDate.split('-');
    if (!y || !m || !d) return isoDate;
    return `${d}/${m}/${y}`;
  }

  function formatDateTimeDisplay(isoString) {
    if (!isoString) return 'Sin registro aún';
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString('es-VE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function formatRate(rate) {
    const num = Number(rate) || 0;
    return `${num.toLocaleString('es-VE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4
    })} Bs/$`;
  }

  function roundMoney(num) {
    return Math.round((Number(num) + Number.EPSILON) * 100) / 100;
  }

  function computeEquivalents(amount, currency, rate) {
    const safeRate = Number(rate) > 0 ? Number(rate) : DEFAULT_BCV_RATE;
    const safeAmount = Number(amount) || 0;
    if (currency === 'USD') {
      return {
        amountUSD: roundMoney(safeAmount),
        amountVES: roundMoney(safeAmount * safeRate)
      };
    }
    return {
      amountUSD: roundMoney(safeAmount / safeRate),
      amountVES: roundMoney(safeAmount)
    };
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  /* -------------------------------------------------------
     Notificaciones Toast
     ------------------------------------------------------- */
  function showToast(message, type = 'success') {
    const container = $('#toast-container');
    if (!container) return;

    const styles = {
      success: {
        bg: 'border-emerald-500/40 bg-slate-900/95 text-emerald-300',
        lightBg: 'border-emerald-500/40 bg-white text-emerald-700',
        icon: 'check-circle-2'
      },
      error: {
        bg: 'border-rose-500/40 bg-slate-900/95 text-rose-300',
        lightBg: 'border-rose-500/40 bg-white text-rose-700',
        icon: 'alert-circle'
      },
      info: {
        bg: 'border-cyan-500/40 bg-slate-900/95 text-cyan-300',
        lightBg: 'border-cyan-500/40 bg-white text-cyan-700',
        icon: 'info'
      },
      warning: {
        bg: 'border-amber-500/40 bg-slate-900/95 text-amber-300',
        lightBg: 'border-amber-500/40 bg-white text-amber-700',
        icon: 'alert-triangle'
      }
    };

    const cfg = styles[type] || styles.info;
    const tone = state.theme === 'light' ? cfg.lightBg : cfg.bg;

    const el = document.createElement('div');
    el.className = `toast-item pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-xl border text-sm font-medium ${tone}`;
    el.innerHTML = `
      <i data-lucide="${cfg.icon}" class="w-4 h-4 shrink-0"></i>
      <span class="flex-1 leading-snug">${escapeHTML(message)}</span>
    `;

    container.appendChild(el);
    refreshIcons();

    setTimeout(() => {
      el.classList.add('removing');
      setTimeout(() => el.remove(), 240);
    }, 3100);
  }

  /* -------------------------------------------------------
     Persistencia (localStorage)
     ------------------------------------------------------- */
  function loadState() {
    const savedTheme = localStorage.getItem(STORAGE_KEYS.theme);
    state.theme = savedTheme === 'light' ? 'light' : 'dark';

    const savedCurrency = localStorage.getItem(STORAGE_KEYS.currency);
    state.dashCurrency = savedCurrency === 'VES' ? 'VES' : 'USD';

    const savedMovements = safeParseJSON(localStorage.getItem(STORAGE_KEYS.movements), []);
    state.movements = Array.isArray(savedMovements) ? savedMovements : [];

    const savedBcv = safeParseJSON(localStorage.getItem(STORAGE_KEYS.bcv), null);
    if (savedBcv && Number(savedBcv.rate) > 0) {
      state.bcv = {
        rate: Number(savedBcv.rate),
        updatedAt: savedBcv.updatedAt || null,
        source: savedBcv.source || 'api',
        offlineWarning: false
      };
    }
  }

  function saveMovements() {
    localStorage.setItem(STORAGE_KEYS.movements, JSON.stringify(state.movements));
  }

  function saveTheme() {
    localStorage.setItem(STORAGE_KEYS.theme, state.theme);
  }

  function saveDashCurrency() {
    localStorage.setItem(STORAGE_KEYS.currency, state.dashCurrency);
  }

  function saveBCV() {
    localStorage.setItem(
      STORAGE_KEYS.bcv,
      JSON.stringify({
        rate: state.bcv.rate,
        updatedAt: state.bcv.updatedAt,
        source: state.bcv.source
      })
    );
  }

  /* -------------------------------------------------------
     Tema Claro / Oscuro
     ------------------------------------------------------- */
  function applyTheme(theme) {
    state.theme = theme === 'light' ? 'light' : 'dark';
    const root = document.documentElement;
    if (state.theme === 'light') {
      root.classList.remove('dark');
      root.classList.add('light');
    } else {
      root.classList.remove('light');
      root.classList.add('dark');
    }

    const metaTheme = $('#meta-theme-color');
    if (metaTheme) {
      metaTheme.setAttribute('content', state.theme === 'light' ? '#F8FAFC' : '#0A0F1C');
    }

    const label = $('#sidebar-theme-label');
    const icon = $('#sidebar-theme-icon');
    if (label) label.textContent = state.theme === 'light' ? 'Modo claro' : 'Modo oscuro';
    if (icon) icon.setAttribute('data-lucide', state.theme === 'light' ? 'sun' : 'moon');

    saveTheme();
    refreshIcons();

    // Redibujar gráficas si el dashboard está visible para actualizar colores de texto/ejes
    if (state.activePanel === 'dashboard') {
      renderDashboardCharts();
    }
  }

  function toggleTheme() {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  }

  /* -------------------------------------------------------
     Navegación (Barra lateral y Drawer móvil)
     ------------------------------------------------------- */
  function openSidebar() {
    $('#sidebar')?.classList.remove('-translate-x-full');
    $('#sidebar-overlay')?.classList.remove('hidden');
  }

  function closeSidebar() {
    $('#sidebar')?.classList.add('-translate-x-full');
    $('#sidebar-overlay')?.classList.add('hidden');
  }

  function switchPanel(panelName) {
    const validPanels = ['register', 'movements', 'dashboard', 'converter'];
    if (!validPanels.includes(panelName)) return;

    state.activePanel = panelName;

    validPanels.forEach((name) => {
      const el = $(`#panel-${name}`);
      if (el) el.classList.toggle('hidden', name !== panelName);
    });

    $$('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.nav === panelName);
    });

    closeSidebar();

    // Renderizar datos actualizados del panel seleccionado
    if (panelName === 'register') {
      updateRegisterStats();
      updateRegisterEquivalentPreview();
    } else if (panelName === 'movements') {
      renderMovements();
    } else if (panelName === 'dashboard') {
      renderDashboard();
    } else if (panelName === 'converter') {
      renderConverterUI();
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* -------------------------------------------------------
     Panel 1: Registrar Ingresos y Egresos
     ------------------------------------------------------- */
  function populateCategorySelect(selectEl, type, selectedValue = '') {
    if (!selectEl) return;
    const list = CATEGORIES[type] || CATEGORIES.expense;
    selectEl.innerHTML = list
      .map((cat) => `<option value="${escapeHTML(cat)}">${escapeHTML(cat)}</option>`)
      .join('');
    if (selectedValue && list.includes(selectedValue)) {
      selectEl.value = selectedValue;
    }
  }

  function setRegisterType(type) {
    const input = $('#reg-type');
    if (input) input.value = type;

    $$('[data-reg-type]').forEach((btn) => {
      btn.classList.remove('active-income', 'active-expense');
      if (btn.dataset.regType === type) {
        btn.classList.add(type === 'income' ? 'active-income' : 'active-expense');
      }
    });

    populateCategorySelect($('#reg-category'), type);
  }

  function setRegisterCurrency(currency) {
    const input = $('#reg-currency');
    if (input) input.value = currency;

    $$('[data-reg-currency]').forEach((btn) => {
      btn.classList.toggle('active-brand', btn.dataset.regCurrency === currency);
    });

    const symbol = $('#reg-currency-symbol');
    if (symbol) symbol.textContent = currency === 'VES' ? 'Bs' : '$';

    updateRegisterEquivalentPreview();
  }

  function updateRegisterEquivalentPreview() {
    const amount = parseFloat($('#reg-amount')?.value) || 0;
    const currency = $('#reg-currency')?.value || 'USD';
    const preview = $('#reg-equivalent-preview');
    if (!preview) return;

    const eq = computeEquivalents(amount, currency, state.bcv.rate);
    preview.textContent = currency === 'USD' ? formatVES(eq.amountVES) : formatUSD(eq.amountUSD);
  }

  function updateRegisterStats() {
    const countEl = $('#reg-stat-count');
    const rateEl = $('#reg-stat-rate');
    const balEl = $('#reg-stat-balance');

    if (countEl) countEl.textContent = String(state.movements.length);
    if (rateEl) rateEl.textContent = formatRate(state.bcv.rate);

    const balanceUSD = state.movements.reduce((acc, mov) => {
      const val = Number(mov.amountUSD) || 0;
      return mov.type === 'income' ? acc + val : acc - val;
    }, 0);

    if (balEl) {
      balEl.textContent = formatCurrency(
        state.dashCurrency === 'VES' ? balanceUSD * state.bcv.rate : balanceUSD,
        state.dashCurrency
      );
      balEl.className = `text-sm font-bold tabular-nums ${
        balanceUSD >= 0 ? 'text-emerald-400' : 'text-rose-400'
      }`;
    }
  }

  function resetRegisterForm() {
    const form = $('#register-form');
    if (form) form.reset();
    setRegisterType('income');
    setRegisterCurrency('USD');
    const dateEl = $('#reg-date');
    if (dateEl) dateEl.value = getTodayISO();
    $('#reg-amount-error')?.classList.add('hidden');
    updateRegisterEquivalentPreview();
  }

  function handleRegisterSubmit(event) {
    event.preventDefault();

    const type = $('#reg-type').value;
    const currency = $('#reg-currency').value;
    const amountRaw = parseFloat($('#reg-amount').value);
    const category = $('#reg-category').value;
    const date = $('#reg-date').value || getTodayISO();
    const description = ($('#reg-description').value || '').trim();
    const errorEl = $('#reg-amount-error');

    if (!Number.isFinite(amountRaw) || amountRaw <= 0) {
      errorEl?.classList.remove('hidden');
      $('#reg-amount')?.focus();
      showToast('Ingresa un monto válido mayor a 0.', 'error');
      return;
    }
    errorEl?.classList.add('hidden');

    const rateUsed = Number(state.bcv.rate) > 0 ? Number(state.bcv.rate) : DEFAULT_BCV_RATE;
    const equivalents = computeEquivalents(amountRaw, currency, rateUsed);

    const movement = {
      id: generateId(),
      type,
      currency,
      amountOriginal: roundMoney(amountRaw),
      amountUSD: equivalents.amountUSD,
      amountVES: equivalents.amountVES,
      rateUsed: Number(rateUsed.toFixed(4)),
      category,
      description,
      date,
      createdAt: new Date().toISOString()
    };

    state.movements.unshift(movement);
    saveMovements();

    showToast(
      `${type === 'income' ? 'Ingreso' : 'Egreso'} de ${formatCurrency(movement.amountOriginal, currency)} guardado.`,
      'success'
    );

    // Limpiar campos rápidos conservando el tipo/moneda actual para agilizar registros seguidos
    $('#reg-amount').value = '';
    $('#reg-description').value = '';
    $('#reg-date').value = getTodayISO();
    updateRegisterEquivalentPreview();
    updateRegisterStats();
  }

  /* -------------------------------------------------------
     Panel 2: Movimientos (Buscar, Filtrar, Editar, Eliminar)
     ------------------------------------------------------- */
  function populateFilterCategories() {
    const select = $('#filter-category');
    if (!select) return;
    const allCats = [...CATEGORIES.income, ...CATEGORIES.expense];
    select.innerHTML =
      `<option value="all">Todas</option>` +
      allCats.map((c) => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
  }

  function getFilteredMovements() {
    const search = ($('#filter-search')?.value || '').trim().toLowerCase();
    const type = $('#filter-type')?.value || 'all';
    const currency = $('#filter-currency')?.value || 'all';
    const category = $('#filter-category')?.value || 'all';
    const from = $('#filter-date-from')?.value || '';
    const to = $('#filter-date-to')?.value || '';

    return state.movements
      .filter((m) => {
        if (type !== 'all' && m.type !== type) return false;
        if (currency !== 'all' && m.currency !== currency) return false;
        if (category !== 'all' && m.category !== category) return false;
        if (from && m.date < from) return false;
        if (to && m.date > to) return false;

        if (search) {
          const haystack = [
            m.description || '',
            m.category || '',
            String(m.amountOriginal),
            String(m.amountUSD),
            String(m.amountVES)
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(search)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
  }

  function renderMovements() {
    const list = getFilteredMovements();
    const tbody = $('#movements-table-body');
    const cardsList = $('#movements-cards-list');
    const emptyEl = $('#movements-empty');
    const badge = $('#movements-count-badge');

    if (badge) {
      badge.textContent = `${list.length} ${list.length === 1 ? 'registro' : 'registros'}`;
    }

    if (list.length === 0) {
      if (tbody) tbody.innerHTML = '';
      if (cardsList) cardsList.innerHTML = '';
      emptyEl?.classList.remove('hidden');
      refreshIcons();
      return;
    }

    emptyEl?.classList.add('hidden');

    // Tabla Desktop
    if (tbody) {
      tbody.innerHTML = list
        .map((m) => {
          const isIncome = m.type === 'income';
          const amountColor = isIncome ? 'text-emerald-400' : 'text-rose-400';
          const sign = isIncome ? '+' : '-';
          const origStr = `${sign}${formatCurrency(m.amountOriginal, m.currency)}`;
          const eqStr = m.currency === 'USD' ? formatVES(m.amountVES) : formatUSD(m.amountUSD);
          const desc = m.description ? escapeHTML(m.description) : '<span class="text-subtle-theme italic">Sin nota</span>';
          const badgeClass = isIncome
            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
            : 'bg-rose-500/15 text-rose-400 border-rose-500/30';

          return `
            <tr class="hover:bg-slate-500/5 transition">
              <td class="py-3.5 px-4 whitespace-nowrap text-xs font-medium text-muted-theme tabular-nums">${formatDateDisplay(m.date)}</td>
              <td class="py-3.5 px-4 whitespace-nowrap">
                <span class="inline-flex items-center px-2.5 py-1 rounded-lg border text-xs font-semibold ${badgeClass}">
                  ${escapeHTML(m.category)}
                </span>
              </td>
              <td class="py-3.5 px-4 max-w-xs truncate text-sm">${desc}</td>
              <td class="py-3.5 px-4 text-right whitespace-nowrap font-bold tabular-nums ${amountColor}">${origStr}</td>
              <td class="py-3.5 px-4 text-right whitespace-nowrap text-xs text-muted-theme tabular-nums">
                <div>${eqStr}</div>
                <div class="text-[10px] text-subtle-theme">BCV ${Number(m.rateUsed || 0).toFixed(2)}</div>
              </td>
              <td class="py-3.5 px-4 text-right whitespace-nowrap">
                <div class="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    data-edit-id="${escapeHTML(m.id)}"
                    class="p-2 rounded-lg btn-secondary text-cyan-400"
                    title="Editar"
                    aria-label="Editar movimiento"
                  >
                    <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
                  </button>
                  <button
                    type="button"
                    data-delete-id="${escapeHTML(m.id)}"
                    class="p-2 rounded-lg btn-secondary text-rose-400"
                    title="Eliminar"
                    aria-label="Eliminar movimiento"
                  >
                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                  </button>
                </div>
              </td>
            </tr>
          `;
        })
        .join('');
    }

    // Tarjetas compactas para Móvil
    if (cardsList) {
      cardsList.innerHTML = list
        .map((m) => {
          const isIncome = m.type === 'income';
          const amountColor = isIncome ? 'text-emerald-400' : 'text-rose-400';
          const iconBg = isIncome ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400';
          const iconName = isIncome ? 'arrow-down-left' : 'arrow-up-right';
          const sign = isIncome ? '+' : '-';
          const origStr = `${sign}${formatCurrency(m.amountOriginal, m.currency)}`;
          const eqStr = m.currency === 'USD' ? formatVES(m.amountVES) : formatUSD(m.amountUSD);

          return `
            <article class="app-card rounded-2xl p-4 space-y-3">
              <div class="flex items-start justify-between gap-3">
                <div class="flex items-start gap-3 min-w-0">
                  <div class="w-9 h-9 rounded-xl ${iconBg} flex items-center justify-center shrink-0 mt-0.5">
                    <i data-lucide="${iconName}" class="w-4 h-4"></i>
                  </div>
                  <div class="min-w-0">
                    <p class="text-sm font-bold truncate">${escapeHTML(m.category)}</p>
                    <p class="text-xs text-muted-theme truncate">${m.description ? escapeHTML(m.description) : 'Sin nota'}</p>
                    <p class="text-[11px] text-subtle-theme mt-0.5 tabular-nums">${formatDateDisplay(m.date)} · Tasa ${Number(m.rateUsed || 0).toFixed(2)}</p>
                  </div>
                </div>
                <div class="text-right shrink-0">
                  <p class="text-sm font-extrabold tabular-nums ${amountColor}">${origStr}</p>
                  <p class="text-[11px] text-muted-theme tabular-nums">${eqStr}</p>
                </div>
              </div>
              <div class="flex items-center justify-end gap-2 pt-2 border-t border-theme">
                <button
                  type="button"
                  data-edit-id="${escapeHTML(m.id)}"
                  class="btn-secondary flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-cyan-400"
                >
                  <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
                  Editar
                </button>
                <button
                  type="button"
                  data-delete-id="${escapeHTML(m.id)}"
                  class="btn-secondary flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-400"
                >
                  <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                  Eliminar
                </button>
              </div>
            </article>
          `;
        })
        .join('');
    }

    refreshIcons();
  }

  function clearFilters() {
    if ($('#filter-search')) $('#filter-search').value = '';
    if ($('#filter-type')) $('#filter-type').value = 'all';
    if ($('#filter-currency')) $('#filter-currency').value = 'all';
    if ($('#filter-category')) $('#filter-category').value = 'all';
    if ($('#filter-date-from')) $('#filter-date-from').value = '';
    if ($('#filter-date-to')) $('#filter-date-to').value = '';
    renderMovements();
  }

  /* -------------------------------------------------------
     Modales: Editar y Eliminar
     ------------------------------------------------------- */
  function openEditModal(id) {
    const mov = state.movements.find((m) => m.id === id);
    if (!mov) return;

    $('#edit-id').value = mov.id;
    $('#edit-type').value = mov.type;
    $('#edit-currency').value = mov.currency;
    $('#edit-amount').value = mov.amountOriginal;
    $('#edit-date').value = mov.date;
    $('#edit-description').value = mov.description || '';
    $('#edit-use-current-rate').checked = false;
    $('#edit-current-rate-label').textContent = formatRate(state.bcv.rate);

    populateCategorySelect($('#edit-category'), mov.type, mov.category);

    $('#edit-modal').classList.remove('hidden');
    refreshIcons();
  }

  function closeEditModal() {
    $('#edit-modal')?.classList.add('hidden');
  }

  function handleEditSubmit(event) {
    event.preventDefault();

    const id = $('#edit-id').value;
    const idx = state.movements.findIndex((m) => m.id === id);
    if (idx === -1) return;

    const existing = state.movements[idx];
    const type = $('#edit-type').value;
    const currency = $('#edit-currency').value;
    const amountRaw = parseFloat($('#edit-amount').value);
    const date = $('#edit-date').value || existing.date;
    const category = $('#edit-category').value;
    const description = ($('#edit-description').value || '').trim();
    const useCurrentRate = $('#edit-use-current-rate').checked;

    if (!Number.isFinite(amountRaw) || amountRaw <= 0) {
      showToast('El monto debe ser mayor a 0.', 'error');
      return;
    }

    const rateUsed = useCurrentRate ? Number(state.bcv.rate) : Number(existing.rateUsed) || Number(state.bcv.rate);
    const eq = computeEquivalents(amountRaw, currency, rateUsed);

    state.movements[idx] = {
      ...existing,
      type,
      currency,
      amountOriginal: roundMoney(amountRaw),
      amountUSD: eq.amountUSD,
      amountVES: eq.amountVES,
      rateUsed: Number(rateUsed.toFixed(4)),
      category,
      description,
      date
    };

    saveMovements();
    closeEditModal();
    renderMovements();
    if (state.activePanel === 'dashboard') renderDashboard();
    showToast('Movimiento actualizado correctamente.', 'success');
  }

  function openDeleteModal(id) {
    const mov = state.movements.find((m) => m.id === id);
    if (!mov) return;
    state.deletingId = id;
    const desc = $('#delete-modal-desc');
    if (desc) {
      desc.textContent = `Se eliminará "${mov.category}" por ${formatCurrency(mov.amountOriginal, mov.currency)} del ${formatDateDisplay(mov.date)}.`;
    }
    $('#delete-modal')?.classList.remove('hidden');
    refreshIcons();
  }

  function closeDeleteModal() {
    state.deletingId = null;
    $('#delete-modal')?.classList.add('hidden');
  }

  function confirmDelete() {
    if (!state.deletingId) return;
    state.movements = state.movements.filter((m) => m.id !== state.deletingId);
    saveMovements();
    closeDeleteModal();
    renderMovements();
    if (state.activePanel === 'dashboard') renderDashboard();
    showToast('Movimiento eliminado.', 'info');
  }

  /* -------------------------------------------------------
     Panel 3: Dashboard (KPIs, Chart.js, últimos 5)
     ------------------------------------------------------- */
  function setDashboardCurrency(currency) {
    state.dashCurrency = currency === 'VES' ? 'VES' : 'USD';
    saveDashCurrency();
    $$('[data-dash-currency]').forEach((btn) => {
      btn.classList.toggle('active-brand', btn.dataset.dashCurrency === state.dashCurrency);
    });
    renderDashboard();
  }

  function getMovementValueInDashCurrency(mov) {
    return state.dashCurrency === 'VES' ? Number(mov.amountVES) || 0 : Number(mov.amountUSD) || 0;
  }

  function renderDashboard() {
    const cur = state.dashCurrency;
    const now = new Date();
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const currentMonthName = `${MONTH_NAMES[now.getMonth()]} ${now.getFullYear()}`;

    let balance = 0;
    let monthIncome = 0;
    let monthExpense = 0;

    state.movements.forEach((m) => {
      const val = getMovementValueInDashCurrency(m);
      if (m.type === 'income') {
        balance += val;
        if ((m.date || '').startsWith(currentMonthKey)) monthIncome += val;
      } else {
        balance -= val;
        if ((m.date || '').startsWith(currentMonthKey)) monthExpense += val;
      }
    });

    const balEl = $('#kpi-balance');
    const incEl = $('#kpi-income');
    const expEl = $('#kpi-expense');
    if (balEl) {
      balEl.textContent = formatCurrency(balance, cur);
      balEl.className = `text-3xl sm:text-3xl font-extrabold tabular-nums tracking-tight leading-none ${
        balance < 0 ? 'text-rose-400' : ''
      }`;
    }
    if (incEl) incEl.textContent = formatCurrency(monthIncome, cur);
    if (expEl) expEl.textContent = formatCurrency(monthExpense, cur);

    if ($('#kpi-month-label-1')) $('#kpi-month-label-1').textContent = currentMonthName;
    if ($('#kpi-month-label-2')) $('#kpi-month-label-2').textContent = currentMonthName;

    $$('[data-dash-currency]').forEach((btn) => {
      btn.classList.toggle('active-brand', btn.dataset.dashCurrency === cur);
    });

    renderDashboardCharts();
    renderRecentMovements();
  }

  function renderDashboardCharts() {
    if (typeof window.Chart === 'undefined') return;

    const isDark = state.theme !== 'light';
    const textColor = isDark ? '#94A3B8' : '#475569';
    const gridColor = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';
    const cur = state.dashCurrency;

    // 1. Gráfico de dona: distribución de gastos por categoría
    const expenseMap = new Map();
    state.movements.forEach((m) => {
      if (m.type !== 'expense') return;
      const val = getMovementValueInDashCurrency(m);
      expenseMap.set(m.category, (expenseMap.get(m.category) || 0) + val);
    });

    const sortedCategories = Array.from(expenseMap.entries()).sort((a, b) => b[1] - a[1]);
    const donutCanvas = $('#chart-categories');
    const donutEmpty = $('#chart-categories-empty');
    const donutCenter = $('#donut-center-overlay');
    const donutTotalEl = $('#donut-center-total');

    if (state.charts.categories) {
      state.charts.categories.destroy();
      state.charts.categories = null;
    }

    if (sortedCategories.length === 0) {
      donutCanvas?.classList.add('hidden');
      donutCenter?.classList.add('hidden');
      donutEmpty?.classList.remove('hidden');
    } else {
      donutCanvas?.classList.remove('hidden');
      donutCenter?.classList.remove('hidden');
      donutEmpty?.classList.add('hidden');

      const totalExpenses = sortedCategories.reduce((acc, [, val]) => acc + val, 0);
      if (donutTotalEl) {
        donutTotalEl.textContent = formatCurrency(totalExpenses, cur);
      }

      state.charts.categories = new Chart(donutCanvas, {
        type: 'doughnut',
        data: {
          labels: sortedCategories.map(([cat]) => cat),
          datasets: [
            {
              data: sortedCategories.map(([, val]) => roundMoney(val)),
              backgroundColor: sortedCategories.map((_, idx) => CATEGORY_COLORS[idx % CATEGORY_COLORS.length]),
              borderWidth: sortedCategories.length > 1 ? 2 : 0,
              borderColor: isDark ? '#111827' : '#FFFFFF',
              hoverOffset: 5
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '70%',
          plugins: {
            legend: {
              position: 'bottom',
              labels: {
                color: textColor,
                usePointStyle: true,
                pointStyle: 'circle',
                padding: 12,
                boxWidth: 8,
                font: { size: 11, weight: '600' }
              }
            },
            tooltip: {
              callbacks: {
                label: (ctx) => {
                  const total = ctx.dataset.data.reduce((a, b) => a + b, 0);
                  const pct = total > 0 ? ((ctx.raw / total) * 100).toFixed(1) : '0.0';
                  return ` ${ctx.label}: ${formatCurrency(ctx.raw, cur)} (${pct}%)`;
                }
              }
            }
          }
        }
      });
    }

    // 2. Gráfico de barras: últimos 6 meses Ingresos vs. Egresos
    const monthlyKeys = [];
    const monthlyLabels = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthlyKeys.push(key);
      monthlyLabels.push(MONTH_NAMES[d.getMonth()]);
    }

    const incomeSeries = monthlyKeys.map(() => 0);
    const expenseSeries = monthlyKeys.map(() => 0);

    state.movements.forEach((m) => {
      const key = (m.date || '').slice(0, 7);
      const idx = monthlyKeys.indexOf(key);
      if (idx === -1) return;
      const val = getMovementValueInDashCurrency(m);
      if (m.type === 'income') incomeSeries[idx] += val;
      else expenseSeries[idx] += val;
    });

    const barCanvas = $('#chart-monthly');
    if (state.charts.monthly) {
      state.charts.monthly.destroy();
      state.charts.monthly = null;
    }

    if (barCanvas) {
      state.charts.monthly = new Chart(barCanvas, {
        type: 'bar',
        data: {
          labels: monthlyLabels,
          datasets: [
            {
              label: 'Ingresos',
              data: incomeSeries.map(roundMoney),
              backgroundColor: 'rgba(0, 229, 255, 0.85)',
              borderRadius: 6,
              maxBarThickness: 28
            },
            {
              label: 'Egresos',
              data: expenseSeries.map(roundMoney),
              backgroundColor: 'rgba(244, 63, 94, 0.82)',
              borderRadius: 6,
              maxBarThickness: 28
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: {
              position: 'top',
              align: 'end',
              labels: {
                color: textColor,
                usePointStyle: true,
                pointStyle: 'circle',
                font: { size: 11, weight: '600' }
              }
            },
            tooltip: {
              callbacks: {
                label: (ctx) => ` ${ctx.dataset.label}: ${formatCurrency(ctx.raw, cur)}`
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: {
                color: textColor,
                font: { size: 11, weight: '500' },
                maxRotation: 0,
                autoSkip: false
              }
            },
            y: {
              beginAtZero: true,
              grid: { color: gridColor },
              ticks: {
                color: textColor,
                font: { size: 11 },
                callback: (val) => (cur === 'VES' ? `${Number(val).toLocaleString('es-VE')}` : `$${val}`)
              }
            }
          }
        }
      });
    }
  }

  function renderRecentMovements() {
    const container = $('#dashboard-recent-list');
    if (!container) return;

    const recent = [...state.movements]
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      })
      .slice(0, 5);

    if (recent.length === 0) {
      container.innerHTML = `<p class="py-6 text-center text-sm text-muted-theme">Aún no hay movimientos registrados.</p>`;
      return;
    }

    const cur = state.dashCurrency;
    container.innerHTML = recent
      .map((m) => {
        const isIncome = m.type === 'income';
        const iconBg = isIncome ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400';
        const iconName = isIncome ? 'trending-up' : 'trending-down';
        const amountColor = isIncome ? 'text-emerald-400' : 'text-rose-400';
        const sign = isIncome ? '+' : '-';
        const displayVal = getMovementValueInDashCurrency(m);

        return `
          <div class="flex items-center justify-between gap-3 py-3">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-9 h-9 rounded-xl ${iconBg} flex items-center justify-center shrink-0">
                <i data-lucide="${iconName}" class="w-4 h-4"></i>
              </div>
              <div class="min-w-0">
                <p class="text-sm font-semibold truncate">${escapeHTML(m.category)}</p>
                <p class="text-xs text-muted-theme truncate">${m.description ? escapeHTML(m.description) : formatDateDisplay(m.date)}</p>
              </div>
            </div>
            <div class="text-right shrink-0">
              <p class="text-sm font-bold tabular-nums ${amountColor}">${sign}${formatCurrency(displayVal, cur)}</p>
              <p class="text-[11px] text-subtle-theme tabular-nums">${formatDateDisplay(m.date)}</p>
            </div>
          </div>
        `;
      })
      .join('');

    refreshIcons();
  }

  /* -------------------------------------------------------
     Panel 4: Convertidor BCV (API + Offline + Manual)
     ------------------------------------------------------- */
  function updateAllBCVIndicators() {
    const rateText = formatRate(state.bcv.rate);
    if ($('#sidebar-bcv-rate')) $('#sidebar-bcv-rate').textContent = rateText;
    if ($('#register-bcv-chip')) $('#register-bcv-chip').textContent = rateText;
    if ($('#reg-stat-rate')) $('#reg-stat-rate').textContent = rateText;

    const dot = $('#sidebar-bcv-dot');
    if (dot) {
      if (state.bcv.offlineWarning) {
        dot.className = 'w-2.5 h-2.5 rounded-full bg-amber-400 shrink-0';
      } else if (state.bcv.source === 'manual') {
        dot.className = 'w-2.5 h-2.5 rounded-full bg-blue-400 shrink-0';
      } else {
        dot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0';
      }
    }
  }

  function renderConverterUI() {
    updateAllBCVIndicators();

    const rateDisplay = $('#bcv-rate-display');
    const updatedEl = $('#bcv-updated-at');
    const sourceBadge = $('#bcv-source-badge');
    const banner = $('#bcv-status-banner');
    const bannerText = $('#bcv-status-text');

    if (rateDisplay) rateDisplay.textContent = formatRate(state.bcv.rate);
    if (updatedEl) updatedEl.textContent = `Última actualización: ${formatDateTimeDisplay(state.bcv.updatedAt)}`;

    if (sourceBadge) {
      if (state.bcv.source === 'manual') {
        sourceBadge.textContent = 'MANUAL';
        sourceBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 text-blue-400';
      } else if (state.bcv.source === 'api') {
        sourceBadge.textContent = 'BCV OFICIAL';
        sourceBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400';
      } else {
        sourceBadge.textContent = 'RESPALDO';
        sourceBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-400';
      }
    }

    if (banner && bannerText) {
      if (state.bcv.offlineWarning) {
        banner.classList.remove('hidden');
        bannerText.textContent = state.bcv.updatedAt
          ? `No hay conexión para actualizar el BCV. Usando la última tasa guardada (${formatRate(state.bcv.rate)}) del ${formatDateTimeDisplay(state.bcv.updatedAt)}.`
          : `No hay conexión para consultar el BCV. Usando tasa de respaldo (${formatRate(state.bcv.rate)}). Puedes editarla manualmente.`;
      } else {
        banner.classList.add('hidden');
      }
    }

    // Recalcular conversiones actuales
    recalcFromUSD();
    recalcFromVES();
    renderQuickReferenceTable();
  }

  function recalcFromUSD() {
    const val = parseFloat($('#conv-usd')?.value);
    const out = $('#conv-usd-result');
    if (!out) return;
    if (!Number.isFinite(val) || val < 0) {
      out.textContent = formatVES(0);
      return;
    }
    out.textContent = formatVES(val * state.bcv.rate);
  }

  function recalcFromVES() {
    const val = parseFloat($('#conv-ves')?.value);
    const out = $('#conv-ves-result');
    if (!out) return;
    if (!Number.isFinite(val) || val < 0) {
      out.textContent = formatUSD(0);
      return;
    }
    out.textContent = formatUSD(state.bcv.rate > 0 ? val / state.bcv.rate : 0);
  }

  function renderQuickReferenceTable() {
    const container = $('#bcv-quick-table');
    if (!container) return;
    const amounts = [1, 5, 10, 20, 50, 100];
    container.innerHTML = amounts
      .map(
        (usd) => `
          <div class="rounded-xl border border-theme px-3 py-2.5 bg-slate-500/5 text-center">
            <p class="text-xs font-bold text-cyan-400 tabular-nums">$${usd}</p>
            <p class="text-xs font-semibold mt-0.5 tabular-nums">${formatVES(usd * state.bcv.rate)}</p>
          </div>
        `
      )
      .join('');
  }

  async function fetchBCVRate(showNotification = false) {
    const icon = $('#icon-refresh-bcv');
    const btn = $('#btn-refresh-bcv');
    if (icon) icon.classList.add('spin-once');
    if (btn) btn.disabled = true;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(BCV_API_URL, { signal: controller.signal, cache: 'no-store' });
      clearTimeout(timeout);

      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      const rate = Number(data?.promedio);

      if (!Number.isFinite(rate) || rate <= 0) {
        throw new Error('Respuesta inválida de la API BCV');
      }

      state.bcv = {
        rate,
        updatedAt: data.fechaActualizacion || new Date().toISOString(),
        source: 'api',
        offlineWarning: false
      };
      saveBCV();
      renderConverterUI();
      updateRegisterEquivalentPreview();

      if (showNotification) {
        showToast(`Tasa BCV actualizada: ${formatRate(rate)}`, 'success');
      }
    } catch {
      state.bcv.offlineWarning = true;
      renderConverterUI();
      if (showNotification) {
        showToast('Sin conexión. Se mantiene la última tasa guardada.', 'warning');
      }
    } finally {
      if (icon) icon.classList.remove('spin-once');
      if (btn) btn.disabled = false;
    }
  }

  async function copyText(text, label = 'Resultado') {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(`${label} copiado: ${text}`, 'success');
    } catch {
      showToast('No se pudo copiar al portapapeles.', 'error');
    }
  }

  /* -------------------------------------------------------
     Exportar e Importar Respaldo (JSON / CSV)
     ------------------------------------------------------- */
  function downloadBlob(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function exportJSON() {
    const payload = {
      app: 'ANCHEZ',
      exportedAt: new Date().toISOString(),
      theme: state.theme,
      dashCurrency: state.dashCurrency,
      bcv: {
        rate: state.bcv.rate,
        updatedAt: state.bcv.updatedAt,
        source: state.bcv.source
      },
      movements: state.movements
    };
    downloadBlob(
      JSON.stringify(payload, null, 2),
      `anchez_respaldo_${getTodayISO()}.json`,
      'application/json'
    );
    showToast('Respaldo JSON exportado.', 'success');
  }

  function csvEscape(val) {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function exportCSV() {
    const headers = [
      'id',
      'date',
      'type',
      'category',
      'currency',
      'amountOriginal',
      'amountUSD',
      'amountVES',
      'rateUsed',
      'description'
    ];
    const rows = state.movements.map((m) =>
      headers.map((h) => csvEscape(m[h])).join(',')
    );
    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    downloadBlob(csv, `anchez_movimientos_${getTodayISO()}.csv`, 'text/csv;charset=utf-8;');
    showToast('Respaldo CSV exportado.', 'success');
  }

  function parseCSVLine(line) {
    const result = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          current += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          current += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          result.push(current);
          current = '';
        } else {
          current += ch;
        }
      }
    }
    result.push(current);
    return result;
  }

  function normalizeImportedMovement(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const type = raw.type === 'income' ? 'income' : 'expense';
    const currency = raw.currency === 'VES' ? 'VES' : 'USD';
    const amountOriginal = Number(raw.amountOriginal);
    if (!Number.isFinite(amountOriginal) || amountOriginal <= 0) return null;

    const rateUsed = Number(raw.rateUsed) > 0 ? Number(raw.rateUsed) : state.bcv.rate;
    const eq = computeEquivalents(amountOriginal, currency, rateUsed);

    return {
      id: raw.id ? String(raw.id) : generateId(),
      type,
      currency,
      amountOriginal: roundMoney(amountOriginal),
      amountUSD: Number.isFinite(Number(raw.amountUSD)) ? roundMoney(Number(raw.amountUSD)) : eq.amountUSD,
      amountVES: Number.isFinite(Number(raw.amountVES)) ? roundMoney(Number(raw.amountVES)) : eq.amountVES,
      rateUsed: Number(rateUsed.toFixed(4)),
      category: String(raw.category || 'Otros'),
      description: String(raw.description || ''),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || '')) ? String(raw.date) : getTodayISO(),
      createdAt: raw.createdAt || new Date().toISOString()
    };
  }

  function handleImportFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '').replace(/^\uFEFF/, '');
        let importedMovements = [];

        if (file.name.toLowerCase().endsWith('.csv')) {
          const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
          if (lines.length < 2) throw new Error('CSV vacío');
          const headers = parseCSVLine(lines[0]).map((h) => h.trim());
          importedMovements = lines.slice(1).map((line) => {
            const cols = parseCSVLine(line);
            const obj = {};
            headers.forEach((h, idx) => {
              obj[h] = cols[idx] ?? '';
            });
            return normalizeImportedMovement(obj);
          }).filter(Boolean);
        } else {
          const parsed = JSON.parse(text);
          const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed.movements) ? parsed.movements : null;
          if (!list) throw new Error('Formato JSON no válido');
          importedMovements = list.map(normalizeImportedMovement).filter(Boolean);

          if (!Array.isArray(parsed) && parsed.bcv && Number(parsed.bcv.rate) > 0) {
            state.bcv = {
              rate: Number(parsed.bcv.rate),
              updatedAt: parsed.bcv.updatedAt || new Date().toISOString(),
              source: parsed.bcv.source || 'manual',
              offlineWarning: false
            };
            saveBCV();
          }
        }

        if (importedMovements.length === 0) {
          showToast('No se encontraron registros válidos en el archivo.', 'warning');
          return;
        }

        // Fusionar sin duplicar IDs existentes
        const existingIds = new Set(state.movements.map((m) => m.id));
        let added = 0;
        importedMovements.forEach((m) => {
          if (!existingIds.has(m.id)) {
            state.movements.push(m);
            existingIds.add(m.id);
            added++;
          }
        });

        saveMovements();
        updateAllBCVIndicators();
        renderMovements();
        updateRegisterStats();
        if (state.activePanel === 'dashboard') renderDashboard();
        if (state.activePanel === 'converter') renderConverterUI();

        showToast(`Respaldo importado: ${added} registro(s) nuevo(s).`, 'success');
      } catch {
        showToast('Error al leer el archivo. Verifica que sea un respaldo JSON o CSV válido.', 'error');
      }
    };
    reader.readAsText(file);
  }

  /* -------------------------------------------------------
     PWA Service Worker & Prompt de Instalación
     ------------------------------------------------------- */
  function registerPWA() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Silencioso en entornos sin HTTPS o file://
      });
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      $('#btn-install-pwa')?.classList.remove('hidden');
    });

    $('#btn-install-pwa')?.addEventListener('click', async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      $('#btn-install-pwa')?.classList.add('hidden');
    });
  }

  /* -------------------------------------------------------
     Vinculación de eventos
     ------------------------------------------------------- */
  function bindEvents() {
    // Navegación
    $$('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => switchPanel(btn.dataset.nav));
    });

    // Drawer móvil
    $('#btn-open-sidebar')?.addEventListener('click', openSidebar);
    $('#btn-close-sidebar')?.addEventListener('click', closeSidebar);
    $('#sidebar-overlay')?.addEventListener('click', closeSidebar);

    // Tema claro / oscuro
    $$('.theme-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', toggleTheme);
    });

    // Respaldo
    $('#btn-export-json')?.addEventListener('click', exportJSON);
    $('#btn-export-csv')?.addEventListener('click', exportCSV);
    $('#btn-import-trigger')?.addEventListener('click', () => $('#input-import-file')?.click());
    $('#input-import-file')?.addEventListener('change', handleImportFile);

    // Panel 1: Registrar
    $$('[data-reg-type]').forEach((btn) => {
      btn.addEventListener('click', () => setRegisterType(btn.dataset.regType));
    });
    $$('[data-reg-currency]').forEach((btn) => {
      btn.addEventListener('click', () => setRegisterCurrency(btn.dataset.regCurrency));
    });
    $('#reg-amount')?.addEventListener('input', updateRegisterEquivalentPreview);
    $('#register-form')?.addEventListener('submit', handleRegisterSubmit);
    $('#btn-reset-register')?.addEventListener('click', resetRegisterForm);

    // Panel 2: Filtros
    $('#filter-search')?.addEventListener('input', renderMovements);
    $('#filter-type')?.addEventListener('change', renderMovements);
    $('#filter-currency')?.addEventListener('change', renderMovements);
    $('#filter-category')?.addEventListener('change', renderMovements);
    $('#filter-date-from')?.addEventListener('change', renderMovements);
    $('#filter-date-to')?.addEventListener('change', renderMovements);
    $('#btn-clear-filters')?.addEventListener('click', clearFilters);

    // Delegación para editar / eliminar en tabla y tarjetas
    document.addEventListener('click', (e) => {
      const editBtn = e.target.closest('[data-edit-id]');
      if (editBtn) {
        openEditModal(editBtn.dataset.editId);
        return;
      }
      const delBtn = e.target.closest('[data-delete-id]');
      if (delBtn) {
        openDeleteModal(delBtn.dataset.deleteId);
      }
    });

    // Modal Editar
    $('#edit-type')?.addEventListener('change', (e) => {
      populateCategorySelect($('#edit-category'), e.target.value);
    });
    $('#edit-form')?.addEventListener('submit', handleEditSubmit);
    $('#btn-close-edit-modal')?.addEventListener('click', closeEditModal);
    $('#btn-cancel-edit')?.addEventListener('click', closeEditModal);
    $('#edit-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'edit-modal') closeEditModal();
    });

    // Modal Eliminar
    $('#btn-cancel-delete')?.addEventListener('click', closeDeleteModal);
    $('#btn-confirm-delete')?.addEventListener('click', confirmDelete);
    $('#delete-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'delete-modal') closeDeleteModal();
    });

    // Panel 3: Dashboard currency switch
    $$('[data-dash-currency]').forEach((btn) => {
      btn.addEventListener('click', () => setDashboardCurrency(btn.dataset.dashCurrency));
    });

    // Panel 4: Convertidor BCV
    $('#btn-refresh-bcv')?.addEventListener('click', () => fetchBCVRate(true));
    $('#btn-toggle-manual-rate')?.addEventListener('click', () => {
      const form = $('#manual-rate-form');
      if (!form) return;
      form.classList.toggle('hidden');
      if (!form.classList.contains('hidden')) {
        const input = $('#manual-rate-input');
        if (input) {
          input.value = state.bcv.rate;
          input.focus();
        }
      }
    });
    $('#btn-cancel-manual-rate')?.addEventListener('click', () => {
      $('#manual-rate-form')?.classList.add('hidden');
    });
    $('#manual-rate-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = parseFloat($('#manual-rate-input')?.value);
      if (!Number.isFinite(val) || val <= 0) {
        showToast('Ingresa una tasa válida mayor a 0.', 'error');
        return;
      }
      state.bcv = {
        rate: val,
        updatedAt: new Date().toISOString(),
        source: 'manual',
        offlineWarning: false
      };
      saveBCV();
      $('#manual-rate-form')?.classList.add('hidden');
      renderConverterUI();
      updateRegisterEquivalentPreview();
      showToast(`Tasa manual guardada: ${formatRate(val)}`, 'success');
    });

    // Conversión bidireccional instantánea
    $('#conv-usd')?.addEventListener('input', recalcFromUSD);
    $('#conv-ves')?.addEventListener('input', recalcFromVES);

    // Copiar con un toque
    $('#btn-copy-usd')?.addEventListener('click', () => {
      const val = parseFloat($('#conv-usd')?.value) || 0;
      copyText(formatUSD(val), 'USD');
    });
    $('#btn-copy-usd-result')?.addEventListener('click', () => {
      copyText($('#conv-usd-result')?.textContent || '0,00 Bs', 'Bolívares');
    });
    $('#btn-copy-ves')?.addEventListener('click', () => {
      const val = parseFloat($('#conv-ves')?.value) || 0;
      copyText(formatVES(val), 'Bolívares');
    });
    $('#btn-copy-ves-result')?.addEventListener('click', () => {
      copyText($('#conv-ves-result')?.textContent || '$0.00', 'USD');
    });

    // Cerrar modales o drawer con tecla Escape
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeSidebar();
        closeEditModal();
        closeDeleteModal();
      }
    });
  }

  /* -------------------------------------------------------
     Inicialización
     ------------------------------------------------------- */
  function init() {
    loadState();
    applyTheme(state.theme);

    // Preparar formularios y filtros
    setRegisterType('income');
    setRegisterCurrency('USD');
    if ($('#reg-date')) $('#reg-date').value = getTodayISO();
    populateFilterCategories();

    // Valores iniciales cómodos en el convertidor
    if ($('#conv-usd')) $('#conv-usd').value = '10';
    if ($('#conv-ves')) $('#conv-ves').value = '500';

    updateAllBCVIndicators();
    updateRegisterStats();
    updateRegisterEquivalentPreview();
    renderConverterUI();
    renderDashboard();

    bindEvents();
    registerPWA();
    refreshIcons();

    // Obtener automáticamente la tasa BCV oficial al iniciar
    fetchBCVRate(false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
