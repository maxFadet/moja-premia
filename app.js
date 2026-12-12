'use strict';

// Баллы и названия операций перенесены из листа «Справочник» исходной таблицы.
const OPERATIONS = [
  { name: 'T-1', description: 'Załadunek T-1', points: 20 },
  { name: 'Sortowanie palet', description: 'Sortowanie palet podczas replenishmentu', points: 30 },
  { name: 'Dokładanie ryb', description: 'Dokładanie ryb', points: 20 },
  { name: 'Przyjęcie towaru', description: 'Przyjęcie Towaru - „dodaj Stok”', points: 10 },
  { name: 'Praca na podejście', description: 'Praca na podejście w razie potrzeby', points: 15 },
  { name: 'Styroboksy', description: 'Rozładunek Styroboksów oraz ich ustawienie na rybach', points: 15 },
  { name: 'Boxy warzywne', description: 'Składanie i czyszczenie boxów warzywnych', points: 60 },
  { name: 'Palety CHEP', description: 'Składanie palet CHEP na magazynie suchym', points: 15 },
  { name: 'Palety / nakładki / odpady', description: 'Odstawianie palet z drewnianymi nakładkami, odstawienie nakładek oraz sprzątanie pozostałych odpadów po towarze', points: 15 },
  { name: 'Prace koordynatora', description: 'Dodatkowe prace zlecone przez koordynatora (pomoc w pickingu, na wysyłce, na konsolidacji)', points: 30 },
  { name: 'Inwentaryzacja roczna', description: 'Inwentaryzacja zapasu przez inw. roczną', points: 30 },
  { name: 'Pomoc Stok sobota', description: 'Pomoc w soboty dla działu Stok', points: 10 },
  { name: 'Transfery piątek', description: 'Zbieranie transferów w każdy piątek (towary nabiałowe zbierane poza systemem)', points: 30 }
];

const TARGET = 6240;
const STORAGE_KEY = 'moja-premia-tracker-v1';
const $ = (id) => document.getElementById(id);

const state = loadState();
let selectedOperations = [];
let toastTimer = null;
let deferredInstallPrompt = null;

function currentMonthKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}
function daysInMonth(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, month, 0).getDate();
}
function weekdaysInMonth(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  const count = new Date(year, month, 0).getDate();
  let weekdays = 0;
  for (let day = 1; day <= count; day += 1) {
    const weekday = new Date(year, month - 1, day).getDay();
    if (weekday !== 0 && weekday !== 6) weekdays += 1;
  }
  return weekdays;
}
function loadState() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return {
      records: parsed.records && typeof parsed.records === 'object' ? parsed.records : {},
      settings: parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}
    };
  } catch (error) {
    return { records: {}, settings: {} };
  }
}
function persistState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}
function activeMonth() { return $('monthInput').value || currentMonthKey(); }
function getMonthRecords(monthKey) {
  return Object.values(state.records)
    .filter((record) => record.date && record.date.startsWith(`${monthKey}-`))
    .sort((a, b) => a.date.localeCompare(b.date));
}
function extraPoints(record) {
  return (Array.isArray(record.operations) ? record.operations : []).reduce((sum, opName) => {
    const op = OPERATIONS.find((item) => item.name === opName);
    return sum + (op ? op.points : 0);
  }, 0);
}
function formatNumber(value, decimals = 0) {
  return new Intl.NumberFormat('ru-RU', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
}
function formatDate(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(new Date(year, month - 1, day));
}
function multiplierFor(total) {
  if (total >= 6240) return 0.35;
  if (total >= 5695) return 0.29;
  if (total >= 5070) return 0.24;
  if (total >= 3900) return 0.18;
  return 0.12;
}
function plannedDaysFor(monthKey) {
  return Number(state.settings[monthKey]?.plannedDays || weekdaysInMonth(monthKey));
}
function setPlannedDays(monthKey, value) {
  state.settings[monthKey] = state.settings[monthKey] || {};
  state.settings[monthKey].plannedDays = value;
  persistState();
}
function showToast(message) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function initialize() {
  $('monthInput').value = currentMonthKey();
  const today = new Date();
  const todayString = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  $('workDate').value = todayString;
  $('operationSelect').innerHTML = OPERATIONS.map((op) => `<option value="${escapeHtml(op.name)}">${escapeHtml(op.name)} · +${op.points}</option>`).join('');
  loadMonthSettings();
  updateSelectedOperations();
  renderAll();
  bindEvents();
  registerServiceWorker();
}

function loadMonthSettings() {
  const monthKey = activeMonth();
  const planned = plannedDaysFor(monthKey);
  $('plannedDaysInput').value = planned;
  $('monthDaysHint').textContent = `В этом месяце ${daysInMonth(monthKey)} календарных дней. По умолчанию посчитаны будни (пн–пт); при необходимости укажи свой график.`;
  if (!$('workDate').value || !$('workDate').value.startsWith(`${monthKey}-`)) {
    $('workDate').value = `${monthKey}-01`;
    loadRecordIntoForm($('workDate').value);
  }
}

function bindEvents() {
  $('monthInput').addEventListener('change', () => {
    loadMonthSettings();
    renderAll();
  });
  $('plannedDaysInput').addEventListener('change', () => {
    const value = Math.max(1, Math.min(31, Math.floor(Number($('plannedDaysInput').value) || 1)));
    $('plannedDaysInput').value = value;
    setPlannedDays(activeMonth(), value);
    renderDashboard();
  });
  $('workDate').addEventListener('change', () => {
    const date = $('workDate').value;
    if (!date) return;
    const monthKey = date.slice(0, 7);
    if ($('monthInput').value !== monthKey) {
      $('monthInput').value = monthKey;
      loadMonthSettings();
      renderDashboard();
      renderHistory();
    }
    loadRecordIntoForm(date);
  });
  $('addOperationBtn').addEventListener('click', () => {
    const value = $('operationSelect').value;
    if (!value) return;
    selectedOperations.push(value);
    updateSelectedOperations();
  });
  $('selectedOperations').addEventListener('click', (event) => {
    const removeButton = event.target.closest('[data-remove-index]');
    if (!removeButton) return;
    selectedOperations.splice(Number(removeButton.dataset.removeIndex), 1);
    updateSelectedOperations();
  });
  $('dayForm').addEventListener('submit', (event) => {
    event.preventDefault();
    saveCurrentDay();
  });
  $('historyList').addEventListener('click', (event) => {
    const edit = event.target.closest('[data-edit-date]');
    const remove = event.target.closest('[data-delete-date]');
    if (edit) {
      const date = edit.dataset.editDate;
      $('workDate').value = date;
      loadRecordIntoForm(date);
      $('entrySection').scrollIntoView({ behavior: 'smooth', block: 'start' });
      $('ordinaryInput').focus({ preventScroll: true });
    }
    if (remove) {
      const date = remove.dataset.deleteDate;
      if (confirm(`Удалить запись за ${formatDate(date)}?`)) {
        delete state.records[date];
        persistState();
        renderAll();
        if ($('workDate').value === date) {
          $('ordinaryInput').value = '';
          selectedOperations = [];
          updateSelectedOperations();
        }
        showToast('Запись удалена');
      }
    }
  });
  $('exportBtn').addEventListener('click', exportBackup);
  $('importFile').addEventListener('change', importBackup);
  $('installBtn').addEventListener('click', installApp);
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    $('installBtn').hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    $('installBtn').hidden = true;
    showToast('Приложение установлено');
  });
}

function loadRecordIntoForm(date) {
  const record = state.records[date];
  $('ordinaryInput').value = record ? record.ordinary : '';
  selectedOperations = record && Array.isArray(record.operations) ? [...record.operations] : [];
  updateSelectedOperations();
  $('saveStatus').textContent = record ? 'Редактируешь сохранённую смену.' : 'Новая смена. Данные сохраняются на этом телефоне.';
  $('saveStatus').classList.remove('saved');
  $('saveStatus').classList.toggle('saved', Boolean(record));
  $('saveStatus').textContent = record ? 'Редактирование сохранённой смены.' : 'Данные сохраняются на этом телефоне.';
  $('saveStatus').style.color = record ? '#5578c7' : '';
}

