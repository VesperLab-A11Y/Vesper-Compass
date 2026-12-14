// Vesper Compass — référentiel WCAG 2.2 public
// Glossaire bilingue des 87 critères de succès : « Ce que disent les WCAG », « En clair »,
// « Piste de correction », publics concernés, croisements EN 301 549 / RGAA / SGQRI 008 3.0.
// Trois vues dans la même page :
//   - l'accueil (carte « Critère de la semaine », glossaire, onglet Export) ;
//   - la fiche seule d'un critère (?sc=2.4.11) ;
//   - l'export (PDF balisé, page HTML, CSV, JSON), jamais les champs d'audit commerciaux.
// Vanilla JS, aucune dépendance. Les données viennent de assets/wcag22-public.json (servi en HTTP).
// L'en-tête (logo, navigation, langue, thème) est celui de vesper-nav : voir assets/vesper-nav/.
(function () {
  'use strict';

  var NS = 'vesperlab-compass:';
  function lsGet(k) { try { return localStorage.getItem(NS + k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(NS + k, v); } catch (e) {} }

  var PRINCIPLE_ORDER = ['Perceivable', 'Operable', 'Understandable', 'Robust'];
  var PRINCIPLE_LETTER = { Perceivable: 'P', Operable: 'O', Understandable: 'U', Robust: 'R' };
  var LEVEL_RANK = { A: 1, AA: 2, AAA: 3 };
  // Ordre d'affichage des publics (l'énumération de la base n'est pas ordonnée).
  var TAG_ORDER = ['blind', 'low-vision', 'color-blind', 'deaf-hoh', 'motor', 'speech', 'cognitive', 'vestibular', 'photosensitive'];
  var BLOG_URL = { fr: 'https://vesperlab.dev/blog/#critere-semaine', en: 'https://vesperlab.dev/en/blog/#critere-semaine' };

  var DEFAULT_OPTS = { format: 'pdf', inc: ['description', 'plain', 'remediation', 'tags', 'xref'], exlang: null, title: '' };

  var state = {
    lang: 'fr', dicts: {},
    data: [], rotation: [], q: '', fp: [], fl: [], fv: [], ft: [],
    sortKey: 'id', sortDir: 1,
    exportMode: false, selected: [], expanded: [], opts: null,
    week: null
  };

  /* ---------- utilitaires ---------- */
  function $(s) { return document.querySelector(s); }
  function $all(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function esc(s) {
    if (s == null) return '';
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // Champ {fr, en} dans la langue demandée ; repli sur l'autre langue si vide.
  function L(field, lang) {
    if (!field) return '';
    if (typeof field === 'string') return field;
    lang = lang || state.lang;
    return field[lang] || field.fr || field.en || '';
  }
  // Texte d'interface. `lang` permet d'écrire un export dans une autre langue que l'interface.
  function t(key, lang) {
    var d = state.dicts[lang || state.lang];
    return (d && d.ui[key] != null) ? d.ui[key] : key;
  }
  function tf(key, vars, lang) {
    var s = t(key, lang);
    for (var k in vars) { if (vars.hasOwnProperty(k)) s = s.split('{' + k + '}').join(vars[k]); }
    return s;
  }
  // Pluriel : deux clés (xxxOne / xxxMany) selon n.
  function tn(base, n, vars, lang) {
    vars = vars || {}; vars.n = n;
    return tf(base + (n === 1 ? 'One' : 'Many'), vars, lang);
  }
  function principleLabel(p, lang) { var d = state.dicts[lang || state.lang]; return (d && d.principles[p]) || p; }
  function tagLabel(tag, lang) { var d = state.dicts[lang || state.lang]; return (d && d.disabilityTags[tag]) || tag; }
  function critName(c, lang) { lang = lang || state.lang; return lang === 'fr' && c.name_fr ? c.name_fr : c.name; }
  function numId(id) { return String(id).split('.').map(function (n) { return parseInt(n, 10) || 0; }); }
  function cmpId(a, b) {
    var x = numId(a), y = numId(b);
    for (var i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); }
    return 0;
  }
  function stamp() { return new Date().toISOString().slice(0, 10); }
  function byId(id) { for (var i = 0; i < state.data.length; i++) { if (state.data[i].id === id) return state.data[i]; } return null; }
  function sortedIds() { return state.data.map(function (c) { return c.id; }).sort(cmpId); }
  function isSelected(id) { return state.selected.indexOf(id) > -1; }

  var toastEl = $('#toast');
  var toastTimer = null;
  function notify(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 4000);
  }

  /* ---------- semaine : même calcul que vesperlab.dev (assets/js/critere-calcul.js du site) ----------
     Premier lundi de la rotation : ne jamais le changer, il fixe quel critère tombe quelle semaine.
     L'ordre mélangé (assets/compass-rotation.json) est une COPIE de celui du site :
     scripts/check-rotation.mjs vérifie qu'ils restent identiques. */
  var ANCHOR_MONDAY = '2026-12-07';
  var TIMEZONE = 'America/Toronto';
  function torontoDate(now) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  }
  function dayNumber(iso) { var p = iso.split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]) / 86400000; }
  function isoFromDay(n) { return new Date(n * 86400000).toISOString().slice(0, 10); }
  function weekNumber(now) { return Math.floor((dayNumber(torontoDate(now)) - dayNumber(ANCHOR_MONDAY)) / 7); }
  function weekRangeOf(week) { var m = dayNumber(ANCHOR_MONDAY) + week * 7; return { monday: isoFromDay(m), sunday: isoFromDay(m + 6) }; }
  function currentWeek() {
    if (!state.rotation.length) return null;
    var w = weekNumber(new Date()), n = state.rotation.length;
    return { id: state.rotation[((w % n) + n) % n], range: weekRangeOf(w) };
  }
  // « du 7 au 13 déc. » / « Dec 7 to 13 » (les deux mois si la semaine en chevauche deux).
  function formatRange(range, lang) {
    var loc = lang === 'en' ? 'en-CA' : 'fr-CA';
    function fmt(iso, o) { return new Date(iso + 'T12:00:00Z').toLocaleDateString(loc, Object.assign({ timeZone: 'UTC' }, o)); }
    var same = range.monday.slice(0, 7) === range.sunday.slice(0, 7);
    var full = { day: 'numeric', month: 'short' };
    if (lang === 'en') return fmt(range.monday, full) + ' to ' + (same ? fmt(range.sunday, { day: 'numeric' }) : fmt(range.sunday, full));
    return 'du ' + (same ? fmt(range.monday, { day: 'numeric' }) : fmt(range.monday, full)) + ' au ' + fmt(range.sunday, full);
  }

  /* ---------- adresses ---------- */
  // Fiche seule : même page, paramètre ?sc= (combinable avec ?lang=).
  function ficheHref(id) { return '?sc=' + encodeURIComponent(id) + '&lang=' + state.lang; }
  function homeHref() { return '?lang=' + state.lang; }
  function ficheUrlAbs(id) { return location.origin + location.pathname + ficheHref(id); }
  function currentScParam() {
    var m = /[?&]sc=([^&#]*)/.exec(location.search);
    return m ? decodeURIComponent(m[1]) : null;
  }

  /* ---------- persistance (sélection + options) ---------- */
  function loadPersisted() {
    try { state.selected = JSON.parse(lsGet('selection') || '[]'); } catch (e) { state.selected = []; }
    if (!Array.isArray(state.selected)) state.selected = [];
    var o = null;
    try { o = JSON.parse(lsGet('options') || 'null'); } catch (e) { o = null; }
    state.opts = Object.assign({}, DEFAULT_OPTS, o || {});
  }
  function persistSelection() { lsSet('selection', JSON.stringify(state.selected)); }
  function persistOpts() { lsSet('options', JSON.stringify(state.opts)); }

  /* ---------- i18n ---------- */
  function loadDict(lang) {
    return fetch('i18n/' + lang + '.json').then(function (r) {
      if (!r.ok) throw new Error('i18n ' + lang + ' : ' + r.status);
      return r.json();
    });
  }
  function applyStaticI18n() {
    var ui = state.dicts[state.lang].ui;
    $all('[data-i18n]').forEach(function (el) {
      var v = ui[el.getAttribute('data-i18n')];
      if (v != null) el.textContent = v;
    });
    $all('[data-i18n-attr]').forEach(function (el) {
      var parts = el.getAttribute('data-i18n-attr').split(':');
      var v = ui[parts[1]];
      if (v != null) el.setAttribute(parts[0], v);
    });
  }
  function setLang(lang) {
    state.lang = lang;
    document.documentElement.lang = lang;
    applyStaticI18n();
    lsSet('lang', lang);
    if (window.VesperNav) window.VesperNav.setLang(lang);
    renderFilters();
    renderAll();
  }

  /* ---------- filtrage + tri ---------- */
  function filtered() {
    var q = state.q.trim().toLowerCase();
    var out = state.data.filter(function (c) {
      if (q) {
        var hay = (c.id + ' ' + c.name + ' ' + (c.name_fr || '') + ' ' + c.guidelineName).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      if (state.fp.length && state.fp.indexOf(c.principle) < 0) return false;
      if (state.fl.length && state.fl.indexOf(c.level) < 0) return false;
      if (state.fv.length && state.fv.indexOf(c.version) < 0) return false;
      if (state.ft.length) {
        var tags = c.disability_tags || [];
        var hit = state.ft.some(function (x) { return tags.indexOf(x) > -1; });
        if (!hit) return false;
      }
      return true;
    });
    var dir = state.sortDir, key = state.sortKey;
    out.sort(function (a, b) {
      if (key === 'level') { var d = (LEVEL_RANK[a.level] || 0) - (LEVEL_RANK[b.level] || 0); return d !== 0 ? d * dir : cmpId(a.id, b.id); }
      if (key === 'principle') { var d2 = PRINCIPLE_ORDER.indexOf(a.principle) - PRINCIPLE_ORDER.indexOf(b.principle); return d2 !== 0 ? d2 * dir : cmpId(a.id, b.id); }
      return cmpId(a.id, b.id) * dir;
    });
    return out;
  }

  function selectedCriteria() {
    return state.data.filter(function (c) { return isSelected(c.id); });
  }

  // Sélection groupée : principe → règle → critères, dans l'ordre des WCAG.
  function buildGroups() {
    var items = selectedCriteria();
    var groups = [];
    PRINCIPLE_ORDER.forEach(function (pk) {
      var inP = items.filter(function (c) { return c.principle === pk; });
      if (!inP.length) return;
      var gids = [];
      inP.forEach(function (c) { if (gids.indexOf(c.guidelineId) < 0) gids.push(c.guidelineId); });
      gids.sort(cmpId);
      groups.push({
        key: pk,
        guidelines: gids.map(function (gid) {
          var gitems = inP.filter(function (c) { return c.guidelineId === gid; }).sort(function (a, b) { return cmpId(a.id, b.id); });
          return { gid: gid, gname: gitems[0].guidelineName, items: gitems };
        })
      });
    });
    return groups;
  }

  /* ---------- rendu : pastilles et blocs communs ---------- */
  // Dans le tableau : pastille courte (A, AA, AAA) ; le mot « Niveau » reste pour les lecteurs d'écran.
  function levelBadge(c) { return '<span class="pill pill--short"><span class="visually-hidden">' + esc(t('levelWord')) + ' </span>' + esc(c.level) + '</span>'; }
  function levelPill(c) { return '<span class="pill">' + esc(tf('levelPill', { l: c.level })) + '</span>'; }
  function orderedTags(c) {
    return (c.disability_tags || []).slice().sort(function (a, b) { return TAG_ORDER.indexOf(a) - TAG_ORDER.indexOf(b); });
  }
  function xrefChips(c) {
    var xr = c.xref || {}, chips = [];
    if ((xr.en301549 || []).length) chips.push(['xrefEn301549', xr.en301549.join(', ')]);
    if ((xr.rgaa || []).length) chips.push(['xrefRgaa', xr.rgaa.join(', ')]);
    if ((xr.qc || []).length) chips.push(['xrefQc', t('xrefQcShort')]);
    return chips;
  }

  /* ---------- rendu : filtres ---------- */
  function makeCheck(key, val, label) {
    var lbl = document.createElement('label');
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = state[key].indexOf(val) > -1;
    cb.addEventListener('change', function () {
      var cur = state[key];
      state[key] = cb.checked ? cur.concat([val]) : cur.filter(function (v) { return v !== val; });
      renderTable();
    });
    lbl.appendChild(cb);
    lbl.appendChild(document.createTextNode(' ' + label));
    return lbl;
  }
  function renderFilters() {
    if (!state.data.length) return;
    var versions = [];
    state.data.forEach(function (c) { if (versions.indexOf(c.version) < 0) versions.push(c.version); });
    versions.sort();
    var tagsPresent = TAG_ORDER.filter(function (tag) {
      return state.data.some(function (c) { return (c.disability_tags || []).indexOf(tag) > -1; });
    });
    var pEl = $('#filterPrinciple'); pEl.innerHTML = '';
    PRINCIPLE_ORDER.forEach(function (pk) { pEl.appendChild(makeCheck('fp', pk, principleLabel(pk))); });
    var lEl = $('#filterLevel'); lEl.innerHTML = '';
    ['A', 'AA', 'AAA'].forEach(function (l) { lEl.appendChild(makeCheck('fl', l, l)); });
    var vEl = $('#filterVersion'); vEl.innerHTML = '';
    versions.forEach(function (v) { vEl.appendChild(makeCheck('fv', v, 'WCAG ' + v)); });
    var tEl = $('#filterDisability'); tEl.innerHTML = '';
    tagsPresent.forEach(function (tag) { tEl.appendChild(makeCheck('ft', tag, tagLabel(tag))); });
  }

  /* ---------- rendu : carte « Critère de la semaine » ---------- */
  function renderWeek() {
    var wrap = $('#weekWrap');
    var w = state.week, c = w && byId(w.id);
    if (!c) { wrap.hidden = true; wrap.innerHTML = ''; return; }
    var tags = orderedTags(c).map(function (tag) { return '<li>' + esc(tagLabel(tag)) + '</li>'; }).join('');
    wrap.innerHTML =
      '<div class="week-card">' +
        '<div class="week-head">' +
          '<p class="week-kicker" id="weekKicker">' + esc(tf('weekKicker', { range: formatRange(w.range, state.lang) })) + '</p>' +
          '<p class="week-rotation">' + esc(t('weekRotation')) + '</p>' +
        '</div>' +
        '<div class="week-title"><span class="week-num">' + esc(c.id) + '</span><h2 id="weekName">' + esc(critName(c)) + '</h2>' + levelPill(c) + '</div>' +
        '<div class="week-cols">' +
          '<div><h3>' + esc(t('ficheStandard')) + '</h3><p>' + esc(L(c.description)) + '</p></div>' +
          '<div><h3>' + esc(t('fichePlain')) + '</h3><p>' + esc(L(c.plain)) + '</p></div>' +
        '</div>' +
        '<div class="week-foot">' +
          (tags ? '<div class="week-concerns"><h3>' + esc(t('ficheConcerne')) + '</h3><ul>' + tags + '</ul></div>' : '<div></div>') +
          '<div class="week-actions">' +
            '<a class="btn primary" href="' + esc(ficheHref(c.id)) + '">' + esc(t('weekOpen')) + '</a>' +
            '<a class="ext-link" href="' + esc(BLOG_URL[state.lang]) + '" target="_blank" rel="noopener">' + esc(t('weekBlog')) +
              ' <span aria-hidden="true">↗</span><span class="visually-hidden">' + esc(t('newTab')) + '</span></a>' +
          '</div>' +
        '</div>' +
      '</div>';
    wrap.hidden = false;
  }

  /* ---------- rendu : fiche dépliée (dans le tableau) ---------- */
  function ficheHtml(c) {
    var parts = ['<div class="fiche">'];
    var cols = [];
    if (L(c.description)) cols.push('<div><h3>' + esc(t('ficheStandard')) + '</h3><p>' + esc(L(c.description)) + '</p></div>');
    if (L(c.plain)) cols.push('<div><h3>' + esc(t('fichePlain')) + '</h3><p>' + esc(L(c.plain)) + '</p></div>');
    if (cols.length) parts.push('<div class="fiche-cols">' + cols.join('') + '</div>');
    if (L(c.remediation)) parts.push('<div><h3>' + esc(t('ficheRemediation')) + '</h3><p>' + esc(L(c.remediation)) + '</p></div>');
    var tags = orderedTags(c);
    if (tags.length) {
      parts.push('<div><h3>' + esc(t('ficheConcerne')) + '</h3><div class="concerne">' +
        tags.map(function (tag) { return '<span class="tag">' + esc(tagLabel(tag)) + '</span>'; }).join('') + '</div></div>');
    }
    var chips = xrefChips(c), note = L(c.xref_note);
    if (chips.length || note) {
      parts.push('<div><h3>' + esc(t('asideXref')) + '</h3>' +
        (chips.length ? '<div class="xref-list">' + chips.map(function (x) { return '<span class="xref-chip">' + esc(t(x[0]) + ' : ' + x[1]) + '</span>'; }).join('') + '</div>' : '') +
        (note ? '<p class="xref-note">' + esc(note) + '</p>' : '') + '</div>');
    }
    parts.push('<div class="src-links">' +
      '<a href="' + esc(ficheHref(c.id)) + '">' + esc(t('weekOpen')) + ' <span class="visually-hidden">' + esc(c.id) + '</span></a>' +
      '<a href="' + esc(c.url) + '" target="_blank" rel="noreferrer">' + esc(t('linkSpec')) + ' <span aria-hidden="true">↗</span><span class="visually-hidden">' + esc(t('newTab')) + '</span></a>' +
      '<a href="' + esc(c.understandingUrl) + '" target="_blank" rel="noreferrer">' + esc(tf('linkUnderstanding', { id: c.id })) + ' <span aria-hidden="true">↗</span><span class="visually-hidden">' + esc(t('newTab')) + '</span></a>' +
      '</div>');
    parts.push('</div>');
    return parts.join('');
  }

  /* ---------- rendu : table ---------- */
  function renderTable(focusId) {
    var list = filtered();
    var tbody = $('#tbody');
    tbody.innerHTML = '';
    $('#tableCaption').textContent = t(state.exportMode ? 'tableCaptionExport' : 'tableCaptionDefault');

    list.forEach(function (c) {
      var tr = document.createElement('tr');
      var isOpen = state.expanded.indexOf(c.id) > -1;

      var idTd = document.createElement('td');
      idTd.className = 'sticky-col';
      if (state.exportMode) {
        // Case + identifiant dans un <label> cliquable. Nom accessible : « Exporter 2.4.11 »
        // (contient le texte visible, WCAG 2.5.3).
        var lab = document.createElement('label');
        lab.className = 'id-check';
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = isSelected(c.id);
        cb.addEventListener('change', function () { toggleSelected(c.id, cb.checked); });
        var pre = document.createElement('span');
        pre.className = 'visually-hidden';
        pre.textContent = t('exportCheckPrefix');
        var idSpan = document.createElement('span');
        idSpan.textContent = c.id;
        lab.appendChild(cb); lab.appendChild(pre); lab.appendChild(idSpan);
        idTd.appendChild(lab);
      } else {
        idTd.innerHTML = '<span class="id-text">' + esc(c.id) + '</span>';
      }
      tr.appendChild(idTd);

      var nameTd = document.createElement('td');
      var nameBtn = document.createElement('button');
      nameBtn.type = 'button';
      nameBtn.className = 'row-name-btn';
      nameBtn.setAttribute('data-id', c.id);
      nameBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      nameBtn.innerHTML = '<span class="twisty" aria-hidden="true">' + (isOpen ? '▾' : '▸') + '</span><span>' + esc(critName(c)) + '</span>';
      nameBtn.addEventListener('click', function () {
        var cur = state.expanded;
        state.expanded = isOpen ? cur.filter(function (v) { return v !== c.id; }) : cur.concat([c.id]);
        renderTable(c.id);
      });
      nameTd.appendChild(nameBtn);
      if (state.week && state.week.id === c.id) {
        var chip = document.createElement('span');
        chip.className = 'chip-week';
        chip.textContent = t('weekChip');
        nameTd.appendChild(chip);
      }
      tr.appendChild(nameTd);

      var levelTd = document.createElement('td');
      levelTd.innerHTML = levelBadge(c);
      tr.appendChild(levelTd);

      var verTd = document.createElement('td');
      verTd.innerHTML = '<span class="visually-hidden">' + esc(t('versionWord')) + ' </span>' + esc(c.version);
      verTd.className = 'muted';
      tr.appendChild(verTd);

      var pTd = document.createElement('td');
      pTd.textContent = principleLabel(c.principle);
      tr.appendChild(pTd);

      var glTd = document.createElement('td');
      glTd.textContent = c.guidelineId + ' ' + c.guidelineName;
      glTd.className = 'muted';
      tr.appendChild(glTd);


      tbody.appendChild(tr);

      if (isOpen) {
        var ficheTr = document.createElement('tr');
        ficheTr.className = 'fiche-row';
        var ficheTd = document.createElement('td');
        ficheTd.colSpan = tr.children.length;
        var box = document.createElement('div');
        box.innerHTML = ficheHtml(c);
        ficheTd.appendChild(box.firstChild);
        ficheTr.appendChild(ficheTd);
        tbody.appendChild(ficheTr);
      }
    });

    $('#noResults').hidden = !(state.data.length > 0 && list.length === 0);
    $('#resultLine').textContent = tf('resultLine', { n: list.length, total: state.data.length });
    updateSortArrows();
    syncFicheWidth();
    if (focusId) {
      var again = $('.row-name-btn[data-id="' + focusId + '"]');
      if (again) again.focus();
    }
  }

  // Sur petit écran, le tableau déborde et défile horizontalement (colonne ID fixe) ;
  // la fiche dépliée doit rester lisible sans ce défilement, donc on la cale à la largeur visible.
  function syncFicheWidth() {
    var wrap = $('#tableWrap');
    if (!wrap) return;
    var narrow = window.innerWidth <= 820;
    $all('.fiche').forEach(function (el) {
      el.style.width = narrow ? Math.max(220, wrap.clientWidth - 24) + 'px' : '';
    });
  }

  function updateSortArrows() {
    ['Id', 'Level', 'Principle'].forEach(function (k) {
      var key = k.toLowerCase();
      $('#arr' + k).textContent = state.sortKey === key ? (state.sortDir === 1 ? '▲' : '▼') : '';
    });
  }

  /* ---------- sélection + mode export ---------- */
  function toggleSelected(id, on) {
    var cur = state.selected;
    state.selected = on ? (isSelected(id) ? cur : cur.concat([id])) : cur.filter(function (v) { return v !== id; });
    persistSelection();
    syncSelectionDependents();
  }
  function syncSelectionDependents() {
    renderBanner();
    renderExportPanel();
    renderTabCount();
    var pressed = $('#fichePressBtn');
    if (pressed && state.ficheId) pressed.setAttribute('aria-pressed', isSelected(state.ficheId) ? 'true' : 'false');
  }
  function renderTabCount() {
    var n = state.selected.length;
    // Un seul texte « Export (3) » : les lecteurs d'écran lisent l'espace avant la parenthèse.
    $('#tabExportLabel').textContent = t('tabExport') + (n > 0 ? ' (' + n + ')' : '');
  }
  function renderBanner() {
    var b = $('#exportBanner');
    $('#exportModeBtn').setAttribute('aria-pressed', state.exportMode ? 'true' : 'false');
    $('#exportModeBtn').textContent = t(state.exportMode ? 'exportModeBtnActive' : 'exportModeBtn');
    $('#exportModeBtn').classList.toggle('on', state.exportMode);
    if (!state.exportMode) { b.hidden = true; b.textContent = ''; return; }
    var n = state.selected.length;
    b.innerHTML = esc(t('exportBannerLead') + ' ' + tn('sel', n)) +
      (n > 0 ? ' <a href="#panel-export" id="bannerLink">' + esc(tf('exportBannerLink', { n: n })) + '</a>' : '');
    b.hidden = false;
    var link = $('#bannerLink');
    if (link) link.addEventListener('click', function (e) { e.preventDefault(); setTab('export', true); });
  }

  /* ---------- rendu : onglet Export ---------- */
  function exportFormatLabel(f) { return { pdf: t('fmtPdf'), html: t('fmtHtml'), csv: 'CSV', json: 'JSON' }[f]; }
  function renderExportPanel(focusAfter) {
    var n = state.selected.length;
    var groups = buildGroups();
    var root = $('#reportPanel');
    root.innerHTML = '';
    $('#exportHeading').textContent = tn('exportHead', n);
    $('#noSelection').hidden = n > 0;

    groups.forEach(function (g) {
      var section = document.createElement('section');
      var h3 = document.createElement('h3');
      h3.textContent = PRINCIPLE_LETTER[g.key] + ' · ' + principleLabel(g.key);
      section.appendChild(h3);
      g.guidelines.forEach(function (gl) {
        var box = document.createElement('div');
        box.className = 'guideline-group';
        var h4 = document.createElement('h4');
        h4.textContent = gl.gid + ' ' + gl.gname;
        box.appendChild(h4);
        var ul = document.createElement('ul');
        gl.items.forEach(function (c) {
          var li = document.createElement('li');
          li.innerHTML = '<span class="id">' + esc(c.id) + '</span><span class="nm">' + esc(critName(c)) + '</span>' + levelPill(c);
          var rm = document.createElement('button');
          rm.type = 'button';
          rm.className = 'remove-btn';
          rm.setAttribute('data-id', c.id);
          rm.setAttribute('aria-label', tf('removeAria', { id: c.id }));
          rm.innerHTML = '<span aria-hidden="true">×</span>';
          rm.addEventListener('click', function () { removeFromExport(c.id); });
          li.appendChild(rm);
          ul.appendChild(li);
        });
        box.appendChild(ul);
        section.appendChild(box);
      });
      root.appendChild(section);
    });

    // Bouton d'export : libellé qui suit le format et le nombre de critères.
    var go = $('#exportGoBtn');
    go.textContent = tn('exportGo', n, { fmt: exportFormatLabel(state.opts.format) });
    go.disabled = n === 0;
    syncExportForm();
  }
  // Après un retrait, le focus va sur l'élément suivant (ou sur le titre s'il n'en reste plus).
  function removeFromExport(id) {
    var btns = $all('#reportPanel .remove-btn');
    var idx = btns.map(function (b) { return b.getAttribute('data-id'); }).indexOf(id);
    var nextId = btns[idx + 1] ? btns[idx + 1].getAttribute('data-id') : (btns[idx - 1] ? btns[idx - 1].getAttribute('data-id') : null);
    toggleSelected(id, false);
    if (state.exportMode || $('#tbody')) { renderTable(); }
    var target = nextId && $('#reportPanel .remove-btn[data-id="' + nextId + '"]');
    (target || $('#exportHeading')).focus();
  }

  function syncExportForm() {
    var o = state.opts, f = $('#exportForm');
    $all('input[name="format"]', f).forEach(function (r) { r.checked = r.value === o.format; });
    $all('input[name="inc"]').forEach(function (c) { c.checked = o.inc.indexOf(c.value) > -1; });
    $all('input[name="exlang"]').forEach(function (r) { r.checked = r.value === (o.exlang || state.lang); });
    $('#exportTitle').value = o.title || '';
    $('#pdfHelp').hidden = o.format !== 'pdf';
  }
  function readExportForm() {
    var o = state.opts;
    var fm = $('input[name="format"]:checked'); if (fm) o.format = fm.value;
    o.inc = $all('input[name="inc"]').filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
    var lg = $('input[name="exlang"]:checked'); if (lg) o.exlang = lg.value;
    o.title = $('#exportTitle').value;
    persistOpts();
  }

  /* ---------- onglets (motif ARIA complet) ---------- */
  var TABS = ['table', 'export'];
  function setTab(name, focusPanel) {
    TABS.forEach(function (k) {
      var on = k === name;
      $('#panel-' + k).hidden = !on;
      $('#panel-' + k).classList.toggle('active', on);
      var tab = $('#tab-' + k);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.tabIndex = on ? 0 : -1;
    });
    if (focusPanel) { var h = name === 'export' ? $('#exportHeading') : $('#q'); if (h) h.focus(); }
  }

  /* ---------- exports ---------- */
  function has(inc) { return state.opts.inc.indexOf(inc) > -1; }
  function exportLang() { return state.opts.exlang || state.lang; }
  function docTitle(lang) { return (state.opts.title || '').trim() || t('docDefaultTitle', lang); }
  // Remplace {link} par un lien <a>, le reste du texte étant échappé.
  var COMPASS_URL = 'https://compass.vesperlab.dev/';
  var SITE_URL = { fr: 'https://vesperlab.dev/', en: 'https://vesperlab.dev/en/' };
  function linked(tpl, label, url) {
    var parts = tpl.split('{link}');
    return esc(parts[0]) + '<a href="' + esc(url) + '">' + esc(label) + '</a>' + esc(parts.slice(1).join(''));
  }
  function dateLabel(lang) { return new Date().toLocaleDateString(lang === 'fr' ? 'fr-CA' : 'en-CA'); }

  // Corps du document pour le PDF et la page HTML : une seule structure sémantique
  // (h1 > h2 principe > h3 règle > section critère avec liste de définitions). Jamais de champ d'audit.
  function docBodyHtml(lang) {
    var n = state.selected.length;
    var h = '<h1>' + esc(docTitle(lang)) + '</h1>';
    h += '<p class="doc-meta">' + linked(tf('docGenerated', { date: dateLabel(lang) }, lang), 'Vesper Compass', COMPASS_URL) + ' · ' + esc(tf('docCount', { n: n }, lang)) + '</p>';
    buildGroups().forEach(function (g) {
      h += '<h2>' + esc(PRINCIPLE_LETTER[g.key] + ' · ' + principleLabel(g.key, lang)) + '</h2>';
      g.guidelines.forEach(function (gl) {
        h += '<h3>' + esc(gl.gid + ' ' + gl.gname) + '</h3>';
        gl.items.forEach(function (c) {
          h += '<section class="crit"><h4><span class="crit-id">' + esc(c.id) + '</span> ' + esc(critName(c, lang)) + '</h4>';
          h += '<p class="crit-meta">' + esc(tf('levelPill', { l: c.level }, lang)) + ' · WCAG ' + esc(c.version) + '</p><dl>';
          if (has('description') && L(c.description, lang)) h += '<dt>' + esc(t('ficheStandard', lang)) + '</dt><dd>' + esc(L(c.description, lang)) + '</dd>';
          if (has('plain') && L(c.plain, lang)) h += '<dt>' + esc(t('fichePlain', lang)) + '</dt><dd>' + esc(L(c.plain, lang)) + '</dd>';
          if (has('remediation') && L(c.remediation, lang)) h += '<dt>' + esc(t('ficheRemediation', lang)) + '</dt><dd>' + esc(L(c.remediation, lang)) + '</dd>';
          if (has('tags') && (c.disability_tags || []).length) h += '<dt>' + esc(t('ficheConcerne', lang)) + '</dt><dd>' + esc(orderedTags(c).map(function (x) { return tagLabel(x, lang); }).join(', ')) + '</dd>';
          if (has('xref')) {
            var xr = c.xref || {}, bits = [];
            if ((xr.en301549 || []).length) bits.push(t('xrefEn301549', lang) + ' : ' + xr.en301549.join(', '));
            if ((xr.rgaa || []).length) bits.push(t('xrefRgaa', lang) + ' : ' + xr.rgaa.join(', '));
            if ((xr.qc || []).length) bits.push(t('xrefQc', lang));
            if (bits.length) h += '<dt>' + esc(t('asideXref', lang)) + '</dt><dd>' + esc(bits.join(' · ')) + '</dd>';
          }
          h += '</dl></section>';
        });
      });
    });
    h += '<p class="doc-source">' + linked(t('docSource', lang), COMPASS_URL.replace('https://', ''), COMPASS_URL) + '</p>';
    h += '<p class="doc-source">' + linked(t('docToolOf', lang), 'VesperLab', SITE_URL[lang]) + '</p>';
    return h;
  }

  function download(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function fileBase() { return 'VesperLab-Compass-' + stamp() + '-' + exportLang().toUpperCase(); }

  function exportCsv() {
    var lang = exportLang();
    var cols = [t('colId', lang), t('colName', lang), t('colLevel', lang), t('colPrinciple', lang), t('colGuideline', lang), t('colUrl', lang)];
    if (has('description')) cols.push(t('ficheStandard', lang));
    if (has('plain')) cols.push(t('fichePlain', lang));
    if (has('remediation')) cols.push(t('ficheRemediation', lang));
    if (has('tags')) cols.push(t('colTags', lang));
    if (has('xref')) cols.push(t('colXref', lang));
    var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var lines = [cols.map(q).join(';')];
    buildGroups().forEach(function (g) { g.guidelines.forEach(function (gl) { gl.items.forEach(function (c) {
      var row = [c.id, critName(c, lang), c.level, principleLabel(c.principle, lang), c.guidelineId + ' ' + c.guidelineName, c.url];
      if (has('description')) row.push(L(c.description, lang));
      if (has('plain')) row.push(L(c.plain, lang));
      if (has('remediation')) row.push(L(c.remediation, lang));
      if (has('tags')) row.push(orderedTags(c).map(function (x) { return tagLabel(x, lang); }).join(', '));
      if (has('xref')) {
        var xr = c.xref || {}, bits = [];
        if ((xr.en301549 || []).length) bits.push('EN 301 549 : ' + xr.en301549.join(', '));
        if ((xr.rgaa || []).length) bits.push('RGAA : ' + xr.rgaa.join(', '));
        if ((xr.qc || []).length) bits.push('SGQRI 008 3.0');
        row.push(bits.join(' | '));
      }
      lines.push(row.map(q).join(';'));
    }); }); });
    download(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }), fileBase() + '.csv');
    return lines.length - 1;
  }

  // JSON des critères retenus (données de référence, pas un format d'import d'Auditor). Schéma :
  // { source, schema, generated, language, title, criteria: [ ... ] }.
  function exportJson() {
    var lang = exportLang();
    var items = [];
    buildGroups().forEach(function (g) { g.guidelines.forEach(function (gl) { gl.items.forEach(function (c) {
      var o = { id: c.id, name: critName(c, lang), level: c.level, version: c.version,
        principle: c.principle, guideline: { id: c.guidelineId, name: c.guidelineName }, url: c.url, understandingUrl: c.understandingUrl };
      if (has('description')) o.description = L(c.description, lang);
      if (has('plain')) o.plain = L(c.plain, lang);
      if (has('remediation')) o.remediation = L(c.remediation, lang);
      if (has('tags')) o.disability_tags = (c.disability_tags || []).slice();
      if (has('xref')) o.xref = c.xref || {};
      items.push(o);
    }); }); });
    var out = { source: 'Vesper Compass', schema: 1, generated: stamp(), language: lang, title: docTitle(lang), criteria: items };
    download(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json;charset=utf-8' }), fileBase() + '.json');
    return items.length;
  }

  // Page HTML autonome : titres, lang, styles dans la page, aucune ressource externe.
  function exportHtml() {
    var lang = exportLang();
    var css = 'body{font-family:system-ui,Arial,sans-serif;line-height:1.6;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1c1b19;background:#fff}' +
      'h1{font-family:Georgia,serif;font-size:1.9rem;margin:0 0 .25rem}h2{font-family:Georgia,serif;font-size:1.4rem;margin:2.2rem 0 .5rem;border-bottom:1px solid #b9af9f;padding-bottom:.25rem}' +
      'h3{font-size:1.1rem;margin:1.6rem 0 .4rem}h4{font-size:1rem;margin:1rem 0 .2rem}.crit-id{font-family:ui-monospace,monospace}' +
      '.doc-meta,.crit-meta,.doc-source{color:#555;font-size:.9rem;margin:.1rem 0}dt{font-weight:700;margin-top:.5rem}dd{margin:0 0 0 0}' +
      'section.crit{border-top:1px solid #ddd;padding-bottom:.4rem}a{color:#2f5d12}@media print{body{margin:0}}';
    var html = '<!DOCTYPE html>\n<html lang="' + lang + '">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<title>' + esc(docTitle(lang)) + '</title>\n<style>' + css + '</style>\n</head>\n<body>\n<main>\n' + docBodyHtml(lang) + '\n</main>\n</body>\n</html>\n';
    download(new Blob([html], { type: 'text/html;charset=utf-8' }), fileBase() + '.html');
    return state.selected.length;
  }

  // PDF : on imprime #print-root (structure sémantique). Pour que le PDF enregistré porte le bon
  // titre et la bonne langue, <title> et <html lang> changent le temps de l'impression.
  // Chrome et Edge : balisé avec langue, sans signets. Firefox : balisé avec signets, sans langue. Safari : non vérifié (voir README).
  function exportPdf() {
    var lang = exportLang();
    var prevTitle = document.title, prevLang = document.documentElement.lang;
    var root = $('#print-root');
    root.setAttribute('lang', lang);
    root.innerHTML = docBodyHtml(lang);
    document.title = docTitle(lang);
    document.documentElement.lang = lang;
    var restored = false;
    function restore() {
      if (restored) return; restored = true;
      document.title = prevTitle; document.documentElement.lang = prevLang;
      root.innerHTML = '';
      ['pointerdown', 'keydown'].forEach(function (e) { document.removeEventListener(e, restore, true); });
    }
    // Chrome peut relire le titre après l'événement afterprint (aperçu qui se régénère) : on garde le
    // titre et la langue jusqu'au prochain geste de la personne, ou 60 secondes au plus.
    window.addEventListener('afterprint', function () {
      ['pointerdown', 'keydown'].forEach(function (e) { document.addEventListener(e, restore, true); });
    }, { once: true });
    window.print();
    setTimeout(restore, 60000);
    return state.selected.length;
  }

  function runExport() {
    if (!state.selected.length) return;
    readExportForm();
    var f = state.opts.format, n = 0;
    if (f === 'csv') n = exportCsv();
    else if (f === 'json') n = exportJson();
    else if (f === 'html') n = exportHtml();
    else n = exportPdf();
    notify(f === 'pdf' ? t('toastPdfHelp') : tf('toastExported', { fmt: exportFormatLabel(f), n: n }));
  }

  /* ---------- remise à zéro (dialogue natif) ---------- */
  function resetAll() {
    state.selected = [];
    state.opts = Object.assign({}, DEFAULT_OPTS, { exlang: null, title: '' });
    persistSelection(); persistOpts();
    renderTable();
    syncSelectionDependents();
    notify(t('toastReset'));
  }

  /* ---------- vue : fiche seule ---------- */
  function neighbours(c) {
    var ids = sortedIds(), i = ids.indexOf(c.id);
    return { n: i + 1, total: ids.length, prev: ids[i - 1] || null, next: ids[i + 1] || null };
  }
  function renderFiche(c) {
    var nb = neighbours(c);
    var host = $('#view-fiche');
    var isWeek = state.week && state.week.id === c.id;
    var tags = orderedTags(c);
    var chips = xrefChips(c);
    var sameRule = state.data.filter(function (x) { return x.guidelineId === c.guidelineId && x.id !== c.id; }).sort(function (a, b) { return cmpId(a.id, b.id); });
    var ext = ' <span aria-hidden="true">↗</span><span class="visually-hidden">' + esc(t('newTab')) + '</span>';
    function nav(id, labelKey, cls) {
      if (!id) return '<span></span>';
      var x = byId(id);
      return '<a class="crit-nav ' + cls + '" href="' + esc(ficheHref(id)) + '"><span class="crit-nav__lab">' + esc(t(labelKey)) + '</span><span class="crit-nav__name">' + esc(id + ' ' + critName(x)) + '</span></a>';
    }
    host.innerHTML =
      '<div class="wrap fiche-page">' +
        '<div class="fiche-top"><a class="back-link" href="' + esc(homeHref()) + '"><span aria-hidden="true">←</span> ' + esc(t('backToCompass')) + '</a>' +
        '<p class="fiche-count">' + esc(tf('ficheCount', { n: nb.n, total: nb.total })) + '</p></div>' +
        '<p class="fiche-kicker">' + esc(principleLabel(c.principle) + ' · ' + c.guidelineId + ' ' + c.guidelineName) + '</p>' +
        '<p class="fiche-num" aria-hidden="true">' + esc(c.id) + '</p>' +
        '<h1 id="ficheTitle" tabindex="-1"><span class="visually-hidden">' + esc(c.id) + '</span> ' + esc(critName(c)) + '</h1>' +
        '<ul class="fiche-chips">' +
          '<li class="pill">' + esc(tf('levelPill', { l: c.level })) + '</li>' +
          '<li class="pill">' + esc(tf('ficheAdded', { v: c.version })) + '</li>' +
          (isWeek ? '<li class="pill pill--week">' + esc(tf('weekKicker', { range: formatRange(state.week.range, state.lang) })) + '</li>' : '') +
        '</ul>' +
        '<div class="fiche-actions">' +
          '<button type="button" class="btn" id="copyLinkBtn">' + esc(t('copyLink')) + '</button>' +
          '<button type="button" class="btn" id="fichePressBtn" aria-pressed="' + (isSelected(c.id) ? 'true' : 'false') + '">' + esc(t('addToExport')) + '</button>' +
          '<span id="ficheStatus" class="fiche-status" role="status"></span>' +
        '</div>' +
        '<div class="fiche-grid">' +
          '<div class="fiche-main">' +
            (L(c.description) ? '<h2>' + esc(t('ficheStandard')) + '</h2><p>' + esc(L(c.description)) + '</p>' : '') +
            (L(c.plain) ? '<h2>' + esc(t('fichePlain')) + '</h2><p>' + esc(L(c.plain)) + '</p>' : '') +
            (L(c.remediation) ? '<h2>' + esc(t('ficheRemediation')) + '</h2><p>' + esc(L(c.remediation)) + '</p>' : '') +
          '</div>' +
          '<aside class="fiche-aside" aria-label="' + esc(t('ficheConcerne')) + '">' +
            (tags.length ? '<h2>' + esc(t('ficheConcerne')) + '</h2><ul class="tag-list">' + tags.map(function (x) { return '<li>' + esc(tagLabel(x)) + '</li>'; }).join('') + '</ul>' : '') +
          '</aside>' +
        '</div>' +
        '<div class="fiche-more">' +
          ((chips.length || L(c.xref_note)) ? '<section><h2>' + esc(t('asideXref')) + '</h2>' + (chips.length ? '<dl class="xref-dl">' + chips.map(function (x) { return '<dt>' + esc(t(x[0])) + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('') + '</dl>' : '') + (L(c.xref_note) ? '<p class="xref-note">' + esc(L(c.xref_note)) + '</p>' : '') + '</section>' : '') +
          '<section><h2>' + esc(t('asideSources')) + '</h2><ul class="src-list">' +
            '<li><a href="' + esc(c.url) + '" target="_blank" rel="noopener">' + esc(t('linkSpec')) + ext + '</a></li>' +
            '<li><a href="' + esc(c.understandingUrl) + '" target="_blank" rel="noopener">' + esc(tf('linkUnderstanding', { id: c.id })) + ext + '</a></li></ul></section>' +
          (sameRule.length ? '<section><h2>' + esc(t('asideReadWith')) + '</h2><ul class="src-list">' + sameRule.map(function (x) { return '<li><a href="' + esc(ficheHref(x.id)) + '">' + esc(x.id + ' ' + critName(x)) + '</a></li>'; }).join('') + '</ul></section>' : '') +
        '</div>' +
        '<nav class="crit-navs" aria-label="' + esc(t('critNav')) + '">' + nav(nb.prev, 'prevCrit', 'is-prev') + nav(nb.next, 'nextCrit', 'is-next') + '</nav>' +
      '</div>';
    state.ficheId = c.id;
    document.title = c.id + ' ' + critName(c) + ', Vesper Compass';
    $('#copyLinkBtn').addEventListener('click', function () { copyLink(c.id); });
    $('#fichePressBtn').addEventListener('click', function () {
      var on = !isSelected(c.id);
      toggleSelected(c.id, on);
      $('#ficheStatus').textContent = tf(on ? 'addedToExport' : 'removedFromExport', { id: c.id });
    });
  }
  function copyLink(id) {
    var url = ficheUrlAbs(id), st = $('#ficheStatus');
    function ok() { st.textContent = t('linkCopied'); }
    function ko() { st.textContent = t('linkCopyFailed'); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(ok, ko);
    else ko();
  }

  /* ---------- routage : ?sc= affiche la fiche seule ---------- */
  function renderAll() {
    var sc = currentScParam(), c = sc && byId(sc);
    $('#view-home').hidden = !!c;
    $('#view-fiche').hidden = !c;
    if (c) { renderFiche(c); return; }
    state.ficheId = null;
    document.title = t('docTitle');
    renderWeek();
    renderTable();
    renderBanner();
    renderExportPanel();
    renderTabCount();
    var miss = $('#notFoundMsg');
    if (miss) miss.remove();
    if (sc && !c) {
      var p = document.createElement('p');
      p.id = 'notFoundMsg'; p.className = 'not-found'; p.setAttribute('role', 'status');
      p.textContent = tf('notFound', { value: sc });
      $('#view-home').insertBefore(p, $('#view-home').firstChild);
    }
  }

  /* ---------- liaisons ---------- */
  function bind() {
    // Aide d'installation de Sonar : bouton + panneau sur toute la largeur de la carte.
    var helpBtn = $('#sonarHelpBtn'), helpBox = $('#sonarHelp');
    helpBtn.addEventListener('click', function () {
      var open = helpBtn.getAttribute('aria-expanded') !== 'true';
      helpBtn.setAttribute('aria-expanded', String(open));
      helpBox.hidden = !open;
    });
    TABS.forEach(function (k, i) {
      var tab = $('#tab-' + k);
      tab.addEventListener('click', function () { setTab(k); });
      tab.addEventListener('keydown', function (e) {
        var j = null;
        if (e.key === 'ArrowRight') j = (i + 1) % TABS.length;
        else if (e.key === 'ArrowLeft') j = (i + TABS.length - 1) % TABS.length;
        else if (e.key === 'Home') j = 0;
        else if (e.key === 'End') j = TABS.length - 1;
        if (j === null) return;
        e.preventDefault();
        setTab(TABS[j]);
        $('#tab-' + TABS[j]).focus();
      });
    });
    $('#q').addEventListener('input', function (e) { state.q = e.target.value; renderTable(); });
    $('#skipSearch').addEventListener('click', function () { setTab('table'); });
    $('#resetFiltersBtn').addEventListener('click', function () {
      state.q = ''; state.fp = []; state.fl = []; state.fv = []; state.ft = [];
      $('#q').value = '';
      renderFilters(); renderTable();
    });
    $('#exportModeBtn').addEventListener('click', function () {
      state.exportMode = !state.exportMode;
      renderBanner();
      renderTable();
    });
    function sortBy(key) {
      if (state.sortKey === key) { state.sortDir *= -1; } else { state.sortKey = key; state.sortDir = 1; }
      renderTable();
    }
    $('#sortId').addEventListener('click', function () { sortBy('id'); });
    $('#sortLevel').addEventListener('click', function () { sortBy('level'); });
    $('#sortPrinciple').addEventListener('click', function () { sortBy('principle'); });

    $('#backToGlossary').addEventListener('click', function (e) { e.preventDefault(); setTab('table', true); });
    $('#exportForm').addEventListener('change', function () { readExportForm(); renderExportPanel(); });
    $('#exportForm').addEventListener('input', function (e) { if (e.target.id === 'exportTitle') readExportForm(); });
    $('#exportForm').addEventListener('submit', function (e) { e.preventDefault(); runExport(); });

    var dlg = $('#resetDialog');
    $('#resetAllBtn').addEventListener('click', function () { if (dlg.showModal) dlg.showModal(); else if (window.confirm(t('resetDialogTitle'))) resetAll(); });
    $('#resetCancel').addEventListener('click', function () { dlg.close(); });
    $('#resetConfirm').addEventListener('click', function () { dlg.close(); resetAll(); $('#exportHeading').focus(); });

    // La pastille de langue de l'en-tête partagé : on change de langue sans recharger la page.
    document.addEventListener('vesper-nav:lang', function (e) {
      e.preventDefault();
      var next = e.detail.lang;
      var u = new URL(location.href); u.searchParams.set('lang', next);
      history.replaceState(null, '', u.search + u.hash);
      setLang(next);
    });

    window.addEventListener('resize', syncFicheWidth);

    var backToTop = $('#backToTop');
    window.addEventListener('scroll', function () { backToTop.hidden = window.scrollY < 400; }, { passive: true });
    backToTop.addEventListener('click', function () {
      var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }

  /* ---------- démarrage ---------- */
  loadPersisted();
  bind();
  // ?lang=fr|en dans l'URL prime sur la préférence enregistrée : permet à un site tiers
  // (le Toolkit, le blog) de renvoyer directement vers la bonne langue sans surprise.
  var urlLangMatch = /[?&]lang=(fr|en)\b/.exec(location.search);
  var wantLang = (urlLangMatch && urlLangMatch[1]) || lsGet('lang') ||
    ((navigator.language || '').toLowerCase().indexOf('en') === 0 ? 'en' : 'fr');

  function getJson(url) {
    return fetch(url).then(function (r) { if (!r.ok) throw new Error(url + ' : ' + r.status); return r.json(); });
  }
  Promise.all([loadDict('fr'), loadDict('en'), getJson('assets/wcag22-public.json'), getJson('assets/compass-rotation.json')])
    .then(function (res) {
      state.dicts = { fr: res[0], en: res[1] };
      state.data = res[2];
      state.rotation = res[3];
      state.week = currentWeek();
      // Une sélection enregistrée peut contenir un identifiant disparu : on le retire.
      state.selected = state.selected.filter(function (id) { return !!byId(id); });
      setLang(wantLang);
      var sc = currentScParam();
      if (sc && byId(sc)) { var h = $('#ficheTitle'); if (h) h.focus({ preventScroll: true }); }
    })
    .catch(function () {
      // Sans dictionnaire, on ne peut afficher qu'un message minimal en français.
      toastEl.textContent = 'Impossible de charger les critères.';
      toastEl.hidden = false;
    });
})();