function updateSelectedOperations() {
  $('selectedExtraCount').textContent = `${selectedOperations.length} выбрано`;
  if (selectedOperations.length === 0) {
    $('selectedOperations').innerHTML = '<p class="empty-operations">Пока дополнительных работ нет.</p>';
    return;
  }
  $('selectedOperations').innerHTML = selectedOperations.map((name, index) => {
    const operation = OPERATIONS.find((item) => item.name === name);
    if (!operation) return '';
    return `<div class="operation-item">
      <span class="operation-number">${index + 1}</span>
      <span class="operation-label">${escapeHtml(operation.name)}</span>
      <span class="operation-points">+${operation.points}</span>
      <button class="remove-operation" type="button" aria-label="Удалить ${escapeHtml(operation.name)}" data-remove-index="${index}">×</button>
    </div>`;
  }).join('');
}

function saveCurrentDay() {
  const date = $('workDate').value;
  const ordinaryRaw = $('ordinaryInput').value;
  const ordinary = Math.floor(Number(ordinaryRaw));
  if (!date) { showToast('Укажи дату смены'); return; }
  if (ordinaryRaw === '' || !Number.isFinite(ordinary) || ordinary < 0) { showToast('Введи количество обычных заданий'); return; }
  if (!date.startsWith(`${activeMonth()}-`)) { showToast('Дата должна относиться к выбранному месяцу'); return; }
  state.records[date] = { date, ordinary, operations: [...selectedOperations], updatedAt: new Date().toISOString() };
  persistState();
  renderAll();
  $('saveStatus').textContent = 'Сохранено на этом телефоне.';
  $('saveStatus').style.color = '#259778';
  showToast('Рабочий день сохранён');
}

function renderAll() {
  renderDashboard();
  renderHistory();
}

function renderDashboard() {
  const monthKey = activeMonth();
  const records = getMonthRecords(monthKey);
  const ordinary = records.reduce((sum, record) => sum + (Number(record.ordinary) || 0), 0);
  const extras = records.reduce((sum, record) => sum + extraPoints(record), 0);
  const total = ordinary + extras;
  const enteredDays = records.length;
  const plannedDays = plannedDaysFor(monthKey);
  const remainingDays = Math.max(0, plannedDays - enteredDays);
  const multiplier = multiplierFor(total);
  const bonus = total * multiplier;
  const remainingTasks = Math.max(0, TARGET - total);
  const averageExtras = enteredDays > 0 ? extras / enteredDays : 0;
  const expectedExtras = averageExtras * remainingDays;
  const ordinaryPerDay = remainingDays > 0 ? Math.ceil(Math.max(0, remainingTasks - expectedExtras) / remainingDays) : null;
  const progress = Math.min(100, (total / TARGET) * 100);

  $('bonusValue').textContent = formatNumber(bonus, 2);
  $('multiplierValue').textContent = multiplier.toFixed(2).replace('.', ',');
  $('progressPercent').textContent = `${Math.round(progress)}%`;
  $('progressBar').style.width = `${progress}%`;
  $('totalTasks').textContent = `${formatNumber(total)} заданий / баллов`;
  $('remainingTasks').textContent = remainingTasks === 0 ? 'Максимальный уровень достигнут' : `Ещё ${formatNumber(remainingTasks)} до 0,35`;
  $('ordinaryTotal').textContent = formatNumber(ordinary);
  $('extraTotal').textContent = formatNumber(extras);
  $('enteredDays').textContent = formatNumber(enteredDays);
  $('remainingDays').textContent = formatNumber(remainingDays);
  $('ordinaryPerDay').textContent = ordinaryPerDay === null ? (total >= TARGET ? '0' : '—') : formatNumber(ordinaryPerDay);
  $('averageExtras').textContent = formatNumber(averageExtras, 1);
  $('expectedExtras').textContent = formatNumber(expectedExtras, 1);

  if (remainingDays === 0) {
    $('forecastNote').textContent = total >= TARGET
      ? 'Максимальный уровень премии уже достигнут.'
      : 'По плану рабочих дней больше не осталось. Увеличь план рабочих дней в настройках, если впереди ещё будут смены.';
  } else {
    $('forecastNote').textContent = `Прогноз предполагает, что в оставшиеся ${remainingDays} смен(ы) ты будешь получать примерно столько же дополнительных баллов, сколько в среднем за уже внесённую смену. Обычные задания указаны отдельно.`;
  }
  $('historyCount').textContent = `${enteredDays} ${pluralize(enteredDays, 'смена', 'смены', 'смен')}`;
}

function pluralize(number, one, few, many) {
  const n = Math.abs(number) % 100;
  const last = n % 10;
  if (n > 10 && n < 20) return many;
  if (last > 1 && last < 5) return few;
  if (last === 1) return one;
  return many;
}

function renderHistory() {
  const records = getMonthRecords(activeMonth());
  if (records.length === 0) {
    $('historyList').innerHTML = `<div class="empty-history"><div class="empty-icon">▤</div><strong>Пока нет записей</strong><span>Добавь первый рабочий день выше.</span></div>`;
    return;
  }
  $('historyList').innerHTML = records.slice().reverse().map((record) => {
    const extras = extraPoints(record);
    const total = (Number(record.ordinary) || 0) + extras;
    const opCount = Array.isArray(record.operations) ? record.operations.length : 0;
    const operationsText = opCount ? `${opCount} доп. ${pluralize(opCount, 'работа', 'работы', 'работ')}` : 'Без дополнительных работ';
    return `<article class="history-item">
      <div class="history-info">
        <p class="history-date">${escapeHtml(formatDate(record.date))}</p>
        <p class="history-details">Обычные: ${formatNumber(Number(record.ordinary) || 0)} · Допы: ${formatNumber(extras)} баллов<br>${operationsText}</p>
      </div>
      <div class="history-total"><strong>${formatNumber(total)}</strong><span>всего</span></div>
      <div class="history-actions">
        <button class="history-action" type="button" title="Редактировать" aria-label="Редактировать" data-edit-date="${escapeHtml(record.date)}">✎</button>
        <button class="history-action delete" type="button" title="Удалить" aria-label="Удалить" data-delete-date="${escapeHtml(record.date)}">×</button>
      </div>
    </article>`;
  }).join('');
}

function exportBackup() {
  const payload = { app: 'moja-premia', version: 1, exportedAt: new Date().toISOString(), data: state };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `moja-premia-backup-${currentMonthKey()}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast('Резервная копия скачана');
}

function importBackup(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      const data = parsed.data;
      if (parsed.app !== 'moja-premia' || !data || typeof data.records !== 'object' || typeof data.settings !== 'object') {
        throw new Error('Файл не похож на резервную копию этого приложения.');
      }
      if (!confirm('Восстановить эту копию? Текущие записи на этом телефоне будут заменены.')) return;
      state.records = data.records;
      state.settings = data.settings;
      persistState();
      loadMonthSettings();
      renderAll();
      loadRecordIntoForm($('workDate').value);
      showToast('Резервная копия восстановлена');
    } catch (error) {
      alert(error.message || 'Не удалось прочитать файл резервной копии.');
    } finally {
      $('importFile').value = '';
    }
  };
  reader.readAsText(file);
}

async function installApp() {
  if (!deferredInstallPrompt) {
    showToast('Открой меню браузера и выбери «Добавить на главный экран»');
    return;
  }
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  $('installBtn').hidden = true;
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./service-worker.js').catch(() => {
        // Приложение продолжит работать онлайн, даже если service worker недоступен.
      });
    });
  }
}

initialize();
