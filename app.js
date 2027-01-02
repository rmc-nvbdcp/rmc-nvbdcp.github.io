// Replaces google.script.run: sends each call to the Apps Script web app.
(function () {
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2); }
  function send(fn, args, id, triesLeft) {
    var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 60000);
    return fetch(window.DVCRS_CONFIG.APP_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ fn: fn, args: args, id: id }), signal: stop.signal })
      .then(function (r) { return r.json(); })
      .catch(function (error) {
        // One retry with the SAME id, so the server never saves it twice.
        if (triesLeft > 0 && navigator.onLine) return send(fn, args, id, triesLeft - 1);
        throw error;
      })
      .finally(function () { clearTimeout(timer); });
  }
  function runner(ok, bad) {
    return new Proxy({}, { get: function (_, name) {
      if (name === 'withSuccessHandler') return function (f) { return runner(f, bad); };
      if (name === 'withFailureHandler') return function (f) { return runner(ok, f); };
      return function () {
        send(name, Array.prototype.slice.call(arguments), newId(), 1).then(function (reply) {
          if (!reply.ok) throw new Error(reply.error);
          if (ok) ok(reply.result);
        }).catch(function (error) {
          if (bad) return bad(error);
          if (window.setLoading) setLoading(false);
          if (window.showToast) showToast('No internet connection.', 'error');
        });
      };
    } });
  }
  window.google = { script: {} };
  Object.defineProperty(window.google.script, 'run', { get: function () { return runner(); } });
  window.dvcrsOffline = function () {
    document.getElementById('app').innerHTML = '<div style="text-align:center;padding:40px 16px"><p>No internet connection.</p>' +
      '<button onclick="location.reload()">Try again</button></div>';
  };
  // "Install app on this phone" button on the login screen.
  var installPrompt = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installPrompt = e; });
  window.addEventListener('appinstalled', function () { var b = document.getElementById('dvcrsInstall'); if (b) b.remove(); });
  function addInstallButton() {
    if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone) return;
    var pin = document.querySelector('#app input[type=password]');
    var login = document.querySelector('#app button:not(.lang-toggle)');
    if (!pin || !login || document.getElementById('dvcrsInstall') || document.getElementById('topbar').style.display === 'flex') return;
    var b = document.createElement('button');
    b.type = 'button'; b.id = 'dvcrsInstall'; b.textContent = 'Install app on this phone';
    b.style.cssText = 'background:#fff;color:#123a63;border:1px solid #b7c4d4;margin-top:10px;width:100%;min-height:44px';
    b.onclick = function () {
      if (installPrompt) { installPrompt.prompt(); installPrompt = null; return; }
      var iphone = /iphone|ipad|ipod/i.test(navigator.userAgent);
      showToast(iphone ? 'In Safari, press Share, then Add to Home Screen.' : 'Open the browser menu, then press Install app or Add to Home screen.', 'info');
    };
    login.insertAdjacentElement('afterend', b);
  }
  document.addEventListener('DOMContentLoaded', function () {
    new MutationObserver(addInstallButton).observe(document.getElementById('app'), { childList: true, subtree: true });
    addInstallButton();
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');
})();

;
// ===== script =====

  // Shared wrapper so every call to the server uses the same success/failure
  // handling instead of repeating google.script.run boilerplate everywhere.
  function callServer(functionName, onSuccess, onFailure, args) {
    const runner = google.script.run
      .withSuccessHandler(onSuccess)
      .withFailureHandler(function (error) {
        console.error(error);
        if (onFailure) onFailure(error);
      });
    runner[functionName].apply(runner, args || []);
  }

  function statusBadgeHtml(status) {
    if (status === 'COMPLETE') return '<span class="status-badge status-complete">🟢 REPORT SUBMITTED</span>';
    if (status === 'N/A') return '<span class="status-badge status-na">⚪ NO ACTIVITIES ASSIGNED</span>';
    return '<span class="status-badge status-pending">🔴 REPORT PENDING</span>';
  }

  // ---------- Toast notifications ----------
  function showToast(message, type) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = 'toast ' + (type || 'info');
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, type === 'error' ? 6000 : 4000);
  }

  // Every existing alert() in the app now appears as a toast instead of a
  // blocking popup — green for success messages, red for errors — so none
  // of the other files need to change.
  window.alert = function (message) {
    const text = String(message);
    const isError = /cannot|must be|invalid|denied|not permitted|not found|wrong|error|already|required|failed|🔴/i.test(text);
    showToast(text, isError ? 'error' : 'success');
  };

  // ---------- Loading overlay ----------
  function setLoading(on, message) {
    const loader = document.getElementById('global-loader');
    if (!loader) return;
    const msg = document.getElementById('loaderMsg');
    if (msg) msg.textContent = message || 'Loading…';
    loader.classList.toggle('active', !!on);
  }
  // ---------- "My Working Area" button beside "Generate My Report" in the top bar ----------
  (function () {
    const WORKER_ROLES = ['ASHA', 'MPHW', 'VCT'];
    function addMyAreaButton() {
      const gen = document.querySelector('[onclick*="showGenerateMyReport"]');
      const existing = document.getElementById('topMyAreaBtn');
      const role = window.currentUser && window.currentUser.Role;
      if (!gen || WORKER_ROLES.indexOf(role) === -1) {
        if (existing) existing.remove();
        return;
      }
      if (existing) return;
      const btn = gen.cloneNode(false);          // same class/style as Generate My Report
      btn.id = 'topMyAreaBtn';
      btn.removeAttribute('data-i18n');          // so it is not translated as "Generate My Report"
      btn.setAttribute('onclick', 'openMyAreas_(loadWorkerDashboard)');
      btn.textContent = 'My Working Area';
      gen.insertAdjacentElement('afterend', btn);
    }
    new MutationObserver(addMyAreaButton).observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', addMyAreaButton);
  })();

;
// ===== login =====

  document.addEventListener('DOMContentLoaded', function () {
    // The old top-button helper in worker.html is not needed any more.
    // My Working Area is now a normal menu tab (see NAV_BY_ROLE_ below).
    window.addTopMyAreaButton_ = function () {};
    checkSession();
  });


  // Navigation bar items per role. "action" is the name of an existing
  // screen-loading function elsewhere in the app.
  const NAV_BY_ROLE_ = {
    SUPERVISOR: [
      { label: 'Dashboard', action: 'loadSupervisorDashboard' },
      { label: 'My Team', action: 'showTeamSetup' },
      { label: 'Premises Survey', action: 'showCommercialPremises' }
    ],
    ADMIN: [
      { label: 'Dashboard', action: 'loadAdminDashboard' },
      { label: 'People & Wards', action: 'showAdminSetup' },
      { label: 'Premises Survey', action: 'showCommercialPremises' },
      { label: 'Reports', action: 'showGovReport' },
      { label: 'Audit Log', action: 'showAuditLog' },
      { label: 'Master Data', action: 'showAdminMasterData' }
    ],
    INSPECTOR: [
      { label: 'Dashboard', action: 'loadInspectorDashboard' },
      { label: 'Premises Survey', action: 'showCommercialPremises' }
    ],
    ASHA: [
      { label: 'Dashboard', action: 'loadWorkerDashboard' },
      { label: 'Enter My Report', action: 'showEnterMyReport' },
      { label: 'Premises Survey', action: 'showCommercialPremises' },
      { label: 'Generate My Report', action: 'showGenerateMyReport' },
      { label: 'My Working Area', action: 'showMyWorkingArea' }
    ],
    MPHW: [
      { label: 'Dashboard', action: 'loadWorkerDashboard' },
      { label: 'Enter My Report', action: 'showEnterMyReport' },
      { label: 'Premises Survey', action: 'showCommercialPremises' },
      { label: 'Generate My Report', action: 'showGenerateMyReport' },
      { label: 'My Working Area', action: 'showMyWorkingArea' }
    ],
    FW: [
      { label: 'Dashboard', action: 'loadWorkerDashboard' },
      { label: 'Enter My Report', action: 'showEnterMyReport' },
      { label: 'Premises Survey', action: 'showCommercialPremises' },
      { label: 'Generate My Report', action: 'showGenerateMyReport' }
    ],
    VCT: [
      { label: 'Dashboard', action: 'loadWorkerDashboard' },
      { label: 'Enter My Report', action: 'showEnterMyReport' },
      { label: 'Premises Survey', action: 'showCommercialPremises' },
      { label: 'Generate My Report', action: 'showGenerateMyReport' },
      { label: 'My Working Area', action: 'showMyWorkingArea' }
    ]
  };


  // Opens the "My Working Area" screen. When the worker finishes or
  // cancels, go back to the Dashboard tab.
  function showMyWorkingArea() {
    if (typeof openMyAreas_ !== 'function') return;
    openMyAreas_(function () {
      const first = document.querySelector('#mainnav button');
      if (first) setActiveNav(first);
      if (typeof loadWorkerDashboard === 'function') loadWorkerDashboard();
    });
  }
  window.showMyWorkingArea = showMyWorkingArea;


  function checkSession() {
    const token = localStorage.getItem('dvcrs_session_token');
    if (!token) {
      showLoginForm();
      return;
    }
    window.sessionToken = token;
    callServer('getStartup', function (result) {
      if (!result.success) {
        showLoginForm();
        return;
      }
      window.currentUser = result.user;
      showShell(result.user);
      loadDashboardForRole(result.user.Role, result.startup);
    }, window.dvcrsOffline, [token]);
  }


  // ---------- Top bar + nav ----------
  function showShell(user) {
    document.getElementById('topbar').style.display = 'flex';
    document.getElementById('tbName').textContent = user.Employee_Name || '';
    document.getElementById('tbMeta').textContent =
      (user.Designation || user.Role || '') + (user.Ward ? ' · Ward ' + user.Ward : '');
    const initials = String(user.Employee_Name || '?').trim().split(/\s+/)
      .map(function (w) { return w.charAt(0); }).slice(0, 2).join('').toUpperCase();
    document.getElementById('tbAvatar').textContent = initials;
    buildNav(user.Role, user);
  }


  function hideShell() {
    document.getElementById('topbar').style.display = 'none';
    const nav = document.getElementById('mainnav');
    nav.style.display = 'none';
    nav.innerHTML = '';
  }


  function buildNav(role, user) {
    const nav = document.getElementById('mainnav');
    // Workers see Premises Survey only if their Supervisor has ticked it.
    const isWorker = ['ASHA', 'MPHW', 'FW', 'VCT'].indexOf(role) !== -1;
    const items = (NAV_BY_ROLE_[role] || []).filter(function (item) {
      return !isWorker || item.action !== 'showCommercialPremises' || (user && user.canPremises);
    });
    nav.innerHTML = '';
    if (items.length < 2) {
      nav.style.display = 'none';
      return;
    }
    items.forEach(function (item, idx) {
      const btn = document.createElement('button');
      btn.textContent = item.label;
      if (idx === 0) btn.className = 'active';
      btn.onclick = function () {
        setActiveNav(btn);
        if (typeof window[item.action] === 'function') window[item.action]();
      };
      nav.appendChild(btn);
    });
    nav.style.display = 'flex';
  }


  function setActiveNav(activeBtn) {
    Array.prototype.forEach.call(document.querySelectorAll('#mainnav button'), function (b) {
      b.classList.remove('active');
    });
    activeBtn.classList.add('active');
  }


  // ---------- Gujarati for the login screen only ----------
  const LOGIN_GU_ = {
    'Employee ID': 'કર્મચારી આઈડી',
    'Your Employee ID': 'તમારો કર્મચારી આઈડી',
    'Employee ID and PIN are required.': 'કર્મચારી આઈડી અને પિન જરૂરી છે.',
    'Employee ID not found. Type it exactly as it was given to you.': 'કર્મચારી આઈડી મળ્યો નથી. તમને આપેલો આઈડી બરાબર લખો.',
    'Incorrect PIN.': 'પિન ખોટો છે.',
    'This account is inactive. Contact your Admin.': 'આ ખાતું બંધ છે. તમારા એડમિનનો સંપર્ક કરો.',
    'Two accounts have this Employee ID. Ask your Admin to fix it.': 'બે ખાતાઓનો કર્મચારી આઈડી સમાન છે. એડમિનને સુધારવા કહો.',
    'Too many wrong tries. Please wait 10 minutes and try again.': 'ઘણા ખોટા પ્રયાસો થયા. કૃપા કરીને ૧૦ મિનિટ રાહ જુઓ અને ફરી પ્રયાસ કરો.'
  };


  function loginIsGu_() {
    let l = '';
    try {
      l = window.rmcGetLanguage ? window.rmcGetLanguage() : (localStorage.getItem('dvcrs_lang') || '');
    } catch (e) { l = ''; }
    return String(l || '').toLowerCase().indexOf('gu') === 0;
  }


  function applyLoginGu_() {
    const gu = loginIsGu_();
    Array.prototype.forEach.call(document.querySelectorAll('#app [data-en]'), function (el) {
      const en = el.getAttribute('data-en');
      const txt = (gu && LOGIN_GU_[en]) ? LOGIN_GU_[en] : en;
      if (el.textContent !== txt) el.textContent = txt;
    });
    Array.prototype.forEach.call(document.querySelectorAll('#app [data-en-ph]'), function (el) {
      const en = el.getAttribute('data-en-ph');
      const txt = (gu && LOGIN_GU_[en]) ? LOGIN_GU_[en] : en;
      if (el.placeholder !== txt) el.placeholder = txt;
    });
  }
  setInterval(applyLoginGu_, 500);
  document.addEventListener('click', function () { setTimeout(applyLoginGu_, 80); });


  function showLoginError_(msg) {
    const el = document.getElementById('loginError');
    if (!el) return;
    if (msg) {
      el.setAttribute('data-en', msg);
      applyLoginGu_();
    } else {
      el.removeAttribute('data-en');
      el.textContent = '';
    }
  }


  // ---------- Login screen ----------
  function showLoginForm() {
    localStorage.removeItem('dvcrs_session_token');
    window.sessionToken = null;
    hideShell();


    const app = document.getElementById('app');
    let html = '<div class="center-box">';
    html += '  <div class="login-badge">RMC</div>';
    html += '  <h2 style="margin:0 0 4px;">RMC-DVCRS</h2>';
    html += '  <p style="margin:0 0 20px;">Daily Vector Control &amp; Field Activity Reporting<br>Rajkot Municipal Corporation</p>';
    html += '  <div class="field"><label data-en="Employee ID">Employee ID</label>';
    html += '    <input type="text" id="loginName" data-en-ph="Your Employee ID" placeholder="Your Employee ID" autocapitalize="characters" autocomplete="username" autocorrect="off" spellcheck="false"></div>';
    html += '  <div class="field"><label>PIN</label>';
    html += '    <input type="password" id="loginPin" inputmode="numeric" placeholder="4-6 digit PIN" autocomplete="current-password"></div>';
    html += '  <button class="btn btn-primary" id="loginBtn" style="width:100%;" onclick="attemptLogin()">LOGIN</button>';
    html += '  <div class="login-error" id="loginError"></div>';
    html += '</div>';
    app.innerHTML = html;
    applyLoginGu_();


    document.getElementById('loginPin').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') attemptLogin();
    });
    document.getElementById('loginName').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') document.getElementById('loginPin').focus();
    });
  }


  function attemptLogin() {
    const loginId = document.getElementById('loginName').value;
    const pin = document.getElementById('loginPin').value;
    const btn = document.getElementById('loginBtn');


    showLoginError_('');
    btn.disabled = true;
    setLoading(true, 'Signing in…');


    google.script.run
      .withSuccessHandler(function (result) {
        setLoading(false);
        btn.disabled = false;
        if (!result.success) {
          showLoginError_(result.message);
          return;
        }
        localStorage.setItem('dvcrs_session_token', result.token);
        window.sessionToken = result.token;
        window.currentUser = result.user;
        showShell(result.user);
        loadDashboardForRole(result.user.Role, result.startup);
      })
      .withFailureHandler(function () {
        setLoading(false);
        btn.disabled = false;
        showLoginError_('Something went wrong. Please try again.');
      })
      .loginWithPin(loginId, pin);
  }


  function loadDashboardForRole(role, startup) {
    // The first screen's data arrives with login, so no second request is needed.
    if (startup && startup.success) {
      if (role === 'SUPERVISOR') { renderSupervisorBoard_(startup); return; }
      if (role === 'INSPECTOR') {
        window.wardBack = function () { loadInspectorDashboard(window.inspectorDate); };
        renderInspectorDashboard(startup); return;
      }
      if (role === 'ADMIN') { renderAdminDashboard(startup); return; }
      if (['ASHA', 'MPHW', 'FW', 'VCT'].indexOf(role) !== -1) { renderWorkerDashboard(startup); return; }
    }
    if (role === 'SUPERVISOR') { loadSupervisorDashboard(); return; }
    if (role === 'INSPECTOR') { loadInspectorDashboard(); return; }
    if (role === 'ADMIN') { loadAdminDashboard(); return; }
    if (['ASHA', 'MPHW', 'FW', 'VCT'].indexOf(role) !== -1) { loadWorkerDashboard(); return; }
    document.getElementById('app').innerHTML =
      '<div class="error-box">Your role (' + role + ') isn\'t recognized by the app. Contact your Admin.</div>';
  }


  function logoutUser() {
    google.script.run.logout(window.sessionToken);
    localStorage.removeItem('dvcrs_session_token');
    window.sessionToken = null;
    window.currentUser = null;
    showLoginForm();
  }

;
// ===== worker =====

  const FIELD_LABELS_ = {
    housesCovered: 'Houses Covered', containersCovered: 'Containers Covered', positiveHouses: 'Positive Houses',
    positiveContainers: 'Positive Containers', containersCoveredByTemephos: 'Containers Covered by Temephos',
    containersEliminated: 'Containers Eliminated', temephosUsed: 'Temephos Used',
    surveyedHouses: 'Surveyed Houses', foggedHouses: 'Fogged Houses', machinesUsed: 'Machines Used', pyrethrumUsed: 'Pyrethrum Used',
    pitsTreated: 'Pits Treated', positivePits: 'Positive Pits',
    // the unit is part of each name: liquids in Litre, powders in Gram
    btiLiquid: 'BTI Liquid (Litre)', btiPowder: 'BTI Powder (Gram)', mlo: 'MLO (Litre)', diflubenzuron: 'Diflubenzuron 25% (Gram)', oil: 'Oil (Litre)',
    otherLarvicide: 'Other Larvicide (Litre)', otherLarvicideGram: 'Other Larvicide (Gram)',
    feverCases: 'Fever Cases', slidesCollected: 'Slide/RDK Taken', positiveSlides: 'Positive Slides', negativeSlides: 'Negative Slides', pf: 'P.F.', pv: 'P.V.', other: 'Other',
    leafletsDistributed: 'Pamphlet Distribution', schoolWorkshops: 'School Workshops', nightMeetings: 'Night Meetings', rallies: 'Rally', otherActivities: 'Other Activity', beneficiaries: 'Beneficiaries',
    residentialNotices: 'Residential Notice', commercialNotices: 'Commercial Notice', count: 'Number of Notices',
    commercialDefaulters: 'Commercial Defaulters', commercialPenaltyAmount: 'Commercial Penalty (Rs)',
    waterBody: 'Water Body', releaseLocation: 'Fish Release Location', fishType: 'Fish Type',
    fishIntroduce: 'Fish Introduce', quantity: 'No. of Fish Release',   // Fish Release: only these two numbers are reported
    remarks: 'Remarks'
  };
  function fieldDisplayName_(f) { return FIELD_LABELS_[f] || f; }
  // Number boxes that need a decimal point on the phone keypad.
  const DECIMAL_FIELDS_ = ['temephosUsed', 'pyrethrumUsed', 'btiLiquid', 'btiPowder', 'mlo', 'diflubenzuron', 'oil', 'otherLarvicide', 'otherLarvicideGram'];
  window.SUB_AREA_TYPES_ = { 'Street No.': true, 'Main Road': false, 'Quarter No.': true };
  window.currentEntryDate = null;   // the date the worker is working on (Dashboard + Enter form)
  window.entrySubmitting = false;
  window.editingEntryId = null;
  window.actingFor = null;   // set when a Supervisor is correcting one of their workers' reports
  window.pmOnClose = null;   // what to refresh when the premises screen is closed
  window.rgGroupOrder = [];
  window.rgOptions = null;
  window.rgFilterText = '';
  // Dates on the worker's own phone (local date, not UTC).
  function localDate_(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function todayStr_() { return localDate_(new Date()); }
  // The worker's Employee_ID while a Supervisor is correcting that worker's report ('' otherwise).
  function actingId_() { return window.actingFor ? window.actingFor.employeeId : ''; }
  // Today and Yesterday — the only two dates a worker may enter or change.
  function dashboardDates_() {
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    return [
      { value: localDate_(today), label: 'Today (' + localDate_(today) + ')' },
      { value: localDate_(yesterday), label: 'Yesterday (' + localDate_(yesterday) + ')' }
    ];
  }
  // Makes text safe to place inside HTML (worker-typed text, saved values).
  function esc_(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  // Up to 2 decimals, no trailing zeros (0.25 + 0.25 shows 0.5, not 0.5000000001).
  function fmtNum_(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  // True when this entry really has a number for this column.
  // The server only sends a value for an activity that was filled in this entry,
  // so an activity that was not done in this area has no value (shown as "–").
  function entryHasValue_(e, c) {
    return e.values && e.values[c.key] !== undefined && e.values[c.key] !== null;
  }
  // The Edit / Delete buttons use background-color on purpose, so the shared
  // button styling doesn't repaint them.
  const EDIT_BTN_STYLE_ = 'width:auto; margin:0; padding:5px 12px; font-size:12px; background-color:#0e7c86;';
  const DELETE_BTN_STYLE_ = 'width:auto; margin:0; padding:5px 12px; font-size:12px; background-color:#c0392b;';
  // The Dashboard table: one row per entry, one column per number this role
  // records, Edit / Delete at the end of each row, and a total row.
  function entriesTableHtml_(result) {
    const columns = result.columns;
    const canChange = !result.isFinalLocked;
    const totalLabel = result.date === todayStr_() ? 'Today My Report' : 'Total';
    // Two activities can share a column name (e.g. Machines Used under both
    // Fogging and Paradomestic) — show the activity name under those headings.
    const labelCount = {};
    columns.forEach(function (c) {
      const label = fieldDisplayName_(c.field);
      labelCount[label] = (labelCount[label] || 0) + 1;
    });
    const cellStyle = 'padding:8px 10px; text-align:center; white-space:nowrap;';
    const areaStyle = 'position:sticky; left:0; z-index:1; padding:8px 10px; font-weight:600; min-width:90px;';
    let html = '<div class="status-table-wrap"><table class="status-table"><thead><tr>';
    html += '<th style="position:sticky; left:0; z-index:2;">Area</th>';
    columns.forEach(function (c) {
      const label = fieldDisplayName_(c.field);
      html += '<th style="white-space:normal; min-width:72px; text-align:center;">' + label +
        (labelCount[label] > 1 ? '<br><span style="font-weight:400; font-size:10px; text-transform:none;">' + c.activityLabel + '</span>' : '') +
        '</th>';
    });
    if (canChange) html += '<th></th>';
    html += '</tr></thead><tbody>';
    result.entries.forEach(function (e, idx) {
      const bg = idx % 2 === 0 ? '#ffffff' : '#f0f3f7';
      html += '<tr>';
      html += '<td style="' + areaStyle + ' background:' + bg + ';">' + esc_(e.areaDisplay) + '</td>';
      columns.forEach(function (c) {
        if (entryHasValue_(e, c)) {
          html += '<td style="' + cellStyle + ' background:' + bg + ';">' + fmtNum_(e.values[c.key]) + '</td>';
        } else {
          html += '<td style="' + cellStyle + ' background:' + bg + '; color:#9aa7b5;">–</td>';
        }
      });
      if (canChange) {
        if (e.isPremises) {
          html += '<td style="' + cellStyle + ' background:' + bg + ';">' +
            '<button onclick="showCommercialPremises()" style="' + EDIT_BTN_STYLE_ + '">Open</button></td>';
        } else {
          html += '<td style="' + cellStyle + ' background:' + bg + ';">' +
            '<button onclick="editEntry(\'' + e.entryId + '\')" style="' + EDIT_BTN_STYLE_ + ' margin-right:6px;">Edit</button>' +
            '<button onclick="deleteEntry(\'' + e.entryId + '\')" style="' + DELETE_BTN_STYLE_ + '">Delete</button>' +
            '</td>';
        }
      }
      html += '</tr>';
    });
    // Total row
    const totalBg = '#dbeef0';
    html += '<tr>';
    html += '<td style="' + areaStyle + ' background:' + totalBg + '; font-weight:700;">' + totalLabel + '</td>';
    columns.forEach(function (c) {
      let sum = 0;
      result.entries.forEach(function (e) { sum += (e.values[c.key] || 0); });
      html += '<td style="' + cellStyle + ' background:' + totalBg + '; font-weight:700;">' + fmtNum_(sum) + '</td>';
    });
    if (canChange) html += '<td style="background:' + totalBg + ';"></td>';
    html += '</tr>';
    html += '</tbody></table></div>';
    return html;
  }
  // ---------- Dashboard on the phone: one card for each entry ----------
  // For each activity, these numbers are shown big; the rest open under "More details".
  const MAIN_ENTRY_FIELDS_ = ['housesCovered', 'containersCovered', 'positiveHouses', 'positiveContainers'];
  // The columns grouped by activity (in the order the server sends them).
  function activityGroups_(columns) {
    const groups = [];
    const byId = {};
    columns.forEach(function (c) {
      let g = byId[c.activityId];
      if (!g) {
        g = { id: c.activityId, label: c.activityLabel, cols: [] };
        byId[c.activityId] = g;
        groups.push(g);
      }
      g.cols.push(c);
    });
    return groups;
  }
  // Of the given columns, the ones shown big: the 4 main numbers if the activity has them,
  // otherwise its first 4 columns.
  function bigColumns_(cols) {
    const out = [];
    MAIN_ENTRY_FIELDS_.forEach(function (f) {
      for (let i = 0; i < cols.length; i++) {
        if (cols[i].field === f) { out.push(cols[i]); break; }
      }
    });
    if (out.length === 0) return cols.slice(0, 4);
    return out;
  }
  // the name under a big number (the activity name is added when two columns share a name)
  function entryLabelHtml_(c, labelCount) {
    const label = fieldDisplayName_(c.field);
    return '<span>' + esc_(label) + '</span>' +
      (labelCount[label] > 1 ? '<small>' + esc_(c.activityLabel) + '</small>' : '');
  }
  // one big number box on a card: the number, or a grey "–" when that activity was not done in this area
  function entryItemHtml_(e, c, labelCount) {
    const has = entryHasValue_(e, c);
    return '<div class="ent-item' + (has ? '' : ' ent-na') + '"><b>' + (has ? fmtNum_(e.values[c.key]) : '–') + '</b>' +
      entryLabelHtml_(c, labelCount) + '</div>';
  }
  // the coloured line that tells the worker what to do next (phone only)
  function workerHintHtml_(result) {
    if (window.actingFor) return '';
    let cls, icon, text;
    if (result.isFinalLocked) {
      cls = 'ent-hint-purple'; icon = '🟣'; text = 'Locked. This report cannot be changed.';
    } else if (result.overallStatus === 'COMPLETE') {
      cls = 'ent-hint-green'; icon = '🟢'; text = 'Submitted. You can still correct it until it is locked.';
    } else if (result.canFinalSubmit) {
      cls = 'ent-hint-green'; icon = '🟢'; text = 'Ready: tap Final Submission at the bottom.';
    } else {
      cls = 'ent-hint-orange'; icon = '🟠'; text = 'Add your entries. Tap + Add New Entry.';
    }
    return '<div class="ent-mobile ent-hint ' + cls + '"><span>' + icon + '</span> <span>' + text + '</span></div>';
  }
  function entriesCardsHtml_(result) {
    const columns = result.columns;
    const canChange = !result.isFinalLocked;
    const totalLabel = result.date === todayStr_() ? 'Today My Report' : 'Total';
    const noCount = {};   // the activity name is already the heading, so no small label under each number
    const groups = activityGroups_(columns);
    // the dark card: the day's total, only for activities that were really done today
    let html = '<div class="ent-mobile">';
    html += '<div class="ent-sum"><div class="ent-sum-title">' + totalLabel + '</div>';
    groups.forEach(function (g) {
      const anyDone = result.entries.some(function (e) {
        return g.cols.some(function (c) { return entryHasValue_(e, c); });
      });
      if (!anyDone) return;
      html += '<div class="ent-sum-act">' + esc_(g.label) + '</div><div class="ent-sum-grid">';
      bigColumns_(g.cols).forEach(function (c) {
        let sum = 0;
        result.entries.forEach(function (e) { sum += (e.values[c.key] || 0); });
        html += '<div class="ent-sum-item"><b>' + fmtNum_(sum) + '</b>' + entryLabelHtml_(c, noCount) + '</div>';
      });
      html += '</div>';
    });
    html += '</div>';
    // one card for each entry: only the activities done in that entry
    result.entries.forEach(function (e) {
      const n = splitAreaName_(e.areaDisplay);
      html += '<div class="ent-card"><div class="ent-area">';
      if (n.en && n.gu) {
        html += '<div class="ent-en">' + esc_(n.en) + '</div><div class="ent-gu">' + esc_(n.gu) + '</div>';
      } else {
        html += '<div class="ent-en">' + esc_(n.en || n.gu || e.areaDisplay) + '</div>';
      }
      html += '</div>';
      groups.forEach(function (g) {
        const done = g.cols.filter(function (c) { return entryHasValue_(e, c); });
        if (!done.length) return;   // this activity was not done in this entry: show nothing
        const big = bigColumns_(done);
        const rest = done.filter(function (c) { return big.indexOf(c) === -1; });
        html += '<div class="ent-act">' + esc_(g.label) + '</div>';
        html += '<div class="ent-grid">';
        big.forEach(function (c) { html += entryItemHtml_(e, c, noCount); });
        html += '</div>';
        if (rest.length) {
          html += '<details class="ent-more"><summary>More details</summary><div class="ent-grid">';
          rest.forEach(function (c) { html += entryItemHtml_(e, c, noCount); });
          html += '</div></details>';
        }
      });
      if (canChange) {
        html += '<div class="ent-actions">';
        if (e.isPremises) {
          html += '<button type="button" class="ent-btn ent-edit" onclick="showCommercialPremises()"><span>Open</span></button>';
        } else {
          html += '<button type="button" class="ent-btn ent-edit" onclick="editEntry(\'' + e.entryId + '\')"><span aria-hidden="true">✏️</span><span>Edit</span></button>' +
                  '<button type="button" class="ent-btn ent-del" onclick="deleteEntry(\'' + e.entryId + '\')"><span aria-hidden="true">🗑</span><span>Delete</span></button>';
        }
        html += '</div>';
      }
      html += '</div>';
    });
    html += '</div>';
    return html;
  }
  // ---------- Top bar: "My Working Area" beside "Generate My Report" ----------
  const WORKER_ROLES_ = ['ASHA', 'MPHW', 'VCT'];
  let topMyAreaWatcher_ = false;
  function removeTopMyAreaButton_() {
    const old = document.getElementById('topMyAreaBtn');
    if (old) old.remove();
  }
  function watchTopMyAreaCleanup_() {
    if (topMyAreaWatcher_) return;
    const appBox = document.getElementById('app');
    if (!appBox || typeof MutationObserver === 'undefined') return;
    topMyAreaWatcher_ = true;
    new MutationObserver(function () {
      if (!window.sessionToken || window.actingFor ||
          (window.currentUser && window.currentUser.Role && WORKER_ROLES_.indexOf(window.currentUser.Role) === -1)) {
        removeTopMyAreaButton_();
      }
    }).observe(appBox, { childList: true });
  }
  function addTopMyAreaButton_() {
    if (window.actingFor || !window.sessionToken) { removeTopMyAreaButton_(); return; }
    if (window.currentUser && window.currentUser.Role && WORKER_ROLES_.indexOf(window.currentUser.Role) === -1) {
      removeTopMyAreaButton_();
      return;
    }
    watchTopMyAreaCleanup_();
    if (document.getElementById('topMyAreaBtn')) return;
    const appBox = document.getElementById('app');
    let gen = document.querySelector('[onclick*="showGenerateMyReport"]');
    if (!gen) {
      const candidates = document.querySelectorAll('button, a, [role="button"], .nav-tab, .nav-btn, .tab-btn, .nav-link');
      for (let i = 0; i < candidates.length; i++) {
        const el = candidates[i];
        if (appBox && appBox.contains(el)) continue;
        if (el.textContent.trim().toLowerCase() === 'generate my report') { gen = el; break; }
      }
    }
    if (!gen) return;
    const btn = gen.cloneNode(false);
    btn.classList.remove('active');
    btn.removeAttribute('data-i18n');
    if (btn.tagName === 'BUTTON') btn.type = 'button';
    btn.setAttribute('onclick', 'event.preventDefault(); openMyAreas_(loadWorkerDashboard); return false;');
    btn.textContent = 'My Working Area';
    if (gen.parentElement && gen.parentElement.tagName === 'LI') {
      const li = gen.parentElement.cloneNode(false);
      li.id = 'topMyAreaBtn';
      li.classList.remove('active');
      li.appendChild(btn);
      gen.parentElement.insertAdjacentElement('afterend', li);
    } else {
      btn.id = 'topMyAreaBtn';
      gen.insertAdjacentElement('afterend', btn);
    }
  }
  // ---------- Dashboard / Home ----------
  function loadWorkerDashboard() {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading RMC-DVCRS...</p>';
    const dateStr = window.currentEntryDate || todayStr_();
    callServer('getMyReportForDate', renderWorkerDashboard, renderWorkerLoadError, [window.sessionToken, dateStr, actingId_()]);
  }
  function onDashboardDateChange() {
    window.currentEntryDate = document.getElementById('dbDate').value;
    loadWorkerDashboard();
  }
  function renderWorkerLoadError() {
    document.getElementById('app').innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>';
  }
  function renderWorkerDashboard(result) {
    const app = document.getElementById('app');
    if (!result.success) { app.innerHTML = '<div class="error-box">' + result.message + '</div>'; return; }
    window.currentEntryDate = result.date;
    addTopMyAreaButton_();
    let html = '<div class="card">';
    html += '  <div class="app-title">' + (window.actingFor ? esc_(window.actingFor.name) + ' — Edit report' : 'Dashboard') + '</div>';
    if (window.actingFor) html += '  <button onclick="loadSupervisorDashboard()" style="background:#757575; margin-bottom:10px;">← Back to Supervisor Dashboard</button>';
    html += '  <div class="label">Date</div>';
    html += '  <select id="dbDate" onchange="onDashboardDateChange()">';
    dashboardDates_().forEach(function (d) {
      html += '<option value="' + d.value + '"' + (d.value === result.date ? ' selected' : '') + '>' + d.label + '</option>';
    });
    html += '  </select>';
    html += '  <div style="margin-top:10px;">' + statusBadgeHtml(result.overallStatus) + '</div>';
    html += '</div>';
    html += '<div class="card wk-dash">';
    html += workerHintHtml_(result);
    html += '  <div class="label">Entries added so far: ' + result.entries.length + '</div>';
    if (result.entries.length === 0) {
      html += '<p>No entries yet for this date.</p>';
    } else {
      // PC: the table. Phone: one card for each entry.
      html += '<div class="report-desktop ent-desktop">' + entriesTableHtml_(result) + '</div>';
      html += entriesCardsHtml_(result);
    }
    if (!(window.actingFor && result.isFinalLocked)) {
      html += '  <div class="wk-addbar"><button onclick="showEnterMyReport()" style="margin-top:10px;">+ Add New Entry</button></div>';
    }
    html += '</div>';
    if (window.actingFor) {
      html += '<div class="card"><p style="margin:0; ' + (result.isFinalLocked ? 'color:#6a3fa0; font-weight:700;' : 'color:#475569;') + '">' +
        (result.isFinalLocked ? '🟣 This report is locked, so it cannot be changed.'
                              : 'Your changes are saved straight away. When you are done, go back and lock this worker\'s report.') + '</p></div>';
      html += '<div class="wk-spacer"></div>';
      app.innerHTML = html;
      return;
    }
    const ps = result.premisesSummary;
    if (ps) {
      html += '<div class="card"><h3 style="margin:0 0 10px;">Premises Survey</h3>' +
        '<div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(130px,1fr)); gap:8px;">';
      [['Premises visited', ps.visits], ['Notices', ps.notices], ['Defaulters', ps.defaulters], ['Penalty amount (Rs.)', ps.amount]].forEach(function (b) {
        html += '<div style="border:1px solid #dbe3ec; border-radius:10px; padding:10px; text-align:center;">' +
          '<div style="font-size:26px; font-weight:800; color:#0b2a4a;">' + b[1] + '</div><div class="label" style="margin:0;">' + b[0] + '</div></div>';
      });
      html += '</div>';
      if (result.canUsePremises && !window.actingFor) {
        html += '<button type="button" onclick="showCommercialPremises()" style="margin-top:10px; min-height:44px;">Open Premises Survey</button>';
      }
      html += '</div>';
    }
    if (result.nilReason) {
      html += '<div class="card"><p style="margin:0; font-weight:700; color:#2e7d32;">Nil: ' + esc_(result.nilReason) + '</p>';
      if (!result.isFinalLocked) html += '<button type="button" onclick="nilCancel_(\'' + result.date + '\')" style="background:#757575; margin-top:8px; min-height:44px;">Cancel nil report</button>';
      html += '</div>';
    } else if (result.canNil) {
      html += '<div class="card"><div class="label">Not working this day?</div>' +
        '<select id="nilReason" style="font-size:16px; min-height:44px;"><option value="">Choose reason</option><option value="LEAVE">Leave</option><option value="OTHER">Other activity</option></select>' +
        '<button type="button" onclick="nilSubmit_(\'' + result.date + '\')" style="margin-top:8px; min-height:44px;">Submit nil report</button></div>';
    }
    html += '<div class="card">';
    if (result.isFinalLocked || result.overallStatus === 'COMPLETE') {
      html += '  <p style="color:#2e7d32; font-weight:700;">🟢 Report already finally submitted for ' + result.date + '.</p>';
    } else if (result.canFinalSubmit) {
      html += '  <button onclick="doFinalSubmit(\'' + result.date + '\')">🔒 Final Submission</button>';
    } else {
      html += '  <p style="color:#c62828;">🔴 Add at least one entry to make the Final Submission.</p>';
    }
    html += '</div>';
    html += '<div class="wk-spacer"></div>';
    app.innerHTML = html;
  }
  function nilDone_(result) { alert(result.message); if (result.success) loadWorkerDashboard(); }
  function nilSubmit_(dateStr) {
    const reason = document.getElementById('nilReason').value;
    if (!reason) { alert('Please choose a reason.'); return; }
    if (!confirm('Submit a nil report for this date?')) return;
    google.script.run.withSuccessHandler(nilDone_).withFailureHandler(function () { alert('Something went wrong.'); })
      .submitNilReport(window.sessionToken, dateStr, reason);
  }
  function nilCancel_(dateStr) {
    google.script.run.withSuccessHandler(nilDone_).withFailureHandler(function () { alert('Something went wrong.'); })
      .cancelNilReport(window.sessionToken, dateStr);
  }
  function doFinalSubmit(dateStr) {
    if (!confirm('Make the final submission for this date? You can still correct it until it is locked.')) return;
    google.script.run
      .withSuccessHandler(function (result) { alert(result.message); if (result.success) loadWorkerDashboard(); })
      .withFailureHandler(function () { alert('Something went wrong.'); })
      .finalSubmitDailyReport(window.sessionToken, dateStr);
  }
  function deleteEntry(entryId) {
    if (!confirm('Delete this entry? This cannot be undone.')) return;
    google.script.run
      .withSuccessHandler(function (result) {
        alert(result.message);
        if (result.success) loadWorkerDashboard();
      })
      .withFailureHandler(function () { alert('Something went wrong.'); })
      .deleteDailyReportEntry(window.sessionToken, entryId, actingId_());
  }
  // ---------- Edit an existing entry ----------
  function editEntry(entryId) {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading...</p>';
    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { alert(result.message); loadWorkerDashboard(); return; }
        renderEntryForm_(result);
      })
      .withFailureHandler(renderWorkerLoadError)
      .getEntryForEdit(window.sessionToken, entryId, actingId_());
  }
  function finishEdit_() {
    window.editingEntryId = null;
    loadWorkerDashboard();
  }
  // ---------- My Working Area: the worker ticks their own areas from the ward's list ----------
  window.maAreas = [];
  window.maSelected = {};
  window.maReturn = null;
  function openMyAreas_(returnFn) {
    const ov = document.getElementById('premisesOverlay');
    if (ov) { ov.remove(); window.pmOverlay = false; }
    window.maReturn = returnFn || loadWorkerDashboard;
    document.getElementById('app').innerHTML = '<p>Loading...</p>';
    callServer('getMyWorkingAreas', renderMyAreas_, renderWorkerLoadError, [window.sessionToken]);
  }
  function renderMyAreas_(r) {
    const app = document.getElementById('app');
    if (!r.success) {
      app.innerHTML = '<div class="error-box">' + esc_(r.message) + '</div>' +
        '<button onclick="maCancel_()" style="background:#757575; margin-top:8px;">Back</button>';
      return;
    }
    window.maAreas = r.areas;
    window.maSelected = {};
    r.areas.forEach(function (a) { if (a.selected) window.maSelected[a.areaId] = true; });
    let html = '<div class="er-form"><div class="card">';
    html += '  <div class="app-title">My Working Area</div>';
    html += '  <p style="margin:8px 0;">Tick the areas where you work. They will appear in your Select Area list.</p>';
    if (r.areas.length === 0) {
      html += '  <div class="error-box" style="margin:0;">Your ward has no areas yet. Ask your Supervisor to add them.</div>';
    } else {
      html += '  <input type="text" id="maQ" placeholder="Search area" autocomplete="off" oninput="maRenderList_()">';
      html += '  <div class="er-note" id="maCount" style="margin:8px 0 4px;"></div>';
      html += '  <div id="maList"></div>';
    }
    html += '</div>';
    html += '<div class="er-actions"><button type="button" class="btn btn-secondary" onclick="maCancel_()">Cancel</button>' +
      (r.areas.length ? '<button type="button" class="btn btn-primary" id="maSaveBtn" onclick="maSave_()">Save</button>' : '') + '</div></div>';
    app.innerHTML = html;
    maRenderList_();
  }
  function maRenderList_() {
    const list = document.getElementById('maList');
    if (!list) return;
    const q = (document.getElementById('maQ').value || '').trim().toLowerCase();
    let html = '';
    window.maAreas.forEach(function (a) {
      if (q && String(a.name).toLowerCase().indexOf(q) === -1) return;
      html += '<label class="ma-row"><input type="checkbox"' + (window.maSelected[a.areaId] ? ' checked' : '') +
        ' onchange="maToggle_(\'' + a.areaId + '\')"><span>' + esc_(a.name) + '</span></label>';
    });
    list.innerHTML = html || '<div class="er-note" style="margin:0;">No areas found.</div>';
    maCount_();
  }
  function maCount_() {
    const c = document.getElementById('maCount');
    if (c) c.textContent = Object.keys(window.maSelected).length + ' selected';
  }
  function maToggle_(id) {
    if (window.maSelected[id]) delete window.maSelected[id]; else window.maSelected[id] = true;
    maCount_();
  }
  function maCancel_() { (window.maReturn || loadWorkerDashboard)(); }
  function maSave_() {
    if (window.maBusy) return;
    const ids = Object.keys(window.maSelected);
    if (ids.length === 0) { alert('Required: please choose at least one area.'); return; }
    window.maBusy = true;
    const btn = document.getElementById('maSaveBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    google.script.run
      .withSuccessHandler(function (r) {
        window.maBusy = false;
        alert(r.message);
        if (r.success) (window.maReturn || loadWorkerDashboard)();
        else if (btn) { btn.disabled = false; btn.textContent = 'Save'; }
      })
      .withFailureHandler(function () {
        window.maBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = 'Save'; }
        alert('Something went wrong. Please try again.');
      })
      .saveMyWorkingAreas(window.sessionToken, ids);
  }
  // ---------- Enter / Edit entry form ----------
  function showEnterMyReport() {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading...</p>';
    const dateStr = window.currentEntryDate || todayStr_();
    callServer('getDailyEntryFormData', renderEntryForm_, renderWorkerLoadError, [window.sessionToken, dateStr, actingId_()]);
  }
  // Wraps the form so the phone layout styles apply, and so the "✓ filled"
  // tags update as the worker types.
  function wrapForm_(inner) {
    return '<div class="er-form" oninput="updateSectionBadges_()">' + inner + '</div>';
  }
  // Shows "✓ filled" next to an activity's title once anything is typed in it.
  function updateSectionBadges_() {
    (window.dailyEntryActivities || []).forEach(function (act) {
      const badge = document.getElementById('badge_' + act.activityId);
      if (!badge) return;
      let filled = false;
      act.numeric.concat(act.text).forEach(function (f) {
        const el = document.getElementById('de_' + act.activityId + '_' + f);
        if (el && String(el.value).trim() !== '') filled = true;
      });
      badge.textContent = filled ? '✓ filled' : '';
    });
  }
  // ----- The full area name, shown big so the worker always knows which area is open -----
  function areaBannerHtml_(text, small) {
    const t = String(text || '').trim();
    let h = '<div class="er-areabanner' + (small ? ' small' : '') + '"><div class="ab-cap">Area you are filling</div>';
    if (!t) {
      h += '<div class="ab-empty">Choose an area first</div>';
    } else {
      const n = splitAreaName_(t);
      if (n.en && n.gu) {
        h += '<div class="ab-en">' + esc_(n.en) + '</div><div class="ab-gu">' + esc_(n.gu) + '</div>';
      } else {
        h += '<div class="ab-en">' + esc_(n.en || n.gu || t) + '</div>';
      }
    }
    return h + '</div>';
  }
  // Makes the preview box tall enough to show all of its text.
  function autoGrow_(el) {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = (el.scrollHeight + 2) + 'px';
  }
  function refreshAreaBanner_() {
    const p = document.getElementById('deAreaPreview');
    const text = p ? p.value : '';
    ['deAreaBanner', 'deAreaBanner2'].forEach(function (id, i) {
      const el = document.getElementById(id);
      if (el) el.innerHTML = areaBannerHtml_(text, i === 1);
    });
  }
  // The worker typed in the preview box.
  function areaPreviewTyped_() {
    autoGrow_(document.getElementById('deAreaPreview'));
    refreshAreaBanner_();
  }
  // Draws the entry form. With result.editing set it is the Edit screen:
  // everything pre-filled, the date fixed, and the button saves changes.
  function renderEntryForm_(result) {
    const app = document.getElementById('app');
    if (!result.success) { app.innerHTML = '<div class="error-box">' + result.message + '</div>'; return; }
    const editing = result.editing || null;
    window.pmOnClose = null;
    window.currentUser = result.user;
    window.dailyEntryActivities = result.activities;
    window.currentEntryDate = result.date;
    window.editingEntryId = editing ? editing.entryId : null;
    // Title + date
    let headerHtml = '<div class="card">';
    headerHtml += '  <div class="app-title">' + (editing ? 'Edit Entry' : 'Enter My Report') +
      (window.actingFor ? ' — ' + esc_(window.actingFor.name) : '') + '</div>';
    if (editing) {
      headerHtml += '  <div class="er-label" style="margin-top:8px;">Date</div><div class="value">' + result.date + '</div>';
    } else {
      headerHtml += '  <div class="er-field" style="margin-top:8px;"><label class="er-label" for="deDate">Date</label>';
      headerHtml += '    <select id="deDate" onchange="onEntryDateChange()">';
      result.allowedDates.forEach(function (d) {
        const selected = d.value === result.date ? ' selected' : '';
        headerHtml += '<option value="' + d.value + '"' + selected + '>' + d.label + '</option>';
      });
      headerHtml += '    </select></div>';
    }
    headerHtml += '</div>';
    if (result.isFinalLocked && !editing) {
      app.innerHTML = wrapForm_(headerHtml +
        '<div class="card"><p style="color:#2e7d32; font-weight:700; margin:0;">🟢 This date is already finally submitted — no more entries can be added. Pick a different date, or contact your Supervisor for a correction.</p></div>' +
        '<div class="card"><button onclick="loadWorkerDashboard()" style="background:#757575;">Back to Dashboard</button></div>');
      return;
    }
    if (result.activities.length === 0) {
      app.innerHTML = wrapForm_(headerHtml +
        '<div class="card"><p style="margin:0;">No activities are assigned to your role yet. Contact your Admin if this seems wrong.</p></div>');
      return;
    }
    const areas = result.areas;
    let html = headerHtml;
    // The full area name (big), then Area + Sub Area, From / To when needed, then the editable preview
    html += '<div class="card"><div id="deAreaBanner"></div><div class="er-grid">';
    if (result.wards) {
      const found = editing ? areas.filter(function (a) { return a.Area_ID === editing.areaId; })[0] : null;
      const ward = found ? String(found.Ward).trim().replace(/^0+(?=\d)/, '') : String(window.deWard_ || result.homeWard);
      window.deAreas_ = areas;
      html += '  <div class="er-field er-full"><label class="er-label" for="deWard">Ward where you worked</label><select id="deWard" onchange="deWardChanged_()">';
      result.wards.forEach(function (w) { html += '<option value="' + esc_(w) + '"' + (w === ward ? ' selected' : '') + '>Ward ' + esc_(w) + '</option>'; });
      html += '    </select></div>';
    }
    html += '  <div class="er-field er-full"><label class="er-label" for="deArea">Select Area</label>';
    html += '    <select id="deArea" onchange="updateSubAreaPreview()">';
    areas.forEach(function (a) {
      const sel = (editing && editing.areaId === a.Area_ID) ? ' selected' : '';
      html += '<option value="' + a.Area_ID + '"' + sel + '>' + esc_(a.Area_Name) + '</option>';
    });
    html += '    </select></div>';
    html += '  <div class="er-field er-full"><label class="er-label" for="deSubAreaType">Select Sub Area</label>';
    html += '    <select id="deSubAreaType" onchange="updateSubAreaPreview()"><option value="">Select Type</option>';
    Object.keys(window.SUB_AREA_TYPES_).forEach(function (t) { html += '<option value="' + t + '">' + t + '</option>'; });
    html += '    </select></div>';
    if (!editing && !window.actingFor && areas.length === 0) {
      html += '  <div class="er-field er-full"><div class="error-box" style="margin:0;">You have not chosen your working area yet. Use "My Working Area" at the top to choose it.</div></div>';
    }
    html += '  <div id="deRangeRow" class="er-range" style="display:none;">';
    html += '    <div class="er-field"><label class="er-label" for="deRangeFrom">From</label>';
    html += '      <input type="text" inputmode="numeric" id="deRangeFrom" placeholder="From" oninput="updateSubAreaPreview()"></div>';
    html += '    <div class="er-field"><label class="er-label" for="deRangeTo">To</label>';
    html += '      <input type="text" inputmode="numeric" id="deRangeTo" placeholder="To" oninput="updateSubAreaPreview()"></div>';
    html += '  </div>';
    html += '  <div class="er-field er-full"><label class="er-label" for="deAreaPreview">Area Preview (you can edit this)</label>';
    html += '    <textarea id="deAreaPreview" class="er-areabox" rows="2" oninput="areaPreviewTyped_()"></textarea></div>';
    html += '</div></div>';
    html += '<div id="deAreaBanner2"></div>';
    html += '<div class="er-note">Tap an activity to open it and enter the numbers.</div>';
    // One folded section per activity; fields in a two-column grid
    result.activities.forEach(function (act) {
      const saved = (editing && editing.values[act.activityId]) ? editing.values[act.activityId] : null;
      html += '<details class="inv-section er-section"' + (saved ? ' open' : '') + '>';
      html += '  <summary><span>' + act.label + '<span class="er-badge" id="badge_' + act.activityId + '"></span></span></summary>';
      html += '  <div class="inv-section-body"><div class="er-grid">';
      act.numeric.forEach(function (f) {
        const v = (saved && saved[f] !== undefined) ? saved[f] : '';
        const id = 'de_' + act.activityId + '_' + f;
        const mode = DECIMAL_FIELDS_.indexOf(f) !== -1 ? 'decimal' : 'numeric';
        html += '<div class="er-field"><label class="er-label" for="' + id + '">' + fieldDisplayName_(f) + '</label>' +
          '<input type="number" inputmode="' + mode + '" min="0" step="any" id="' + id + '" value="' + esc_(v) + '" placeholder="0"></div>';
      });
      act.text.forEach(function (f) {
        const v = (saved && saved[f] !== undefined) ? saved[f] : '';
        const id = 'de_' + act.activityId + '_' + f;
        html += '<div class="er-field er-full"><label class="er-label" for="' + id + '">' + fieldDisplayName_(f) + '</label>' +
          '<input type="text" id="' + id + '" value="' + esc_(v) + '"></div>';
      });
      if (act.activityId === 'ACT-NOTICE') {
        // Commercial notices can't be typed — they are counted from the Commercial Premises list.
        html += '<div class="er-field"><label class="er-label">Commercial Notice</label>' +
          '<div class="er-readonly" id="deCommercialBox">' + (Number(result.commercialNotices) || 0) + '</div></div>';
        if (window.actingFor) {
          html += '<div class="er-field er-full"><div class="er-note" style="margin:0;">Commercial notices are added by the worker in the Commercial Premises tab.</div></div>';
        } else {
          html += '<div class="er-field er-full"><button type="button" class="btn btn-primary" onclick="openPremisesFromEntry_()" style="min-height:48px;">+ Add Premises for Commercial Notice</button>' +
            '<div class="er-note" style="margin:6px 0 0;">Commercial notices come only from the Commercial Premises list.</div></div>';
        }
      }
      html += '  </div></div>';
      html += '</details>';
    });
    html += '<div class="er-note">Leave an activity empty if you did not do it in this area — it is skipped, not an error. A blank number inside an activity you fill in is saved as 0.</div>';
    // Buttons stay at the bottom of the screen while scrolling
    html += '<div class="er-actions">';
    if (editing) {
      html += '<button class="btn btn-secondary" onclick="finishEdit_()">Cancel</button>';
      html += '<button class="btn btn-primary" id="deSubmitBtn" onclick="submitDailyEntryEntry()">UPDATE THIS ENTRY</button>';
    } else {
      html += '<button class="btn btn-secondary" onclick="loadWorkerDashboard()">Back</button>';
      html += '<button class="btn btn-primary" id="deSubmitBtn" onclick="submitDailyEntryEntry()">ADD THIS ENTRY</button>';
    }
    html += '</div>';
    app.innerHTML = wrapForm_(html);
    if (result.wards) deFillAreas_(editing ? editing.areaId : null);
    if (editing) {
      // Show the area text exactly as it was saved (not rebuilt from the dropdowns).
      document.getElementById('deAreaPreview').value = editing.areaDisplay;
      document.getElementById('deRangeRow').style.display = 'none';
      areaPreviewTyped_();
    } else {
      updateSubAreaPreview();
    }
    updateSectionBadges_();
  }
  // Field Worker: the area list shows only the chosen ward.
  function deFillAreas_(selectedId) {
    const ward = document.getElementById('deWard').value;
    document.getElementById('deArea').innerHTML = (window.deAreas_ || []).filter(function (a) {
      return String(a.Ward).trim().replace(/^0+(?=\d)/, '') === ward;
    }).map(function (a) {
      return '<option value="' + esc_(a.Area_ID) + '"' + (a.Area_ID === selectedId ? ' selected' : '') + '>' + esc_(a.Area_Name) + '</option>';
    }).join('');
  }
  function deWardChanged_() {
    window.deWard_ = document.getElementById('deWard').value;
    deFillAreas_(null);
    updateSubAreaPreview();
  }
  function onEntryDateChange() {
    window.currentEntryDate = document.getElementById('deDate').value;
    showEnterMyReport();
  }
  function updateSubAreaPreview() {
    const areaSelect = document.getElementById('deArea');
    const typeSelect = document.getElementById('deSubAreaType');
    const rangeRow = document.getElementById('deRangeRow');
    const preview = document.getElementById('deAreaPreview');
    if (!areaSelect || !typeSelect || !preview) return;
    const areaName = areaSelect.options[areaSelect.selectedIndex] ? areaSelect.options[areaSelect.selectedIndex].text : '';
    const type = typeSelect.value;
    const needsRange = type && window.SUB_AREA_TYPES_[type];
    rangeRow.style.display = needsRange ? 'grid' : 'none';
    const from = needsRange ? document.getElementById('deRangeFrom').value : '';
    const to = needsRange ? document.getElementById('deRangeTo').value : '';
    preview.value = buildAreaDisplay_(areaName, type, from, to);
    areaPreviewTyped_();
  }
  // ----- Area text saved with every entry: English and Gujarati together -----
  // Society names are typed as "English / ગુજરાતી". The saved text then reads, for example:
  //   Shrimad Park Street No. 10 to 15 / શ્રીમદ પાર્ક શેરી નં. ૧૦ થી ૧૫
  const SUB_AREA_GU_ = { 'Street No.': 'શેરી નં.', 'Main Road': 'મુખ્ય રસ્તો', 'Quarter No.': 'ક્વાર્ટર નં.' };
  function hasGujarati_(s) { return /[\u0A80-\u0AFF]/.test(s); }
  // Gujarati digits (૦ ૧ ૨ ...) for a number typed with 0-9.
  function guDigits_(s) { return String(s).replace(/[0-9]/g, function (d) { return '૦૧૨૩૪૫૬૭૮૯'.charAt(Number(d)); }); }
  // Splits a society name into its English and Gujarati parts (in either order).
  function splitAreaName_(name) {
    const n = String(name || '').trim();
    const parts = n.split(/\s*\/\s*/);
    if (parts.length >= 2) {
      const a = parts[0].trim();
      const b = parts.slice(1).join(' / ').trim();
      if (hasGujarati_(a) !== hasGujarati_(b)) return hasGujarati_(a) ? { en: b, gu: a } : { en: a, gu: b };
    }
    return hasGujarati_(n) ? { en: '', gu: n } : { en: n, gu: '' };
  }
  function buildAreaDisplay_(areaName, type, from, to) {
    const n = splitAreaName_(areaName);
    const range = type && window.SUB_AREA_TYPES_[type] && (from || to);
    let en = n.en;
    let gu = n.gu;
    if (type) {
      if (en) en += ' ' + type;
      if (gu) gu += ' ' + (SUB_AREA_GU_[type] || type);
    }
    if (range) {
      if (en) en += ' ' + from + ' to ' + to;
      if (gu) gu += ' ' + guDigits_(from) + ' થી ' + guDigits_(to);
    }
    return (en && gu) ? en + ' / ' + gu : (en || gu);
  }
  // Adds a new entry, or saves changes when editing. The button locks on the
  // first tap so a double-press can't save twice.
  function submitDailyEntryEntry() {
    if (window.entrySubmitting) return;
    window.entrySubmitting = true;
    const editingId = window.editingEntryId;
    const btn = document.getElementById('deSubmitBtn');
    const idleLabel = editingId ? 'UPDATE THIS ENTRY' : 'ADD THIS ENTRY';
    function resetButton() {
      window.entrySubmitting = false;
      if (btn) { btn.disabled = false; btn.textContent = idleLabel; }
    }
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    const payload = {
      date: window.currentEntryDate || todayStr_(),
      entryId: editingId,
      areaId: document.getElementById('deArea').value,
      areaDisplay: document.getElementById('deAreaPreview').value.replace(/\s*[\r\n]+\s*/g, ' ').trim(),
      activities: {}
    };
    (window.dailyEntryActivities || []).forEach(function (act) {
      const values = {};
      act.numeric.concat(act.text).forEach(function (f) {
        const el = document.getElementById('de_' + act.activityId + '_' + f);
        values[f] = el ? el.value : '';
      });
      payload.activities[act.activityId] = values;
    });
    const runner = google.script.run
      .withSuccessHandler(function (result) {
        resetButton();
        if (!result.success) { alert(result.message); return; }
        alert(result.message);
        if (editingId) finishEdit_(); else showEnterMyReport(); // add: fresh blank form for the next area
      })
      .withFailureHandler(function (error) {
        resetButton();
        console.error(error);
        alert('Something went wrong. Please try again.');
      });
    if (editingId) runner.updateDailyReportEntry(window.sessionToken, payload, actingId_());
    else runner.addDailyReportEntry(window.sessionToken, payload, actingId_());
  }
  // ---------- Generate My Report (filters + grouping) ----------
  const DIM_NAMES_ = { date: 'Date Wise', society: 'Society Wise', activity: 'Activity Wise', user: 'User Wise' };
  function showGenerateMyReport() {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading...</p>';
    callServer('getReportOptions', renderReportBuilder_, renderWorkerLoadError, [window.sessionToken]);
  }
  function renderReportBuilder_(opts) {
    const app = document.getElementById('app');
    if (!opts.success) { app.innerHTML = '<div class="error-box">' + esc_(opts.message) + '</div>'; return; }
    window.rgOptions = opts;
    window.rgGroupOrder = [];
    const presets = [['today', 'Today'], ['yesterday', 'Yesterday'], ['last7', 'Last 7 days'],
                     ['thisMonth', 'This month'], ['lastMonth', 'Last month'], ['custom', 'Custom dates']];
    let html = '<div class="er-form">';
    html += '<div class="panel">';
    html += '  <div class="app-title">Generate My Report</div>';
    html += '  <div class="er-grid" style="margin-top:10px;">';
    html += '    <div class="er-field er-full"><label class="er-label" for="rgPeriod">Period</label>';
    html += '      <select id="rgPeriod" onchange="applyPeriodPreset_()">';
    presets.forEach(function (p) {
      html += '<option value="' + p[0] + '"' + (p[0] === 'thisMonth' ? ' selected' : '') + '>' + p[1] + '</option>';
    });
    html += '      </select></div>';
    html += '    <div class="er-field"><label class="er-label" for="rgFrom">From</label>';
    html += '      <input type="date" id="rgFrom" onchange="markCustomPeriod_()"></div>';
    html += '    <div class="er-field"><label class="er-label" for="rgTo">To</label>';
    html += '      <input type="date" id="rgTo" onchange="markCustomPeriod_()"></div>';
    html += '    <div class="er-field"><label class="er-label" for="rgArea">Society</label>';
    html += '      <select id="rgArea"><option value="">All societies</option>';
    opts.areas.forEach(function (a) { html += '<option value="' + esc_(a.areaId) + '">' + esc_(a.name) + '</option>'; });
    html += '      </select></div>';
    html += '    <div class="er-field"><label class="er-label" for="rgActivity">Activity</label>';
    html += '      <select id="rgActivity"><option value="">All activities</option>';
    opts.activities.forEach(function (a) { html += '<option value="' + esc_(a.activityId) + '">' + esc_(a.label) + '</option>'; });
    html += '      </select></div>';
    if (opts.canGroupByUser) {
      html += '    <div class="er-field er-full"><label class="er-label" for="rgUser">User</label>';
      html += '      <select id="rgUser"><option value="">All users</option>';
      opts.users.forEach(function (u) { html += '<option value="' + esc_(u.employeeId) + '">' + esc_(u.name) + '</option>'; });
      html += '      </select></div>';
    }
    html += '  </div>';
    html += '</div>';
    html += '<div class="panel">';
    html += '  <div class="er-label">Group the report by</div>';
    html += '  <div class="rg-chips" id="rgChips"></div>';
    html += '  <div class="er-note" style="margin:8px 0 0;">Tap in the order you want — for example Society, then Date, shows each society\'s dates. Tap again to remove. Nothing selected lists every entry.</div>';
    html += '  <button class="btn btn-primary" id="rgRunBtn" style="width:100%; min-height:48px; margin-top:12px;" onclick="runReport_()">GENERATE REPORT</button>';
    html += '</div>';
    html += '<div id="rgResults"></div>';
    html += '</div>';
    app.innerHTML = html;
    applyPeriodPreset_();
    renderGroupChips_();
  }
  function markCustomPeriod_() {
    document.getElementById('rgPeriod').value = 'custom';
  }
  function applyPeriodPreset_() {
    const preset = document.getElementById('rgPeriod').value;
    if (preset === 'custom') return;
    const now = new Date();
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let from = day;
    let to = day;
    if (preset === 'yesterday') {
      from = new Date(day); from.setDate(from.getDate() - 1); to = from;
    } else if (preset === 'last7') {
      from = new Date(day); from.setDate(from.getDate() - 6);
    } else if (preset === 'thisMonth') {
      from = new Date(now.getFullYear(), now.getMonth(), 1);
    } else if (preset === 'lastMonth') {
      from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      to = new Date(now.getFullYear(), now.getMonth(), 0);
    }
    document.getElementById('rgFrom').value = localDate_(from);
    document.getElementById('rgTo').value = localDate_(to);
  }
  function renderGroupChips_() {
    const box = document.getElementById('rgChips');
    if (!box) return;
    const dims = ['date', 'society', 'activity'];
    if (window.rgOptions && window.rgOptions.canGroupByUser) dims.push('user');
    box.innerHTML = dims.map(function (d) {
      const pos = window.rgGroupOrder.indexOf(d);
      const on = pos !== -1;
      return '<button type="button" class="rg-chip' + (on ? ' on' : '') + '" onclick="toggleGroup_(\'' + d + '\')">' +
        (on ? '<span class="rg-num">' + (pos + 1) + '</span>' : '') + DIM_NAMES_[d] + '</button>';
    }).join('');
  }
  function toggleGroup_(dim) {
    const i = window.rgGroupOrder.indexOf(dim);
    if (i === -1) window.rgGroupOrder.push(dim); else window.rgGroupOrder.splice(i, 1);
    renderGroupChips_();
  }
  function runReport_() {
    const val = function (id) { const el = document.getElementById(id); return el ? el.value : ''; };
    const label = function (id) {
      const el = document.getElementById(id);
      return (el && el.value) ? el.options[el.selectedIndex].text : '';
    };
    const options = {
      from: val('rgFrom'),
      to: val('rgTo'),
      areaId: val('rgArea'),
      activityId: val('rgActivity'),
      userId: val('rgUser'),
      groupBy: window.rgGroupOrder.slice()
    };
    if (!options.from || !options.to) { showToast('Please choose both dates.', 'error'); return; }
    window.rgFilterText = [label('rgArea'), label('rgActivity'), label('rgUser')].filter(Boolean).join(' · ');
    const btn = document.getElementById('rgRunBtn');
    if (btn) btn.disabled = true;
    setLoading(true, 'Generating report…');
    google.script.run
      .withSuccessHandler(function (result) {
        setLoading(false);
        if (btn) btn.disabled = false;
        renderReportResults_(result);
      })
      .withFailureHandler(function (error) {
        setLoading(false);
        if (btn) btn.disabled = false;
        console.error(error);
        showToast('Something went wrong. Please try again.', 'error');
      })
      .getReportData(window.sessionToken, options);
  }
  function renderReportResults_(result) {
    const box = document.getElementById('rgResults');
    if (!box) return;
    if (!result.success) { box.innerHTML = '<div class="error-box">' + esc_(result.message) + '</div>'; return; }
    const groupText = result.groupBy.length
      ? result.groupBy.map(function (d) { return DIM_NAMES_[d]; }).join(' → ')
      : 'Every entry (no grouping)';
    let html = '<div class="panel"><div style="font-size:13px; line-height:1.6; color:#1e293b;">';
    html += '<b>Period:</b> ' + esc_(result.from) + ' to ' + esc_(result.to) + '<br>';
    if (window.rgFilterText) html += '<b>Filters:</b> ' + esc_(window.rgFilterText) + '<br>';
    html += '<b>Grouped by:</b> ' + esc_(groupText) + '<br>';
    html += '<b>Days worked:</b> ' + result.daysWorked + ' &nbsp; <b>Entries:</b> ' + result.entryCount;
    html += '</div></div>';
    if (result.sections.length === 0) {
      html += '<div class="panel">No entries found for these filters.</div>';
      box.innerHTML = html;
      return;
    }
    const showTitles = result.sections.length > 1 || result.groupBy.indexOf('activity') !== -1;
    result.sections.forEach(function (section) {
      html += '<div class="panel">';
      if (showTitles) html += '<div class="app-title" style="font-size:15px; margin-bottom:8px;">' + esc_(section.title) + '</div>';
      html += reportTableHtml_(section);
      if (section.truncated) html += '<div class="er-note" style="margin-top:8px;">Showing the first 500 rows. Narrow the period or filters to see the rest.</div>';
      html += '</div>';
    });
    box.innerHTML = html;
  }
  // One report table: group columns, optional Days / merged Area, then the numbers.
  function reportTableHtml_(section) {
    const labelCount = {};
    section.columns.forEach(function (c) {
      const l = fieldDisplayName_(c.field);
      labelCount[l] = (labelCount[l] || 0) + 1;
    });
    const numStyle = 'padding:8px 10px; text-align:center; white-space:nowrap;';
    const firstStyle = 'position:sticky; left:0; z-index:1; padding:8px 10px; font-weight:600; min-width:90px;';
    const labelStyle = 'padding:8px 10px; white-space:nowrap; font-weight:600;';
    const areaCellStyle = 'padding:8px 10px; text-align:left; white-space:normal; min-width:160px;';
    let html = '<div class="status-table-wrap"><table class="status-table"><thead><tr>';
    section.groupColumns.forEach(function (g, i) {
      html += '<th style="' + (i === 0 ? 'position:sticky; left:0; z-index:2;' : '') + '">' + esc_(g.label) + '</th>';
    });
    if (section.showDays) html += '<th style="text-align:center;">Days</th>';
    if (section.showAreas) html += '<th style="text-align:left; min-width:160px;">Area</th>';
    section.columns.forEach(function (c) {
      const label = fieldDisplayName_(c.field);
      html += '<th style="white-space:normal; min-width:72px; text-align:center;">' + label +
        (labelCount[label] > 1 ? '<br><span style="font-weight:400; font-size:10px; text-transform:none;">' + esc_(c.activityLabel) + '</span>' : '') +
        '</th>';
    });
    html += '</tr></thead><tbody>';
    section.rows.forEach(function (row, idx) {
      const bg = idx % 2 === 0 ? '#ffffff' : '#f0f3f7';
      html += '<tr>';
      row.labels.forEach(function (label, i) {
        html += '<td style="' + (i === 0 ? firstStyle : labelStyle) + ' background:' + bg + ';">' + esc_(label) + '</td>';
      });
      if (section.showDays) html += '<td style="' + numStyle + ' background:' + bg + ';">' + row.days + '</td>';
      if (section.showAreas) html += '<td style="' + areaCellStyle + ' background:' + bg + ';">' + esc_(row.areas) + '</td>';
      section.columns.forEach(function (c) {
        html += '<td style="' + numStyle + ' background:' + bg + ';">' + fmtNum_(row.values[c.key]) + '</td>';
      });
      html += '</tr>';
    });
    if (section.showTotalRow) {
      const totalBg = '#dbeef0';
      html += '<tr>';
      section.groupColumns.forEach(function (g, i) {
        html += '<td style="' + (i === 0 ? firstStyle : labelStyle) + ' background:' + totalBg + '; font-weight:700;">' + (i === 0 ? 'Total' : '') + '</td>';
      });
      if (section.showDays) html += '<td style="' + numStyle + ' background:' + totalBg + '; font-weight:700;">' + section.total.days + '</td>';
      if (section.showAreas) html += '<td style="' + areaCellStyle + ' background:' + totalBg + ';"></td>';
      section.columns.forEach(function (c) {
        html += '<td style="' + numStyle + ' background:' + totalBg + '; font-weight:700;">' + fmtNum_(section.total.values[c.key]) + '</td>';
      });
      html += '</tr>';
    }
    html += '</tbody></table></div>';
    return html;
  }
  // ---------- Premises Survey (premises list, visits, daily list, master list) ----------
  window.pmOverlay = false;      // true when the screen is open over the entry form
  window.pmDate = null;          // the date visits are recorded for
  window.psHome = null;          // who I am, my wards, the 21 types
  window.psWard = '';            // the ward being worked on
  window.psData = null;          // { premises: [...], visited: { id: true } } for that ward
  window.psTab = 'visit';
  window.psF = { q: '', type: '', soc: '', pending: false };   // search and filters
  window.psBusy = false;
  window.psTimer = null;
  window.psDaily = { date: null, ward: '' };
  // Where the screen is drawn: a full-screen box over the entry form, or the normal page.
  function pmHost_() {
    return (window.pmOverlay && document.getElementById('premisesOverlay')) || document.getElementById('app');
  }
  // Opened from the menu.
  function showCommercialPremises() {
    window.pmOverlay = false;
    const old = document.getElementById('premisesOverlay');
    if (old) old.remove();
    window.pmDate = window.currentEntryDate || todayStr_();
    window.psTab = 'visit';
    psStart_();
  }
  // Opened from the entry form or the Supervisor's report: drawn OVER them so nothing typed is lost.
  function openPremisesFromEntry_() {
    window.pmOverlay = true;
    window.pmDate = window.currentEntryDate || todayStr_();
    window.psTab = 'visit';
    let ov = document.getElementById('premisesOverlay');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'premisesOverlay';
      ov.style.cssText = 'position:fixed; top:0; left:0; right:0; bottom:0; z-index:200; background:#f3f6fa; overflow-y:auto; padding:12px 12px 24px;';
      document.body.appendChild(ov);
    }
    psStart_();
  }
  function closePremisesOverlay_() {
    const ov = document.getElementById('premisesOverlay');
    if (ov) ov.remove();
    window.pmOverlay = false;
    // A screen underneath (e.g. the Supervisor's report) may want to refresh itself.
    if (typeof window.pmOnClose === 'function') { window.pmOnClose(); return; }
    // Update the Commercial Notice number on the entry form underneath.
    google.script.run
      .withSuccessHandler(function (r) {
        const box = document.getElementById('deCommercialBox');
        if (box && r && r.success) box.textContent = r.count;
      })
      .getCommercialNoticeCount(window.sessionToken, window.currentEntryDate || todayStr_());
  }
  function psError_(msg) {
    pmHost_().innerHTML = '<div class="er-form ps-wrap"><div class="error-box">' + esc_(msg || 'Something went wrong. Please try again.') + '</div></div>';
  }
  function psStart_() {
    pmHost_().innerHTML = '<p>Loading...</p>';
    google.script.run
      .withSuccessHandler(function (h) {
        if (!h.success) { psError_(h.message); return; }
        window.psHome = h;
        if (!window.psWard || h.wards.indexOf(window.psWard) === -1) window.psWard = h.wards[0] || '';
        if (!window.psWard) { psError_('Your ward is not set. Please contact your Admin.'); return; }
        psLoadWard_();
      })
      .withFailureHandler(function () { psError_(); })
      .getSurveyHome(window.sessionToken);
  }
  // Gets the ward's premises (and which were already visited on the chosen date), then draws the screen.
  function psLoadWard_() {
    pmHost_().innerHTML = '<p>Loading...</p>';
    google.script.run
      .withSuccessHandler(function (d) {
        if (!d.success) { psError_(d.message); return; }
        const visited = {};
        d.visited.forEach(function (id) { visited[id] = true; });
        window.psData = { premises: d.premises, visited: visited, penaltyOnly: !!d.penaltyOnly };
        psRender_();
      })
      .withFailureHandler(function () { psError_(); })
      .getSurveyWardData(window.sessionToken, window.psWard, window.pmDate);
  }
  function psDateOptions_(selected) {
    return window.psHome.allowedDates.map(function (d) {
      return '<option value="' + d.value + '"' + (d.value === selected ? ' selected' : '') + '>' + d.label + '</option>';
    }).join('');
  }
  // The frame: title, the three tabs, and the body of the chosen tab.
  function psRender_() {
    const tabs = [['visit', 'Visit'], ['daily', 'Daily list'], ['master', 'Master list']];
    if (window.psHome.canPenaltyList) tabs.push(['penalty', 'Penalty list']);
    let html = '<div class="er-form ps-wrap"><div class="panel ps-head ps-main">';
    html += '  <div class="app-title">Premises Survey</div>';
    html += '  <div class="ps-tabs">';
    tabs.forEach(function (t) {
      html += '<button type="button" class="ps-tab' + (window.psTab === t[0] ? ' on' : '') + '" onclick="psSetTab_(\'' + t[0] + '\')">' + t[1] + '</button>';
    });
    html += '  </div></div>';
    html += '<div id="psBody"></div>';
    if (window.pmOverlay) {
      html += '<div class="er-actions"><button type="button" class="btn btn-primary" onclick="closePremisesOverlay_()">Done — back to my entry</button></div>';
    }
    html += '</div>';
    pmHost_().innerHTML = html;
    if (window.psTab === 'daily') psDailyTab_();
    else if (window.psTab === 'master') psMasterTab_();
    else if (window.psTab === 'penalty') psPenaltyTab_();
    else psVisitTab_();
  }
  function psSetTab_(t) { window.psTab = t; psRender_(); }
  // ----- Visit tab: summary, search, filters, list -----
  function psVisitTab_() {
    const h = window.psHome, d = window.psData, f = window.psF;
    const socs = {};
    d.premises.forEach(function (r) { if (r[2]) socs[r[2]] = true; });
    const socList = Object.keys(socs).sort();
    const totalN = d.premises.length;
    let visitedN = 0;
    d.premises.forEach(function (r) { if (d.visited[r[0]]) visitedN++; });
    const activeN = (f.type ? 1 : 0) + (f.soc ? 1 : 0) + (f.pending ? 1 : 0);
    let html = '<div class="panel">';
    if (!d.penaltyOnly) {
      html += '<div class="ps-chips">' +
        '<div class="ps-chip"><b>' + totalN + '</b><span>Total</span></div>' +
        '<div class="ps-chip ok"><b>' + visitedN + '</b><span>Visited</span></div></div>';
    }
    html += '<div class="er-grid">';
    if (h.wards.length > 1 || (h.otherWards || []).length > 0) {
      html += '<div class="er-field"><label class="er-label" for="psWardSel">Ward</label><select id="psWardSel" onchange="psWardChanged_()">';
      h.wards.forEach(function (w) { html += '<option value="' + esc_(w) + '"' + (w === window.psWard ? ' selected' : '') + '>Ward ' + esc_(w) + '</option>'; });
      (h.otherWards || []).forEach(function (w) { html += '<option value="' + esc_(w) + '"' + (w === window.psWard ? ' selected' : '') + '>Ward ' + esc_(w) + ' · penalty only</option>'; });
      html += '</select></div>';
    } else {
      html += '<div class="er-field"><div class="er-label">Ward</div><div class="value">Ward ' + esc_(window.psWard) + ' · ' + d.premises.length + ' premises</div></div>';
    }
    html += '<div class="er-field"><label class="er-label" for="psDateSel">Date</label><select id="psDateSel" onchange="psDateChanged_()">' + psDateOptions_(window.pmDate) + '</select></div>';
    if (d.penaltyOnly) html += '<div class="er-field er-full"><div class="pm-warn">Other ward: you can record a penalty only.</div></div>';
    html += '<div class="er-field er-full"><label class="er-label" for="psQ">Search</label>' +
      '<div class="ps-searchbox"><span class="ps-sicon" aria-hidden="true">🔍</span>' +
      '<input type="text" id="psQ" placeholder="Name / society / person / phone" autocomplete="off" oninput="psQChanged_()" value="' + esc_(f.q) + '"></div></div>';
    html += '<div class="er-field er-full"><details class="ps-filters"' + (activeN ? ' open' : '') + '>' +
      '<summary><span>Filters</span><span class="ps-fbadge" id="psFBadge">' + (activeN || '') + '</span></summary>' +
      '<div class="ps-filters-body er-grid">';
    html += '<div class="er-field"><label class="er-label" for="psType">Type</label><select id="psType" onchange="psFilterChanged_()"><option value="">All types</option>';
    h.types.forEach(function (t) { html += '<option value="' + esc_(t) + '"' + (t === f.type ? ' selected' : '') + '>' + esc_(t) + '</option>'; });
    html += '</select></div>';
    html += '<div class="er-field"><label class="er-label" for="psSoc">Society / Road</label><select id="psSoc" onchange="psFilterChanged_()"><option value="">All societies / roads</option>';
    socList.forEach(function (s) { html += '<option value="' + esc_(s) + '"' + (s === f.soc ? ' selected' : '') + '>' + esc_(s) + '</option>'; });
    html += '</select></div>';
    html += '<div class="er-field er-full"><label class="ps-switch"><span>Pending on this date</span>' +
      '<input type="checkbox" id="psPending"' + (f.pending ? ' checked' : '') + ' onchange="psFilterChanged_()"><span class="ps-slider"></span></label></div>';
    html += '</div></details></div>';
    html += '</div></div>';
    html += '<div class="panel ps-plain">';
    if (!d.penaltyOnly) html += '<button type="button" class="btn btn-secondary ps-addbtn" style="margin-bottom:10px;" onclick="psShowAdd_()">+ Add New Premises</button>';
    html += '<div class="er-note" id="psCount" style="margin:0 0 8px;"></div><div id="psList"></div></div>';
    document.getElementById('psBody').innerHTML = html;
    psRenderList_();
  }
  function psRenderList_() {
    const d = window.psData, f = window.psF;
    const canEdit = !!(window.psHome && window.psHome.canEdit);
    const tokens = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const out = [];
    for (let i = 0; i < d.premises.length; i++) {
      const r = d.premises[i];
      if (f.type && r[5] !== f.type) continue;
      if (f.soc && r[2] !== f.soc) continue;
      if (f.pending && d.visited[r[0]]) continue;
      if (tokens.length) {
        const text = (r[1] + ' ' + r[2] + ' ' + r[3] + ' ' + r[4]).toLowerCase();
        let all = true;
        for (let k = 0; k < tokens.length; k++) { if (text.indexOf(tokens[k]) === -1) { all = false; break; } }
        if (!all) continue;
      }
      out.push(r);
    }
    const LIMIT = 80;
    let html = '';
    out.slice(0, LIMIT).forEach(function (r) {
      const isDone = !d.penaltyOnly && !!d.visited[r[0]];
      html += '<div class="ps-card' + (isDone ? ' done' : '') + '">';
      html += '<div class="ps-card-top"><div class="pm-name">' + (r[1] ? esc_(r[1]) : '(No name)') + '</div>' +
        (d.penaltyOnly ? '' : (isDone ? '<span class="ps-tag ok">✔ Visited</span>' : '<span class="ps-tag wait">Pending</span>')) + '</div>';
      html += '<div class="pm-sub">' + esc_([r[2], r[5]].filter(Boolean).join(' · ')) + '</div>';
      html += '<div class="pm-sub">' + esc_([r[3], r[4]].filter(Boolean).join(' · ')) + (r[6] ? ' · Last: ' + esc_(r[6]) : '') + '</div>';
      let btns = '';
      if (d.penaltyOnly) {
        btns += '<button type="button" class="pm-btn" onclick="psOpenForm_(\'' + r[0] + '\')">Penalty</button>';
      } else if (!isDone) {
        btns += '<button type="button" class="pm-btn" onclick="psOpenForm_(\'' + r[0] + '\')">Visit</button>';
      }
      if (canEdit && !d.penaltyOnly) {
        btns += '<button type="button" class="pm-btn ps-ghost" onclick="psShowEdit_(\'' + r[0] + '\', \'list\')">Edit</button>';
      }
      if (btns) html += '<div class="ps-card-btns">' + btns + '</div>';
      html += '</div>';
    });
    if (out.length === 0) html = '<div class="ps-empty">No premises found.</div>';
    const list = document.getElementById('psList'), count = document.getElementById('psCount');
    if (list) list.innerHTML = html;
    if (count) count.textContent = out.length > LIMIT ? 'Showing the first ' + LIMIT + ' of ' + out.length + '. Use the search or filters to find more.' : out.length + ' premises found';
  }
  function psQChanged_() {
    window.psF.q = document.getElementById('psQ').value;
    clearTimeout(window.psTimer);
    window.psTimer = setTimeout(psRenderList_, 150);
  }
  function psFilterChanged_() {
    window.psF.type = document.getElementById('psType').value;
    window.psF.soc = document.getElementById('psSoc').value;
    window.psF.pending = document.getElementById('psPending').checked;
    const n = (window.psF.type ? 1 : 0) + (window.psF.soc ? 1 : 0) + (window.psF.pending ? 1 : 0);
    const badge = document.getElementById('psFBadge');
    if (badge) badge.textContent = n || '';
    psRenderList_();
  }
  function psDateChanged_() {
    window.pmDate = document.getElementById('psDateSel').value;
    window.currentEntryDate = window.pmDate;
    psLoadWard_();
  }
  function psWardChanged_() {
    window.psWard = document.getElementById('psWardSel').value;
    window.psF.soc = '';
    psLoadWard_();
  }
  // ----- Visit form -----
  function psYesNo_(id) {
    return '<select id="' + id + '"><option value="NO">No</option><option value="YES">Yes</option></select>';
  }
  function psOpenForm_(id) {
    const r = window.psData.premises.filter(function (x) { return x[0] === id; })[0];
    if (!r) return;
    const h = window.psHome;
    const penaltyOnly = !!window.psData.penaltyOnly;
    let html = '<div class="er-form ps-wrap"><div class="panel ps-head">';
    html += '<div class="app-title">' + (penaltyOnly ? 'Penalty' : 'Visit') + '</div>';
    if (penaltyOnly) html += '<div class="pm-warn" style="margin-top:8px;">Other ward: you can record a penalty only.</div>';
    html += '<div class="ps-prem-name">' + (r[1] ? esc_(r[1]) : '(No name)') + '</div>';
    html += '<div class="pm-sub">' + esc_([r[2], r[5]].filter(Boolean).join(' · ')) + '</div>';
    html += '<div class="pm-sub">' + esc_([r[3], r[4]].filter(Boolean).join(' · ')) + '</div>';
    if (h.canEdit && !penaltyOnly) {
      html += '<div style="display:flex; gap:8px; margin-top:10px;"><button type="button" class="pm-btn" style="flex:1;" onclick="psShowEdit_(\'' + r[0] + '\', \'visit\')">✏️ Edit premises</button>' +
        '<button type="button" class="pm-btn danger" style="flex:1;" onclick="psDeletePremises_(\'' + r[0] + '\', \'visit\')">🗑 Delete premises</button></div>';
    }
    html += '</div><div class="panel"><div class="er-grid">';
    html += '<div class="er-field er-full"><label class="er-label" for="psfDate">Date</label><select id="psfDate">' + psDateOptions_(window.pmDate) + '</select></div>';
    if (!penaltyOnly) {
      html += '<div class="er-field"><label class="er-label" for="psfPora">Pora (larva) found?</label>' + psYesNo_('psfPora') + '</div>';
      html += '<div class="er-field"><label class="er-label" for="psfNotice">Notice given?</label>' + psYesNo_('psfNotice') + '</div>';
    }
    if (h.canFine) {
      html += '<div class="er-field"><label class="er-label" for="psfFine">Fine amount (₹)</label><input type="number" inputmode="decimal" min="0" step="any" id="psfFine" placeholder="0"></div>';
      html += '<div class="er-field"><label class="er-label" for="psfReceipt">Receipt number</label><input type="text" id="psfReceipt" maxlength="40" autocomplete="off"></div>';
    }
    if (!penaltyOnly) {
      html += '<div class="er-field"><label class="er-label" for="psfHed">Health education given?</label>' +
        '<select id="psfHed" onchange="psHedChanged_()"><option value="NO">No</option><option value="YES">Yes</option></select></div>';
      html += '<div class="er-field" id="psfPersonsBox" style="display:none;"><label class="er-label" for="psfPersons">Number of persons</label><input type="number" inputmode="numeric" min="0" id="psfPersons" placeholder="0"></div>';
    }
    html += '<div class="er-field er-full"><label class="er-label" for="psfNote">Note</label><textarea id="psfNote" rows="2" maxlength="300"></textarea></div>';
    html += '</div></div>';
    html += '<div class="er-actions"><button type="button" class="btn btn-secondary" onclick="psRender_()">Back</button>' +
      '<button type="button" class="btn btn-primary" id="psSaveBtn" onclick="psSaveVisit_(\'' + r[0] + '\')">' + psSaveLabel_() + '</button></div>';
    html += '</div>';
    pmHost_().innerHTML = html;
    window.scrollTo(0, 0);
  }
  function psHedChanged_() {
    document.getElementById('psfPersonsBox').style.display = document.getElementById('psfHed').value === 'YES' ? '' : 'none';
  }
  function psSaveLabel_() { return window.psData && window.psData.penaltyOnly ? 'Save penalty' : 'Save visit'; }
  function psSaveVisit_(id) {
    if (window.psBusy) return;
    const val = function (x) { const el = document.getElementById(x); return el ? el.value : ''; };
    const date = val('psfDate');
    if (window.psData.penaltyOnly && !(Number(val('psfFine')) > 0)) { alert('Required: please enter the fine amount.'); return; }
    window.psBusy = true;
    const btn = document.getElementById('psSaveBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    google.script.run
      .withSuccessHandler(function (r) {
        window.psBusy = false;
        if (!r.success) {
          if (btn) { btn.disabled = false; btn.textContent = psSaveLabel_(); }
          alert(r.message);
          return;
        }
        alert(r.message);
        const row = window.psData.premises.filter(function (x) { return x[0] === id; })[0];
        if (row && (!row[6] || row[6] < date)) row[6] = date;
        if (date === window.pmDate) window.psData.visited[id] = true;
        psRender_();
      })
      .withFailureHandler(function () {
        window.psBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = psSaveLabel_(); }
        alert('Something went wrong. Please try again.');
      })
      .saveSurveyVisit(window.sessionToken, {
        ward: window.psWard, premisesId: id, date: date, pora: val('psfPora'), notice: val('psfNotice'),
        fine: val('psfFine'), receipt: val('psfReceipt'), healthEdu: val('psfHed'), persons: val('psfPersons'), note: val('psfNote')
      });
  }
  // ----- Add a premises that is not in the list -----
  function psShowAdd_() {
    const h = window.psHome;
    const socs = {};
    window.psData.premises.forEach(function (r) { if (r[2]) socs[r[2]] = true; });
    let html = '<div class="er-form ps-wrap"><div class="panel ps-head"><div class="app-title">+ Add New Premises</div>';
    html += '<div class="er-note" style="margin:6px 0 0;">Ward ' + esc_(window.psWard) + '</div></div>';
    html += '<div class="panel"><div class="er-grid">';
    html += '<div class="er-field er-full"><label class="er-label" for="psaName">Premises name *</label><input type="text" id="psaName" maxlength="120" autocomplete="off"></div>';
    html += '<div class="er-field er-full"><label class="er-label" for="psaType">Type *</label><select id="psaType"><option value="">Select Type</option>';
    h.types.forEach(function (t) { html += '<option value="' + esc_(t) + '">' + esc_(t) + '</option>'; });
    html += '</select></div>';
    html += '<div class="er-field er-full"><label class="er-label" for="psaSoc">Society / Road</label><input type="text" id="psaSoc" list="psaSocList" maxlength="160" autocomplete="off"><datalist id="psaSocList">';
    Object.keys(socs).sort().forEach(function (s) { html += '<option value="' + esc_(s) + '"></option>'; });
    html += '</datalist></div>';
    html += '<div class="er-field"><label class="er-label" for="psaPerson">Main person</label><input type="text" id="psaPerson" maxlength="80" autocomplete="off"></div>';
    html += '<div class="er-field"><label class="er-label" for="psaPhone">Phone</label><input type="text" id="psaPhone" inputmode="numeric" maxlength="20" autocomplete="off"></div>';
    html += '</div></div>';
    html += '<div class="er-actions"><button type="button" class="btn btn-secondary" onclick="psRender_()">Back</button>' +
      '<button type="button" class="btn btn-primary" id="psaSaveBtn" onclick="psSaveNewPremises_()">Save premises</button></div></div>';
    pmHost_().innerHTML = html;
    window.scrollTo(0, 0);
  }
  function psSaveNewPremises_() {
    if (window.psBusy) return;
    const val = function (x) { return document.getElementById(x).value; };
    if (!val('psaName').trim()) { alert('Required: please enter the premises name.'); return; }
    if (!val('psaType')) { alert('Required: please choose a type.'); return; }
    window.psBusy = true;
    const btn = document.getElementById('psaSaveBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    google.script.run
      .withSuccessHandler(function (r) {
        window.psBusy = false;
        if (!r.success) { if (btn) { btn.disabled = false; btn.textContent = 'Save premises'; } alert(r.message); return; }
        alert(r.message);
        window.psData.premises.unshift(r.premises);
        psOpenForm_(r.premises[0]);    // straight on to the visit
      })
      .withFailureHandler(function () {
        window.psBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = 'Save premises'; }
        alert('Something went wrong. Please try again.');
      })
      .addSurveyPremises(window.sessionToken, { ward: window.psWard, type: val('psaType'), name: val('psaName'), society: val('psaSoc'), person: val('psaPerson'), phone: val('psaPhone') });
  }
  // ----- CSV download (opens in Excel; Gujarati headings) -----
  function psCsvText_(rows) {
    return '\ufeff' + rows.map(function (r) {
      return r.map(function (c) {
        const s = String(c === undefined || c === null ? '' : c);
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    }).join('\r\n');
  }
  function psDownload_(filename, rows) {
    const blob = new Blob([psCsvText_(rows)], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 800);
  }
  function psYn_(v) { return v === 'YES' ? 'હા' : (v === 'NO' ? 'ના' : ''); }
  // ----- Daily list -----
  function psDailyTab_() {
    const h = window.psHome;
    if (!window.psDaily.date) window.psDaily.date = window.pmDate || todayStr_();
    let html = '<div class="panel"><div class="er-grid">';
    html += '<div class="er-field"><label class="er-label" for="pdDate">Date</label>' +
      (h.canViewAnyDate ? '<input type="date" id="pdDate" value="' + esc_(window.psDaily.date) + '" onchange="psDailyChanged_()">'
                        : '<select id="pdDate" onchange="psDailyChanged_()">' + psDateOptions_(window.psDaily.date) + '</select>') + '</div>';
    if (h.wards.length > 1) {
      html += '<div class="er-field"><label class="er-label" for="pdWard">Ward</label><select id="pdWard" onchange="psDailyChanged_()"><option value="">All wards</option>';
      h.wards.forEach(function (w) { html += '<option value="' + esc_(w) + '"' + (w === window.psDaily.ward ? ' selected' : '') + '>Ward ' + esc_(w) + '</option>'; });
      html += '</select></div>';
    }
    html += '</div></div><div id="pdBody"><p>Loading...</p></div>';
    document.getElementById('psBody').innerHTML = html;
    psLoadDaily_();
  }
  function psDailyChanged_() {
    window.psDaily.date = document.getElementById('pdDate').value;
    const w = document.getElementById('pdWard');
    window.psDaily.ward = w ? w.value : '';
    psLoadDaily_();
  }
  function psLoadDaily_() {
    google.script.run
      .withSuccessHandler(function (r) {
        const box = document.getElementById('pdBody');
        if (!box) return;
        if (!r.success) { box.innerHTML = '<div class="error-box">' + esc_(r.message) + '</div>'; return; }
        window.psDailyData = r;
        box.innerHTML = psDailyHtml_(r);
      })
      .withFailureHandler(function () { const b = document.getElementById('pdBody'); if (b) b.innerHTML = '<div class="error-box">Something went wrong. Please try again.</div>'; })
      .getSurveyDaily(window.sessionToken, window.psDaily.date, window.psDaily.ward);
  }
  function psDailyHtml_(r) {
    const v = r.visits;
    const premises = {};
    let pora = 0, notice = 0, fine = 0;
    v.forEach(function (x) {
      premises[x.premisesId] = true;
      if (x.pora === 'YES') pora++;
      if (x.notice === 'YES') notice++;
      fine += x.fine || 0;
    });
    let html = '<div class="panel"><div class="ps-stats">';
    [['Total visits', v.length], ['Different premises', Object.keys(premises).length], ['Pora found', pora], ['Notices', notice], ['Fine', '₹' + Number(fine).toLocaleString('en-IN')]].forEach(function (t) {
      html += '<div class="ps-stat"><b>' + t[1] + '</b><span>' + t[0] + '</span></div>';
    });
    html += '</div></div>';
    html += '<div class="panel ps-plain">';
    if (v.length === 0) {
      html += '<div class="ps-empty">No visits for this date.</div>';
    } else {
      html += '<button type="button" class="btn btn-secondary ps-addbtn" style="margin-bottom:10px;" onclick="psDailyCsv_()">⬇ Download CSV (Excel)</button>';
      html += '<div class="status-table-wrap"><table class="status-table"><thead><tr><th>#</th><th>Ward</th><th>Type</th><th>Name</th><th>Society / Road</th><th>Pora</th><th>Notice</th><th>Fine</th><th>Receipt number</th><th>Health education</th><th>Supervisor</th><th></th></tr></thead><tbody>';
      v.forEach(function (x, i) {
        const bg = i % 2 === 0 ? '#ffffff' : '#f0f3f7';
        const cell = 'padding:8px 10px; background:' + bg + ';';
        html += '<tr><td style="' + cell + '">' + (i + 1) + '</td><td style="' + cell + '">' + esc_(x.ward) + '</td><td style="' + cell + ' white-space:normal; min-width:120px;">' + esc_(x.type) + '</td>' +
          '<td style="' + cell + ' white-space:normal; min-width:140px; font-weight:600;">' + (x.name ? esc_(x.name) : '(No name)') + '</td>' +
          '<td style="' + cell + ' white-space:normal; min-width:130px;">' + esc_(x.soc) + '</td>' +
          '<td style="' + cell + ' text-align:center;">' + (x.pora === 'YES' ? 'Yes' : 'No') + '</td>' +
          '<td style="' + cell + ' text-align:center;">' + (x.notice === 'YES' ? 'Yes' : 'No') + '</td>' +
          '<td style="' + cell + ' text-align:right;">' + (x.fine ? '₹' + Number(x.fine).toLocaleString('en-IN') : '') + '</td>' +
          '<td style="' + cell + '">' + esc_(x.receipt) + '</td>' +
          '<td style="' + cell + ' text-align:center;">' + (x.hedu === 'YES' ? 'Yes' + (x.persons ? ' (' + x.persons + ')' : '') : 'No') + '</td>' +
          '<td style="' + cell + ' white-space:nowrap;">' + esc_(x.by) + '</td>' +
          '<td style="' + cell + '">' + (x.canDelete ? '<button type="button" class="pm-btn danger" style="min-height:32px; padding:4px 10px; font-size:12px;" onclick="psDeleteVisit_(\'' + x.id + '\')">Delete</button>' : '') + '</td></tr>';
      });
      html += '</tbody></table></div>';
    }
    html += '</div>';
    return html;
  }
  function psDailyCsv_() {
    const r = window.psDailyData;
    const rows = [['વોર્ડ', 'તારીખ', 'પ્રકાર', 'સંસ્થાનું નામ', 'સોસાયટી/રોડ', 'મુખ્ય વ્યક્તિ', 'સંપર્ક નંબર', 'પોરા', 'નોટીસ', 'દંડ', 'પાવતી નંબર', 'આરોગ્ય શિક્ષણ', 'વ્યક્તિ સંખ્યા', 'નોંધ', 'સુપરવાઇઝર']];
    r.visits.forEach(function (x) {
      rows.push([x.ward, x.date, x.type, x.name, x.soc, x.person, x.phone, psYn_(x.pora), psYn_(x.notice), x.fine || '', x.receipt, psYn_(x.hedu), x.persons || '', x.note, x.by]);
    });
    psDownload_('daily_' + r.date + (r.ward ? '_ward' + r.ward : '') + '.csv', rows);
  }
  function psDeleteVisit_(id) {
    if (window.psBusy) return;
    if (!confirm('Delete this visit?')) return;
    window.psBusy = true;
    google.script.run
      .withSuccessHandler(function (r) {
        window.psBusy = false;
        alert(r.message);
        if (r.success) { window.psWardLoaded = false; psLoadDaily_(); }
      })
      .withFailureHandler(function () { window.psBusy = false; alert('Something went wrong. Please try again.'); })
      .deleteSurveyVisit(window.sessionToken, id);
  }
  // ----- Master list: premises per ward and type, and the full list as CSV -----
  function psMasterTab_() {
    document.getElementById('psBody').innerHTML = '<p>Loading...</p>';
    google.script.run
      .withSuccessHandler(function (r) {
        const box = document.getElementById('psBody');
        if (!box) return;
        if (!r.success) { box.innerHTML = '<div class="error-box">' + esc_(r.message) + '</div>'; return; }
        box.innerHTML = psMasterHtml_(r);
      })
      .withFailureHandler(function () { const b = document.getElementById('psBody'); if (b) b.innerHTML = '<div class="error-box">Something went wrong. Please try again.</div>'; })
      .getSurveyMaster(window.sessionToken);
  }
  function psMasterHtml_(r) {
    const h = window.psHome;
    window.psMasterData = r;
    // With only one ward, the TOTAL column would repeat the ward column, so it is hidden.
    const single = r.wards.length === 1;
    let html = '<div class="panel"><div class="er-grid">';
    if (r.wards.length > 1) {
      html += '<div class="er-field"><label class="er-label" for="pmWardCsv">Ward</label><select id="pmWardCsv"><option value="">All wards</option>';
      r.wards.forEach(function (w) { html += '<option value="' + esc_(w) + '">Ward ' + esc_(w) + '</option>'; });
      html += '</select></div>';
    }
    html += '<div class="er-field er-full"><button type="button" class="btn btn-secondary ps-addbtn" onclick="psMasterCsv_()">⬇ Download CSV (Excel)</button></div></div></div>';
    html += '<div class="panel"><div class="er-note" style="margin:0 0 8px;">Tap a type or a number to see its premises.</div><div class="status-table-wrap"><table class="status-table pm-table"><thead><tr><th style="position:sticky; left:0; z-index:2;">Type</th>';
    r.wards.forEach(function (w) { html += '<th style="text-align:center;">' + esc_(w) + '</th>'; });
    if (!single) html += '<th style="text-align:center;">Total</th>';
    html += '</tr></thead><tbody>';
    const colTotals = {};
    let grand = 0;
    r.types.forEach(function (t, i) {
      let rowTotal = 0;
      const bg = i % 2 === 0 ? '#ffffff' : '#f0f3f7';
      let tds = '';
      r.wards.forEach(function (w) {
        const n = (r.counts[w] && r.counts[w][t]) || 0;
        rowTotal += n; colTotals[w] = (colTotals[w] || 0) + n;
        tds += '<td style="padding:8px 10px; text-align:center; background:' + bg + ';' + (n ? ' cursor:pointer; color:#0b6b73; font-weight:700;' : '') + '"' +
          (n ? ' onclick="psOpenType_(' + i + ', \'' + esc_(w) + '\')"' : '') + '>' + (n || '') + '</td>';
      });
      grand += rowTotal;
      html += '<tr><td style="position:sticky; left:0; z-index:1; padding:8px 10px; min-width:90px; white-space:normal; font-weight:600; cursor:pointer; text-decoration:underline; background:' + bg + ';" onclick="psOpenType_(' + i + ', \'' + (single ? esc_(r.wards[0]) : '') + '\')">' + esc_(t) + '</td>' + tds +
        (single ? '' : '<td style="padding:8px 10px; text-align:center; font-weight:700; background:' + bg + ';">' + rowTotal + '</td>') + '</tr>';
    });
    html += '<tr><td style="position:sticky; left:0; z-index:1; padding:8px 10px; font-weight:700; background:#dbeef0;">Total</td>';
    r.wards.forEach(function (w) { html += '<td style="padding:8px 10px; text-align:center; font-weight:700; background:#dbeef0;">' + (colTotals[w] || 0) + '</td>'; });
    if (!single) html += '<td style="padding:8px 10px; text-align:center; font-weight:700; background:#dbeef0;">' + grand + '</td>';
    html += '</tr>';
    html += '</tbody></table></div></div>';
    return html;
  }
  function psMasterCsv_() {
    const sel = document.getElementById('pmWardCsv');
    const ward = sel ? sel.value : '';
    google.script.run
      .withSuccessHandler(function (r) {
        if (!r.success) { alert(r.message); return; }
        const rows = [['વોર્ડ', 'પ્રકાર', 'સંસ્થાનું નામ', 'સોસાયટી/રોડ', 'મુખ્ય વ્યક્તિ', 'સંપર્ક નંબર', 'છેલ્લી વિઝિટ']].concat(r.rows);
        psDownload_('master' + (ward ? '_ward' + ward : '_all') + '.csv', rows);
      })
      .withFailureHandler(function () { alert('Something went wrong. Please try again.'); })
      .getSurveyMasterRows(window.sessionToken, ward);
  }
  // ----- Penalty list: penalties in my ward(s) and penalties done by me (two filters) -----
  window.psPen = { from: '', to: '', myWard: true, byMe: true, ward: '' };
  window.psPenData = null;
  function psPenaltyTab_() {
    const h = window.psHome, p = window.psPen;
    if (!p.from) { const t = todayStr_(); p.from = t.slice(0, 8) + '01'; p.to = t; }
    let html = '<div class="panel"><div class="er-grid">';
    html += '<div class="er-field"><label class="er-label" for="ppFrom">From</label><input type="date" id="ppFrom" value="' + esc_(p.from) + '" max="' + todayStr_() + '" onchange="psPenaltyChanged_()"></div>';
    html += '<div class="er-field"><label class="er-label" for="ppTo">To</label><input type="date" id="ppTo" value="' + esc_(p.to) + '" max="' + todayStr_() + '" onchange="psPenaltyChanged_()"></div>';
    if (h.isHeadOffice) {
      html += '<div class="er-field er-full"><label class="er-label" for="ppWard">Ward</label><select id="ppWard" onchange="psPenaltyChanged_()"><option value="">All wards</option>';
      h.wards.forEach(function (w) { html += '<option value="' + esc_(w) + '"' + (w === p.ward ? ' selected' : '') + '>Ward ' + esc_(w) + '</option>'; });
      html += '</select></div>';
    } else {
      const chk = function (id, on, label) {
        return '<div class="er-field er-full"><label class="ps-check"><input type="checkbox" id="' + id +
          '"' + (on ? ' checked' : '') + ' onchange="psPenaltyChanged_()"> <span>' + label + '</span></label></div>';
      };
      if (['ASHA', 'MPHW', 'FW', 'VCT'].indexOf(h.role) === -1) html += chk('ppMyWard', p.myWard, h.role === 'INSPECTOR' ? 'Penalties in my wards' : 'Penalties in my ward');
      html += chk('ppByMe', p.byMe, 'Penalties done by me');
    }
    html += '</div></div><div id="ppBody"><p>Loading...</p></div>';
    document.getElementById('psBody').innerHTML = html;
    psLoadPenalties_();
  }
  function psPenaltyChanged_() {
    const p = window.psPen, get = function (id) { return document.getElementById(id); };
    if (get('ppFrom').value) p.from = get('ppFrom').value;
    if (get('ppTo').value) p.to = get('ppTo').value;
    if (get('ppMyWard')) p.myWard = get('ppMyWard').checked;
    if (get('ppByMe')) p.byMe = get('ppByMe').checked;
    if (get('ppWard')) p.ward = get('ppWard').value;
    psLoadPenalties_();
  }
  function psLoadPenalties_() {
    const p = window.psPen;
    google.script.run
      .withSuccessHandler(function (r) {
        const box = document.getElementById('ppBody');
        if (!box) return;
        if (!r.success) { box.innerHTML = '<div class="error-box">' + esc_(r.message) + '</div>'; return; }
        window.psPenData = r;
        box.innerHTML = psPenaltyHtml_(r);
      })
      .withFailureHandler(function () { const b = document.getElementById('ppBody'); if (b) b.innerHTML = '<div class="error-box">Something went wrong. Please try again.</div>'; })
      .getPenaltyList(window.sessionToken, p.from, p.to, { myWard: p.myWard, byMe: p.byMe, ward: p.ward });
  }
  function psPenaltyHtml_(r) {
    const money = function (n) { return '₹' + Number(n || 0).toLocaleString('en-IN'); };
    let html = '<div class="panel"><div class="ps-stats">';
    const tiles = [['Penalties', r.count], ['Total fine', money(r.total)]];
    if (!r.isAdmin) tiles.push(['Other ward', r.otherWardCount]);
    tiles.forEach(function (t) { html += '<div class="ps-stat"><b>' + t[1] + '</b><span>' + t[0] + '</span></div>'; });
    html += '</div></div><div class="panel ps-plain">';
    if (r.rows.length === 0) {
      html += '<div class="ps-empty">No penalties found for these filters.</div>';
    } else {
      html += '<button type="button" class="btn btn-secondary ps-addbtn" style="margin-bottom:10px;" onclick="psPenaltyCsv_()">⬇ Download CSV (Excel)</button>';
      html += '<div class="status-table-wrap"><table class="status-table"><thead><tr><th>#</th><th>Date</th><th>Ward</th><th>Premises</th><th>Society / Road</th><th>Fine</th><th>Receipt number</th><th>Done by</th><th></th></tr></thead><tbody>';
      r.rows.forEach(function (x, i) {
        const bg = i % 2 === 0 ? '#ffffff' : '#f0f3f7';
        const cell = 'padding:8px 10px; background:' + bg + ';';
        html += '<tr><td style="' + cell + '">' + (i + 1) + '</td><td style="' + cell + ' white-space:nowrap;">' + esc_(x.date) + '</td>' +
          '<td style="' + cell + ' white-space:nowrap;">' + esc_(x.ward) + (x.otherWard ? ' <span style="color:#c2410c; font-size:11px; font-weight:700;">Other ward</span>' : '') + '</td>' +
          '<td style="' + cell + ' white-space:normal; min-width:140px; font-weight:600;">' + (x.name ? esc_(x.name) : '(No name)') + '</td>' +
          '<td style="' + cell + ' white-space:normal; min-width:130px;">' + esc_(x.society) + '</td>' +
          '<td style="' + cell + ' text-align:right; white-space:nowrap;">' + money(x.amount) + '</td>' +
          '<td style="' + cell + '">' + esc_(x.receipt) + '</td>' +
          '<td style="' + cell + ' white-space:nowrap;">' + esc_(x.by) + '</td>' +
          '<td style="' + cell + '">' + (x.canDelete ? '<button type="button" class="pm-btn danger" style="min-height:32px; padding:4px 10px; font-size:12px;" onclick="psDeletePenalty_(\'' + x.visitId + '\')">Delete</button>' : '') + '</td></tr>';
      });
      html += '</tbody></table></div>';
    }
    return html + '</div>';
  }
  function psPenaltyCsv_() {
    const r = window.psPenData, p = window.psPen;
    const rows = [['Rajkot Municipal Corporation - Urban Malaria Scheme'], ['Penalty List'], ['From: ' + r.from + '   To: ' + r.to], [],
      ['Date', 'Ward', 'Premises', 'Type', 'Society / Road', 'Fine (Rs)', 'Receipt No', 'Done By', 'Other Ward']];
    r.rows.forEach(function (x) { rows.push([x.date, x.ward, x.name, x.type, x.society, x.amount, x.receipt, x.by, x.otherWard ? 'Yes' : 'No']); });
    rows.push(['Total', '', '', '', '', r.total, '', '', '']);
    psDownload_('penalty_list_' + r.from + '_to_' + r.to + '.csv', rows);
  }
  function psDeletePenalty_(visitId) {
    if (window.psBusy) return;
    if (!confirm('Delete this visit?')) return;
    window.psBusy = true;
    google.script.run
      .withSuccessHandler(function (r) { window.psBusy = false; alert(r.message); if (r.success) psLoadPenalties_(); })
      .withFailureHandler(function () { window.psBusy = false; alert('Something went wrong. Please try again.'); })
      .deleteSurveyVisit(window.sessionToken, visitId);
  }
  // ----- Premises of one type (from the Master list) -----
  window.psTypeCtx = null;
  function psOpenType_(ti, ward) {
    const type = window.psMasterData.types[ti];
    window.psTypeCtx = { type: type, ward: ward || '', rows: [], q: '', truncated: false };
    pmHost_().innerHTML = '<p>Loading...</p>';
    google.script.run
      .withSuccessHandler(function (r) {
        if (!r.success) { psError_(r.message); return; }
        window.psTypeCtx.rows = r.rows;
        window.psTypeCtx.truncated = r.truncated;
        psRenderType_();
      })
      .withFailureHandler(function () { psError_(); })
      .getSurveyTypeList(window.sessionToken, ward || '', type);
  }
  function psRenderType_() {
    const c = window.psTypeCtx;
    let html = '<div class="er-form ps-wrap"><div class="panel ps-head"><div class="app-title">' + esc_(c.type) + '</div>';
    html += '<div class="er-note" style="margin:6px 0 0;">' + (c.ward ? 'Ward ' + esc_(c.ward) : 'All wards') + '</div></div>';
    html += '<div class="panel ps-plain"><input type="text" class="ps-search" id="psTq" placeholder="Search premises" autocomplete="off" oninput="psTypeSearch_()" value="' + esc_(c.q) + '">';
    html += '<div class="er-note" id="psTcount" style="margin:8px 0 4px;"></div><div id="psTlist"></div></div>';
    html += '<div class="er-actions"><button type="button" class="btn btn-secondary" onclick="psSetTab_(\'master\')">Back</button></div></div>';
    pmHost_().innerHTML = html;
    psTypeList_();
  }
  function psTypeSearch_() {
    window.psTypeCtx.q = document.getElementById('psTq').value;
    psTypeList_();
  }
  function psTypeList_() {
    const c = window.psTypeCtx, canEdit = window.psHome.canEdit;
    const tokens = c.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const out = c.rows.filter(function (r) {
      if (!tokens.length) return true;
      const text = (r[1] + ' ' + r[2] + ' ' + r[3] + ' ' + r[4]).toLowerCase();
      return tokens.every(function (t) { return text.indexOf(t) !== -1; });
    });
    const LIMIT = c.truncated ? 300 : 100;
    let html = '';
    out.slice(0, LIMIT).forEach(function (r) {
      html += '<div class="pm-row"><div class="pm-info"><div class="pm-name">' + (r[1] ? esc_(r[1]) : '(No name)') + '</div>' +
        '<div class="pm-sub">' + esc_([r[2], c.ward ? '' : 'Ward ' + r[7]].filter(Boolean).join(' · ')) + '</div>' +
        '<div class="pm-sub">' + esc_([r[3], r[4]].filter(Boolean).join(' · ')) + (r[6] ? ' · Last: ' + esc_(r[6]) : '') + '</div></div>';
      if (canEdit) {
        html += '<div style="display:flex; flex-direction:column; gap:6px;">' +
          '<button type="button" class="pm-btn" onclick="psShowEdit_(\'' + r[0] + '\', \'type\')">Edit</button>' +
          '<button type="button" class="pm-btn danger" onclick="psDeletePremises_(\'' + r[0] + '\', \'type\')">Delete</button></div>';
      }
      html += '</div>';
    });
    if (out.length === 0) html = '<div class="ps-empty">No premises found.</div>';
    const list = document.getElementById('psTlist'), count = document.getElementById('psTcount');
    if (list) list.innerHTML = html;
    if (count) {
      count.textContent = c.truncated ? 'Showing the first ' + c.rows.length + ' premises. Tap a ward number in the table to see a ward\'s full list.'
        : (out.length > LIMIT ? 'Showing the first ' + LIMIT + ' of ' + out.length + '. Use the search or filters to find more.' : out.length + ' premises found');
    }
  }
  // ----- Correct or remove a premises (wrong number or address, duplicates) -----
  function psFindPremises_(id) {
    let r = null;
    if (window.psData) r = window.psData.premises.filter(function (x) { return x[0] === id; })[0];
    if (!r && window.psTypeCtx) r = window.psTypeCtx.rows.filter(function (x) { return x[0] === id; })[0];
    return r || null;
  }
  function psBackFromEdit_(id, back) {
    if (back === 'type') psRenderType_();
    else if (back === 'list') psRender_();
    else if (psFindPremises_(id)) psOpenForm_(id);
    else psRender_();
  }
  function psShowEdit_(id, back) {
    const r = psFindPremises_(id);
    if (!r) return;
    const h = window.psHome;
    let html = '<div class="er-form ps-wrap"><div class="panel ps-head"><div class="app-title">Edit premises</div></div><div class="panel"><div class="er-grid">';
    html += '<div class="er-field er-full"><label class="er-label" for="pseName">Premises name *</label><input type="text" id="pseName" maxlength="120" autocomplete="off" value="' + esc_(r[1]) + '"></div>';
    html += '<div class="er-field er-full"><label class="er-label" for="pseType">Type *</label><select id="pseType">';
    h.types.forEach(function (t) { html += '<option value="' + esc_(t) + '"' + (t === r[5] ? ' selected' : '') + '>' + esc_(t) + '</option>'; });
    html += '</select></div>';
    html += '<div class="er-field er-full"><label class="er-label" for="pseSoc">Society / Road</label><input type="text" id="pseSoc" maxlength="160" autocomplete="off" value="' + esc_(r[2]) + '"></div>';
    html += '<div class="er-field"><label class="er-label" for="psePerson">Main person</label><input type="text" id="psePerson" maxlength="80" autocomplete="off" value="' + esc_(r[3]) + '"></div>';
    html += '<div class="er-field"><label class="er-label" for="psePhone">Phone</label><input type="text" id="psePhone" inputmode="numeric" maxlength="20" autocomplete="off" value="' + esc_(r[4]) + '"></div>';
    html += '</div></div>';
    html += '<div class="er-actions"><button type="button" class="btn btn-secondary" onclick="psBackFromEdit_(\'' + id + '\', \'' + back + '\')">Back</button>' +
      '<button type="button" class="btn btn-primary" id="pseSaveBtn" onclick="psSaveEdit_(\'' + id + '\', \'' + back + '\')">Save changes</button></div></div>';
    pmHost_().innerHTML = html;
    window.scrollTo(0, 0);
  }
  function psSaveEdit_(id, back) {
    if (window.psBusy) return;
    const val = function (x) { return document.getElementById(x).value; };
    if (!val('pseName').trim()) { alert('Required: please enter the premises name.'); return; }
    window.psBusy = true;
    const btn = document.getElementById('pseSaveBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    google.script.run
      .withSuccessHandler(function (r) {
        window.psBusy = false;
        if (!r.success) { if (btn) { btn.disabled = false; btn.textContent = 'Save changes'; } alert(r.message); return; }
        alert(r.message);
        const p = r.premises;
        [window.psData && window.psData.premises, window.psTypeCtx && window.psTypeCtx.rows].forEach(function (list) {
          if (!list) return;
          list.forEach(function (row) { if (row[0] === id) { row[1] = p[1]; row[2] = p[2]; row[3] = p[3]; row[4] = p[4]; row[5] = p[5]; } });
        });
        if (back === 'type' && window.psTypeCtx) {
          // the type may have changed: it no longer belongs in this list
          window.psTypeCtx.rows = window.psTypeCtx.rows.filter(function (row) { return row[0] !== id || row[5] === window.psTypeCtx.type; });
        }
        psBackFromEdit_(id, back);
      })
      .withFailureHandler(function () {
        window.psBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = 'Save changes'; }
        alert('Something went wrong. Please try again.');
      })
      .updateSurveyPremises(window.sessionToken, { premisesId: id, type: val('pseType'), name: val('pseName'), society: val('pseSoc'), person: val('psePerson'), phone: val('psePhone') });
  }
  function psDeletePremises_(id, back) {
    if (window.psBusy) return;
    if (!confirm('Remove this premises from the list? Its past visits stay in the records.')) return;
    window.psBusy = true;
    google.script.run
      .withSuccessHandler(function (r) {
        window.psBusy = false;
        alert(r.message);
        if (!r.success) return;
        if (window.psData) {
          window.psData.premises = window.psData.premises.filter(function (x) { return x[0] !== id; });
          delete window.psData.visited[id];
        }
        if (window.psTypeCtx) window.psTypeCtx.rows = window.psTypeCtx.rows.filter(function (x) { return x[0] !== id; });
        if (back === 'type') psRenderType_(); else psRender_();
      })
      .withFailureHandler(function () { window.psBusy = false; alert('Something went wrong. Please try again.'); })
      .deleteSurveyPremises(window.sessionToken, id);
  }

;
// ===== intradomestic =====

  function showIntradomesticForm() {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading Intradomestic form...</p>';

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { app.innerHTML = '<div class="error-box">' + result.message + '</div>'; return; }
        renderIntradomesticForm(result.entry);
      })
      .withFailureHandler(function () { app.innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>'; })
      .getTodayIntradomesticEntry(window.sessionToken);
  }

  function renderIntradomesticForm(existingEntry) {
    const app = document.getElementById('app');
    const areas = window.currentAreas || [];

    let html = '<div class="card">';
    html += '  <div class="app-title">Intradomestic Entry</div>';
    html += '  <div class="label">Date</div>';
    html += '  <div class="value">' + new Date().toISOString().slice(0, 10) + '</div>';

    html += '  <div class="label">Area</div>';
    html += '  <select id="intraArea">';
    areas.forEach(function (a) {
      const selected = existingEntry && existingEntry.Area_ID === a.Area_ID ? ' selected' : '';
      html += '<option value="' + a.Area_ID + '"' + selected + '>' + a.Area_Name + '</option>';
    });
    html += '  </select>';

    html += '  <div class="label">Houses Covered</div>';
    html += '  <input type="number" min="0" id="intraHouses" value="' + (existingEntry ? existingEntry.Houses_Covered : '') + '">';

    html += '  <div class="label">Containers Covered</div>';
    html += '  <input type="number" min="0" id="intraContainers" value="' + (existingEntry ? existingEntry.Containers_Covered : '') + '">';

    html += '  <div class="label">Positive Houses</div>';
    html += '  <input type="number" min="0" id="intraPosHouses" value="' + (existingEntry ? existingEntry.Positive_Houses : '') + '">';

    html += '  <div class="label">Positive Containers</div>';
    html += '  <input type="number" min="0" id="intraPosContainers" value="' + (existingEntry ? existingEntry.Positive_Containers : '') + '">';

    html += '  <div class="label">Temephos Used</div>';
    html += '  <input type="number" min="0" step="0.01" id="intraTemephos" value="' + (existingEntry ? existingEntry.Temephos_Used : '') + '">';

    html += '  <div class="label">Remarks</div>';
    html += '  <input type="text" id="intraRemarks" value="' + (existingEntry ? (existingEntry.Remarks || '') : '') + '">';

    if (existingEntry && existingEntry.Status === 'SUBMITTED') {
      html += '  <p style="color:#2e7d32; font-weight:700;">🟢 Already submitted today. You can still edit until your Supervisor locks the report.</p>';
    }

    html += '  <button onclick="submitIntradomestic(\'SAVE\')">SAVE (Draft)</button>';
    html += '  <button onclick="submitIntradomestic(\'SUBMIT\')">SUBMIT</button>';
    html += '  <button onclick="backToDashboard()" style="background:#757575; margin-top:8px;">Back</button>';
    html += '</div>';

    app.innerHTML = html;
  }

  function submitIntradomestic(action) {
    const housesCovered = Number(document.getElementById('intraHouses').value);
    const containersCovered = Number(document.getElementById('intraContainers').value);
    const positiveHouses = Number(document.getElementById('intraPosHouses').value);
    const positiveContainers = Number(document.getElementById('intraPosContainers').value);
    const temephosUsed = Number(document.getElementById('intraTemephos').value);

    if ([housesCovered, containersCovered, positiveHouses, positiveContainers, temephosUsed].some(function (n) { return isNaN(n) || n < 0; })) {
      alert('All numbers must be zero or greater.');
      return;
    }
    if (positiveHouses > housesCovered) {
      alert('Positive Houses cannot exceed Houses Covered.');
      return;
    }
    if (positiveContainers > containersCovered) {
      alert('Positive Containers cannot exceed Containers Covered.');
      return;
    }

    const payload = {
      areaId: document.getElementById('intraArea').value,
      housesCovered: housesCovered,
      containersCovered: containersCovered,
      positiveHouses: positiveHouses,
      positiveContainers: positiveContainers,
      temephosUsed: temephosUsed,
      remarks: document.getElementById('intraRemarks').value,
      action: action
    };

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { alert(result.message); return; }
        alert(result.message);
        backToDashboard();
      })
      .withFailureHandler(function (error) { console.error(error); alert('Something went wrong. Please try again.'); })
      .saveIntradomesticEntry(window.sessionToken, payload);
  }

;
// ===== fogging =====

  function showFoggingForm() {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading Fogging form...</p>';

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { app.innerHTML = '<div class="error-box">' + result.message + '</div>'; return; }
        renderFoggingForm(result.entry);
      })
      .withFailureHandler(function () { app.innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>'; })
      .getTodayFoggingEntry(window.sessionToken);
  }

  function renderFoggingForm(existingEntry) {
    const app = document.getElementById('app');
    const areas = window.currentAreas || [];

    let html = '<div class="card">';
    html += '  <div class="app-title">Fogging Entry</div>';
    html += '  <div class="label">Date</div>';
    html += '  <div class="value">' + new Date().toISOString().slice(0, 10) + '</div>';

    html += '  <div class="label">Area</div>';
    html += '  <select id="fogArea">';
    areas.forEach(function (a) {
      const selected = existingEntry && existingEntry.Area_ID === a.Area_ID ? ' selected' : '';
      html += '<option value="' + a.Area_ID + '"' + selected + '>' + a.Area_Name + '</option>';
    });
    html += '  </select>';

    html += '  <div class="label">Surveyed Houses</div>';
    html += '  <input type="number" min="0" id="fogSurveyed" value="' + (existingEntry ? existingEntry.Surveyed_Houses : '') + '">';

    html += '  <div class="label">Fogged Houses</div>';
    html += '  <input type="number" min="0" id="fogFogged" value="' + (existingEntry ? existingEntry.Fogged_Houses : '') + '">';

    html += '  <div class="label">Fogging Machines Used</div>';
    html += '  <input type="number" min="0" id="fogMachines" value="' + (existingEntry ? existingEntry.Machines_Used : '') + '">';

    html += '  <div class="label">Pyrethrum Used</div>';
    html += '  <input type="number" min="0" step="0.01" id="fogPyrethrum" value="' + (existingEntry ? existingEntry.Pyrethrum_Used : '') + '">';

    html += '  <div class="label">Remarks</div>';
    html += '  <input type="text" id="fogRemarks" value="' + (existingEntry ? (existingEntry.Remarks || '') : '') + '">';

    if (existingEntry && existingEntry.Status === 'SUBMITTED') {
      html += '  <p style="color:#2e7d32; font-weight:700;">🟢 Already submitted today. You can still edit until your Supervisor locks the report.</p>';
    }

    html += '  <button onclick="submitFogging(\'SAVE\')">SAVE (Draft)</button>';
    html += '  <button onclick="submitFogging(\'SUBMIT\')">SUBMIT</button>';
    html += '  <button onclick="backToDashboard()" style="background:#757575; margin-top:8px;">Back</button>';
    html += '</div>';

    app.innerHTML = html;
  }

  function submitFogging(action) {
    const surveyedHouses = Number(document.getElementById('fogSurveyed').value);
    const foggedHouses = Number(document.getElementById('fogFogged').value);
    const machinesUsed = Number(document.getElementById('fogMachines').value);
    const pyrethrumUsed = Number(document.getElementById('fogPyrethrum').value);

    if ([surveyedHouses, foggedHouses, machinesUsed, pyrethrumUsed].some(function (n) { return isNaN(n) || n < 0; })) {
      alert('All numbers must be zero or greater.');
      return;
    }
    if (foggedHouses > surveyedHouses) {
      alert('Fogged Houses cannot exceed Surveyed Houses.');
      return;
    }

    const payload = {
      areaId: document.getElementById('fogArea').value,
      surveyedHouses: surveyedHouses,
      foggedHouses: foggedHouses,
      machinesUsed: machinesUsed,
      pyrethrumUsed: pyrethrumUsed,
      remarks: document.getElementById('fogRemarks').value,
      action: action
    };

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { alert(result.message); return; }
        alert(result.message);
        backToDashboard();
      })
      .withFailureHandler(function (error) { console.error(error); alert('Something went wrong. Please try again.'); })
      .saveFoggingEntry(window.sessionToken, payload);
  }

;
// ===== paradomestic =====

  function showParadomesticForm() {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading Paradomestic form...</p>';

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { app.innerHTML = '<div class="error-box">' + result.message + '</div>'; return; }
        renderParadomesticForm(result.entry);
      })
      .withFailureHandler(function () { app.innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>'; })
      .getTodayParadomesticEntry(window.sessionToken);
  }

  function renderParadomesticForm(existingEntry) {
    const app = document.getElementById('app');
    const areas = window.currentAreas || [];

    let html = '<div class="card">';
    html += '  <div class="app-title">Paradomestic Entry</div>';
    html += '  <div class="label">Date</div>';
    html += '  <div class="value">' + new Date().toISOString().slice(0, 10) + '</div>';

    html += '  <div class="label">Area</div>';
    html += '  <select id="paraArea">';
    areas.forEach(function (a) {
      const selected = existingEntry && existingEntry.Area_ID === a.Area_ID ? ' selected' : '';
      html += '<option value="' + a.Area_ID + '"' + selected + '>' + a.Area_Name + '</option>';
    });
    html += '  </select>';

    html += '  <div class="label">Pits Treated</div>';
    html += '  <input type="number" min="0" id="paraPitsTreated" value="' + (existingEntry ? existingEntry.Pits_Treated : '') + '">';

    html += '  <div class="label">Positive Pits</div>';
    html += '  <input type="number" min="0" id="paraPositivePits" value="' + (existingEntry ? existingEntry.Positive_Pits : '') + '">';

    html += '  <div class="label">Machines Used</div>';
    html += '  <input type="number" min="0" id="paraMachines" value="' + (existingEntry ? existingEntry.Machines_Used : '') + '">';

    html += '  <div class="label">Pyrethrum Used</div>';
    html += '  <input type="number" min="0" step="0.01" id="paraPyrethrum" value="' + (existingEntry ? existingEntry.Pyrethrum_Used : '') + '">';

    html += '  <div class="label">Remarks</div>';
    html += '  <input type="text" id="paraRemarks" value="' + (existingEntry ? (existingEntry.Remarks || '') : '') + '">';

    if (existingEntry && existingEntry.Status === 'SUBMITTED') {
      html += '  <p style="color:#2e7d32; font-weight:700;">🟢 Already submitted today. You can still edit until your Supervisor locks the report.</p>';
    }

    html += '  <button onclick="submitParadomestic(\'SAVE\')">SAVE (Draft)</button>';
    html += '  <button onclick="submitParadomestic(\'SUBMIT\')">SUBMIT</button>';
    html += '  <button onclick="backToDashboard()" style="background:#757575; margin-top:8px;">Back</button>';
    html += '</div>';

    app.innerHTML = html;
  }

  function submitParadomestic(action) {
    const pitsTreated = Number(document.getElementById('paraPitsTreated').value);
    const positivePits = Number(document.getElementById('paraPositivePits').value);
    const machinesUsed = Number(document.getElementById('paraMachines').value);
    const pyrethrumUsed = Number(document.getElementById('paraPyrethrum').value);

    if ([pitsTreated, positivePits, machinesUsed, pyrethrumUsed].some(function (n) { return isNaN(n) || n < 0; })) {
      alert('All numbers must be zero or greater.');
      return;
    }
    if (positivePits > pitsTreated) {
      alert('Positive Pits cannot exceed Pits Treated.');
      return;
    }

    const payload = {
      areaId: document.getElementById('paraArea').value,
      pitsTreated: pitsTreated,
      positivePits: positivePits,
      machinesUsed: machinesUsed,
      pyrethrumUsed: pyrethrumUsed,
      remarks: document.getElementById('paraRemarks').value,
      action: action
    };

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { alert(result.message); return; }
        alert(result.message);
        backToDashboard();
      })
      .withFailureHandler(function (error) { console.error(error); alert('Something went wrong. Please try again.'); })
      .saveParadomesticEntry(window.sessionToken, payload);
  }

;
// ===== bloodslide =====

  function showBloodSlideForm() {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading Blood Slide form...</p>';

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { app.innerHTML = '<div class="error-box">' + result.message + '</div>'; return; }
        renderBloodSlideForm(result.entry);
      })
      .withFailureHandler(function () { app.innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>'; })
      .getTodayBloodSlideEntry(window.sessionToken);
  }

  function renderBloodSlideForm(existingEntry) {
    const app = document.getElementById('app');
    const areas = window.currentAreas || [];

    function v(field) { return existingEntry ? existingEntry[field] : ''; }

    let html = '<div class="card">';
    html += '  <div class="app-title">Blood Slide Entry</div>';
    html += '  <div class="label">Date</div>';
    html += '  <div class="value">' + new Date().toISOString().slice(0, 10) + '</div>';

    html += '  <div class="label">Area</div>';
    html += '  <select id="bsArea">';
    areas.forEach(function (a) {
      const selected = existingEntry && existingEntry.Area_ID === a.Area_ID ? ' selected' : '';
      html += '<option value="' + a.Area_ID + '"' + selected + '>' + a.Area_Name + '</option>';
    });
    html += '  </select>';

    html += '  <div class="label">Fever Cases</div>';
    html += '  <input type="number" min="0" id="bsFeverCases" value="' + v('Fever_Cases') + '">';
    html += '  <div class="label">Blood Slides Collected</div>';
    html += '  <input type="number" min="0" id="bsSlidesCollected" value="' + v('Slides_Collected') + '">';
    html += '  <div class="label">Positive Slides</div>';
    html += '  <input type="number" min="0" id="bsPositive" value="' + v('Positive_Slides') + '">';
    html += '  <div class="label">Negative Slides</div>';
    html += '  <input type="number" min="0" id="bsNegative" value="' + v('Negative_Slides') + '">';
    html += '  <div class="label">P.F.</div>';
    html += '  <input type="number" min="0" id="bsPF" value="' + v('PF') + '">';
    html += '  <div class="label">P.V.</div>';
    html += '  <input type="number" min="0" id="bsPV" value="' + v('PV') + '">';
    html += '  <div class="label">Other</div>';
    html += '  <input type="number" min="0" id="bsOther" value="' + v('Other') + '">';
    html += '  <div class="label">Remarks</div>';
    html += '  <input type="text" id="bsRemarks" value="' + (v('Remarks') || '') + '">';

    if (existingEntry && existingEntry.Status === 'SUBMITTED') {
      html += '  <p style="color:#2e7d32; font-weight:700;">🟢 Already submitted today. You can still edit until your Supervisor locks the report.</p>';
    }

    html += '  <button onclick="submitBloodSlide(\'SAVE\')">SAVE (Draft)</button>';
    html += '  <button onclick="submitBloodSlide(\'SUBMIT\')">SUBMIT</button>';
    html += '  <button onclick="backToDashboard()" style="background:#757575; margin-top:8px;">Back</button>';
    html += '</div>';

    app.innerHTML = html;
  }

  function submitBloodSlide(action) {
    const feverCases = Number(document.getElementById('bsFeverCases').value);
    const slidesCollected = Number(document.getElementById('bsSlidesCollected').value);
    const positiveSlides = Number(document.getElementById('bsPositive').value);
    const negativeSlides = Number(document.getElementById('bsNegative').value);
    const pf = Number(document.getElementById('bsPF').value);
    const pv = Number(document.getElementById('bsPV').value);
    const other = Number(document.getElementById('bsOther').value);

    if ([feverCases, slidesCollected, positiveSlides, negativeSlides, pf, pv, other].some(function (n) { return isNaN(n) || n < 0; })) {
      alert('All numbers must be zero or greater.');
      return;
    }
    if (positiveSlides + negativeSlides > slidesCollected) {
      alert('Positive + Negative Slides cannot exceed total Slides Collected.');
      return;
    }

    const payload = {
      areaId: document.getElementById('bsArea').value,
      feverCases: feverCases,
      slidesCollected: slidesCollected,
      positiveSlides: positiveSlides,
      negativeSlides: negativeSlides,
      pf: pf,
      pv: pv,
      other: other,
      remarks: document.getElementById('bsRemarks').value,
      action: action
    };

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { alert(result.message); return; }
        alert(result.message);
        backToDashboard();
      })
      .withFailureHandler(function (error) { console.error(error); alert('Something went wrong. Please try again.'); })
      .saveBloodSlideEntry(window.sessionToken, payload);
  }

;
// ===== healtheducation =====

  function showHealthEducationForm() {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading Health Education form...</p>';

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { app.innerHTML = '<div class="error-box">' + result.message + '</div>'; return; }
        renderHealthEducationForm(result.entry);
      })
      .withFailureHandler(function () { app.innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>'; })
      .getTodayHealthEducationEntry(window.sessionToken);
  }

  function renderHealthEducationForm(existingEntry) {
    const app = document.getElementById('app');
    const areas = window.currentAreas || [];

    function v(field) { return existingEntry ? existingEntry[field] : ''; }

    let html = '<div class="card">';
    html += '  <div class="app-title">Health Education Entry</div>';
    html += '  <div class="label">Date</div>';
    html += '  <div class="value">' + new Date().toISOString().slice(0, 10) + '</div>';

    html += '  <div class="label">Area</div>';
    html += '  <select id="heArea">';
    areas.forEach(function (a) {
      const selected = existingEntry && existingEntry.Area_ID === a.Area_ID ? ' selected' : '';
      html += '<option value="' + a.Area_ID + '"' + selected + '>' + a.Area_Name + '</option>';
    });
    html += '  </select>';

    html += '  <div class="label">Leaflets Distributed</div>';
    html += '  <input type="number" min="0" id="heLeaflets" value="' + v('Leaflets_Distributed') + '">';
    html += '  <div class="label">School Workshops</div>';
    html += '  <input type="number" min="0" id="heWorkshops" value="' + v('School_Workshops') + '">';
    html += '  <div class="label">Night Meetings</div>';
    html += '  <input type="number" min="0" id="heNightMeetings" value="' + v('Night_Meetings') + '">';
    html += '  <div class="label">Rallies</div>';
    html += '  <input type="number" min="0" id="heRallies" value="' + v('Rallies') + '">';
    html += '  <div class="label">Other Activities</div>';
    html += '  <input type="number" min="0" id="heOtherActivities" value="' + v('Other_Activities') + '">';
    html += '  <div class="label">Beneficiaries / Attendance</div>';
    html += '  <input type="number" min="0" id="heBeneficiaries" value="' + v('Beneficiaries') + '">';
    html += '  <div class="label">Remarks</div>';
    html += '  <input type="text" id="heRemarks" value="' + (v('Remarks') || '') + '">';

    if (existingEntry && existingEntry.Status === 'SUBMITTED') {
      html += '  <p style="color:#2e7d32; font-weight:700;">🟢 Already submitted today. You can still edit until your Supervisor locks the report.</p>';
    }

    html += '  <button onclick="submitHealthEducation(\'SAVE\')">SAVE (Draft)</button>';
    html += '  <button onclick="submitHealthEducation(\'SUBMIT\')">SUBMIT</button>';
    html += '  <button onclick="backToDashboard()" style="background:#757575; margin-top:8px;">Back</button>';
    html += '</div>';

    app.innerHTML = html;
  }

  function submitHealthEducation(action) {
    const leafletsDistributed = Number(document.getElementById('heLeaflets').value);
    const schoolWorkshops = Number(document.getElementById('heWorkshops').value);
    const nightMeetings = Number(document.getElementById('heNightMeetings').value);
    const rallies = Number(document.getElementById('heRallies').value);
    const otherActivities = Number(document.getElementById('heOtherActivities').value);
    const beneficiaries = Number(document.getElementById('heBeneficiaries').value);

    if ([leafletsDistributed, schoolWorkshops, nightMeetings, rallies, otherActivities, beneficiaries].some(function (n) { return isNaN(n) || n < 0; })) {
      alert('All numbers must be zero or greater.');
      return;
    }

    const payload = {
      areaId: document.getElementById('heArea').value,
      leafletsDistributed: leafletsDistributed,
      schoolWorkshops: schoolWorkshops,
      nightMeetings: nightMeetings,
      rallies: rallies,
      otherActivities: otherActivities,
      beneficiaries: beneficiaries,
      remarks: document.getElementById('heRemarks').value,
      action: action
    };

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { alert(result.message); return; }
        alert(result.message);
        backToDashboard();
      })
      .withFailureHandler(function (error) { console.error(error); alert('Something went wrong. Please try again.'); })
      .saveHealthEducationEntry(window.sessionToken, payload);
  }

;
// ===== notice =====

  function showResidentialNoticeForm() {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading Notice form...</p>';

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { app.innerHTML = '<div class="error-box">' + result.message + '</div>'; return; }
        renderResidentialNoticeForm(result.entry);
      })
      .withFailureHandler(function () { app.innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>'; })
      .getTodayResidentialNoticeEntry(window.sessionToken);
  }

  function renderResidentialNoticeForm(existingEntry) {
    const app = document.getElementById('app');
    const areas = window.currentAreas || [];

    let html = '<div class="card">';
    html += '  <div class="app-title">Residential Notice Entry</div>';
    html += '  <div class="label">Date</div>';
    html += '  <div class="value">' + new Date().toISOString().slice(0, 10) + '</div>';

    html += '  <div class="label">Area</div>';
    html += '  <select id="noticeArea">';
    areas.forEach(function (a) {
      const selected = existingEntry && existingEntry.Area_ID === a.Area_ID ? ' selected' : '';
      html += '<option value="' + a.Area_ID + '"' + selected + '>' + a.Area_Name + '</option>';
    });
    html += '  </select>';

    html += '  <div class="label">Number of Residential Notices</div>';
    html += '  <input type="number" min="0" id="noticeCount" value="' + (existingEntry ? existingEntry.Count : '') + '">';

    html += '  <div class="label">Remarks</div>';
    html += '  <input type="text" id="noticeRemarks" value="' + (existingEntry ? (existingEntry.Remarks || '') : '') + '">';

    if (existingEntry && existingEntry.Status === 'SUBMITTED') {
      html += '  <p style="color:#2e7d32; font-weight:700;">🟢 Already submitted today. You can still edit until your Supervisor locks the report.</p>';
    }

    html += '  <button onclick="submitResidentialNotice(\'SAVE\')">SAVE (Draft)</button>';
    html += '  <button onclick="submitResidentialNotice(\'SUBMIT\')">SUBMIT</button>';
    html += '  <button onclick="backToDashboard()" style="background:#757575; margin-top:8px;">Back</button>';
    html += '</div>';

    app.innerHTML = html;
  }

  function submitResidentialNotice(action) {
    const count = Number(document.getElementById('noticeCount').value);

    if (isNaN(count) || count < 0) {
      alert('Number of Notices must be zero or greater.');
      return;
    }

    const payload = {
      areaId: document.getElementById('noticeArea').value,
      count: count,
      remarks: document.getElementById('noticeRemarks').value,
      action: action
    };

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { alert(result.message); return; }
        alert(result.message);
        backToDashboard();
      })
      .withFailureHandler(function (error) { console.error(error); alert('Something went wrong. Please try again.'); })
      .saveResidentialNoticeEntry(window.sessionToken, payload);
  }

;
// ===== fishrelease =====

  function showFishReleaseForm() {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading Fish Release form...</p>';

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { app.innerHTML = '<div class="error-box">' + result.message + '</div>'; return; }
        renderFishReleaseForm(result.entry);
      })
      .withFailureHandler(function () { app.innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>'; })
      .getTodayFishReleaseEntry(window.sessionToken);
  }

  function renderFishReleaseForm(existingEntry) {
    const app = document.getElementById('app');
    const areas = window.currentAreas || [];

    function v(field) { return existingEntry ? (existingEntry[field] || '') : ''; }

    let html = '<div class="card">';
    html += '  <div class="app-title">Fish Release Entry</div>';
    html += '  <div class="label">Date</div>';
    html += '  <div class="value">' + new Date().toISOString().slice(0, 10) + '</div>';

    html += '  <div class="label">Area / Ward</div>';
    html += '  <select id="fishArea">';
    areas.forEach(function (a) {
      const selected = existingEntry && existingEntry.Area_ID === a.Area_ID ? ' selected' : '';
      html += '<option value="' + a.Area_ID + '"' + selected + '>' + a.Area_Name + '</option>';
    });
    html += '  </select>';

    html += '  <div class="label">Water Body</div>';
    html += '  <input type="text" id="fishWaterBody" value="' + v('Water_Body') + '">';
    html += '  <div class="label">Fish Release Location</div>';
    html += '  <input type="text" id="fishLocation" value="' + v('Fish_Release_Location') + '">';
    html += '  <div class="label">Fish Type</div>';
    html += '  <input type="text" id="fishType" value="' + v('Fish_Type') + '">';
    html += '  <div class="label">Quantity</div>';
    html += '  <input type="number" min="0" id="fishQuantity" value="' + v('Quantity') + '">';
    html += '  <div class="label">Remarks</div>';
    html += '  <input type="text" id="fishRemarks" value="' + v('Remarks') + '">';

    if (existingEntry && existingEntry.Status === 'SUBMITTED') {
      html += '  <p style="color:#2e7d32; font-weight:700;">🟢 Already submitted today. You can still edit until your Supervisor locks the report.</p>';
    }

    html += '  <button onclick="submitFishRelease(\'SAVE\')">SAVE (Draft)</button>';
    html += '  <button onclick="submitFishRelease(\'SUBMIT\')">SUBMIT</button>';
    html += '  <button onclick="backToDashboard()" style="background:#757575; margin-top:8px;">Back</button>';
    html += '</div>';

    app.innerHTML = html;
  }

  function submitFishRelease(action) {
    const quantity = Number(document.getElementById('fishQuantity').value);

    if (isNaN(quantity) || quantity < 0) {
      alert('Quantity must be zero or greater.');
      return;
    }

    const payload = {
      areaId: document.getElementById('fishArea').value,
      waterBody: document.getElementById('fishWaterBody').value,
      releaseLocation: document.getElementById('fishLocation').value,
      fishType: document.getElementById('fishType').value,
      quantity: quantity,
      remarks: document.getElementById('fishRemarks').value,
      action: action
    };

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { alert(result.message); return; }
        alert(result.message);
        backToDashboard();
      })
      .withFailureHandler(function (error) { console.error(error); alert('Something went wrong. Please try again.'); })
      .saveFishReleaseEntry(window.sessionToken, payload);
  }

;
// ===== supervisor =====

  // ---------- Report labels in Gujarati (used when the language is Gujarati) ----------
  // Labels of the report that are not in the language file. English is used in English mode.
  const SV_GU_ = {
    'Vahivati Charge': 'વહીવટી ચાર્જ',
    'Residential Defaulters': 'રહેણાંક ડિફોલ્ટર',
    'Commercial Defaulters': 'કોમર્શિયલ ડિફોલ્ટર',
    'Residential Amount (Rs)': 'રહેણાંક રકમ (રૂ.)',
    'Commercial Amount (Rs)': 'કોમર્શિયલ રકમ (રૂ.)',
    'Defaulter': 'ડિફોલ્ટર',
    'Amount (Rs)': 'રકમ (રૂ.)',
    'Amount': 'રકમ',
    'Rs': 'રૂ.',
    'Premises Survey': 'પ્રિમાઇસીસ સર્વે',
    'Total': 'કુલ',
    'Complaints Solved': 'ફરિયાદ ઉકેલાઈ',
    'Call Center': 'કોલ સેન્ટર',
    'Other Sources': 'અન્ય સ્ત્રોત',
    'values': 'મૂલ્યો'
  };
  function svIsGu_() {
    try { return /^g/i.test(localStorage.getItem('dvcrs_lang') || ''); } catch (e) { return false; }
  }
  function svT_(en) {
    return (svIsGu_() && Object.prototype.hasOwnProperty.call(SV_GU_, en)) ? SV_GU_[en] : en;
  }
  // "2 values" / "2 મૂલ્યો"
  function svCountLabel_(n) {
    return '';   // the "8 values" count was confusing, so it is not shown
  }

  // ---------- Supervisor Dashboard ----------
  window.svDate = null;      // the date being viewed
  window.svBoard = null;     // the last data received
  window.svBusy = false;
  function loadSupervisorDashboard() {
    window.actingFor = null;   // leave "correct a worker's report" mode
    window.pmOnClose = null;
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading Supervisor Dashboard...</p>';
    google.script.run
      .withSuccessHandler(renderSupervisorBoard_)
      .withFailureHandler(function () {
        app.innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>';
      })
      .getSupervisorBoard(window.sessionToken, window.svDate || todayStr_());
  }
  function svDateChange_() {
    window.svDate = document.getElementById('svDateSel').value;
    loadSupervisorDashboard();
  }
  // ----- small building blocks (same look as the Malaria Inspector report) -----
  // one "label ........ number" line
  function svKv_(labelHtml, value) {
    return '<div class="sv-kv"><span>' + labelHtml + '</span><b>' + fmtNum_(value) + '</b></div>';
  }
  // a collapsible row: title, "N values", arrow, and the lines inside
  function svBig_(value) {
    return '<b style="font-size:18px; margin-right:8px;">' + fmtNum_(value) + '</b>';
  }
  function svGroup_(title, items, open) {
    const big = items.length === 4 ? (Number(items[0][1]) || 0) + (Number(items[2][1]) || 0)
      : items.reduce(function (s, it) { return s + (Number(it[1]) || 0); }, 0);
    let html = '<details class="sv-row"' + (open ? ' open' : '') + '><summary>' +
      '<span class="sv-who"><span class="sv-nm">' + title + '</span><span class="sv-sub">' + svCountLabel_(items.length) + '</span></span>' +
      '<span class="sv-right">' + svBig_(big) + '<span class="sv-arrow">▸</span></span></summary><div class="sv-body">';
    items.forEach(function (it) { html += svKv_(it[0], it[1]); });
    html += '</div></details>';
    return html;
  }
  // Puts the columns in groups, one group for each activity (keeps the order).
  // Same headline number as the Malaria Inspector's screen.
  function svMain_(g, totals) {
    const key = mainColumnKey_({ id: g.cols[0].activityId, label: g.label }, g.cols);
    if (key) return totals[key] || 0;
    return g.cols.reduce(function (s, c) { return s + (Number(totals[c.key]) || 0); }, 0);
  }
  function svGroupCols_(cols) {
    const order = [], map = {};
    cols.forEach(function (c) {
      const k = c.activityId;
      if (!map[k]) { map[k] = { label: c.activityLabel || '', cols: [] }; order.push(k); }
      map[k].cols.push(c);
    });
    return order.map(function (k) { return map[k]; });
  }
  // The lines for some columns, grouped by activity. getVal(c) gives the number.
  function svColsHtml_(cols, getVal) {
    let html = '';
    svGroupCols_(cols).forEach(function (g) {
      if (g.label) html += '<div class="sv-sect">' + esc_(g.label) + '</div>';
      g.cols.forEach(function (c) { html += svKv_(esc_(fieldDisplayName_(c.field)), getVal(c)); });
    });
    return html;
  }
  // The premises types surveyed that day: the keys 'pt|<type>' of the own report that are more than 0, biggest first.
  function svTypeKeys_(o) {
    return Object.keys(o || {}).filter(function (k) {
      return k.indexOf('pt|') === 0 && (Number(o[k]) || 0) > 0;
    }).sort(function (a, b) {
      return (Number(o[b]) || 0) - (Number(o[a]) || 0) || a.localeCompare(b);
    });
  }
  // The Supervisor's own report: Vahivati Charge, Premises Survey, Complaints Solved.
  // (Notice is shown only once, as the worker Notice row.)
  function svOwnTableHtml_(r) {
    const o = r.own;
    let html = '<div class="sv-bar"><span>' + (r.viewOnly ? 'Supervisor Report' : 'My Report') + '</span></div>';
    html += svGroup_(esc_(svT_('Vahivati Charge')), [
      [esc_(svT_('Residential Defaulters')), o.residentialDefaulters],
      [esc_(svT_('Residential Amount (Rs)')), o.residentialPenaltyAmount],
      [esc_(svT_('Commercial Defaulters')), o.commercialDefaulters],
      [esc_(svT_('Commercial Amount (Rs)')), o.commercialPenaltyAmount]
    ], true);
    const prem = [[esc_(svT_('Total')), o.premisesCovered]];
    svTypeKeys_(o).forEach(function (k) { prem.push([esc_(k.slice(3)), o[k]]); });
    html += svGroup_(esc_(svT_('Premises Survey')), prem, true);
    html += svGroup_(esc_(svT_('Complaints Solved')), [
      [esc_(svT_('Call Center')), o.complaintsCallCenter],
      [esc_(svT_('Other Sources')), o.complaintsOther]
    ], true);
    return html;
  }
  // The team, one block for each post (ASHA, MPHW, FW, VCT). Each worker is one row; tap it to open.
  // After them comes the ward total.
  const SV_ROLE_ORDER_ = ['ASHA', 'MPHW', 'FW', 'VCT'];
  function svTeamTableHtml_(r) {
    const groups = {};
    r.workers.forEach(function (w, idx) {
      (groups[w.role] = groups[w.role] || []).push({ w: w, idx: idx });   // idx = place in the full list, used by the buttons
    });
    const roles = SV_ROLE_ORDER_.filter(function (x) { return groups[x]; })
      .concat(Object.keys(groups).filter(function (x) { return SV_ROLE_ORDER_.indexOf(x) === -1; }));
    let html = '';
    roles.forEach(function (role) { html += svRoleTableHtml_(r, role, groups[role]); });
    html += svWardTotalHtml_(r);
    return html;
  }
  // The column headings (kept for other screens that may use it).
  function svHeadCells_(columns) {
    const labelCount = {};
    columns.forEach(function (c) {
      const l = fieldDisplayName_(c.field);
      labelCount[l] = (labelCount[l] || 0) + 1;
    });
    let html = '';
    columns.forEach(function (c) {
      const label = fieldDisplayName_(c.field);
      html += '<th style="white-space:normal; min-width:72px; text-align:center;">' + label +
        (labelCount[label] > 1 ? '<br><span style="font-weight:400; font-size:10px; text-transform:none;">' + esc_(c.activityLabel) + '</span>' : '') +
        '</th>';
    });
    return html;
  }
  // One post: a navy bar, then one row for each worker, then the post total.
  function svRoleTableHtml_(r, role, items) {
    const columns = r.columns.filter(function (c) {
      return items.some(function (it) { return it.w.activityIds.indexOf(c.activityId) !== -1; });
    });
    const showActions = !r.readOnly && !r.viewOnly;   // the Malaria Inspector only looks (viewOnly)
    let html = '<div class="sv-bar"><span>' + esc_(role) + '</span><span>' + items.length + ' worker(s)</span></div>';
    const sums = {};
    items.forEach(function (it) {
      const w = it.w, idx = it.idx;
      const isLocked = w.locked || r.readOnly;
      const submitted = (w.status === 'COMPLETE' || w.status === 'N/A');
      const pending = !isLocked && !submitted;      // a worker who has not submitted: the row is pink
      const pillCls = isLocked ? 'lock' : (submitted ? 'ok' : 'pend');
      const pillTxt = w.nilReason ? 'Nil: ' + w.nilReason : (isLocked ? 'Locked' : (submitted ? 'Submitted' : 'Pending'));
      const mine = columns.filter(function (c) { return w.activityIds.indexOf(c.activityId) !== -1; });
      mine.forEach(function (c) { sums[c.key] = (sums[c.key] || 0) + (Number(w.values[c.key]) || 0); });
      html += '<details class="sv-row' + (pending ? ' pend' : '') + '"><summary>' +
        '<span class="sv-who"><span class="sv-nm' + (pending ? ' red' : '') + '">' + esc_(w.name) + '</span>' +
        '<span class="sv-sub">' + esc_(w.role) + '</span></span>' +
        '<span class="sv-right"><span class="sv-pill ' + pillCls + '">' + pillTxt + '</span><span class="sv-arrow">▸</span></span>' +
        '</summary><div class="sv-body">';
      if (showActions) {
        html += '<div class="sv-btns">';
        if (w.locked) {
          html += '<button type="button" onclick="svUnlock_(' + idx + ')" style="' + SV_UNLOCK_STYLE_ + '">🔓 Unlock</button>';
        } else {
          html += '<button type="button" onclick="svEditWorker_(' + idx + ')" style="' + EDIT_BTN_STYLE_ + '">Edit</button>' +
                  '<button type="button" onclick="svLock_(' + idx + ')" style="' + SV_LOCK_STYLE_ + '">🔒 Lock</button>';
        }
        html += '</div>';
      }
      html += '<div class="sv-kv"><span>Area of Work</span><span class="sv-txt">' + (w.areas ? esc_(w.areas) : '<span style="color:#94a3b8;">—</span>') + '</span></div>';
      html += svColsHtml_(mine, function (c) { return w.values[c.key]; });
      html += '</div></details>';
    });
    // the total of this post
    if (columns.length > 0) {
      html += '<details class="sv-row sv-total"><summary>' +
        '<span class="sv-who"><span class="sv-nm">Total · ' + esc_(role) + '</span><span class="sv-sub">' + svCountLabel_(columns.length) + '</span></span>' +
        '<span class="sv-right"><span class="sv-arrow">▸</span></span></summary><div class="sv-body">';
      html += svColsHtml_(columns, function (c) { return sums[c.key] || 0; });
      html += '</div></details>';
    }
    return html;
  }
  // The whole ward (everyone, including the Supervisor's own report): one row for each activity.
  function svWardTotalHtml_(r) {
    const columns = r.columns.filter(function (c) {
      return r.workers.some(function (w) { return w.activityIds.indexOf(c.activityId) !== -1; });
    });
    let html = '<div class="sv-bar" style="margin-top:22px;"><span>' + (r.viewOnly ? 'Ward Final Report' : 'My Ward Final Report') + '</span></div>';
    svGroupCols_(columns).forEach(function (g) {
      html += '<details class="sv-row"><summary>' +
        '<span class="sv-who"><span class="sv-nm">' + esc_(g.label || 'Other') + '</span><span class="sv-sub">' + svCountLabel_(g.cols.length) + '</span></span>' +
        '<span class="sv-right">' + svBig_(svMain_(g, r.totals)) + '<span class="sv-arrow">▸</span></span></summary><div class="sv-body">';
      g.cols.forEach(function (c) { html += svKv_(esc_(fieldDisplayName_(c.field)), r.totals[c.key]); });
      html += '</div></details>';
    });
    return html;
  }
  const SV_LOCK_STYLE_ = 'width:auto; margin:0; padding:5px 12px; font-size:12px; background-color:#6a3fa0;';
  const SV_UNLOCK_STYLE_ = 'width:auto; margin:0; padding:5px 12px; font-size:12px; background-color:#64748b;';
  function renderSupervisorBoard_(r) {
    const app = document.getElementById('app');
    if (!r.success) { app.innerHTML = '<div class="error-box">' + esc_(r.message) + '</div>'; return; }
    window.svBoard = r;
    window.svDate = r.date;
    let html = '<div class="card">';
    html += '  <div class="app-title">Supervisor Dashboard</div>';
    html += '  <div class="label">Date</div>';
    html += '  <select id="svDateSel" onchange="svDateChange_()">';
    r.allowedDates.forEach(function (d) {
      html += '<option value="' + d.value + '"' + (d.value === r.date ? ' selected' : '') + '>' + d.label + '</option>';
    });
    html += '  </select>';
    html += '  <div class="label">Ward: ' + esc_(r.ward || '-') + ' &nbsp; Workers: ' + r.workerCount +
      ' &nbsp; Locked: ' + (r.workerCount - r.openCount) + ' of ' + r.workerCount + '</div>';
    html += '  <div style="margin-top:8px;">' +
      (r.finalSubmitted ? '<span class="status-badge status-complete">🟣 FINAL SUBMISSION DONE</span>'
                        : '<span class="status-badge status-pending">🔴 FINAL SUBMISSION PENDING</span>') + '</div>';
    html += '</div>';
    html += '<div class="card">';
    if (!r.readOnly) {
      html += '  <button onclick="showSupervisorReportForm()">' + (r.own.exists ? 'Edit My Report' : '+ Add My Report') + '</button>';
    } else {
      html += '  <div class="er-note" style="margin:0 0 8px;">' + esc_(r.readOnlyMessage) + '</div>';
    }
    html += '  <div style="margin-top:4px;">' + svOwnTableHtml_(r) + '</div>';
    html += '</div>';
    html += '<div class="card">';
    html += '  <div class="label">My Workers</div>';
    if (r.workerCount === 0) {
      html += '  <p>No workers are assigned to you yet.</p>';
    } else {
      if (!r.readOnly && r.openCount > 0) {
        html += '  <button type="button" id="svLockAllBtn" onclick="svLockAll_()" style="' + SV_LOCK_STYLE_ + ' padding:10px 18px; font-size:14px; margin:6px 0 4px;">🔒 Lock All (' + r.openCount + ')</button>';
      }
      html += svTeamTableHtml_(r);
    }
    html += '</div>';
    html += '<div class="card">';
    if (r.finalSubmitted) {
      html += '  <p style="margin:0; color:#6a3fa0; font-weight:700;">🟣 Final Submission is done for ' + esc_(r.date) + '.</p>';
    } else if (r.readOnly) {
      html += '  <p style="margin:0; color:#6a3fa0; font-weight:700;">🟣 ' + esc_(r.readOnlyMessage) + '</p>';
    } else if (r.canFinalSubmit) {
      html += '  <button onclick="svFinalSubmit_()">🔒 Final Submission</button>';
    } else if (r.workerCount === 0) {
      html += '  <p style="margin:0; color:#c62828;">🔴 No workers are assigned to you yet.</p>';
    } else {
      html += '  <p style="margin:0; color:#c62828;">🔴 Lock every worker\'s report to make the Final Submission (' + r.openCount + ' still open).</p>';
    }
    html += '</div>';
    app.innerHTML = html;
  }
  // Edit = open the worker's report for this date, with Edit / Delete / Add entry.
  function svEditWorker_(idx) {
    const w = window.svBoard.workers[idx];
    window.actingFor = { employeeId: w.employeeId, name: w.name };
    window.currentEntryDate = window.svBoard.date;
    loadWorkerDashboard();
  }
  function svLock_(idx) {
    const w = window.svBoard.workers[idx];
    const submitted = (w.status === 'COMPLETE' || w.status === 'N/A');
    const msg = submitted
      ? 'Lock ' + w.name + '\'s report for ' + window.svBoard.date + '? The worker will not be able to add or change anything.'
      : w.name + ' has not made the Final Submission yet. Lock the report anyway? The worker will not be able to add or change anything.';
    if (!confirm(msg)) return;
    svCall_('lockWorkerDay', [window.sessionToken, w.employeeId, window.svBoard.date]);
  }
  // Lock every open worker for the date at once.
  function svLockAll_() {
    const r = window.svBoard;
    const open = r.workers.filter(function (w) { return !w.locked; });
    const notSubmitted = open.filter(function (w) { return !(w.status === 'COMPLETE' || w.status === 'N/A'); }).length;
    const msg = 'Lock all ' + open.length + ' open worker reports for ' + r.date + '? ' +
      (notSubmitted > 0 ? notSubmitted + ' of them have not submitted yet. ' : '') + 'The workers will not be able to add or change anything.';
    if (!confirm(msg)) return;
    svCall_('lockAllWorkerDays', [window.sessionToken, r.date]);
  }
  function svUnlock_(idx) {
    const w = window.svBoard.workers[idx];
    if (!confirm('Open ' + w.name + '\'s report again?')) return;
    svCall_('unlockWorkerDay', [window.sessionToken, w.employeeId, window.svBoard.date]);
  }
  function svFinalSubmit_() {
    const r = window.svBoard;
    let msg = 'Make the Final Submission for ' + r.date + '? All reports will be locked and passed to the Malaria Inspector.';
    if (!r.own.exists) msg = 'You have not added your own report for this date. ' + msg;
    if (!confirm(msg)) return;
    svCall_('finalSubmitSupervisorWard', [window.sessionToken, r.date]);
  }
  // Runs a server action, shows its message, and refreshes the board.
  function svCall_(fnName, args) {
    if (window.svBusy) return;
    window.svBusy = true;
    const runner = google.script.run
      .withSuccessHandler(function (result) {
        window.svBusy = false;
        alert(result.message);
        loadSupervisorDashboard();
      })
      .withFailureHandler(function () {
        window.svBusy = false;
        alert('Something went wrong. Please try again.');
      });
    runner[fnName].apply(runner, args);
  }
  // ---------- My Report (the Supervisor's own report) ----------
  // Typed by the Supervisor: Residential Notice and the two Complaints.
  // Premises Covered, the Commercial numbers and the Residential Defaulter / Amount are automatic.
  const SV_TYPED_FIELDS_ = [
    { key: 'residentialNotices', label: 'Notice', mode: 'numeric' },
    { key: 'complaintsCallCenter', label: 'Call Center', mode: 'numeric' },
    { key: 'complaintsOther', label: 'Other Sources', mode: 'numeric' }
  ];
  window.svPenalties = [];
  window.svEditPenId = null;
  window.svCanChange = false;
  function showSupervisorReportForm() {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading...</p>';
    google.script.run
      .withSuccessHandler(renderSupervisorReportForm_)
      .withFailureHandler(function () {
        app.innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>';
      })
      .getSupervisorReportForm(window.sessionToken, window.svDate || todayStr_());
  }
  // A typed-number tile (label on top, number box below).
  function svTileInput_(f, o, dis) {
    const v = o.exists ? o[f.key] : '';
    return '<div class="svr-tile svr-typed"><label class="svr-lab" for="svf_' + f.key + '">' + f.label + '</label>' +
      '<input class="svr-in" type="number" inputmode="' + f.mode + '" min="0" step="1" id="svf_' + f.key + '" value="' + esc_(v) + '" placeholder="0"' + dis + '></div>';
  }
  // An automatic (read-only) number tile.
  function svTileAuto_(label, id, value) {
    return '<div class="svr-tile"><div class="svr-lab">' + label + '</div><div class="svr-num" id="' + id + '">' + fmtNum_(value) + '</div></div>';
  }
  function renderSupervisorReportForm_(r) {
    const app = document.getElementById('app');
    if (!r.success) { app.innerHTML = '<div class="error-box">' + esc_(r.message) + '</div>'; return; }
    window.svFormDate = r.date;
    window.currentEntryDate = r.date;
    window.svPenalties = r.penalties || [];
    window.svEditPenId = null;
    window.svCanChange = !!r.canChange;
    const o = r.own;
    const dis = r.canChange ? '' : ' disabled';
    let html = '<div class="er-form">';
    // header
    html += '<div class="panel">';
    html += '  <div class="app-title">My Report</div>';
    html += '  <div class="er-label" style="margin-top:8px;">Date</div><div class="value">' + esc_(r.date) + '</div>';
    if (!r.canChange) html += '  <div class="error-box" style="margin-top:10px;">' + esc_(r.lockMessage) + '</div>';
    html += '</div>';
    // ===== RESIDENTIAL =====
    html += '<div class="svr-sec">';
    html += '  <div class="svr-bar"><span>Residential</span></div>';
    html += '  <div class="svr-body">';
    html += '    <div class="svr-grid">';
    html += svTileInput_(SV_TYPED_FIELDS_[0], o, dis);
    html += '      <div class="svr-group"><div class="svr-gtitle">' + esc_(svT_('Vahivati Charge')) + '</div><div class="svr-pair">';
    html += svTileAuto_(esc_(svT_('Defaulter')), 'svfResDefaulters', r.defaulters);
    html += svTileAuto_(esc_(svT_('Amount (Rs)')), 'svfResAmount', r.amount);
    html += '      </div></div>';
    html += '    </div>';
    html += '    <div class="svr-note">Type only the number of Notices. Defaulter and Amount come from the penalty list below.</div>';
    if (r.canChange) {
      html += '    <button type="button" class="svr-btn" onclick="svOpenPenForm_()">+ Add Resident Penalty</button>';
      html += '    <div class="svr-form" id="svPenForm">';
      html += '      <div class="svr-ftitle" id="svPenFormTitle">Add a defaulter</div>';
      html += '      <div class="svr-field"><label for="svp_name">Name of defaulter *</label><input type="text" id="svp_name" maxlength="80" autocomplete="off"></div>';
      html += '      <div class="svr-field"><label for="svp_address">Address</label><input type="text" id="svp_address" maxlength="150" autocomplete="off"></div>';
      html += '      <div class="svr-field"><label for="svp_mobile">Mobile number</label><input type="text" id="svp_mobile" inputmode="numeric" maxlength="10" autocomplete="off"></div>';
      html += '      <div class="svr-field"><label for="svp_amount">Amount (Rs) *</label><input type="number" id="svp_amount" inputmode="decimal" min="0" step="any" placeholder="0"></div>';
      html += '      <div class="svr-field"><label for="svp_receipt">Receipt number</label><input type="text" id="svp_receipt" maxlength="30" autocomplete="off"></div>';
      html += '      <button type="button" class="svr-btn svr-solid" id="svPenSaveBtn" onclick="svSavePen_()">+ ADD TO PENALTY LIST</button>';
      html += '      <button type="button" class="svr-btn" id="svPenCancelBtn" onclick="svClearPenForm_()">Cancel</button>';
      html += '    </div>';
    }
    html += '    <div class="svr-listhead">Residential Penalty List</div>';
    html += '    <div id="svPenList">' + svPenListHtml_() + '</div>';
    html += '  </div>';
    html += '</div>';
    // ===== COMMERCIAL (all automatic) =====
    html += '<div class="svr-sec svr-comm">';
    html += '  <div class="svr-bar"><span>Commercial</span><span class="svr-tag">Automatic</span></div>';
    html += '  <div class="svr-body">';
    html += '    <div class="svr-grid svr-two">';
    html += svTileAuto_('Premises Covered', 'svfCovered', o.premisesCovered);
    html += svTileAuto_('Notice', 'svfCommNotices', o.commercialNotices);
    html += '      <div class="svr-group svr-span"><div class="svr-gtitle">' + esc_(svT_('Vahivati Charge')) + '</div><div class="svr-pair">';
    html += svTileAuto_(esc_(svT_('Defaulter')), 'svfCommDefaulters', o.commercialDefaulters);
    html += svTileAuto_(esc_(svT_('Amount (Rs)')), 'svfCommAmount', o.commercialPenaltyAmount);
    html += '      </div></div>';
    html += '    </div>';
    html += '    <div class="svr-note">These numbers come automatically from the premises you enter in the Premises Survey.</div>';
    if (r.canChange) {
      html += '    <button type="button" class="svr-btn" onclick="svGoSurvey_()">Open Premises Survey</button>';
    }
    html += '  </div>';
    html += '</div>';
    // ===== COMPLAINTS SOLVED =====
    html += '<div class="svr-sec svr-comp">';
    html += '  <div class="svr-bar"><span>Complaints Solved</span></div>';
    html += '  <div class="svr-body">';
    html += '    <div class="svr-grid svr-two">' + svTileInput_(SV_TYPED_FIELDS_[1], o, dis) + svTileInput_(SV_TYPED_FIELDS_[2], o, dis) + '</div>';
    html += '  </div>';
    html += '</div>';
    html += '<div class="er-actions">';
    html += '<button type="button" class="btn btn-secondary" onclick="loadSupervisorDashboard()">Back</button>';
    if (r.canChange) {
      html += '<button type="button" class="btn btn-primary" id="svSaveBtn" onclick="svSaveReport_()">SAVE MY REPORT</button>';
    }
    html += '</div>';
    html += '</div>';
    app.innerHTML = html;
  }
  // Go to the Premises Survey tab.
  function svGoSurvey_() {
    if (typeof showCommercialPremises === 'function') showCommercialPremises();
    else alert('Please open "Premises Survey" from the top menu.');
  }
  // ----- Residential Penalty List -----
  function svPenListHtml_() {
    const list = window.svPenalties || [];
    if (list.length === 0) return '<div class="svr-note" style="margin:0;">No residential penalty added yet.</div>';
    let html = '';
    list.forEach(function (p, i) {
      html += '<div class="svr-item"><div class="svr-info"><div class="svr-iname">' + esc_(p.name) + '</div>' +
        '<div class="svr-isub">Rs ' + fmtNum_(p.amount) +
        (p.receiptNo ? ' · Receipt ' + esc_(p.receiptNo) : '') +
        (p.mobile ? ' · ' + esc_(p.mobile) : '') +
        (p.address ? '<br>' + esc_(p.address) : '') + '</div></div>';
      if (window.svCanChange) {
        html += '<div class="svr-ibtns"><button type="button" onclick="svEditPen_(' + i + ')">Edit</button>' +
          '<button type="button" class="svr-del" onclick="svDeletePen_(' + i + ')">Delete</button></div>';
      }
      html += '</div>';
    });
    return html;
  }
  // Shows the list and totals that came back from the server.
  function svApplyPenResult_(r) {
    window.svPenalties = r.penalties || [];
    const box = document.getElementById('svPenList');
    if (box) box.innerHTML = svPenListHtml_();
    const a = document.getElementById('svfResDefaulters');
    const b = document.getElementById('svfResAmount');
    if (a) a.textContent = fmtNum_(r.defaulters);
    if (b) b.textContent = fmtNum_(r.amount);
  }
  function svPenVal_(id) { const el = document.getElementById(id); return el ? el.value : ''; }
  function svPenSet_(id, v) { const el = document.getElementById(id); if (el) el.value = v; }
  // Opens the small add form (for a new defaulter).
  function svOpenPenForm_() {
    svClearPenForm_();
    const f = document.getElementById('svPenForm');
    if (f) {
      f.style.display = 'block';
      f.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
  // Clears the form and closes it.
  function svClearPenForm_() {
    window.svEditPenId = null;
    ['svp_name', 'svp_address', 'svp_mobile', 'svp_amount', 'svp_receipt'].forEach(function (id) { svPenSet_(id, ''); });
    const f = document.getElementById('svPenForm');
    const t = document.getElementById('svPenFormTitle');
    const b = document.getElementById('svPenSaveBtn');
    if (t) t.textContent = 'Add a defaulter';
    if (b) b.textContent = '+ ADD TO PENALTY LIST';
    if (f) f.style.display = 'none';
  }
  function svEditPen_(i) {
    const p = window.svPenalties[i];
    if (!p) return;
    window.svEditPenId = p.penaltyId;
    svPenSet_('svp_name', p.name);
    svPenSet_('svp_address', p.address);
    svPenSet_('svp_mobile', p.mobile);
    svPenSet_('svp_amount', p.amount);
    svPenSet_('svp_receipt', p.receiptNo);
    const f = document.getElementById('svPenForm');
    const t = document.getElementById('svPenFormTitle');
    const b = document.getElementById('svPenSaveBtn');
    if (t) t.textContent = 'Change this defaulter';
    if (b) b.textContent = 'SAVE CHANGES';
    if (f) { f.style.display = 'block'; f.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  }
  function svSavePen_() {
    if (window.svBusy) return;
    const payload = {
      date: window.svFormDate,
      name: svPenVal_('svp_name'),
      address: svPenVal_('svp_address'),
      mobile: svPenVal_('svp_mobile'),
      amount: svPenVal_('svp_amount'),
      receiptNo: svPenVal_('svp_receipt')
    };
    const editId = window.svEditPenId;
    const btn = document.getElementById('svPenSaveBtn');
    const oldText = btn ? btn.textContent : '';
    window.svBusy = true;
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    const runner = google.script.run
      .withSuccessHandler(function (r) {
        window.svBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = oldText; }
        if (!r.success) { alert(r.message); return; }
        svApplyPenResult_(r);
        svClearPenForm_();
      })
      .withFailureHandler(function () {
        window.svBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = oldText; }
        alert('Something went wrong. Please try again.');
      });
    if (editId) runner.updateResidentialPenalty(window.sessionToken, editId, payload);
    else runner.addResidentialPenalty(window.sessionToken, payload);
  }
  function svDeletePen_(i) {
    if (window.svBusy) return;
    const p = window.svPenalties[i];
    if (!p) return;
    if (!confirm('Delete ' + p.name + ' (Rs ' + fmtNum_(p.amount) + ') from the penalty list?')) return;
    window.svBusy = true;
    google.script.run
      .withSuccessHandler(function (r) {
        window.svBusy = false;
        if (!r.success) { alert(r.message); return; }
        svApplyPenResult_(r);
        if (window.svEditPenId === p.penaltyId) svClearPenForm_();
      })
      .withFailureHandler(function () {
        window.svBusy = false;
        alert('Something went wrong. Please try again.');
      })
      .deleteResidentialPenalty(window.sessionToken, p.penaltyId);
  }
  // Saves the typed numbers (Residential Notice and Complaints).
  function svSaveReport_() {
    if (window.svBusy) return;
    window.svBusy = true;
    const btn = document.getElementById('svSaveBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    const payload = { date: window.svFormDate };
    SV_TYPED_FIELDS_.forEach(function (f) {
      const el = document.getElementById('svf_' + f.key);
      payload[f.key] = el ? el.value : '';
    });
    google.script.run
      .withSuccessHandler(function (result) {
        window.svBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = 'SAVE MY REPORT'; }
        alert(result.message);
        if (result.success) loadSupervisorDashboard();
      })
      .withFailureHandler(function () {
        window.svBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = 'SAVE MY REPORT'; }
        alert('Something went wrong. Please try again.');
      })
      .saveSupervisorReport(window.sessionToken, payload);
  }
  // ---------- My Team (worker activities, add worker, societies) ----------
  window.tmData = null;
  window.tmTab = 'workers';
  window.tmBusy = false;
  window.tmLastAdded = null;
  function showTeamSetup() {
    window.actingFor = null;
    window.pmOnClose = null;
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading...</p>';
    tmLoad_(renderTeam_);
  }
  // Fetches the team data, then runs "then".
  function tmLoad_(then) {
    google.script.run
      .withSuccessHandler(function (r) {
        if (!r.success) { document.getElementById('app').innerHTML = '<div class="error-box">' + esc_(r.message) + '</div>'; return; }
        window.tmData = r;
        then();
      })
      .withFailureHandler(function () {
        document.getElementById('app').innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>';
      })
      .getTeamSetup(window.sessionToken);
  }
  function tmSetTab_(tab) {
    window.tmTab = tab;
    renderTeam_();
  }
  // "Name (ROLE · Employee ID)": tells two workers with the same name apart.
  function tmWho_(w) {
    return w.name + ' (' + w.role + (w.loginId ? ' · ' + w.loginId : '') + ')';
  }
  function renderTeam_() {
    const d = window.tmData;
    const tabs = [['workers', 'My Workers'], ['worker', 'Add Worker'], ['societies', 'Societies'], ['activities', 'Worker Activities']];
    let html = '<div class="er-form">';
    html += '<div class="panel">';
    html += '  <div class="app-title">My Team</div>';
    html += '  <div class="er-note" style="margin:4px 0 10px;">Ward ' + esc_(d.ward || '-') + ' · ' + d.workers.length + ' worker(s) · ' + d.societies.length + ' society(ies)</div>';
    html += '  <div class="rg-chips">';
    tabs.forEach(function (t) {
      html += '<button type="button" class="rg-chip' + (window.tmTab === t[0] ? ' on' : '') + '" onclick="tmSetTab_(\'' + t[0] + '\')">' + t[1] + '</button>';
    });
    html += '  </div>';
    html += '</div>';
    if (window.tmTab === 'worker') html += tmAddWorkerHtml_();
    else if (window.tmTab === 'societies') html += tmSocietiesHtml_();
    else if (window.tmTab === 'activities') html += tmActivitiesHtml_();
    else html += tmWorkersHtml_();
    html += '</div>';
    document.getElementById('app').innerHTML = html;
  }
  function tmCheckRow_(id, checked, label) {
    return '<label style="display:flex; align-items:center; gap:10px; padding:9px 0; border-bottom:1px solid #eef1f5; font-size:15px;">' +
      '<input type="checkbox" id="' + id + '"' + (checked ? ' checked' : '') + ' style="width:22px; height:22px; flex-shrink:0;">' +
      '<span>' + esc_(label) + '</span></label>';
  }
  // ----- Worker Activities (the tick table) -----
  function tmActivitiesHtml_() {
    const d = window.tmData;
    if (d.workers.length === 0) return '<div class="panel">No workers in your team yet. Use the "Add Worker" tab.</div>';
    let html = '<div class="panel">';
    html += '<div class="er-note" style="margin:0 0 8px;">Tick the activities each worker does. A worker you do not change keeps the default for their role. Switching an activity off hides it for that worker; entries already saved stay in the sheet.</div>';
    html += '<div class="status-table-wrap"><table class="status-table"><thead><tr><th style="position:sticky; left:0; z-index:2;">Worker</th>';
    d.activityColumns.forEach(function (c) {
      html += '<th style="white-space:normal; min-width:62px; text-align:center;">' + esc_(c.label) + '</th>';
    });
    html += '<th></th></tr></thead><tbody>';
    d.workers.forEach(function (w, i) {
      const bg = i % 2 === 0 ? '#ffffff' : '#f0f3f7';
      html += '<tr><td style="position:sticky; left:0; z-index:1; padding:8px 10px; min-width:120px; background:' + bg + ';">' +
        '<div style="font-weight:700;">' + esc_(w.name) + '</div>' +
        '<div style="font-size:11px; color:#64748b;">' + esc_(w.role) + (w.loginId ? ' · ' + esc_(w.loginId) : '') + (w.custom ? ' · custom' : ' · role default') + '</div></td>';
      d.activityColumns.forEach(function (c) {
        const on = w.activityIds.indexOf(c.id) !== -1;
        html += '<td style="padding:8px 10px; text-align:center; background:' + bg + ';">' +
          '<input type="checkbox" id="tmA_' + i + '_' + c.id + '"' + (on ? ' checked' : '') + ' style="width:22px; height:22px;"></td>';
      });
      html += '<td style="padding:8px 10px; text-align:center; background:' + bg + ';">' +
        (w.custom ? '<button type="button" class="pm-btn" style="min-height:32px; padding:4px 10px; font-size:12px; background:#64748b; border-color:#64748b;" onclick="tmResetActivities_(' + i + ')">Reset</button>' : '') +
        '</td></tr>';
    });
    html += '</tbody></table></div>';
    html += '<button type="button" class="btn btn-primary" id="tmSaveAct" style="width:100%; min-height:48px; margin-top:12px;" onclick="tmSaveActivities_()">SAVE ACTIVITIES</button>';
    html += '</div>';
    return html;
  }
  function tmSaveActivities_() {
    if (window.tmBusy) return;
    const d = window.tmData;
    const colIds = d.activityColumns.map(function (c) { return c.id; });
    const changes = [];
    const emptied = [];
    d.workers.forEach(function (w, i) {
      const now = colIds.filter(function (id) {
        const el = document.getElementById('tmA_' + i + '_' + id);
        return el && el.checked;
      });
      const before = w.activityIds.filter(function (id) { return colIds.indexOf(id) !== -1; });
      if (now.slice().sort().join(',') !== before.slice().sort().join(',')) {
        changes.push({ employeeId: w.employeeId, activityIds: now });
        if (now.length === 0) emptied.push(w.name);
      }
    });
    if (changes.length === 0) { alert('Nothing to save: no ticks were changed.'); return; }
    if (emptied.length > 0 && !confirm(emptied.join(', ') + ' will have no activities at all. Continue?')) return;
    window.tmBusy = true;
    const btn = document.getElementById('tmSaveAct');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    google.script.run
      .withSuccessHandler(function (r) {
        window.tmBusy = false;
        alert(r.message);
        tmLoad_(renderTeam_);
      })
      .withFailureHandler(function () {
        window.tmBusy = false;
        alert('Something went wrong. Please try again.');
        renderTeam_();
      })
      .saveWorkerActivities(window.sessionToken, changes);
  }
  function tmResetActivities_(i) {
    if (window.tmBusy) return;
    const w = window.tmData.workers[i];
    if (!confirm('Go back to the default activities for ' + w.role + ' for ' + w.name + '?')) return;
    window.tmBusy = true;
    google.script.run
      .withSuccessHandler(function (r) {
        window.tmBusy = false;
        alert(r.message);
        tmLoad_(renderTeam_);
      })
      .withFailureHandler(function () { window.tmBusy = false; alert('Something went wrong. Please try again.'); })
      .resetWorkerActivities(window.sessionToken, w.employeeId);
  }
  // ----- Add Worker -----
  function tmAddWorkerHtml_() {
    const d = window.tmData;
    let html = '';
    if (window.tmLastAdded) {
      html += '<div class="panel" style="border-color:#2e7d32;"><div style="color:#2e7d32; font-weight:700;">✓ Worker added</div>' +
        '<div style="margin-top:6px; font-size:14px;">' + esc_(window.tmLastAdded.name) + ' (' + esc_(window.tmLastAdded.role) + ')<br>' +
        '<b>Employee ID: ' + esc_(window.tmLastAdded.loginId || '') + '</b><br>The worker logs in with this Employee ID and the PIN you chose.</div></div>';
    }
    if (d.societies.length === 0) {
      return html + '<div class="panel">Your ward has no societies yet. Add a society first (the "Societies" tab), then add the worker.</div>';
    }
    html += '<div class="panel"><div class="er-grid">';
    html += '<div class="er-field er-full"><label class="er-label" for="tmWName">Worker name *</label><input type="text" id="tmWName" maxlength="80" autocomplete="off"></div>';
    html += '<div class="er-field er-full"><label class="er-label" for="tmWRole">Role *</label><select id="tmWRole">';
    d.roleOptions.forEach(function (r) { html += '<option value="' + esc_(r) + '">' + esc_(r) + '</option>'; });
    html += '</select></div>';
    html += '<div class="er-field er-full"><label class="er-label" for="tmWLoginId">Employee ID (optional)</label><input type="text" id="tmWLoginId" maxlength="20" autocomplete="off" autocapitalize="characters">' +
      '<div class="er-note" style="margin:4px 0 0;">Permanent employee: type the permanent employee number. Temporary employee: leave this empty and the system gives a temporary ID.</div></div>';
    html += '<div class="er-field"><label class="er-label" for="tmWMobile">Mobile (optional)</label><input type="text" id="tmWMobile" inputmode="numeric" maxlength="10" autocomplete="off"></div>';
    html += '<div class="er-field"><label class="er-label" for="tmWPin">PIN (4 to 6 digits) *</label><input type="text" id="tmWPin" inputmode="numeric" maxlength="6" autocomplete="off"></div>';
    html += '<div class="er-field er-full"><label class="er-label">Societies this worker covers *</label>';
    d.societies.forEach(function (s, j) { html += tmCheckRow_('tmWArea_' + j, false, s.name); });
    html += '</div>';
    html += '<div class="er-field er-full"><button type="button" class="btn btn-primary" id="tmAddWorkerBtn" style="min-height:48px;" onclick="tmSaveWorker_()">ADD WORKER</button></div>';
    html += '</div></div>';
    return html;
  }
  function tmSaveWorker_() {
    if (window.tmBusy) return;
    const d = window.tmData;
    const areaIds = [];
    d.societies.forEach(function (s, j) {
      const el = document.getElementById('tmWArea_' + j);
      if (el && el.checked) areaIds.push(s.areaId);
    });
    const payload = {
      name: document.getElementById('tmWName').value,
      role: document.getElementById('tmWRole').value,
      loginId: document.getElementById('tmWLoginId').value,
      mobile: document.getElementById('tmWMobile').value,
      pin: document.getElementById('tmWPin').value,
      areaIds: areaIds
    };
    window.tmBusy = true;
    const btn = document.getElementById('tmAddWorkerBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    google.script.run
      .withSuccessHandler(function (r) {
        window.tmBusy = false;
        alert(r.message);
        if (r.success) {
          window.tmLastAdded = { employeeId: r.employeeId, loginId: r.loginId, name: r.name, role: r.role };
          tmLoad_(renderTeam_);
        } else if (btn) {
          btn.disabled = false; btn.textContent = 'ADD WORKER';
        }
      })
      .withFailureHandler(function () {
        window.tmBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = 'ADD WORKER'; }
        alert('Something went wrong. Please try again.');
      })
      .addTeamWorker(window.sessionToken, payload);
  }
  // ----- Societies -----
  function tmSocietiesHtml_() {
    const d = window.tmData;
    let html = '<div class="panel"><div class="er-label">Add a society</div><div class="er-grid">';
    html += '<div class="er-field er-full"><label class="er-label" for="tmSocName">Society name *</label><input type="text" id="tmSocName" maxlength="80" autocomplete="off"></div>';
    if (d.workers.length > 0) {
      html += '<div class="er-field er-full"><label class="er-label">Workers who cover it</label>';
      d.workers.forEach(function (w, j) { html += tmCheckRow_('tmNewSocW_' + j, false, tmWho_(w)); });
      html += '</div>';
    }
    html += '<div class="er-field er-full"><button type="button" class="btn btn-primary" id="tmAddSocBtn" style="min-height:48px;" onclick="tmSaveSociety_()">ADD SOCIETY</button></div>';
    html += '</div></div>';
    html += '<div class="panel"><div class="er-label">Societies of my ward</div>';
    if (d.societies.length === 0) html += '<div class="er-note" style="margin:0;">No societies yet.</div>';
    d.societies.forEach(function (s, i) {
      html += '<details class="inv-section er-section"><summary><span>' + esc_(s.name) +
        '<span class="er-badge" style="background:#eef1f5; color:#475569;">' + s.workerIds.length + ' worker(s)</span></span></summary>';
      html += '<div class="inv-section-body">';
      html += '<div class="er-label">Society name</div>' +
        '<input type="text" id="tmSN_' + i + '" maxlength="80" autocomplete="off" value="' + esc_(s.name) + '" style="width:100%; min-height:46px; font-size:16px; padding:8px 10px; border:1px solid var(--border); border-radius:8px; margin-bottom:8px;">' +
        '<button type="button" class="btn btn-secondary" style="width:100%; min-height:44px; margin-bottom:12px;" onclick="tmRenameSociety_(' + i + ')">SAVE NAME</button>' +
        '<div class="er-label">Workers who cover it</div>';
      if (d.workers.length === 0) {
        html += '<div class="er-note" style="margin:0;">No workers in your team yet.</div>';
      } else {
        d.workers.forEach(function (w, j) {
          html += tmCheckRow_('tmSW_' + i + '_' + j, s.workerIds.indexOf(w.employeeId) !== -1, tmWho_(w));
        });
        html += '<button type="button" class="btn btn-primary" style="width:100%; min-height:46px; margin-top:12px;" onclick="tmSaveSocietyWorkers_(' + i + ')">SAVE WORKERS</button>';
      }
      html += '</div></details>';
    });
    html += '</div>';
    return html;
  }
  function tmSaveSociety_() {
    if (window.tmBusy) return;
    const d = window.tmData;
    const workerIds = [];
    d.workers.forEach(function (w, j) {
      const el = document.getElementById('tmNewSocW_' + j);
      if (el && el.checked) workerIds.push(w.employeeId);
    });
    window.tmBusy = true;
    const btn = document.getElementById('tmAddSocBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    google.script.run
      .withSuccessHandler(function (r) {
        window.tmBusy = false;
        alert(r.message);
        if (r.success) tmLoad_(renderTeam_);
        else if (btn) { btn.disabled = false; btn.textContent = 'ADD SOCIETY'; }
      })
      .withFailureHandler(function () {
        window.tmBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = 'ADD SOCIETY'; }
        alert('Something went wrong. Please try again.');
      })
      .addSociety(window.sessionToken, { name: document.getElementById('tmSocName').value, workerIds: workerIds });
  }
  function tmSaveSocietyWorkers_(i) {
    if (window.tmBusy) return;
    const d = window.tmData;
    const s = d.societies[i];
    const workerIds = [];
    d.workers.forEach(function (w, j) {
      const el = document.getElementById('tmSW_' + i + '_' + j);
      if (el && el.checked) workerIds.push(w.employeeId);
    });
    window.tmBusy = true;
    google.script.run
      .withSuccessHandler(function (r) {
        window.tmBusy = false;
        alert(r.message);
        tmLoad_(renderTeam_);
      })
      .withFailureHandler(function () { window.tmBusy = false; alert('Something went wrong. Please try again.'); })
      .setSocietyWorkers(window.sessionToken, s.areaId, workerIds);
  }
  // ----- My Workers (edit, reset PIN, societies, switch off / on) -----
  function tmVal_(id) { const el = document.getElementById(id); return el ? el.value : ''; }
  function tmWorkersHtml_() {
    const d = window.tmData;
    let html = '<div class="panel"><div class="er-label">My workers (' + d.workers.length + ')</div>';
    if (d.workers.length === 0) html += '<div class="er-note" style="margin:0;">No workers yet. Use the "Add Worker" tab.</div>';
    d.workers.forEach(function (w, i) {
      html += '<details class="inv-section er-section"><summary><span>' + esc_(w.name) +
        '<span class="er-badge" style="background:#eef1f5; color:#475569;">' + esc_(w.role) + '</span>' +
        (w.loginId ? '<span class="er-badge" style="background:#e6f2f2; color:#0e7c7b;">ID: ' + esc_(w.loginId) + '</span>' : '') + '</span></summary>';
      html += '<div class="inv-section-body"><div class="er-grid">';
      html += '<div class="er-field er-full"><label class="er-label" for="tmWEid_' + i + '">Employee ID (used to log in)</label><input type="text" id="tmWEid_' + i + '" maxlength="20" autocomplete="off" autocapitalize="characters" value="' + esc_(w.loginId || '') + '"></div>';
      html += '<div class="er-field er-full"><label class="er-label" for="tmWEn_' + i + '">Name</label><input type="text" id="tmWEn_' + i + '" maxlength="80" autocomplete="off" value="' + esc_(w.name) + '"></div>';
      html += '<div class="er-field"><label class="er-label" for="tmWEm_' + i + '">Mobile</label><input type="text" id="tmWEm_' + i + '" inputmode="numeric" maxlength="10" autocomplete="off" value="' + esc_(w.mobile) + '"></div>';
      html += '<div class="er-field"><label class="er-label" for="tmWEp_' + i + '">New PIN (optional)</label><input type="text" id="tmWEp_' + i + '" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="keep current"></div>';
      html += '<div class="er-field er-full"><label class="er-label">Societies this worker covers</label>';
      d.societies.forEach(function (s, j) { html += tmCheckRow_('tmWEs_' + i + '_' + j, w.areaIds.indexOf(s.areaId) !== -1, s.name); });
      html += '</div>';
      html += '<div class="er-field er-full"><button type="button" class="btn btn-primary" style="min-height:46px;" onclick="tmSaveWorkerEdit_(' + i + ')">SAVE CHANGES</button></div>';
      html += '<div class="er-field er-full"><button type="button" class="btn btn-secondary" style="min-height:46px; color:#c0392b; border-color:#c0392b;" onclick="tmSwitchWorker_(' + i + ', false)">Switch this worker off</button></div>';
      html += '</div></div></details>';
    });
    html += '</div>';
    if (d.inactiveWorkers && d.inactiveWorkers.length > 0) {
      html += '<div class="panel"><div class="er-label">Switched off</div>';
      d.inactiveWorkers.forEach(function (w, k) {
        html += '<div class="pm-row"><div class="pm-info"><div class="pm-name">' + esc_(w.name) + '</div><div class="pm-sub">' + esc_(w.role) + (w.loginId ? ' · ' + esc_(w.loginId) : '') + '</div></div>' +
          '<button type="button" class="pm-btn" onclick="tmReactivate_(' + k + ')">Switch on</button></div>';
      });
      html += '</div>';
    }
    return html;
  }
  // Runs a team action, shows its message, reloads the team data.
  function tmRun_(fnName, args, onDone) {
    if (window.tmBusy) return;
    window.tmBusy = true;
    const runner = google.script.run
      .withSuccessHandler(function (r) {
        window.tmBusy = false;
        alert(r.message);
        if (r.success) tmLoad_(renderTeam_);
      })
      .withFailureHandler(function () { window.tmBusy = false; alert('Something went wrong. Please try again.'); });
    runner[fnName].apply(runner, args);
  }
  function tmSaveWorkerEdit_(i) {
    const d = window.tmData;
    const w = d.workers[i];
    const areaIds = [];
    d.societies.forEach(function (s, j) {
      const el = document.getElementById('tmWEs_' + i + '_' + j);
      if (el && el.checked) areaIds.push(s.areaId);
    });
    const changes = { name: tmVal_('tmWEn_' + i), mobile: tmVal_('tmWEm_' + i), areaIds: areaIds };
    const pin = tmVal_('tmWEp_' + i).trim();
    if (pin) changes.pin = pin;
    const idNow = tmVal_('tmWEid_' + i).trim();
    if (idNow !== String(w.loginId || '').trim()) changes.loginId = idNow;
    tmRun_('updateTeamWorker', [window.sessionToken, w.employeeId, changes]);
  }
  function tmSwitchWorker_(i, on) {
    const w = window.tmData.workers[i];
    if (!confirm('Switch off ' + w.name + '? They will not be able to log in and will leave your team table. Their saved reports stay.')) return;
    tmRun_('updateTeamWorker', [window.sessionToken, w.employeeId, { active: false }]);
  }
  function tmReactivate_(k) {
    const w = window.tmData.inactiveWorkers[k];
    tmRun_('updateTeamWorker', [window.sessionToken, w.employeeId, { active: true }]);
  }
  function tmRenameSociety_(i) {
    const s = window.tmData.societies[i];
    tmRun_('renameSociety', [window.sessionToken, s.areaId, tmVal_('tmSN_' + i)]);
  }
  // ---------- Admin: People & Wards ----------
  window.admData = null;
  window.admTab = 'wards';
  window.admBusy = false;
  window.admLastAdded = null;
  window.admSocWard = '';
  function showAdminSetup() {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading...</p>';
    admLoad_(renderAdminSetup_);
  }
  function admLoad_(then) {
    google.script.run
      .withSuccessHandler(function (r) {
        if (!r.success) { document.getElementById('app').innerHTML = '<div class="error-box">' + esc_(r.message) + '</div>'; return; }
        window.admData = r;
        then();
      })
      .withFailureHandler(function () {
        document.getElementById('app').innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>';
      })
      .getAdminSetup(window.sessionToken);
  }
  function admSetTab_(t) { window.admTab = t; window.admLastAdded = null; renderAdminSetup_(); }
  function admVal_(id) { const el = document.getElementById(id); return el ? el.value : ''; }
  function renderAdminSetup_() {
    const d = window.admData;
    const tabs = [['wards', 'Wards'], ['supervisors', 'Supervisors'], ['inspectors', 'Inspectors'], ['societies', 'Societies']];
    let html = '<div class="er-form"><div class="panel">';
    html += '<div class="app-title">People &amp; Wards</div>';
    html += '<div class="er-note" style="margin:4px 0 10px;">Set up in this order: <b>1. Inspectors</b>, <b>2. Wards</b>, <b>3. Supervisors</b>. Each Supervisor then adds their own societies and workers from <b>My Team</b>.</div>';
    html += '<div class="rg-chips">';
    tabs.forEach(function (t) {
      html += '<button type="button" class="rg-chip' + (window.admTab === t[0] ? ' on' : '') + '" onclick="admSetTab_(\'' + t[0] + '\')">' + t[1] + '</button>';
    });
    html += '</div></div>';
    if (window.admLastAdded) {
      html += '<div class="panel" style="border-color:#2e7d32;"><div style="color:#2e7d32; font-weight:700;">✓ ' + esc_(window.admLastAdded.message) + '</div></div>';
    }
    if (window.admTab === 'supervisors') html += admPeopleHtml_('SUPERVISOR');
    else if (window.admTab === 'inspectors') html += admPeopleHtml_('INSPECTOR');
    else if (window.admTab === 'societies') html += admSocietiesHtml_();
    else html += admWardsHtml_();
    html += '</div>';
    document.getElementById('app').innerHTML = html;
  }
  // Runs an Admin action, shows its message, reloads the data.
  function admRun_(fnName, args, remember) {
    if (window.admBusy) return;
    window.admBusy = true;
    const runner = google.script.run
      .withSuccessHandler(function (r) {
        window.admBusy = false;
        alert(r.message);
        if (r.success) {
          window.admLastAdded = remember ? { message: r.message } : null;
          admLoad_(renderAdminSetup_);
        }
      })
      .withFailureHandler(function () { window.admBusy = false; alert('Something went wrong. Please try again.'); });
    runner[fnName].apply(runner, args);
  }
  function admInspectorOptions_(selected) {
    let html = '<option value="">— none yet —</option>';
    window.admData.inspectors.filter(function (p) { return p.active; }).forEach(function (p) {
      html += '<option value="' + esc_(p.employeeId) + '"' + (p.employeeId === selected ? ' selected' : '') + '>' + esc_(p.name) + (p.loginId ? ' (' + esc_(p.loginId) + ')' : '') + '</option>';
    });
    return html;
  }
  // ----- Wards -----
  function admWardsHtml_() {
    const d = window.admData;
    let html = '<div class="panel"><div class="er-label">Add a ward</div><div class="er-grid">';
    html += '<div class="er-field"><label class="er-label" for="admWNo">Ward number *</label><input type="text" id="admWNo" maxlength="10" autocomplete="off"></div>';
    html += '<div class="er-field"><label class="er-label" for="admWName">Ward name</label><input type="text" id="admWName" maxlength="80" autocomplete="off"></div>';
    html += '<div class="er-field er-full"><label class="er-label" for="admWInsp">Malaria Inspector</label><select id="admWInsp">' + admInspectorOptions_('') + '</select></div>';
    html += '<div class="er-field er-full"><button type="button" class="btn btn-primary" style="min-height:48px;" onclick="admSaveNewWard_()">ADD WARD</button></div>';
    html += '</div></div>';
    html += '<div class="panel"><div class="er-label">Wards (' + d.wards.length + ')</div>';
    if (d.wards.length === 0) html += '<div class="er-note" style="margin:0;">No wards yet.</div>';
    d.wards.forEach(function (w, i) {
      html += '<details class="inv-section er-section"><summary><span>Ward ' + esc_(w.wardNo) + (w.name ? ' — ' + esc_(w.name) : '') +
        '<span class="er-badge" style="background:#eef1f5; color:#475569;">' + w.supervisorCount + ' supervisor(s)</span></span></summary>';
      html += '<div class="inv-section-body"><div class="er-note" style="margin:0 0 10px;">' + w.societyCount + ' society(ies) · ' + w.workerCount + ' worker(s) · Inspector: ' + (w.inspectorName ? esc_(w.inspectorName) : 'none') + '</div>';
      html += '<div class="er-grid">';
      html += '<div class="er-field er-full"><label class="er-label" for="admWEn_' + i + '">Ward name</label><input type="text" id="admWEn_' + i + '" maxlength="80" value="' + esc_(w.name) + '"></div>';
      html += '<div class="er-field er-full"><label class="er-label" for="admWEi_' + i + '">Malaria Inspector</label><select id="admWEi_' + i + '">' + admInspectorOptions_(w.inspectorId) + '</select></div>';
      html += '<div class="er-field er-full"><button type="button" class="btn btn-primary" style="min-height:46px;" onclick="admSaveWard_(' + i + ')">SAVE WARD</button></div>';
      html += '</div></div></details>';
    });
    html += '</div>';
    return html;
  }
  function admSaveNewWard_() {
    admRun_('adminSaveWard', [window.sessionToken, { wardNo: admVal_('admWNo'), wardName: admVal_('admWName'), inspectorId: admVal_('admWInsp') }], true);
  }
  function admSaveWard_(i) {
    const w = window.admData.wards[i];
    admRun_('adminSaveWard', [window.sessionToken, { wardNo: w.wardNo, wardName: admVal_('admWEn_' + i), inspectorId: admVal_('admWEi_' + i) }], false);
  }
  // ----- Supervisors / Inspectors -----
  function admPeopleHtml_(role) {
    const d = window.admData;
    const isSup = role === 'SUPERVISOR';
    const list = isSup ? d.supervisors : d.inspectors;
    const label = isSup ? 'Supervisor' : 'Malaria Inspector';
    let html = '<div class="panel"><div class="er-label">Add a ' + label + '</div><div class="er-grid">';
    html += '<div class="er-field er-full"><label class="er-label" for="admPName">Name *</label><input type="text" id="admPName" maxlength="80" autocomplete="off"></div>';
    html += '<div class="er-field er-full"><label class="er-label" for="admPLoginId">Employee ID (optional)</label><input type="text" id="admPLoginId" maxlength="20" autocomplete="off" autocapitalize="characters">' +
      '<div class="er-note" style="margin:4px 0 0;">Permanent employee: type the permanent employee number. Temporary employee: leave this empty and the system gives a temporary ID.</div></div>';
    html += '<div class="er-field"><label class="er-label" for="admPMobile">Mobile</label><input type="text" id="admPMobile" inputmode="numeric" maxlength="10" autocomplete="off"></div>';
    html += '<div class="er-field"><label class="er-label" for="admPPin">PIN * (4 to 6 digits)</label><input type="text" id="admPPin" inputmode="numeric" maxlength="6" autocomplete="off"></div>';
    if (isSup) {
      html += '<div class="er-field er-full"><label class="er-label" for="admPWard">Ward *</label><select id="admPWard"><option value="">Select ward</option>';
      d.wards.forEach(function (w) { html += '<option value="' + esc_(w.wardNo) + '">Ward ' + esc_(w.wardNo) + (w.name ? ' — ' + esc_(w.name) : '') + '</option>'; });
      html += '</select></div>';
    }
    html += '<div class="er-field er-full"><button type="button" class="btn btn-primary" style="min-height:48px;" onclick="admAddPerson_(\'' + role + '\')">ADD ' + label.toUpperCase() + '</button></div>';
    html += '</div></div>';
    html += '<div class="panel"><div class="er-label">' + label + 's (' + list.length + ')</div>';
    if (list.length === 0) html += '<div class="er-note" style="margin:0;">None yet.</div>';
    list.forEach(function (p, i) {
      const badge = isSup ? ('Ward ' + (p.ward || '-')) : (p.wards.length ? 'Ward ' + p.wards.join(', ') : 'no ward yet');
      html += '<details class="inv-section er-section"><summary><span>' + esc_(p.name) +
        '<span class="er-badge" style="background:#eef1f5; color:#475569;">' + esc_(badge) + '</span>' +
        (p.loginId ? '<span class="er-badge" style="background:#e6f2f2; color:#0e7c7b;">ID: ' + esc_(p.loginId) + '</span>' : '') +
        (p.active ? '' : '<span class="er-badge" style="background:#fdecea; color:#c0392b;">switched off</span>') + '</span></summary>';
      html += '<div class="inv-section-body">';
      if (isSup) html += '<div class="er-note" style="margin:0 0 10px;">' + p.workerCount + ' worker(s) · Inspector: ' + (p.inspectorName ? esc_(p.inspectorName) : 'none') + '</div>';
      html += '<div class="er-grid">';
      html += '<div class="er-field er-full"><label class="er-label" for="admPEid_' + role + i + '">Employee ID (used to log in)</label><input type="text" id="admPEid_' + role + i + '" maxlength="20" autocapitalize="characters" value="' + esc_(p.loginId || '') + '"></div>';
      html += '<div class="er-field er-full"><label class="er-label" for="admPEn_' + role + i + '">Name</label><input type="text" id="admPEn_' + role + i + '" maxlength="80" value="' + esc_(p.name) + '"></div>';
      html += '<div class="er-field"><label class="er-label" for="admPEm_' + role + i + '">Mobile</label><input type="text" id="admPEm_' + role + i + '" inputmode="numeric" maxlength="10" value="' + esc_(p.mobile) + '"></div>';
      html += '<div class="er-field"><label class="er-label" for="admPEp_' + role + i + '">New PIN (optional)</label><input type="text" id="admPEp_' + role + i + '" inputmode="numeric" maxlength="6" placeholder="keep current"></div>';
      html += '<div class="er-field er-full">' + tmCheckRow_('admPEa_' + role + i, p.active, 'Login switched on') + '</div>';
      html += '<div class="er-field er-full"><button type="button" class="btn btn-primary" style="min-height:46px;" onclick="admSavePerson_(\'' + role + '\', ' + i + ')">SAVE CHANGES</button></div>';
      html += '</div></div></details>';
    });
    html += '</div>';
    return html;
  }
  function admAddPerson_(role) {
    admRun_('adminAddPerson', [window.sessionToken, {
      role: role, name: admVal_('admPName'), loginId: admVal_('admPLoginId'), mobile: admVal_('admPMobile'), pin: admVal_('admPPin'), wardNo: admVal_('admPWard')
    }], true);
  }
  function admSavePerson_(role, i) {
    const list = role === 'SUPERVISOR' ? window.admData.supervisors : window.admData.inspectors;
    const p = list[i];
    const changes = { name: admVal_('admPEn_' + role + i), mobile: admVal_('admPEm_' + role + i), active: document.getElementById('admPEa_' + role + i).checked };
    const pin = admVal_('admPEp_' + role + i).trim();
    if (pin) changes.pin = pin;
    const idNow = admVal_('admPEid_' + role + i).trim();
    if (idNow !== String(p.loginId || '').trim()) changes.loginId = idNow;
    if (!changes.active && p.active && !confirm('Switch off ' + p.name + '? They will not be able to log in.')) return;
    admRun_('adminUpdatePerson', [window.sessionToken, p.employeeId, changes], false);
  }
  // ----- Societies -----
  function admSocietiesHtml_() {
    const d = window.admData;
    let html = '<div class="panel"><div class="er-label">Add a society</div><div class="er-grid">';
    html += '<div class="er-field er-full"><label class="er-label" for="admSWard">Ward *</label><select id="admSWard"><option value="">Select ward</option>';
    d.wards.forEach(function (w) { html += '<option value="' + esc_(w.wardNo) + '"' + (w.wardNo === window.admSocWard ? ' selected' : '') + '>Ward ' + esc_(w.wardNo) + (w.name ? ' — ' + esc_(w.name) : '') + '</option>'; });
    html += '</select></div>';
    html += '<div class="er-field er-full"><label class="er-label" for="admSName">Society name *</label><input type="text" id="admSName" maxlength="80" autocomplete="off"></div>';
    html += '<div class="er-field er-full"><button type="button" class="btn btn-primary" style="min-height:48px;" onclick="admAddSociety_()">ADD SOCIETY</button></div>';
    html += '</div></div>';
    html += '<div class="panel"><div class="er-label">Societies (' + d.societies.length + ')</div>';
    if (d.societies.length === 0) html += '<div class="er-note" style="margin:0;">No societies yet.</div>';
    d.wards.forEach(function (w) {
      const inWard = d.societies.filter(function (s) { return s.ward === w.wardNo || s.ward.replace(/^0+(?=\d)/, '') === w.wardNo.replace(/^0+(?=\d)/, ''); });
      if (inWard.length === 0) return;
      html += '<div class="er-label" style="margin-top:12px;">Ward ' + esc_(w.wardNo) + (w.name ? ' — ' + esc_(w.name) : '') + '</div>';
      inWard.forEach(function (s) { html += '<div class="pm-row"><div class="pm-info"><div class="pm-name">' + esc_(s.name) + '</div></div></div>'; });
    });
    html += '<div class="er-note" style="margin:12px 0 0;">Supervisors can also add and rename societies for their own ward, and choose which workers cover them.</div>';
    html += '</div>';
    return html;
  }
  function admAddSociety_() {
    window.admSocWard = admVal_('admSWard');
    admRun_('adminAddSociety', [window.sessionToken, { wardNo: admVal_('admSWard'), name: admVal_('admSName') }], true);
  }

;
// ===== commercialnotice =====

  function showCommercialNoticeForm() {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading Commercial Notice form...</p>';

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { app.innerHTML = '<div class="error-box">' + result.message + '</div>'; return; }
        renderCommercialNoticeForm(result.entry);
      })
      .withFailureHandler(function () { app.innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>'; })
      .getTodayCommercialNoticeEntry(window.sessionToken);
  }

  function renderCommercialNoticeForm(existingEntry) {
    const app = document.getElementById('app');

    let html = '<div class="card">';
    html += '  <div class="app-title">Commercial Notice Entry</div>';
    html += '  <div class="label">Date</div>';
    html += '  <div class="value">' + new Date().toISOString().slice(0, 10) + '</div>';
    html += '  <div class="label">Number of Commercial Notices</div>';
    html += '  <input type="number" min="0" id="cnCount" value="' + (existingEntry ? existingEntry.Count : '') + '">';
    html += '  <div class="label">Remarks</div>';
    html += '  <input type="text" id="cnRemarks" value="' + (existingEntry ? (existingEntry.Remarks || '') : '') + '">';
    if (existingEntry && existingEntry.Status === 'SUBMITTED') {
      html += '  <p style="color:#2e7d32; font-weight:700;">🟢 Already submitted today.</p>';
    }
    html += '  <button onclick="submitCommercialNotice(\'SAVE\')">SAVE (Draft)</button>';
    html += '  <button onclick="submitCommercialNotice(\'SUBMIT\')">SUBMIT</button>';
    html += '  <button onclick="loadSupervisorDashboard()" style="background:#757575; margin-top:8px;">Back</button>';
    html += '</div>';

    app.innerHTML = html;
  }

  function submitCommercialNotice(action) {
    const count = Number(document.getElementById('cnCount').value);
    if (isNaN(count) || count < 0) { alert('Number of Notices must be zero or greater.'); return; }

    const payload = { count: count, remarks: document.getElementById('cnRemarks').value, action: action };

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { alert(result.message); return; }
        alert(result.message);
        loadSupervisorDashboard();
      })
      .withFailureHandler(function (error) { console.error(error); alert('Something went wrong. Please try again.'); })
      .saveCommercialNoticeEntry(window.sessionToken, payload);
  }

;
// ===== adminchargeform =====

  function showAdminChargeForm() {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading Administrative Charge form...</p>';

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { app.innerHTML = '<div class="error-box">' + result.message + '</div>'; return; }
        renderAdminChargeForm(result.entry);
      })
      .withFailureHandler(function () { app.innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>'; })
      .getTodayAdminChargeEntry(window.sessionToken);
  }

  function renderAdminChargeForm(existingEntry) {
    const app = document.getElementById('app');
    function v(field) { return existingEntry ? (existingEntry[field] || '') : ''; }

    let html = '<div class="card">';
    html += '  <div class="app-title">Administrative Charge Entry</div>';
    html += '  <div class="label">Date</div>';
    html += '  <div class="value">' + new Date().toISOString().slice(0, 10) + '</div>';
    html += '  <div class="label">Premises ID</div>';
    html += '  <input type="text" id="acPremisesId" value="' + v('Premises_ID') + '">';
    html += '  <div class="label">Premises Name</div>';
    html += '  <input type="text" id="acPremisesName" value="' + v('Premises_Name') + '">';
    html += '  <div class="label">Owner</div>';
    html += '  <input type="text" id="acOwner" value="' + v('Owner') + '">';
    html += '  <div class="label">Amount</div>';
    html += '  <input type="number" min="0" id="acAmount" value="' + v('Amount') + '">';
    html += '  <div class="label">Receipt Number</div>';
    html += '  <input type="text" id="acReceipt" value="' + v('Receipt_Number') + '">';
    html += '  <div class="label">Payment Mode</div>';
    html += '  <select id="acPaymentMode">';
    ['Cash', 'Cheque', 'Online', 'Other'].forEach(function (mode) {
      const selected = v('Payment_Mode') === mode ? ' selected' : '';
      html += '<option value="' + mode + '"' + selected + '>' + mode + '</option>';
    });
    html += '  </select>';
    html += '  <div class="label">Collection Status</div>';
    html += '  <select id="acCollectionStatus">';
    ['Pending', 'Collected'].forEach(function (s) {
      const selected = v('Collection_Status') === s ? ' selected' : '';
      html += '<option value="' + s + '"' + selected + '>' + s + '</option>';
    });
    html += '  </select>';
    html += '  <div class="label">Remarks</div>';
    html += '  <input type="text" id="acRemarks" value="' + v('Remarks') + '">';
    if (existingEntry && existingEntry.Status === 'SUBMITTED') {
      html += '  <p style="color:#2e7d32; font-weight:700;">🟢 Already submitted today.</p>';
    }
    html += '  <button onclick="submitAdminCharge(\'SAVE\')">SAVE (Draft)</button>';
    html += '  <button onclick="submitAdminCharge(\'SUBMIT\')">SUBMIT</button>';
    html += '  <button onclick="loadSupervisorDashboard()" style="background:#757575; margin-top:8px;">Back</button>';
    html += '</div>';

    app.innerHTML = html;
  }

  function submitAdminCharge(action) {
    const amount = Number(document.getElementById('acAmount').value);
    if (isNaN(amount) || amount < 0) { alert('Amount must be zero or greater.'); return; }

    const payload = {
      premisesId: document.getElementById('acPremisesId').value,
      premisesName: document.getElementById('acPremisesName').value,
      owner: document.getElementById('acOwner').value,
      amount: amount,
      receiptNumber: document.getElementById('acReceipt').value,
      paymentMode: document.getElementById('acPaymentMode').value,
      collectionStatus: document.getElementById('acCollectionStatus').value,
      remarks: document.getElementById('acRemarks').value,
      action: action
    };

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { alert(result.message); return; }
        alert(result.message);
        loadSupervisorDashboard();
      })
      .withFailureHandler(function (error) { console.error(error); alert('Something went wrong. Please try again.'); })
      .saveAdminChargeEntry(window.sessionToken, payload);
  }

;
// ===== inspector =====

  // ---------- the Daily Report (shared by the Inspector and the Admin) ----------
  // ONE report, built from the work that is actually done: one row for each ward (Inspector) or zone (Admin), then a Total.
  // Columns: Field Workers, then each activity (Intradomestic, Paradomestic, Fogging, Blood Slide, Notice, ...) under its own heading,
  // then Vahivati Charge, Premises Survey (total + each type) and Complaints Solved.
  // rows: [{ openJs, title, csvName, supervisors, lines: [text, ...], pending, workers, own, totals }]
  // meta: { zoneLine, date }
  // The numbers of the premises types come inside "own" with the keys 'pt|<type name>'.
  const REPORT_OWN_HEADS_ = ['Premises Covered', 'Notice Issued Residential', 'Notice Issued Commercial',
                             'Defaulters in Penalty Residential', 'Penalty Amount Residential',
                             'Defaulters Commercial', 'Penalty Amount Commercial',
                             'Complaints Solved Call Center', 'Complaints Solved Other Sources'];
  const REPORT_OWN_KEYS_ = ['premisesCovered', 'residentialNotices', 'commercialNotices', 'residentialDefaulters', 'residentialPenaltyAmount',
                            'commercialDefaulters', 'commercialPenaltyAmount', 'complaintsCallCenter', 'complaintsOther'];


  // The groups of the Supervisor's own numbers, as they are shown: [key, English label].
  // (Notice is not here: it is shown once, as the worker Notice row.)
  const REPORT_OWN_GROUPS_ = [
    { id: 'vah', title: 'Vahivati Charge', items: [['residentialDefaulters', 'Residential Defaulters'], ['residentialPenaltyAmount', 'Residential Amount (Rs)'],
                                                   ['commercialDefaulters', 'Commercial Defaulters'], ['commercialPenaltyAmount', 'Commercial Amount (Rs)']] },
    { id: 'prem', title: 'Premises Survey', items: [['premisesCovered', 'Total']], types: true },
    { id: 'comp', title: 'Complaints Solved', items: [['complaintsCallCenter', 'Call Center'], ['complaintsOther', 'Other Sources']] }
  ];


  // the premises-type keys ('pt|...') of one "own" object that are more than 0, biggest first
  function ownTypeKeys_(own) {
    own = own || {};
    return Object.keys(own).filter(function (k) {
      return k.indexOf('pt|') === 0 && (Number(own[k]) || 0) > 0;
    }).sort(function (a, b) {
      return (Number(own[b]) || 0) - (Number(own[a]) || 0) || a.localeCompare(b);
    });
  }


  // the premises-type keys that have a number in any of the rows (for the wide table and the CSV)
  function ownTypeCols_(rows) {
    const sum = {};
    (rows || []).forEach(function (r) {
      Object.keys(r.own || {}).forEach(function (k) {
        if (k.indexOf('pt|') === 0) sum[k] = (sum[k] || 0) + (Number(r.own[k]) || 0);
      });
    });
    return Object.keys(sum).filter(function (k) { return sum[k] > 0; }).sort(function (a, b) {
      return sum[b] - sum[a] || a.localeCompare(b);
    });
  }


  // the columns of the own numbers: [{ group, key, label }] (group and label in English; the CSV uses them)
  function ownColumns_(typeCols) {
    const cols = [];
    REPORT_OWN_GROUPS_.forEach(function (g) {
      g.items.forEach(function (it) { cols.push({ group: g.title, key: it[0], label: it[1] }); });
      if (g.types) typeCols.forEach(function (k) { cols.push({ group: g.title, key: k, label: k.slice(3) }); });
    });
    return cols;
  }


  // the lines of one own group for one row: [{ label, val }] (types with 0 are left out)
  function ownItems_(g, own) {
    own = own || {};
    const items = g.items.map(function (it) { return { label: svT_(it[1]), val: own[it[0]] || 0 }; });
    if (g.types) ownTypeKeys_(own).forEach(function (k) { items.push({ label: k.slice(3), val: own[k] }); });
    return items;
  }


  // the <summary> of one own group: name, "N values", the main number (and the amount for Vahivati Charge)
  function ownGroupSummaryHtml_(g, own, count) {
    own = own || {};
    const n = function (k) { return Number(own[k]) || 0; };
    let big = 0, sub = '';
    if (g.id === 'vah') {
      big = n('residentialDefaulters') + n('commercialDefaulters');
      sub = svT_('Amount') + ': ' + svT_('Rs') + ' ' + fmtNum_(Math.round((n('residentialPenaltyAmount') + n('commercialPenaltyAmount')) * 100) / 100) + '/-';
    } else if (g.id === 'prem') {
      big = n('premisesCovered');
    } else {
      big = n('complaintsCallCenter') + n('complaintsOther');
    }
    return '<summary><span class="rm-sname"><span>' + esc_(svT_(g.title)) + '</span><span class="rm-count">' + svCountLabel_(count) + '</span></span>' +
           '<span class="rm-sum">' + fmtNum_(big) + '</span>' +
           (sub ? '<span class="rm-sub">' + esc_(sub) + '</span>' : '') + '</summary>';
  }


  // the own groups as phone cards, for one "own" object
  function ownGroupsMobileHtml_(own) {
    let html = '';
    REPORT_OWN_GROUPS_.forEach(function (g) {
      const items = ownItems_(g, own);
      html += '<details class="rm-group">' + ownGroupSummaryHtml_(g, own, items.length) + '<div class="rm-grid">';
      items.forEach(function (it) {
        html += '<div class="rm-item"><div class="rm-label">' + esc_(it.label) + '</div><div class="rm-value">' + fmtNum_(it.val) + '</div></div>';
      });
      html += '</div></details>';
    });
    return html;
  }




  // ---------- Zone names (decided from the ward numbers) ----------
  const ZONE_BY_WARD_ = {
    1: 'West Zone', 8: 'West Zone', 9: 'West Zone', 10: 'West Zone', 11: 'West Zone', 12: 'West Zone',
    2: 'Central Zone', 3: 'Central Zone', 7: 'Central Zone', 13: 'Central Zone', 14: 'Central Zone', 17: 'Central Zone',
    4: 'East Zone', 5: 'East Zone', 6: 'East Zone', 15: 'East Zone', 16: 'East Zone', 18: 'East Zone'
  };




  // list of ward numbers -> 'West Zone' / 'Central Zone' / 'East Zone' (or '' if not sure)
  function zoneNameForWards_(list) {
    let found = '';
    for (let i = 0; i < (list || []).length; i++) {
      const z = ZONE_BY_WARD_[parseInt(list[i], 10)];
      if (!z) return '';
      if (found && found !== z) return '';
      found = z;
    }
    return found;
  }




  // A row titled "Zone · <Inspector name>" becomes "West Zone" etc.
  // The Inspector name is kept as a small line below.
  function zoneRowFix_(r) {
    const title = String(r.title || '');
    const m = title.match(/^Zone\s*[·:\-]\s*(.*)$/);
    if (!m) return r;
    let wardLine = '';
    (r.lines || []).forEach(function (l) {
      if (!wardLine && /^Wards\s+\d/.test(l)) wardLine = l;
    });
    if (!wardLine) return r;
    const nums = wardLine.replace(/^Wards\s+/, '').split(/[,\s]+/).filter(function (x) { return /^\d+$/.test(x); });
    const zone = zoneNameForWards_(nums);
    if (!zone) return r;
    const insp = (m[1] || '').trim();
    return Object.assign({}, r, {
      title: zone,
      csvName: zone,
      lines: (insp ? ['Inspector: ' + insp] : []).concat(r.lines || [])
    });
  }




  // ---------- The main number of each group (shown big on the group bar on the phone) ----------
  const MAIN_FIELDS_ = [
    { test: /fish/,   field: 'Fish_Introduce' },
    { test: /blood/,  field: 'Slides_Collected' },
    { test: /fogg/,   field: 'Fogged_Houses' },
    { test: /intra/,  field: 'Houses_Covered' },
    { test: /para/,   field: 'Pits_Treated' },
    { test: /notice/, field: 'Count' }
  ];



  function normKey_(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
  }



  // returns the column key of the main field of a group, or '' if not found
  function mainColumnKey_(g, cols) {
    const name = (String(g.id || '') + ' ' + String(g.label || '')).toLowerCase();
    let want = '';
    for (let i = 0; i < MAIN_FIELDS_.length; i++) {
      if (MAIN_FIELDS_[i].test.test(name)) { want = normKey_(MAIN_FIELDS_[i].field); break; }
    }
    if (!want) return '';
    for (let j = 0; j < cols.length; j++) {
      const c = cols[j];
      if (!c.field) continue;
      if (normKey_(c.field) === want || normKey_(fieldDisplayName_(c.field)) === want) return c.key;
    }
    return '';
  }



  // the <summary> of one activity group: name, "N values", main total
  // (the Notice group has no single main field: its number is Residential + Commercial)
  function groupSummaryHtml_(g, cols, vals) {
    vals = vals || {};
    const k = mainColumnKey_(g, cols);
    let big = null;
    if (k) {
      big = vals[k] || 0;
    } else if (/notice/i.test(String(g.id || '') + ' ' + String(g.label || ''))) {
      big = 0;
      cols.forEach(function (c) { big += Number(vals[c.key]) || 0; });
    }
    let h = '<summary><span class="rm-sname"><span>' + esc_(g.label) + '</span><span class="rm-count">' + svCountLabel_(cols.length) + '</span></span>';
    if (big !== null) h += '<span class="rm-sum">' + fmtNum_(big) + '</span>';
    return h + '</summary>';
  }




  // ---------- Mobile-friendly Daily Report ----------
  // PC (>900px): the wide table. Mobile (<=900px): one card per zone.
  function ensureMobileReportCss_() {
    if (document.getElementById('rmc-mobile-report-css')) return;
    var s = document.createElement('style');
    s.id = 'rmc-mobile-report-css';
    s.textContent = `
.report-mobile{display:none}
.rm-card{border:1px solid #dbe3ea;border-radius:10px;padding:12px;margin:0 0 12px;background:#fff}
.rm-head{display:flex;gap:10px;justify-content:space-between;align-items:flex-start}
.rm-title{font-weight:700;font-size:17px;color:#0b2a4a;line-height:1.2}
.rm-line{font-size:11px;color:#64748b;margin-top:2px;line-height:1.35}
.rm-open{flex:0 0 auto;background:#0e7c7b;color:#fff;border:0;border-radius:6px;padding:9px 14px;font-weight:600;min-width:72px;min-height:40px;cursor:pointer}
.rm-workers{display:flex;justify-content:space-between;align-items:center;background:#0b2a4a;color:#fff;border-radius:8px;padding:9px 12px;margin:10px 0;font-size:14px}
.rm-workers strong{font-size:18px}
.rm-group{border:1px solid #dbe3ea;border-radius:8px;margin:8px 0;background:#fff;overflow:hidden}
.rm-group summary{list-style:none;padding:11px 12px;font-weight:700;font-size:13px;color:#0b2a4a;cursor:pointer;display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;min-height:44px;box-sizing:border-box}
.rm-group summary::-webkit-details-marker{display:none}
.rm-group summary::after{content:"▸";font-size:16px}
.rm-group[open] summary::after{content:"▾"}
.rm-sname{flex:1 1 auto;display:flex;align-items:baseline;gap:4px 8px;flex-wrap:wrap;min-width:0}
.rm-sum{font-weight:800;font-size:18px;color:#0b2a4a;text-align:right}
.rm-sub{flex:0 0 100%;order:5;font-size:12px;font-weight:700;color:#b3261e}
.rm-count{font-weight:400;font-size:11px;color:#64748b}
.rm-grid{display:grid;grid-template-columns:1fr 1fr;gap:1px;background:#e6edf2;border-top:1px solid #e6edf2}
.rm-item{background:#fff;padding:8px 10px;min-height:48px;box-sizing:border-box}
.rm-label{font-size:11px;line-height:1.3;color:#475569}
.rm-value{font-size:16px;font-weight:700;color:#0b2a4a;margin-top:2px}
.rm-total{background:#dbeef0}
@media (max-width:900px){
 .report-desktop{display:none !important}
 .report-mobile{display:block !important}
 .mainnav{overflow-x:auto !important;flex-wrap:nowrap !important;scrollbar-width:none}
 .mainnav::-webkit-scrollbar{display:none}
 .mainnav button{white-space:nowrap;flex:0 0 auto}
 .topbar{flex-wrap:wrap}
 .card{margin:10px !important;padding:14px !important}
 main{padding:0 4px}
 .status-table-wrap{overflow-x:auto !important}
 .status-table{font-size:12px}
 .status-table th,.status-table td{padding:8px 6px !important}
 input,select{font-size:16px !important;min-height:46px;box-sizing:border-box}
 .card>button[onclick^="reportDownloadCsv_"]{width:100%;min-height:48px;box-sizing:border-box}
}
@media (max-width:380px){
 .rm-grid{grid-template-columns:1fr}
}
`;
    document.head.appendChild(s);
  }




  function buildMobileReport_(rows, columns, groups) {
    var html = '<div class="report-mobile" aria-label="Mobile report">';
    var workersTotal = 0;
    var actTotal = {};
    var ownTotal = {};
    rows.forEach(function (r, n) {
      workersTotal += Number(r.workers) || 0;
      columns.forEach(function (c) { actTotal[c.key] = (actTotal[c.key] || 0) + (Number((r.totals || {})[c.key]) || 0); });
      Object.keys(r.own || {}).forEach(function (k) { ownTotal[k] = (ownTotal[k] || 0) + (Number(r.own[k]) || 0); });




      var bg = r.pending ? '#fde4e4' : (n % 2 === 0 ? '#ffffff' : '#f7fafc');
      html += '<section class="rm-card" style="background:' + bg + '">';
      html += '<div class="rm-head"><div>';
      html += '<div class="rm-title"' + (r.pending ? ' style="color:#b3261e"' : '') + '>' + esc_(r.title) + '</div>';
      (r.lines || []).forEach(function (l) { html += '<div class="rm-line">' + esc_(l) + '</div>'; });
      html += '</div>';
      html += '<button type="button" class="rm-open" onclick="' + r.openJs + '">Open</button></div>';
      html += '<div class="rm-workers"><span>Field Workers</span><strong>' + fmtNum_(r.workers || 0) + '</strong></div>';




      groups.forEach(function (g, gi) {
        var cols = columns.filter(function (c) { return c.activityId === g.id; });
        html += '<details class="rm-group">';
        html += groupSummaryHtml_(g, cols, r.totals);
        html += '<div class="rm-grid">';
        cols.forEach(function (c) {
          var fname = c.field ? fieldDisplayName_(c.field) : c.key;
          html += '<div class="rm-item"><div class="rm-label">' + esc_(fname) + '</div><div class="rm-value">' + fmtNum_((r.totals || {})[c.key] || 0) + '</div></div>';
        });
        html += '</div></details>';
      });




      html += ownGroupsMobileHtml_(r.own);
      html += '</section>';
    });




    html += '<section class="rm-card rm-total"><div class="rm-head"><div class="rm-title">Total</div></div>';
    html += '<div class="rm-workers"><span>Field Workers</span><strong>' + fmtNum_(workersTotal) + '</strong></div>';
    groups.forEach(function (g) {
      var cols = columns.filter(function (c) { return c.activityId === g.id; });
      html += '<details class="rm-group">' + groupSummaryHtml_(g, cols, actTotal) + '<div class="rm-grid">';
      cols.forEach(function (c) {
        var fname = c.field ? fieldDisplayName_(c.field) : c.key;
        html += '<div class="rm-item"><div class="rm-label">' + esc_(fname) + '</div><div class="rm-value">' + fmtNum_(actTotal[c.key] || 0) + '</div></div>';
      });
      html += '</div></details>';
    });
    html += ownGroupsMobileHtml_(ownTotal);
    html += '</section>';
    html += '</div>';
    return html;
  }




  function reportTablesHtml_(rows, columns, firstHead, meta) {
    meta = meta || {};
    rows = (rows || []).map(zoneRowFix_);
    ensureMobileReportCss_();
    window.reportExport_ = { rows: rows, columns: columns, firstHead: firstHead, meta: meta };
    const cell = 'padding:8px 10px; text-align:center; white-space:nowrap;';
    const openStyle = 'padding:8px 10px; text-align:left; white-space:nowrap; min-width:90px;';
    const nameStyle = 'position:sticky; left:0; z-index:1; padding:8px 10px; min-width:150px;';
    const totalBg = '#dbeef0';
    const groupStyle = 'text-align:center; background:#0b2a4a; border-left:2px solid #ffffff;';
    const bgOf = function (r, n) { return r.pending ? '#fde4e4' : (n % 2 === 0 ? '#ffffff' : '#f0f3f7'); };
    const r2 = function (n) { return Math.round((n || 0) * 100) / 100; };




    // the activities, each under its own heading
    const groups = [];
    columns.forEach(function (c) {
      const g = groups[groups.length - 1];
      if (g && g.id === c.activityId) g.span++; else groups.push({ id: c.activityId, label: c.activityLabel, span: 1 });
    });


    // the own numbers: Vahivati Charge, Premises Survey (with the types), Complaints Solved
    const ownCols = ownColumns_(ownTypeCols_(rows));
    const ownGroups = [];
    ownCols.forEach(function (c) {
      const g = ownGroups[ownGroups.length - 1];
      if (g && g.title === c.group) g.span++; else ownGroups.push({ title: c.group, span: 1 });
    });




    let t = '<div class="report-desktop status-table-wrap"><table class="status-table"><thead>';
    t += '<tr><th colspan="3"></th>';
    groups.forEach(function (g) { t += '<th colspan="' + g.span + '" style="' + groupStyle + '">' + esc_(g.label) + '</th>'; });
    ownGroups.forEach(function (g) { t += '<th colspan="' + g.span + '" style="' + groupStyle + '">' + esc_(svT_(g.title)) + '</th>'; });
    t += '</tr>';
    t += '<tr><th style="min-width:90px;"></th><th style="position:sticky; left:0; z-index:2;">' + firstHead + '</th>' +
         '<th style="white-space:normal; min-width:72px; text-align:center;">Field Workers</th>' + svHeadCells_(columns);
    ownCols.forEach(function (c) { t += '<th style="white-space:normal; min-width:84px; text-align:center;">' + esc_(svT_(c.label)) + '</th>'; });
    t += '</tr></thead><tbody>';




    const ownTotal = {}, actTotal = {};
    let workersTotal = 0;
    rows.forEach(function (r, n) {
      const bg = bgOf(r, n);
      workersTotal += Number(r.workers) || 0;
      t += '<tr><td style="' + openStyle + ' background:' + bg + ';"><button onclick="' + r.openJs + '" style="' + EDIT_BTN_STYLE_ + '">Open</button></td>';
      t += '<td style="' + nameStyle + ' background:' + bg + ';"><div style="font-weight:700;' + (r.pending ? ' color:#b3261e;' : '') + '">' + esc_(r.title) + '</div>';
      r.lines.forEach(function (l) { t += '<div style="font-size:11px; color:#64748b;">' + esc_(l) + '</div>'; });
      t += '</td>';
      t += '<td style="' + cell + ' background:' + bg + ';">' + fmtNum_(r.workers || 0) + '</td>';
      columns.forEach(function (c) {
        actTotal[c.key] = (actTotal[c.key] || 0) + (Number(r.totals[c.key]) || 0);
        t += '<td style="' + cell + ' background:' + bg + ';">' + fmtNum_(r.totals[c.key] || 0) + '</td>';
      });
      ownCols.forEach(function (c) {
        ownTotal[c.key] = (ownTotal[c.key] || 0) + (Number((r.own || {})[c.key]) || 0);
        t += '<td style="' + cell + ' background:' + bg + ';">' + fmtNum_((r.own || {})[c.key] || 0) + '</td>';
      });
      t += '</tr>';
    });
    t += '<tr><td style="background:' + totalBg + ';"></td><td style="' + nameStyle + ' background:' + totalBg + '; font-weight:700;">Total</td>';
    t += '<td style="' + cell + ' background:' + totalBg + '; font-weight:700;">' + fmtNum_(workersTotal) + '</td>';
    columns.forEach(function (c) { t += '<td style="' + cell + ' background:' + totalBg + '; font-weight:700;">' + fmtNum_(r2(actTotal[c.key])) + '</td>'; });
    ownCols.forEach(function (c) { t += '<td style="' + cell + ' background:' + totalBg + '; font-weight:700;">' + fmtNum_(r2(ownTotal[c.key])) + '</td>'; });
    t += '</tr></tbody></table></div>';




    let head = '<div class="app-title">Daily Report</div>';
    head += '<div style="margin-top:4px; font-weight:600;">Rajkot Municipal Corporation · Urban Malaria Scheme</div>';
    if (meta.zoneLine) head += '<div style="margin-top:2px;">' + esc_(meta.zoneLine) + '</div>';
    if (meta.date) head += '<div style="margin-top:2px;">Date: ' + esc_(meta.date) + '</div>';
    head += '<button type="button" onclick="reportDownloadCsv_()" style="background:#00695c; margin:10px 0;">⬇ Download CSV (Excel)</button>';
    return '<div class="card">' + head + t + buildMobileReport_(rows, columns, groups) + '</div>';
  }




  // The same report as a CSV for Excel, in English (the report is given in English).
  function reportDownloadCsv_() {
    const x = window.reportExport_;
    if (!x) return;
    const isWard = x.firstHead === 'Ward';
    const ownCols = ownColumns_(ownTypeCols_(x.rows));
    const head = [x.firstHead].concat(isWard ? ['Supervisor'] : []).concat(['Field Workers'])
      .concat(x.columns.map(function (c) { return c.activityLabel + ' - ' + fieldDisplayName_(c.field); }))
      .concat(ownCols.map(function (c) { return c.group + ' - ' + c.label; }));
    const rows = [['Rajkot Municipal Corporation - Urban Malaria Scheme'], ['Daily Report'], [x.meta.zoneLine || ''], ['Date: ' + (x.meta.date || '')], [], head];
    const total = { workers: 0, own: {}, totals: {} };
    x.rows.forEach(function (r) {
      total.workers += Number(r.workers) || 0;
      const line = [r.csvName].concat(isWard ? [r.supervisors || ''] : []).concat([r.workers || 0]);
      x.columns.forEach(function (c) { total.totals[c.key] = (total.totals[c.key] || 0) + (Number(r.totals[c.key]) || 0); line.push(r.totals[c.key] || 0); });
      ownCols.forEach(function (c) { total.own[c.key] = (total.own[c.key] || 0) + (Number((r.own || {})[c.key]) || 0); line.push((r.own || {})[c.key] || 0); });
      rows.push(line);
    });
    const tline = ['Total'].concat(isWard ? [''] : []).concat([total.workers]);
    x.columns.forEach(function (c) { tline.push(Math.round((total.totals[c.key] || 0) * 100) / 100); });
    ownCols.forEach(function (c) { tline.push(Math.round((total.own[c.key] || 0) * 100) / 100); });
    rows.push(tline);
    psDownload_('daily_report_' + (x.meta.date || '') + (x.meta.fileTag ? '_' + x.meta.fileTag : '') + '.csv', rows);
  }




  // one ward as a row of the report
  function wardReportRow_(w, date) {
    const status = w.wardLocked ? '🟣 Ward Locked' : (w.readyToLock ? '🟢 READY FOR FINAL LOCK' : '🔴 NOT LOCKED');
    const names = (w.supervisorNames || []).join(', ');
    return {
      openJs: 'openWardDetail(\'' + esc_(w.ward) + '\', \'' + date + '\')',
      title: 'Ward ' + w.ward,
      csvName: w.ward,
      supervisors: names,
      lines: (names ? ['Supervisor: ' + names] : []).concat(['Workers ' + w.submittedWorkers + '/' + w.totalWorkers + ' · Supervisors Locked ' + w.supervisorsLocked + '/' + w.supervisorsTotal, status]),
      pending: w.totalWorkers > w.submittedWorkers && !w.wardLocked,
      workers: w.totalWorkers,
      own: w.own,
      totals: w.totals
    };
  }




  // ---------- the Inspector's first screen: a ward-wise report ----------
  function loadInspectorDashboard(dateStr) {
    const app = document.getElementById('app');
    window.inspectorDate = dateStr || window.inspectorDate || '';
    window.wardBack = function () { loadInspectorDashboard(window.inspectorDate); };
    app.innerHTML = '<p>Loading Malaria Inspector Dashboard...</p>';




    google.script.run
      .withSuccessHandler(renderInspectorDashboard)
      .withFailureHandler(function () {
        app.innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>';
      })
      .getInspectorWardReport(window.sessionToken, window.inspectorDate);
  }




  function inspectorDateChange_() {
    const v = document.getElementById('idDateSel').value;
    if (v) loadInspectorDashboard(v);
  }




  function renderInspectorDashboard(result) {
    const app = document.getElementById('app');
    if (!result.success) {
      app.innerHTML = '<div class="error-box">' + esc_(result.message) + '</div>';
      return;
    }
    window.inspectorDate = result.date;




    let html = '<div class="card">';
    html += '  <div class="app-title">Malaria Inspector Dashboard</div>';
    html += '  <div class="label">Date</div>';
    html += '  <input type="date" id="idDateSel" value="' + esc_(result.date) + '" max="' + todayStr_() + '" onchange="inspectorDateChange_()">';
    html += '</div>';




    if (result.wards.length === 0) {
      html += '<div class="card"><p>No wards are assigned to you yet.</p></div>';
    } else {
      const zoneText = zoneNameForWards_(result.wards.map(function (w) { return w.ward; })) || result.zoneName || '';
      html += reportTablesHtml_(result.wards.map(function (w) { return wardReportRow_(w, result.date); }), result.columns, 'Ward',
        { zoneLine: 'Zone: ' + zoneText, date: result.date, fileTag: 'zone' });
    }
    app.innerHTML = html;
  }




  // ---------- a ward: the Supervisor layout for every Supervisor in it ----------
  // The Inspector (and the Admin) only look here; corrections are made by the Supervisor.
  // Only the Inspector can Verify and Lock the ward.
  function openWardDetail(wardNo, dateStr) {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading ward report...</p>';




    google.script.run
      .withSuccessHandler(renderWardDetail)
      .withFailureHandler(function () {
        app.innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>';
      })
      .getInspectorWardBoards(window.sessionToken, wardNo, dateStr || '');
  }




  function inspectorWardDateChange_() {
    const v = document.getElementById('iwDateSel').value;
    if (!v) return;
    window.inspectorDate = v;
    openWardDetail(window.currentWardDetail.ward, v);
  }




  function wardBack_() {
    (window.wardBack || function () { loadInspectorDashboard(window.inspectorDate); })();
  }




  function renderWardDetail(result) {
    const app = document.getElementById('app');
    if (!result.success) {
      app.innerHTML = '<div class="error-box">' + esc_(result.message) + '</div>' +
        '<button onclick="wardBack_()" style="background:#757575; margin-top:8px;">Back</button>';
      return;
    }
    window.currentWardDetail = result;




    let html = '<div class="card">';
    html += '  <div class="app-title">Ward ' + esc_(result.ward) + '</div>';
    html += '  <div class="label">Date</div>';
    if (result.canAct) {
      html += '  <input type="date" id="iwDateSel" value="' + esc_(result.date) + '" max="' + todayStr_() + '" onchange="inspectorWardDateChange_()">';
    } else {
      html += '  <div class="value">' + esc_(result.date) + '</div>';
    }
    html += '  <div class="label">Supervisors Locked: ' + result.supervisorsLocked + ' of ' + result.supervisorsTotal + '</div>';
    html += '  <button onclick="wardBack_()" style="background:#757575; margin-top:8px;">Back</button>';
    html += '</div>';




    // the buttons come first (the Inspector only)
    if (result.canAct) {
      html += '<div class="card">';
      if (!result.isToday) {
        html += '  <p style="margin:0;">Verify Ward and Lock Ward work for Today only.</p>';
      } else if (result.supervisorsTotal === 0) {
        html += '  <p style="margin:0; color:#c62828;">No supervisors are assigned to this ward yet.</p>';
      } else {
        html += '  <button onclick="verifyWard(\'' + esc_(result.ward) + '\')">VERIFY WARD</button>';
        if (result.allLocked) {
          html += '  <button onclick="lockWard(\'' + esc_(result.ward) + '\')">🔒 LOCK WARD</button>';
        } else {
          html += '  <p style="color:#c62828; margin:8px 0 0;">🔴 Cannot Lock Ward: ' + (result.supervisorsTotal - result.supervisorsLocked) + ' supervisor report(s) are not yet locked.</p>';
        }
      }
      html += '</div>';
    } else if (result.supervisorsTotal === 0) {
      html += '<div class="card"><p style="margin:0; color:#c62828;">No supervisors are assigned to this ward yet.</p></div>';
    }




    result.supervisors.forEach(function (sup) {
      sup.viewOnly = true;   // no Edit / Lock buttons here
      html += '<div class="card">';
      html += '  <div class="app-title" style="font-size:16px;">' + esc_(sup.supervisorName) + '</div>';
      html += '  <div style="margin-top:6px;">' +
        (sup.finalSubmitted ? '<span class="status-badge status-complete">🟣 FINAL SUBMISSION DONE</span>'
                            : '<span class="status-badge status-pending">🔴 FINAL SUBMISSION PENDING</span>') + '</div>';
      html += '  <div style="margin-top:10px;">' + svOwnTableHtml_(sup) + '</div>';
      html += '</div>';




      html += '<div class="card">';
      html += '  <div class="label">Workers · ' + esc_(sup.supervisorName) + '</div>';
      html += sup.workerCount === 0 ? '  <p>No workers assigned.</p>' : svTeamTableHtml_(sup);
      html += '</div>';
    });




    app.innerHTML = html;
  }




  function verifyWard(wardNo) {
    google.script.run
      .withSuccessHandler(function (result) { alert(result.message); if (result.success) openWardDetail(wardNo, window.inspectorDate); })
      .withFailureHandler(function () { alert('Something went wrong.'); })
      .verifyWard(window.sessionToken, wardNo);
  }




  function lockWard(wardNo) {
    if (!confirm('Lock Ward ' + wardNo + '? Supervisors will no longer be able to correct their workers\' reports.')) return;
    google.script.run
      .withSuccessHandler(function (result) { alert(result.message); if (result.success) openWardDetail(wardNo, window.inspectorDate); })
      .withFailureHandler(function () { alert('Something went wrong.'); })
      .lockWard(window.sessionToken, wardNo);
  }




  function openWorkerDetailAsInspector(employeeId) {
    const app = document.getElementById('app');
    app.innerHTML = '<p>Loading worker report...</p>';




    google.script.run
      .withSuccessHandler(renderWorkerDetailAsInspector)
      .withFailureHandler(function () {
        app.innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>';
      })
      .getWorkerDetailForInspector(window.sessionToken, employeeId);
  }




  function renderWorkerDetailAsInspector(result) {
    const app = document.getElementById('app');
    if (!result.success) {
      app.innerHTML = '<div class="error-box">' + result.message + '</div>';
      return;
    }




    window.currentWorkerDetail = result;




    let html = '<div class="card">';
    html += '  <div class="app-title">' + result.employee.Employee_Name + ' (' + result.employee.Role + ')</div>';
    html += '  <div class="label">Status</div>';
    html += '  <div>' + statusBadgeHtml(result.overallStatus) + '</div>';
    html += '</div>';




    result.records.forEach(function (rec, idx) {
      html += '<div class="card">';
      html += '  <div class="label">' + rec.activityId + '</div>';
      if (!rec.submitted) {
        html += '  <p style="color:#c62828;">Not yet submitted by worker.</p>';
      } else {
        Object.keys(rec.fields).forEach(function (key) {
          html += '  <div class="label">' + key + '</div>';
          html += '  <input type="text" id="iedit_' + idx + '_' + key + '" value="' + rec.fields[key] + '">';
        });
        html += '  <button onclick="saveCorrectionAsInspector(' + idx + ')">SAVE CORRECTION</button>';
      }
      html += '</div>';
    });




    html += '<div class="card"><button onclick="loadInspectorDashboard()" style="background:#757575;">Back to Wards</button></div>';




    app.innerHTML = html;
  }




  function saveCorrectionAsInspector(idx) {
    const detail = window.currentWorkerDetail;
    const rec = detail.records[idx];
    const fieldUpdates = {};




    Object.keys(rec.fields).forEach(function (key) {
      const el = document.getElementById('iedit_' + idx + '_' + key);
      fieldUpdates[key] = NON_NUMERIC_FIELDS_.indexOf(key) === -1 ? Number(el.value) : el.value;
    });




    google.script.run
      .withSuccessHandler(function (result) {
        alert(result.message);
        if (result.success) openWorkerDetailAsInspector(detail.employee.Employee_ID);
      })
      .withFailureHandler(function (error) { console.error(error); alert('Something went wrong.'); })
      .correctWorkerActivityAsInspector(window.sessionToken, rec.module, rec.recordId, fieldUpdates);
  }

;
// ===== admin =====

  // The Admin's dashboard: the zone report. A zone is the group of wards of one Malaria Inspector.
  function loadAdminDashboard(dateStr) {
    const app = document.getElementById('app');
    window.adminDate = dateStr || window.adminDate || '';
    app.innerHTML = '<p>Loading Admin Dashboard...</p>';


    google.script.run
      .withSuccessHandler(renderAdminDashboard)
      .withFailureHandler(function () {
        app.innerHTML = '<div class="error-box">Something went wrong. Please reload the page.</div>';
      })
      .getAdminZoneReport(window.sessionToken, window.adminDate);
  }


  function adminDateChange_() {
    const v = document.getElementById('adDateSel').value;
    if (v) loadAdminDashboard(v);
  }


  function zoneReportRow_(z, idx) {
    return {
      openJs: 'openAdminZone(' + idx + ')',
      title: 'Zone · ' + z.name,
      csvName: z.name,
      supervisors: '',
      lines: ['Wards ' + z.wardNos.join(', '),
              'Workers ' + z.submittedWorkers + '/' + z.totalWorkers + ' · Supervisors Locked ' + z.supervisorsLocked + '/' + z.supervisorsTotal,
              'Wards Locked ' + z.wardsLocked + '/' + z.wardsTotal],
      pending: z.totalWorkers > z.submittedWorkers && z.wardsLocked < z.wardsTotal,
      workers: z.totalWorkers,
      own: z.own,
      totals: z.totals
    };
  }


  function renderAdminDashboard(result) {
    const app = document.getElementById('app');
    if (!result.success) {
      app.innerHTML = '<div class="error-box">' + esc_(result.message) + '</div>';
      return;
    }
    window.adminZones = result;
    window.adminDate = result.date;
    window.wardBack = function () { renderAdminDashboard(window.adminZones); };


    let html = '<div class="card">';
    html += '  <div class="app-title">Admin Daily Control</div>';
    html += '  <div class="label">Date</div>';
    html += '  <input type="date" id="adDateSel" value="' + esc_(result.date) + '" max="' + todayStr_() + '" onchange="adminDateChange_()">';
    html += '  <div class="label">Total Wards: ' + result.totalWards + ' &nbsp; Locked: ' + result.lockedWards + '</div>';
    html += '  <div>' + (result.readyForFinalLock ? statusBadgeHtml('COMPLETE') : statusBadgeHtml('PENDING')) + '</div>';
    html += '  <button onclick="logoutUser()" style="background:#757575; margin-top:8px;">LOGOUT</button>';
    html += '</div>';


    // the Final Daily Lock is for Today only
    if (result.isToday) {
      html += '<div class="card">';
      if (result.alreadyFinalLocked) {
        html += '  <p style="color:#424242; font-weight:700;">🔒 Today has already been finally locked. No further changes are possible.</p>';
      } else if (result.readyForFinalLock) {
        html += '  <p style="color:#2e7d32; font-weight:700;">🟢 READY FOR FINAL LOCK</p>';
        html += '  <button onclick="finalDailyLock()">🔒 FINAL DAILY LOCK</button>';
      } else {
        html += '  <p style="color:#c62828;">🔴 Cannot Final Lock: ' + (result.totalWards - result.lockedWards) + ' ward(s) are not yet locked.</p>';
      }
      html += '</div>';
    }


    if (result.zones.length === 0) {
      html += '<div class="card"><p>No active wards exist yet.</p></div>';
    } else {
      html += reportTablesHtml_(result.zones.map(function (z, idx) { return zoneReportRow_(z, idx); }), result.columns, 'Zone',
        { zoneLine: 'All Zones', date: result.date, fileTag: 'all_zones' });
    }


    app.innerHTML = html;
  }


  // One zone: its wards, ward by ward, in the same report format.
  function openAdminZone(idx) {
    const r = window.adminZones;
    const z = r.zones[idx];
    window.inspectorDate = r.date;
    window.wardBack = function () { openAdminZone(idx); };


    let html = '<div class="card">';
    html += '  <div class="app-title">Zone · ' + esc_(z.name) + '</div>';
    html += '  <div class="label">Date</div>';
    html += '  <div class="value">' + esc_(r.date) + '</div>';
    html += '  <div class="label">Wards ' + esc_(z.wardNos.join(', ')) + '</div>';
    html += '  <button onclick="renderAdminDashboard(window.adminZones)" style="background:#757575; margin-top:8px;">Back to Dashboard</button>';
    html += '</div>';
    html += reportTablesHtml_(z.wards.map(function (w) { return wardReportRow_(w, r.date); }), r.columns, 'Ward',
      { zoneLine: 'Zone: ' + z.name, date: r.date, fileTag: 'zone' });
    document.getElementById('app').innerHTML = html;
  }


  function finalDailyLock() {
    if (!confirm('Finalize today\'s report for the entire system? This cannot be undone.')) return;
    google.script.run
      .withSuccessHandler(function (result) { alert(result.message); if (result.success) loadAdminDashboard(); })
      .withFailureHandler(function () { alert('Something went wrong.'); })
      .finalDailyLock(window.sessionToken);
  }



  // ======================================================================
  // Reports: ONE sheet with four columns: Daily | Weekly | Monthly | Total (from 1 January).
  // Filters: date, week, month, area (RMC / Zone / Ward), the lines to show.
  // Past days are saved on the server in the sheet GOV_DAILY (today and yesterday are always fresh).
  // ======================================================================
  const GOV_ZONE_LIST_ = [
    { name: 'East',    wards: [4, 5, 6, 15, 16, 18] },
    { name: 'West',    wards: [1, 8, 9, 10, 11, 12] },
    { name: 'Central', wards: [2, 3, 7, 13, 14, 17] }
  ];

  const GOV_MONTHS_ = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                       'August', 'September', 'October', 'November', 'December'];


  const GOV_CSS_ =
    '.gov-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch;background:#fff;max-width:100%;}' +
    '.gov-t{border-collapse:collapse;width:100%;background:#fff;font-size:13px;color:#111;}' +
    '.gov-t th,.gov-t td{border:1px solid #333;padding:6px;text-align:center;vertical-align:middle;}' +
    '.gov-t th{font-weight:700;background:#fff;}' +
    '.gov-t .gov-title{font-size:17px;}' +
    '.gov-t .gn{font-weight:700;}' +
    '.gov-t .gr{text-align:right;font-weight:700;}' +
    '.gov-t .gv{text-align:left;font-weight:400;}' +
    '.gov-t .gl{min-width:120px;}' +
    '.gov-t .gs{display:block;font-weight:400;font-size:11px;}';


  const GOV_BUCKET_LABELS_ = [
    ['school', 'સ્કૂલ / કોલેજ'], ['hostel', 'હોસ્ટેલ'], ['cellar', 'સેલર'], ['build', 'બાંધકામ સાઇટ'],
    ['hospital', 'હોસ્પિટલ અને લેબ'], ['complex', 'કોમ્પ્લેક્ષ'], ['hotel', 'હોટેલ'], ['mall', 'મોલ'],
    ['scrap', 'ભંગારના ડેલા'], ['industry', 'ઇન્ડસ્ટ્રીઝ'], ['religion', 'ધાર્મિક સ્થળ'],
    ['petrol', 'પેટ્રોલપંપ'], ['govt', 'સરકારી કચેરી / સંસ્થા'], ['other', 'અન્ય']
  ];


  // All report lines. g = group text (empty = stands alone), t = line text,
  // s = in the Short preset, x = extra total line (not in the Full preset).
  const GOV_ROWS_ = (function () {
    const N = 'મચ્છર ઉત્પતિ સબબ આપેલ નોટીસની સંખ્યા';
    const V = 'મચ્છર ઉત્પતિ સબબ વસુલ કરેલ વહીવટી ચાર્જ';
    const C = 'નિકાલ કરેલ ફરિયાદ';
    const P = 'મચ્છર ઉત્પતિ સબબ તપાસેલ અન્ય પ્રીમાઇસીસ';
    const k = function (key) { return function (d) { return d[key]; }; };
    const rows = [
      { id: 'fog',   g: '', t: 'મચ્છરોના નાશ માટે ફોગીંગ કરેલા ઘરોની સંખ્યા', f: k('fog'), s: true },
      { id: 'spray', g: '', t: 'દવા છંટકાવ હેઠળ આવરી લીધેલ ઘરોની સંખ્યા', f: k('spray'), s: true },
      { id: 'pits',  g: '', t: 'દવા છંટકાવ કરેલ ખાડાની સંખ્યા', f: k('pits'), s: true },
      { id: 'fish',  g: '', t: 'માછલી વિતરણ કરેલ ઘરોની સંખ્યા', f: k('fish'), s: true },


      { id: 'nres', g: N, t: 'રહેણાંક', f: k('noticeRes') },
      { id: 'ncom', g: N, t: 'કોમર્શિયલ', f: k('noticeComm') },
      { id: 'ntot', g: N, t: 'કુલ નોટીસ', f: function (d) { return d.noticeRes + d.noticeComm; }, s: true, x: true },


      { id: 'resAmt',  g: V, t: 'રહેણાંક – વહીવટી ચાર્જ ની રકમ', f: k('resAmt') },
      { id: 'resCnt',  g: V, t: 'રહેણાંક – આસામી', f: k('resCnt') },
      { id: 'commAmt', g: V, t: 'કોમર્શિયલ – વહીવટી ચાર્જ ની રકમ', f: k('commAmt') },
      { id: 'commCnt', g: V, t: 'કોમર્શિયલ – આસામી', f: k('commCnt') },
      { id: 'amtTot',  g: V, t: 'કુલ રકમ (રૂ.)', f: function (d) { return d.resAmt + d.commAmt; }, s: true, x: true },
      { id: 'cntTot',  g: V, t: 'કુલ આસામી', f: function (d) { return d.resCnt + d.commCnt; }, s: true, x: true },


      { id: 'compOther', g: C, t: 'રૂબરૂ / અન્ય', f: k('compOther') },
      { id: 'compCall',  g: C, t: 'કોલ સેન્ટર', f: k('compCall') },
      { id: 'compTot',   g: C, t: 'કુલ ફરિયાદ', f: function (d) { return d.compOther + d.compCall; }, s: true, x: true }
    ];
    GOV_BUCKET_LABELS_.forEach(function (b) {
      rows.push({ id: 'p_' + b[0], g: P, t: b[1], f: function (d) { return d.p[b[0]] || 0; } });
    });
    rows.push({ id: 'pTotal', g: P, t: 'કુલ', f: k('pTotal'), s: true });
    return rows;
  })();


  function govPreset_(name) {
    return GOV_ROWS_.filter(function (r) {
      if (name === 'short') return !!r.s;
      if (name === 'full') return !r.x;
      if (name === 'all') return true;
      return false;
    }).map(function (r) { return r.id; });
  }


  // ---------- settings ----------
  function govCfgInit_(dateStr) {
    const today = todayStr_();
    if (!window.govCfg_) {
      let saved = {};
      try { saved = JSON.parse(localStorage.getItem('dvcrs_gov_cfg') || '{}') || {}; } catch (e) { saved = {}; }
      const ids = GOV_ROWS_.map(function (r) { return r.id; });
      window.govCfg_ = {
        scope: ['rmc', 'zone', 'ward'].indexOf(saved.scope) !== -1 ? saved.scope : 'rmc',
        zone: saved.zone || 'East',
        ward: String(saved.ward || '1'),
        rows: Array.isArray(saved.rows) ? saved.rows.filter(function (x) { return ids.indexOf(x) !== -1; }) : govPreset_('full'),
        hideZero: !!saved.hideZero
      };
    }
    if (!window.govCache_) window.govCache_ = {};
    const c = window.govCfg_;
    if (dateStr) { c.date = dateStr; c.week = ''; c.month = ''; }
    c.date = c.date || today;
    if (c.date > today) c.date = today;
    c.week = c.week || govMonday_(c.date);
    c.month = c.month || c.date.substr(0, 7);
  }


  function govSaveCfg_() {
    const c = window.govCfg_;
    try {
      localStorage.setItem('dvcrs_gov_cfg', JSON.stringify({
        scope: c.scope, zone: c.zone, ward: c.ward, rows: c.rows, hideZero: c.hideZero
      }));
    } catch (e) { /* saving is optional */ }
  }


  // ---------- dates ----------
  function govPad_(n) { return ('0' + n).slice(-2); }
  function govIsoAdd_(iso, n) {
    const p = iso.split('-');
    const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + n, 12);
    return d.getFullYear() + '-' + govPad_(d.getMonth() + 1) + '-' + govPad_(d.getDate());
  }
  function govMonday_(iso) {
    const p = iso.split('-');
    const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12);
    return govIsoAdd_(iso, -((d.getDay() + 6) % 7));
  }
  function govMonthEnd_(ym) {
    const p = ym.split('-');
    const d = new Date(Number(p[0]), Number(p[1]), 0, 12);
    return ym + '-' + govPad_(d.getDate());
  }
  function govIso2dmy_(s) {
    const p = String(s || '').split('-');
    return p.length === 3 ? p[2] + '-' + p[1] + '-' + p[0] : String(s || '');
  }
  function govDatesOf_(from, to) {
    const a = [];
    let d = from;
    while (d <= to && a.length < 800) { a.push(d); d = govIsoAdd_(d, 1); }
    return a;
  }


  // The four columns: Daily (the date), Weekly (chosen week), Monthly (chosen month), Total (1 Jan -> the date)
  function govRanges_(c) {
    const today = todayStr_();
    const isD = function (s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); };
    if (!isD(c.date)) return { error: 'Please choose a date.' };
    if (c.date > today) return { error: 'This date is in the future.' };
    const wFrom = isD(c.week) ? c.week : govMonday_(c.date);
    if (wFrom > today) return { error: 'This week is in the future.' };
    let wTo = govIsoAdd_(wFrom, 6);
    if (wTo > today) wTo = today;
    if (!/^\d{4}-\d{2}$/.test(String(c.month || ''))) return { error: 'Please choose a month.' };
    const mFrom = c.month + '-01';
    if (mFrom > today) return { error: 'This month is in the future.' };
    let mTo = govMonthEnd_(c.month);
    if (mTo > today) mTo = today;
    const yFrom = c.date.substr(0, 4) + '-01-01';
    const defs = [
      ['d', 'દૈનિક', c.date, c.date],
      ['w', 'સાપ્તાહિક', wFrom, wTo],
      ['m', 'માસિક', mFrom, mTo],
      ['t', 'વાર્ષિક', yFrom, c.date]
    ].filter(function (x) { return !c.periods || c.periods.indexOf(x[0]) !== -1; });
    if (!defs.length) return { error: 'Please tick at least one of Daily, Weekly, Monthly or Yearly.' };
    const cols = defs.map(function (x) {
      return { id: x[0], label: x[1], from: x[2], to: x[3], dates: govDatesOf_(x[2], x[3]) };
    });
    const set = {};
    cols.forEach(function (col) { col.dates.forEach(function (d) { set[d] = 1; }); });
    return {
      cols: cols,
      need: Object.keys(set).sort(),
      key: defs.map(function (x) { return x[2] + '|' + x[3]; }).join(';')
    };
  }


  function govRangeText_(col) {
    if (col.from === col.to) return govIso2dmy_(col.from);
    return govIso2dmy_(col.from) + ' થી ' + govIso2dmy_(col.to);
  }


  // ---------- form ----------
  function govOpt_(value, label, cur) {
    return '<option value="' + value + '"' + (String(cur) === String(value) ? ' selected' : '') + '>' + label + '</option>';
  }


  function govWeekOptions_(c) {
    const today = todayStr_();
    const y = c.date.substr(0, 4);
    let m = govMonday_(y + '-01-01');
    const end = y + '-12-31';
    let n = 1, h = '';
    while (m <= end && m <= today) {
      const e = govIsoAdd_(m, 6);
      h += govOpt_(m, 'Week ' + n + ': ' + m.substr(8, 2) + '-' + m.substr(5, 2) + ' to ' + e.substr(8, 2) + '-' + e.substr(5, 2), c.week);
      m = govIsoAdd_(m, 7);
      n++;
    }
    return h;
  }


  function govMonthOptions_(c) {
    const today = todayStr_();
    const y = c.date.substr(0, 4);
    let h = '';
    for (let mo = 1; mo <= 12; mo++) {
      const ym = y + '-' + govPad_(mo);
      if (ym + '-01' > today) break;
      h += govOpt_(ym, GOV_MONTHS_[mo - 1] + ' ' + y, c.month);
    }
    return h;
  }


  function govFillSelects_() {
    const c = window.govCfg_;
    const w = document.getElementById('gvWeek');
    const m = document.getElementById('gvMonth');
    if (w) w.innerHTML = govWeekOptions_(c);
    if (m) m.innerHTML = govMonthOptions_(c);
  }


  function govFieldsHtml_(sel) {
    let h = '';
    let last = null;
    GOV_ROWS_.forEach(function (r) {
      const gname = r.g || 'Main activities';
      if (gname !== last) {
        h += '<div style="font-weight:700; color:#123a63; margin-top:10px; font-size:13px;">' + gname + '</div>';
        last = gname;
      }
      h += '<label style="display:flex; gap:10px; align-items:flex-start; padding:6px 0; font-size:14px;">' +
           '<input type="checkbox" class="gvRowChk" value="' + r.id + '"' + (sel.indexOf(r.id) !== -1 ? ' checked' : '') +
           ' onchange="govFormChanged_()" style="width:22px; height:22px; flex:none; margin:0;">' +
           '<span>' + r.t + '</span></label>';
    });
    return h;
  }


  function govShell_() {
    const c = window.govCfg_;
    const today = todayStr_();
    const sel = 'style="width:100%;"';
    const pbtn = function (name, label) {
      return '<button onclick="govSetPreset_(\'' + name + '\')" style="flex:1; min-width:0; width:auto; height:auto; min-height:44px; background:#fff; color:#123a63; border:2px solid #123a63;">' + label + '</button>';
    };


    let h = '<style>' + GOV_CSS_ + '</style>';
    h += '<div class="card">';
    h += '  <div class="app-title">Reports</div>';
    h += '  <div style="font-size:13px; color:#555;">One sheet: Daily, Weekly, Monthly and Total (from 1 January up to the date).</div>';


    h += '  <div class="label">Report columns</div><div style="display:flex; flex-wrap:wrap; gap:4px 16px;">';
    [['d', 'Daily'], ['w', 'Weekly'], ['m', 'Monthly'], ['t', 'Yearly']].forEach(function (p) {
      h += '<label style="display:flex; gap:8px; align-items:center; min-height:44px;"><input type="checkbox" class="gvPeriod" value="' + p[0] + '"' +
        (!c.periods || c.periods.indexOf(p[0]) !== -1 ? ' checked' : '') + '>' + p[1] + '</label>';
    });
    h += '</div>';
    h += '  <div class="label">Date (Daily)</div>';
    h += '  <input type="date" id="gvDate" value="' + esc_(c.date) + '" max="' + today + '" onchange="govDateChanged_()">';
    h += '  <div class="label">Week (Monday – Sunday)</div>';
    h += '  <select id="gvWeek" ' + sel + ' onchange="govFormChanged_()">' + govWeekOptions_(c) + '</select>';
    h += '  <div class="label">Month</div>';
    h += '  <select id="gvMonth" ' + sel + ' onchange="govFormChanged_()">' + govMonthOptions_(c) + '</select>';


    h += '  <div class="label">Area</div>';
    h += '  <select id="gvScope" ' + sel + ' onchange="govFormChanged_()">' +
         govOpt_('rmc', 'Whole RMC', c.scope) + govOpt_('zone', 'One Zone', c.scope) + govOpt_('ward', 'One Ward', c.scope) + '</select>';
    h += '  <div id="gvRowZone"><div class="label">Zone</div><select id="gvZone" ' + sel + ' onchange="govFormChanged_()">' +
         GOV_ZONE_LIST_.map(function (z) { return govOpt_(z.name, z.name, c.zone); }).join('') + '</select></div>';
    let wopts = '';
    for (let n = 1; n <= 18; n++) wopts += govOpt_(n, 'Ward ' + n, c.ward);
    h += '  <div id="gvRowWard"><div class="label">Ward</div><select id="gvWard" ' + sel + ' onchange="govFormChanged_()">' + wopts + '</select></div>';


    h += '  <details open style="margin-top:12px;"><summary style="font-weight:700; color:#123a63; padding:8px 0;">Choose fields to show</summary>';
    h += '    <div style="display:flex; gap:6px; margin:6px 0;">' +
         pbtn('short', 'Short') + pbtn('full', 'Full') + pbtn('all', 'All') + pbtn('none', 'None') + '</div>';
    h += govFieldsHtml_(c.rows);
    h += '  </details>';


    h += '  <label style="display:flex; gap:10px; align-items:center; padding:10px 0; font-size:14px;">' +
         '<input type="checkbox" id="gvHideZero"' + (c.hideZero ? ' checked' : '') + ' onchange="govFormChanged_()" style="width:22px; height:22px; flex:none; margin:0;">' +
         '<span>Hide rows that are all zero</span></label>';


    h += '  <button onclick="govCreate_(false)" style="background:#123a63;">Create Report</button>';
    h += '  <div id="govHint" style="color:#c62828; font-size:13px; margin-top:6px;"></div>';
    h += '  <div style="display:flex; gap:8px; margin-top:8px;">' +
         '<button onclick="govPrint_()" style="flex:1; min-width:0; background:#00695c;">Print / PDF</button>' +
         '<button onclick="govDownload_()" style="flex:1; min-width:0; background:#2e7d32;">Excel (CSV)</button></div>';
    h += '  <button onclick="govRefresh_()" style="background:#ef6c00; margin-top:8px;">Refresh saved days (date, week, month)</button>';
    h += '  <details style="margin-top:10px;"><summary style="color:#555; font-size:13px;">Technical check</summary>' +
         '<button onclick="govTech_()" style="background:#757575; margin-top:6px;">Show data keys of the chosen date</button>' +
         '<pre id="govTech" style="white-space:pre-wrap; font-size:12px;"></pre></details>';
    h += '  <button onclick="govBack_()" style="background:#757575; margin-top:8px;">Back to Dashboard</button>';
    h += '</div>';
    h += '<div id="govOut"></div>';


    document.getElementById('app').innerHTML = h;
    govShowHide_();
  }


  function govShowHide_() {
    const c = window.govCfg_;
    const show = function (id, on) { const e = document.getElementById(id); if (e) e.style.display = on ? '' : 'none'; };
    show('gvRowZone', c.scope === 'zone');
    show('gvRowWard', c.scope === 'ward');
  }


  function govReadForm_() {
    const c = window.govCfg_;
    const g = function (id) { const e = document.getElementById(id); return e ? e.value : ''; };
    if (g('gvDate')) c.date = g('gvDate');
    if (g('gvWeek')) c.week = g('gvWeek');
    if (g('gvMonth')) c.month = g('gvMonth');
    c.scope = g('gvScope') || c.scope;
    c.zone = g('gvZone') || c.zone;
    c.ward = g('gvWard') || c.ward;
    const pc = document.querySelectorAll('.gvPeriod');
    if (pc.length) c.periods = Array.prototype.filter.call(pc, function (e) { return e.checked; }).map(function (e) { return e.value; });
    const hz = document.getElementById('gvHideZero');
    c.hideZero = !!(hz && hz.checked);
    const chks = document.querySelectorAll('.gvRowChk');
    if (chks.length) {
      c.rows = [];
      Array.prototype.forEach.call(chks, function (e) { if (e.checked) c.rows.push(e.value); });
    }
  }


  // The date changed: the week and the month follow the date (can be changed again by hand)
  function govDateChanged_() {
    const e = document.getElementById('gvDate');
    const c = window.govCfg_;
    if (e && e.value) {
      c.date = e.value;
      c.week = govMonday_(e.value);
      c.month = e.value.substr(0, 7);
      govFillSelects_();
    }
    govFormChanged_();
  }


  function govFormChanged_() {
    govReadForm_();
    govSaveCfg_();
    govShowHide_();
    govRerender_();
  }


  function govSetPreset_(name) {
    window.govCfg_.rows = govPreset_(name);
    const chks = document.querySelectorAll('.gvRowChk');
    Array.prototype.forEach.call(chks, function (e) { e.checked = window.govCfg_.rows.indexOf(e.value) !== -1; });
    govSaveCfg_();
    govRerender_();
  }


  // ---------- loading ----------
  function showGovReport(dateStr) {
    govCfgInit_(dateStr);
    window.govResult_ = null;
    govShell_();
    govCreate_(false);
  }


  function govCreate_(force) {
    govReadForm_();
    govSaveCfg_();
    govLoad_(!!force);
  }


  function govRefresh_() {
    if (!confirm('Calculate again the days of the chosen date, week and month and save them? (Total for the other days is not recalculated.)')) return;
    govCreate_(true);
  }


  function govCancel_() {
    window.govRun_ = (window.govRun_ || 0) + 1;
    const box = document.getElementById('govOut');
    if (box) box.innerHTML = '';
  }


  // one ward row from the server -> { ward: data }
  function govConv_(keys, rows) {
    const out = {};
    rows.forEach(function (r) {
      const d = { p: {} };
      keys.forEach(function (k, i) {
        if (k === 'ward') return;
        if (k.indexOf('b_') === 0) d.p[k.substr(2)] = Number(r[i]) || 0;
        else d[k] = Number(r[i]) || 0;
      });
      out[Number(r[0])] = d;
    });
    return out;
  }


  function govLoad_(force) {
    const cfg = window.govCfg_;
    const rg = govRanges_(cfg);
    const box = document.getElementById('govOut');
    const hint = document.getElementById('govHint');
    if (hint) hint.textContent = '';
    if (rg.error) { box.innerHTML = '<div class="error-box">' + esc_(rg.error) + '</div>'; return; }


    const runId = (window.govRun_ = (window.govRun_ || 0) + 1);
    const today = todayStr_();
    const liveFrom = govIsoAdd_(today, -1);   // today and yesterday are always fresh
    const results = {};
    const forced = {};
    if (force) {
      rg.cols.filter(function (c) { return c.id !== 't'; }).forEach(function (c) { c.dates.forEach(function (d) { forced[d] = true; }); });
    }


    const todo = [];
    rg.need.forEach(function (dt) {
      if (!forced[dt] && dt < liveFrom && window.govCache_[dt]) results[dt] = window.govCache_[dt];
      else todo.push(dt);
    });
    const cand = todo.filter(function (dt) { return dt < liveFrom && !forced[dt]; });


    box.innerHTML = '<div class="card"><p id="govProg">Checking saved data...</p>' +
      '<button onclick="govCancel_()" style="background:#757575;">Cancel</button></div>';


    function showError(msg) {
      if (runId !== window.govRun_) return;
      box.innerHTML = '<div class="error-box">' + esc_(msg || 'Something went wrong. Please try again.') + '</div>';
    }


    function startCompute(list) {
      let next = 0, active = 0, done = 0, failed = 0, finished = false, firstMsg = '';
      const total = list.length;


      function prog() {
        const el = document.getElementById('govProg');
        if (el) el.textContent = 'Calculating ' + done + ' / ' + total + ' day(s)... (saved for next time, please keep this page open)';
      }


      function finish() {
        if (finished || runId !== window.govRun_) return;
        finished = true;
        if (Object.keys(results).length === 0) { showError(firstMsg); return; }
        window.govResult_ = { rg: rg, results: results, failed: failed };
        govRender_();
      }


      // Many days in one request: the server reads each sheet only once.
      function step() {
        if (runId !== window.govRun_) return;
        if (next >= total) { finish(); return; }
        const batch = list.slice(next, next + 31);
        google.script.run
          .withSuccessHandler(function (r) {
            if (runId !== window.govRun_) return;
            const got = r && r.success ? Object.keys(r.days) : [];
            if (!got.length) { failed += total - next; firstMsg = (r && r.message) || ''; finish(); return; }
            got.forEach(function (dt) {
              const w = govConv_(r.keys, r.days[dt]);
              results[dt] = w;
              if (dt < liveFrom) window.govCache_[dt] = w;
            });
            next += got.length; done += got.length;
            prog(); step();
          })
          .withFailureHandler(function () { failed += total - next; finish(); })
          .getGovDays(window.sessionToken, batch);
      }


      if (total > 0) prog();
      step();
    }


    if (cand.length === 0) { startCompute(todo); return; }


    google.script.run
      .withSuccessHandler(function (snap) {
        if (runId !== window.govRun_) return;
        if (!snap || !snap.success) { showError(snap && snap.message); return; }
        cand.forEach(function (dt) {
          if (snap.days && snap.days[dt]) {
            const w = govConv_(snap.keys, snap.days[dt]);
            results[dt] = w;
            window.govCache_[dt] = w;
          }
        });
        startCompute(rg.need.filter(function (dt) { return !results[dt]; }));
      })
      .withFailureHandler(function () { showError(''); })
      .getGovSnapshot(window.sessionToken, cand[0], cand[cand.length - 1]);
  }


  function govRerender_() {
    const hint = document.getElementById('govHint');
    if (!window.govResult_) return;
    const rg = govRanges_(window.govCfg_);
    if (rg.error || rg.key !== window.govResult_.rg.key) {
      if (hint) hint.textContent = 'Dates changed. Press "Create Report".';
      return;
    }
    if (hint) hint.textContent = '';
    govRender_();
  }


  function govTech_() {
    govReadForm_();
    const box = document.getElementById('govTech');
    if (!box) return;
    box.textContent = 'Checking...';
    google.script.run
      .withSuccessHandler(function (r) {
        if (!r || !r.success) { box.textContent = (r && r.message) || 'Failed.'; return; }
        box.textContent = 'Keys seen on ' + r.date + ' (T = activity totals, O = own):\n' + (r.seen || []).join('\n');
      })
      .withFailureHandler(function () { box.textContent = 'Failed.'; })
      .getGovDay(window.sessionToken, window.govCfg_.date);
  }


  // ---------- the table ----------
  function govScopeWards_(c) {
    if (c.scope === 'ward') return [Number(c.ward)];
    if (c.scope === 'zone') {
      const z = GOV_ZONE_LIST_.filter(function (x) { return x.name === c.zone; })[0];
      return z ? z.wards.slice() : [];
    }
    const a = [];
    for (let n = 1; n <= 18; n++) a.push(n);
    return a;
  }


  function govBuild_(res, cfg) {
    const wardsIn = govScopeWards_(cfg);
    const calc = function (f, dates) {
      let s = 0;
      dates.forEach(function (dt) {
        const r = res.results[dt];
        if (!r) return;
        wardsIn.forEach(function (n) {
          const d = r[n];
          if (d) s += Number(f(d)) || 0;
        });
      });
      return Math.round(s * 100) / 100;
    };
    let rows = GOV_ROWS_.filter(function (r) { return cfg.rows.indexOf(r.id) !== -1; }).map(function (r) {
      return { r: r, vals: res.rg.cols.map(function (c) { return calc(r.f, c.dates); }) };
    });
    if (cfg.hideZero) {
      rows = rows.filter(function (x) { return x.vals.some(function (v) { return v !== 0; }); });
    }
    return { cols: res.rg.cols, rows: rows };
  }


  function govAreaText_(c) {
    if (c.scope === 'ward') return 'વોર્ડ નં. ' + c.ward;
    if (c.scope === 'zone') return 'ઝોન: ' + c.zone;
    return 'સમગ્ર રાજકોટ મહાનગરપાલિકા';
  }


  function govTableHtml_(res, cfg) {
    const b = govBuild_(res, cfg);
    const nv = b.cols.length;
    const span = 2 + nv;


    let h = '<table class="gov-t report-desktop">';
    h += '<tr><th colspan="' + span + '" class="gov-title">રાજકોટ મહાનગરપાલિકા – વાહકજન્ય રોગ નિયંત્રણ કાર્યક્રમ</th></tr>';
    h += '<tr><td colspan="2" class="gr">રિપોર્ટની તારીખ</td><td colspan="' + nv + '" class="gv">' + esc_(govIso2dmy_(todayStr_())) + '</td></tr>';
    h += '<tr><td colspan="2" class="gr">કરેલ કામગીરીની તારીખ</td><td colspan="' + nv + '" class="gv">' + esc_(govIso2dmy_(cfg.date)) + '</td></tr>';
    h += '<tr><td colspan="2" class="gr">વિસ્તાર</td><td colspan="' + nv + '" class="gv">' + esc_(govAreaText_(cfg)) + '</td></tr>';
    h += '<tr><th colspan="2">કામગીરીની વિગત</th>' + b.cols.map(function (c) {
      return '<th>' + esc_(c.label) + '<span class="gs">' + esc_(govRangeText_(c)) + '</span></th>';
    }).join('') + '</tr>';


    if (b.rows.length === 0) {
      h += '<tr><td colspan="' + span + '">No field selected (or all rows are zero).</td></tr>';
    }
    b.rows.forEach(function (x, i) {
      const r = x.r;
      h += '<tr>';
      if (!r.g) {
        h += '<td colspan="2" class="gl">' + r.t + '</td>';
      } else {
        if (i === 0 || b.rows[i - 1].r.g !== r.g) {
          let n = 0;
          for (let j = i; j < b.rows.length && b.rows[j].r.g === r.g; j++) n++;
          h += '<td rowspan="' + n + '" class="gl">' + r.g + '</td>';
        }
        h += '<td class="gl">' + r.t + '</td>';
      }
      x.vals.forEach(function (v) { h += '<td class="gn">' + v + '</td>'; });
      h += '</tr>';
    });
    h += '</table>';
    return h;
  }


  function govCsv_(res, cfg) {
    const b = govBuild_(res, cfg);
    const q = function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; };
    const lines = [];
    lines.push(q('રાજકોટ મહાનગરપાલિકા – વાહકજન્ય રોગ નિયંત્રણ કાર્યક્રમ'));
    lines.push([q('રિપોર્ટની તારીખ'), q(govIso2dmy_(todayStr_()))].join(','));
    lines.push([q('કરેલ કામગીરીની તારીખ'), q(govIso2dmy_(cfg.date))].join(','));
    lines.push([q('વિસ્તાર'), q(govAreaText_(cfg))].join(','));
    lines.push([q('કામગીરીની વિગત')].concat(b.cols.map(function (c) { return q(c.label + ' (' + govRangeText_(c) + ')'); })).join(','));
    b.rows.forEach(function (x) {
      const path = x.r.g ? x.r.g + ' - ' + x.r.t : x.r.t;
      lines.push([q(path)].concat(x.vals).join(','));
    });
    return lines.join('\r\n');
  }


  function govRender_() {
    const box = document.getElementById('govOut');
    const res = window.govResult_;
    if (!box || !res) return;
    const cfg = window.govCfg_;
    let h = '';
    if (res.failed > 0) {
      h += '<div class="error-box">' + res.failed + ' day(s) could not be loaded, so the numbers may be incomplete. Press "Create Report" to try again.</div>';
    }
    h += '<div class="gov-wrap report-desktop" id="govWrap">' + govTableHtml_(res, cfg) + '</div>';
    box.innerHTML = h;
  }


  function govBack_() {
    window.govRun_ = (window.govRun_ || 0) + 1;
    const first = document.querySelector('#mainnav button');
    if (first && typeof setActiveNav === 'function') setActiveNav(first);
    if (window.adminZones) renderAdminDashboard(window.adminZones);
    else loadAdminDashboard();
  }


  function govPrint_() {
    const el = document.getElementById('govWrap');
    if (!el) { alert('Please create the report first.'); return; }
    const w = window.open('', '_blank');
    if (!w) { alert('Please allow pop-ups to print.'); return; }
    w.document.write('<html><head><meta charset="utf-8"><title>Report</title><style>' + GOV_CSS_ +
      '@page{size:landscape;margin:10mm;}body{font-family:Arial,sans-serif;margin:0;}</style></head><body>' +
      el.innerHTML + '</body></html>');
    w.document.close();
    w.focus();
    setTimeout(function () { w.print(); }, 300);
  }


  function govDownload_() {
    const res = window.govResult_;
    if (!res) { alert('Please create the report first.'); return; }
    const blob = new Blob(['\ufeff' + govCsv_(res, window.govCfg_)], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'rmc_report_' + window.govCfg_.date + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

;
// ===== adminmasterdata =====

  function showAdminMasterData() {
    const app = document.getElementById('app');

    let html = '<div class="card">';
    html += '  <div class="app-title">Master Data Management</div>';
    html += '  <p>Add new records below. To edit or deactivate an existing record, use the Google Sheet directly for now.</p>';
    html += '</div>';

    html += '<div class="card">';
    html += '  <div class="label">Add Employee</div>';
    html += '  <input type="text" id="mdEmpName" placeholder="Full Name">';
    html += '  <input type="text" id="mdEmpPin" placeholder="4-6 digit PIN" inputmode="numeric">';
    html += '  <input type="text" id="mdEmpGmail" placeholder="Gmail (optional, for records only)">';
    html += '  <input type="text" id="mdEmpMobile" placeholder="Mobile (optional)">';
    html += '  <input type="text" id="mdEmpDesignation" placeholder="Designation">';
    html += '  <select id="mdEmpRole">';
    ['ASHA', 'MPHW', 'FW', 'VCT', 'SUPERVISOR', 'INSPECTOR', 'ADMIN'].forEach(function (r) {
      html += '<option value="' + r + '">' + r + '</option>';
    });
    html += '  </select>';
    html += '  <input type="text" id="mdEmpWard" placeholder="Ward (e.g. 01)">';
    html += '  <input type="text" id="mdEmpSupervisorId" placeholder="Supervisor Employee ID (optional)">';
    html += '  <input type="text" id="mdEmpInspectorId" placeholder="Malaria Inspector Employee ID (optional)">';
    html += '  <button onclick="submitAddEmployee()">ADD EMPLOYEE</button>';
    html += '</div>';

    html += '<div class="card">';
    html += '  <div class="label">Add Ward</div>';
    html += '  <input type="text" id="mdWardNo" placeholder="Ward No. (e.g. 02)">';
    html += '  <input type="text" id="mdWardName" placeholder="Ward Name">';
    html += '  <input type="text" id="mdWardInspectorId" placeholder="Malaria Inspector Employee ID (optional)">';
    html += '  <button onclick="submitAddWard()">ADD WARD</button>';
    html += '</div>';

    html += '<div class="card">';
    html += '  <div class="label">Add Area</div>';
    html += '  <input type="text" id="mdAreaName" placeholder="Area Name">';
    html += '  <input type="text" id="mdAreaWard" placeholder="Ward (e.g. 01)">';
    html += '  <input type="text" id="mdAreaZone" placeholder="Zone (optional)">';
    html += '  <button onclick="submitAddArea()">ADD AREA</button>';
    html += '</div>';

    html += '<div class="card">';
    html += '  <div class="label">Add Activity</div>';
    html += '  <input type="text" id="mdActName" placeholder="Activity Name">';
    html += '  <input type="text" id="mdActGujarati" placeholder="Gujarati Display Name (optional)">';
    html += '  <input type="text" id="mdActCategory" placeholder="Category (optional)">';
    html += '  <input type="number" id="mdActSortOrder" placeholder="Sort Order (optional)">';
    html += '  <button onclick="submitAddActivity()">ADD ACTIVITY</button>';
    html += '  <p style="font-size:13px; color:#666;">After adding, also add a ROLE_ACTIVITY row for each role that should see this activity — that step still needs the Sheet directly.</p>';
    html += '</div>';

    html += '<div class="card"><button onclick="loadAdminDashboard()" style="background:#757575;">Back to Dashboard</button></div>';

    app.innerHTML = html;
  }

  function submitAddEmployee() {
    const payload = {
      name: document.getElementById('mdEmpName').value,
      pin: document.getElementById('mdEmpPin').value,
      gmail: document.getElementById('mdEmpGmail').value,
      mobile: document.getElementById('mdEmpMobile').value,
      designation: document.getElementById('mdEmpDesignation').value,
      role: document.getElementById('mdEmpRole').value,
      ward: document.getElementById('mdEmpWard').value,
      supervisorId: document.getElementById('mdEmpSupervisorId').value,
      inspectorId: document.getElementById('mdEmpInspectorId').value
    };
    google.script.run
      .withSuccessHandler(function (result) { alert(result.message); if (result.success) showAdminMasterData(); })
      .withFailureHandler(function (error) { console.error(error); alert('Something went wrong.'); })
      .addEmployee(window.sessionToken, payload);
  }

  function submitAddWard() {
    const payload = {
      wardNo: document.getElementById('mdWardNo').value,
      wardName: document.getElementById('mdWardName').value,
      inspectorId: document.getElementById('mdWardInspectorId').value
    };
    google.script.run
      .withSuccessHandler(function (result) { alert(result.message); if (result.success) showAdminMasterData(); })
      .withFailureHandler(function (error) { console.error(error); alert('Something went wrong.'); })
      .addWard(window.sessionToken, payload);
  }

  function submitAddArea() {
    const payload = {
      areaName: document.getElementById('mdAreaName').value,
      ward: document.getElementById('mdAreaWard').value,
      zone: document.getElementById('mdAreaZone').value
    };
    google.script.run
      .withSuccessHandler(function (result) { alert(result.message); if (result.success) showAdminMasterData(); })
      .withFailureHandler(function (error) { console.error(error); alert('Something went wrong.'); })
      .addArea(window.sessionToken, payload);
  }

  function submitAddActivity() {
    const payload = {
      activityName: document.getElementById('mdActName').value,
      displayNameGujarati: document.getElementById('mdActGujarati').value,
      category: document.getElementById('mdActCategory').value,
      sortOrder: document.getElementById('mdActSortOrder').value
    };
    google.script.run
      .withSuccessHandler(function (result) { alert(result.message); if (result.success) showAdminMasterData(); })
      .withFailureHandler(function (error) { console.error(error); alert('Something went wrong.'); })
      .addActivity(window.sessionToken, payload);
  }

;
// ===== report =====

  function showDailyReport() {
    const app = document.getElementById('app');
    const todayStr = new Date().toISOString().slice(0, 10);

    let html = '<div class="card">';
    html += '  <div class="app-title">Daily Consolidated Report</div>';
    html += '  <div class="label">Date</div>';
    html += '  <input type="date" id="reportDate" value="' + todayStr + '">';
    html += '  <button onclick="generateReport()">GENERATE REPORT</button>';
    html += '</div>';
    html += '<div id="reportResults"></div>';
    html += '<div class="card"><button onclick="loadAdminDashboard()" style="background:#757575;">Back to Dashboard</button></div>';

    app.innerHTML = html;
  }

  function generateReport() {
    const dateStr = document.getElementById('reportDate').value;
    const resultsDiv = document.getElementById('reportResults');
    resultsDiv.innerHTML = '<div class="card"><p>Loading report...</p></div>';

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { resultsDiv.innerHTML = '<div class="error-box">' + result.message + '</div>'; return; }
        renderReportResults(result);
      })
      .withFailureHandler(function () { resultsDiv.innerHTML = '<div class="error-box">Something went wrong.</div>'; })
      .getDailyReportData(window.sessionToken, dateStr);
  }

  function renderReportResults(data) {
    const resultsDiv = document.getElementById('reportResults');
    let html = '';

    html += '<div class="card">';
    html += '  <div class="label">Activity-wise Totals (' + data.date + ')</div>';
    Object.keys(data.activityTotals).forEach(function (key) {
      const t = data.activityTotals[key];
      html += '<div style="margin-top:8px;"><b>' + key + '</b> — ' + t.count + ' submission(s)</div>';
      Object.keys(t.totals).forEach(function (field) {
        html += '<div style="padding-left:12px; font-size:14px;">' + field + ': ' + t.totals[field] + '</div>';
      });
    });
    html += '</div>';

    html += '<div class="card">';
    html += '  <div class="label">Notices</div>';
    html += '  <div>Residential: ' + data.residentialNoticeCount + '</div>';
    html += '  <div>Commercial: ' + data.commercialNoticeCount + '</div>';
    html += '</div>';

    html += '<div class="card">';
    html += '  <div class="label">Administrative Charge</div>';
    html += '  <div>Cases: ' + data.totalChargeCases + '</div>';
    html += '  <div>Total Amount: ' + data.totalChargeAmount + '</div>';
    html += '</div>';

    html += '<div class="card">';
    html += '  <div class="label">Employee-wise Status</div>';
    data.employeeSummary.forEach(function (e) {
      const dot = (e.status === 'COMPLETE' || e.status === 'N/A') ? '🟢' : '🔴';
      html += '<div style="display:flex; justify-content:space-between; padding:4px 0;"><span>' + e.name + ' (' + e.role + ', Ward ' + e.ward + ')</span><span>' + dot + '</span></div>';
    });
    html += '</div>';

    html += '<div class="card">';
    html += '  <button onclick="exportReport()">EXPORT TO SHEET</button>';
    html += '  <p style="font-size:13px; color:#666;">Creates/updates a formatted tab in the spreadsheet. From there, use the Sheet\'s File → Download menu for a PDF or Excel copy — no extra steps needed here.</p>';
    html += '</div>';

    resultsDiv.innerHTML = html;
  }

  function exportReport() {
    const dateStr = document.getElementById('reportDate').value;
    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { alert(result.message); return; }
        alert(result.message);
      })
      .withFailureHandler(function () { alert('Something went wrong.'); })
      .exportReportToSheet(window.sessionToken, dateStr);
  }

;
// ===== auditlog =====

  function showAuditLog() {
    const app = document.getElementById('app');

    let html = '<div class="card">';
    html += '  <div class="app-title">Audit Log</div>';
    html += '  <div class="label">Date (optional)</div>';
    html += '  <input type="date" id="alDate">';
    html += '  <div class="label">Employee ID (optional)</div>';
    html += '  <input type="text" id="alUserId" placeholder="e.g. EMP-0002">';
    html += '  <div class="label">Action (optional)</div>';
    html += '  <input type="text" id="alAction" placeholder="e.g. SUPERVISOR_LOCK">';
    html += '  <div class="label">Module (optional)</div>';
    html += '  <input type="text" id="alModule" placeholder="e.g. INTRADOMESTIC">';
    html += '  <button onclick="loadAuditLog()">SEARCH</button>';
    html += '</div>';
    html += '<div id="auditResults"></div>';
    html += '<div class="card"><button onclick="loadAdminDashboard()" style="background:#757575;">Back to Dashboard</button></div>';

    app.innerHTML = html;
  }

  function loadAuditLog() {
    const filters = {
      date: document.getElementById('alDate').value,
      userId: document.getElementById('alUserId').value,
      action: document.getElementById('alAction').value,
      module: document.getElementById('alModule').value
    };
    const resultsDiv = document.getElementById('auditResults');
    resultsDiv.innerHTML = '<div class="card"><p>Loading...</p></div>';

    google.script.run
      .withSuccessHandler(function (result) {
        if (!result.success) { resultsDiv.innerHTML = '<div class="error-box">' + result.message + '</div>'; return; }
        renderAuditResults(result);
      })
      .withFailureHandler(function () { resultsDiv.innerHTML = '<div class="error-box">Something went wrong.</div>'; })
      .getAuditLogEntries(window.sessionToken, filters);
  }

  function renderAuditResults(result) {
    const resultsDiv = document.getElementById('auditResults');
    let html = '<div class="card">';
    html += '  <div class="label">' + result.totalMatched + ' matching entr' + (result.totalMatched === 1 ? 'y' : 'ies') + (result.totalMatched > 200 ? ' (showing latest 200)' : '') + '</div>';

    result.entries.forEach(function (e) {
      const ts = e.Timestamp instanceof Date ? e.Timestamp : new Date(e.Timestamp);
      html += '<div style="border-bottom:1px solid #eee; padding:8px 0;">';
      html += '<div style="font-size:13px; color:#666;">' + ts.toLocaleString() + '</div>';
      html += '<div><b>' + e.Action + '</b> — ' + e.User_Name + ' (' + e.Role + ')</div>';
      html += '<div style="font-size:13px;">Module: ' + e.Module + ' | Record: ' + e.Record_ID + '</div>';
      if (e.Old_Value || e.New_Value) {
        html += '<div style="font-size:12px; color:#555; word-break:break-all;">Old: ' + e.Old_Value + '</div>';
        html += '<div style="font-size:12px; color:#555; word-break:break-all;">New: ' + e.New_Value + '</div>';
      }
      html += '</div>';
    });
    if (result.entries.length === 0) html += '<p>No matching entries.</p>';
    html += '</div>';

    resultsDiv.innerHTML = html;
  }

;
// ===== rmcvssimport =====

// Placeholder: the RMC-VSS import screen is not part of the supplied source.
// Notice/penalty import now happens through the Premises Survey module.

;
// ===== compat =====

// Used by the older per-activity forms (intradomestic.html etc.) and inspector.html
const NON_NUMERIC_FIELDS_ = ['Remarks', 'Notice_Category', 'Water_Body', 'Fish_Release_Location', 'Fish_Type'];

function backToDashboard() {
  if (window.currentUser) loadDashboardForRole(window.currentUser.Role);
  else showLoginForm();
}

;
// ===== language =====

(function () {
  'use strict';
  var STORE = 'dvcrs_lang';
  var DICT = window.DVCRS_GU.dict;
  var LOWER = {};
  Object.keys(DICT).forEach(function (k) { LOWER[k.replace(/\s+/g, ' ').trim().toLowerCase()] = DICT[k]; });


  function look(s) {
    if (Object.prototype.hasOwnProperty.call(DICT, s)) return DICT[s];
    var l = LOWER[s.toLowerCase()];
    return l === undefined ? null : l;
  }
  function L(s) { var r = look(s); return r === null ? s : r; }   // translate a known word, else keep it


  // ----- sentences that contain names or numbers -----
  var P = [];
  function add(re, out) { P.push([re, out]); }
  window.DVCRS_GU.patterns(add, L, trMsg);


  function trCore(s) {
    var r = look(s);
    if (r !== null) return r;
    for (var i = 0; i < P.length; i++) {
      var m = P[i][0].exec(s);
      if (m) return typeof P[i][1] === 'function' ? P[i][1](m) : s.replace(P[i][0], P[i][1]);
    }
    return null;
  }


  // Translates one piece of text. Returns null when there is nothing to translate.
  function tr(raw) {
    if (!raw) return null;
    raw = String(raw);
    var lead = raw.match(/^\s*/)[0], trail = raw.match(/\s*$/)[0];
    var s = raw.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s || !/[A-Za-z]/.test(s)) return null;
    var out = trCore(s), m, inner;
    if (out === null && (m = s.match(/^([^A-Za-z0-9\u0A80-\u0AFF("']+)(.+)$/))) {      // leading symbols / emoji
      inner = trCore(m[2].trim());
      if (inner !== null) out = m[1] + inner;
    }
    if (out === null && (m = s.match(/^(.*?)(\s*[:*.…]+)$/))) {                           // trailing : * .
      inner = trCore(m[1]);
      if (inner !== null) out = inner + m[2];
    }
    if (out === null) {                                                                    // "a · b" and "a → b"
      var sep = s.indexOf(' · ') !== -1 ? ' · ' : (s.indexOf(' → ') !== -1 ? ' → ' : null);
      if (sep) {
        var any = false;
        var parts = s.split(sep).map(function (p) { var t = tr(p); if (t !== null) any = true; return t === null ? p : t; });
        if (any) out = parts.join(sep);
      }
    }
    return out === null ? null : lead + out + trail;
  }
  function trMsg(m) { var o = tr(m); return o === null ? m : o; }


  var api = { tr: tr, trMsg: trMsg, dict: DICT };
  if (typeof window !== 'undefined') window.RMC_I18N = api;
  if (typeof document === 'undefined' || !document.querySelector) return;


  // ===================== page behaviour =====================
  var lang = 'en';
  var origText = new WeakMap();   // text node -> { en, gu }
  var origAttr = new WeakMap();   // element -> { attr: { en, gu } }
  var ATTRS = ['placeholder', 'title', 'aria-label'];
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1, CODE: 1, PRE: 1 };


  function inToggle(node) {
    for (var p = node; p; p = p.parentNode) { if (p.classList && p.classList.contains('lang-toggle')) return true; }
    return false;
  }
  function doText(n) {
    var p = n.parentNode;
    if (!p || SKIP[p.nodeName] || inToggle(p)) return;
    var cur = n.nodeValue, known = origText.get(n);
    if (known && known.gu === cur) return;
    var out = tr(cur);
    if (out !== null && out !== cur) { origText.set(n, { en: cur, gu: out }); n.nodeValue = out; }
  }
  function doAttrs(el) {
    if (!el.getAttribute || inToggle(el)) return;
    ATTRS.forEach(function (a) {
      var cur = el.getAttribute(a);
      if (!cur) return;
      var rec = origAttr.get(el) || {};
      if (rec[a] && rec[a].gu === cur) return;
      var out = tr(cur);
      if (out !== null && out !== cur) { rec[a] = { en: cur, gu: out }; origAttr.set(el, rec); el.setAttribute(a, out); }
    });
  }
  function translateTree(root) {
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1) return;
    doAttrs(root);
    var w = document.createTreeWalker(root, 5 /* text + element */, null, false), n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) doText(n); else doAttrs(n); }
  }
  function restoreTree(root) {
    var w = document.createTreeWalker(root, 5, null, false), n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) {
        var o = origText.get(n);
        if (o && n.nodeValue === o.gu) n.nodeValue = o.en;
      } else {
        var rec = origAttr.get(n);
        if (rec) Object.keys(rec).forEach(function (a) { if (n.getAttribute(a) === rec[a].gu) n.setAttribute(a, rec[a].en); });
      }
    }
  }


  var observer = null;
  function observe() { if (observer) observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS }); }


  function mkToggle(id) {
    var b = document.createElement('button');
    b.type = 'button'; b.id = id; b.className = 'lang-toggle';
    b.onclick = function () { setLang(lang === 'gu' ? 'en' : 'gu'); };
    b.textContent = lang === 'gu' ? 'English' : 'ગુજરાતી';
    return b;
  }
  function pinLabel() { return lang === 'gu' ? trMsg('Change PIN') : 'Change PIN'; }
  function ensureToggles() {
    var box = document.querySelector('#topbar .userbox');
    if (box && !document.getElementById('langBtnTop')) {
      var b = mkToggle('langBtnTop'), lo = box.querySelector('.btn-logout');
      if (lo) box.insertBefore(b, lo); else box.appendChild(b);
    }
    // PC only (hidden on phones by CSS): Change PIN button, placed before the language button
    if (box && !document.getElementById('pinBtnTop')) {
      var pb = document.createElement('button');
      pb.type = 'button'; pb.id = 'pinBtnTop'; pb.className = 'pin-toggle';
      pb.textContent = pinLabel();
      pb.onclick = openPinDialog;
      var lb = document.getElementById('langBtnTop');
      if (lb && lb.parentNode === box) box.insertBefore(pb, lb);
      else {
        var lo2 = box.querySelector('.btn-logout');
        if (lo2) box.insertBefore(pb, lo2); else box.appendChild(pb);
      }
    }
    var cb = document.querySelector('.center-box');
    if (cb && !document.getElementById('langBtnLogin')) {
      var b2 = mkToggle('langBtnLogin'); b2.className = 'lang-toggle lang-toggle-login';
      cb.appendChild(b2);
    }
  }
  function refreshToggles() {
    ['langBtnTop', 'langBtnLogin'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.textContent = lang === 'gu' ? 'English' : 'ગુજરાતી';
    });
    var pbn = document.getElementById('pinBtnTop');
    if (pbn) pbn.textContent = pinLabel();
  }


  // ===================== Change PIN window (PC) =====================
  function closePinDialog() {
    var d = document.getElementById('pinDlg');
    if (d && d.parentNode) d.parentNode.removeChild(d);
  }
  function openPinDialog() {
    if (document.getElementById('pinDlg')) return;
    var ov = document.createElement('div');
    ov.id = 'pinDlg'; ov.className = 'pin-ov';
    ov.innerHTML =
      '<div class="pin-box">' +
        '<h3>Change PIN</h3>' +
        '<label for="pinOld">Current PIN</label>' +
        '<input type="password" id="pinOld" inputmode="numeric" maxlength="6" autocomplete="off">' +
        '<label for="pinNew">New PIN</label>' +
        '<input type="password" id="pinNew" inputmode="numeric" maxlength="6" autocomplete="off">' +
        '<label for="pinNew2">Confirm new PIN</label>' +
        '<input type="password" id="pinNew2" inputmode="numeric" maxlength="6" autocomplete="off">' +
        '<div class="pin-msg" id="pinMsg"></div>' +
        '<div class="pin-actions">' +
          '<button type="button" id="pinCancel">Cancel</button>' +
          '<button type="button" id="pinSave" class="pin-primary">Save</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);

    var msg = document.getElementById('pinMsg');
    var saveBtn = document.getElementById('pinSave');
    function say(text, ok) {
      msg.className = 'pin-msg ' + (ok ? 'ok' : 'err');
      msg.textContent = text;
    }
    document.getElementById('pinCancel').onclick = closePinDialog;
    ov.addEventListener('click', function (e) { if (e.target === ov) closePinDialog(); });

    saveBtn.onclick = function () {
      var o = document.getElementById('pinOld').value.trim();
      var n = document.getElementById('pinNew').value.trim();
      var n2 = document.getElementById('pinNew2').value.trim();
      if (!o || !n || !n2) { say('Please fill in all the fields.', false); return; }
      if (!/^[1-9][0-9]{3,5}$/.test(n)) { say('Invalid PIN. It must be 4 to 6 digits and cannot start with 0.', false); return; }
      if (n !== n2) { say('The new PINs do not match.', false); return; }
      if (!(window.google && google.script && google.script.run)) { say('PIN change is not available right now. Please try again.', false); return; }
      saveBtn.disabled = true;
      say('Saving…', true);
      google.script.run
        .withSuccessHandler(function (res) {
          saveBtn.disabled = false;
          if (res && res.success) {
            say('Your PIN was changed.', true);
            setTimeout(closePinDialog, 1600);
          } else {
            say((res && res.message) || 'PIN change is not available right now. Please try again.', false);
          }
        })
        .withFailureHandler(function () {
          saveBtn.disabled = false;
          say('PIN change is not available right now. Please try again.', false);
        })
        .changeMyPin(window.sessionToken, o, n);
    };
    setTimeout(function () { var f = document.getElementById('pinOld'); if (f) f.focus(); }, 50);
  }


  function setLang(l) {
    lang = l;
    try { localStorage.setItem(STORE, l); } catch (e) {}
    if (observer) observer.disconnect();
    document.documentElement.lang = l === 'gu' ? 'gu' : 'en';
    document.body.classList.toggle('lang-gu', l === 'gu');
    ensureToggles();
    if (l === 'gu') translateTree(document.body); else restoreTree(document.body);
    refreshToggles();
    observe();
  }


  var _confirm = window.confirm, _prompt = window.prompt;
  window.confirm = function (m) { return _confirm.call(window, lang === 'gu' ? trMsg(m) : m); };
  window.prompt = function (m, d) { return _prompt.call(window, lang === 'gu' ? trMsg(m) : m, d); };


  // ===================== bridge for the phone design (mobile.html) =====================
  window.rmcSetLanguage = function (l) {
    var v = String(l || '').toLowerCase();
    setLang(v === 'gu' || v.indexOf('guj') === 0 || l === 'ગુજરાતી' ? 'gu' : 'en');
  };
  window.rmcGetLanguage = function () { return lang; };
  window.rmcTranslate = function (s) { return lang === 'gu' ? trMsg(s) : s; };


  function start() {
    observer = new MutationObserver(function (muts) {
      if (observer) observer.disconnect();
      try {
        ensureToggles();
        if (lang === 'gu') {
          muts.forEach(function (m) {
            if (m.type === 'childList') { for (var i = 0; i < m.addedNodes.length; i++) translateTree(m.addedNodes[i]); }
            else if (m.type === 'characterData') doText(m.target);
            else if (m.type === 'attributes') doAttrs(m.target);
          });
        }
      } finally { observe(); }
    });
    var saved = 'en';
    try { saved = localStorage.getItem(STORE) || 'gu'; } catch (e) {}
    setLang(saved === 'gu' ? 'gu' : 'en');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();



;
// ===== mobile =====

(function () {
  'use strict';
  if (window.__rmcMobile) return;
  window.__rmcMobile = true;

  var mq = window.matchMedia('(max-width:900px)');
  function $(id) { return document.getElementById(id); }
  function tr(s) {
    try {
      if (typeof window.rmcTranslate === 'function') {
        var r = window.rmcTranslate(s);
        if (typeof r === 'string' && r) return r;
      }
    } catch (e) {}
    return s;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function txt(el) { return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : ''; }
  function debounce(fn, ms) { var t; return function () { clearTimeout(t); t = setTimeout(fn, ms); }; }
  function toArr(x) { return Array.prototype.slice.call(x); }
  function toast(m) {
    if (typeof window.showToast === 'function') { window.showToast(m, 'success'); } else { alert(m); }
  }
  function token() { return window.sessionToken || window.SESSION_TOKEN || window.token || ''; }

  /* ---------- role colour ---------- */
  function detectRole() {
    var meta = txt($('tbMeta'));
    var m = meta.toUpperCase().match(/\b(ASHA|MPHW|SUPERVISOR|INSPECTOR|ADMIN|VCT|FW)\b/);
    var r = m ? m[1] : (/આશા/.test(meta) ? 'ASHA' : '');
    if (r) document.body.setAttribute('data-role', r);
  }

  /* ---------- sheets and popup ---------- */
  var sheetEl = null;
  function closeSheet() {
    if (sheetEl) { sheetEl.remove(); sheetEl = null; document.body.style.overflow = ''; }
  }
  function closePop() {
    var a = $('rmcPop'), b = $('rmcPopBack');
    if (a) a.remove();
    if (b) b.remove();
  }
  function openSheet(title, bodyHtml, footHtml) {
    closeSheet(); closePop();
    var s = document.createElement('div');
    s.className = 'rmc-sheet';
    s.id = 'rmcSheet';
    s.innerHTML = '<div class="rmc-sh-head"><span>' + esc(tr(title)) + '</span>' +
      '<button type="button" class="rmc-sh-x" data-x="1" aria-label="Close">&#10005;</button></div>' +
      '<div class="rmc-sh-body">' + bodyHtml + '</div>' +
      (footHtml ? '<div class="rmc-sh-foot">' + footHtml + '</div>' : '');
    document.body.appendChild(s);
    document.body.style.overflow = 'hidden';
    sheetEl = s;
    s.querySelector('[data-x]').addEventListener('click', closeSheet);
    return s;
  }
  function row(act, ic, ct, label) {
    return '<button type="button" class="rmc-row" data-act="' + act + '"><span class="ic" style="--ct:' + ct + '">' + ic +
      '</span><span class="tx">' + esc(tr(label)) + '</span><span class="ch">&rsaquo;</span></button>';
  }
  function openPop() {
    closePop();
    var back = document.createElement('div');
    back.id = 'rmcPopBack';
    var pop = document.createElement('div');
    pop.id = 'rmcPop';
    pop.innerHTML = '<div class="who"><b>' + esc(txt($('tbName'))) + '</b><span>' + esc(txt($('tbMeta'))) + '</span></div>' +
      row('lang', '&#127760;', '#e3f0fc', 'Language') +
      row('pin', '&#128273;', '#fff1dc', 'Change PIN') +
      row('out', '&#128682;', '#fde8e8', 'Log out');
    document.body.appendChild(back);
    document.body.appendChild(pop);
    back.addEventListener('click', closePop);
    pop.addEventListener('click', function (e) {
      var r = e.target.closest('[data-act]');
      if (!r) return;
      var a = r.getAttribute('data-act');
      closePop();
      if (a === 'lang') openLang();
      else if (a === 'pin') openPin();
      else if (a === 'out' && typeof window.logoutUser === 'function') window.logoutUser();
    });
  }

  /* ---------- language ---------- */
  function curLang() {
    var v = '';
    try { v = localStorage.getItem('dvcrs_lang') || ''; } catch (e) {}
    return /gu/i.test(v) ? 'gu' : 'en';
  }
  function langRow(code, label, on) {
    return '<button type="button" class="rmc-row' + (on ? ' sel' : '') + '" data-lang="' + code + '"><span class="ic">' +
      (code === 'gu' ? '&#2693;' : 'A') + '</span><span class="tx">' + label + '</span>' +
      (on ? '<span class="ch">&#10003;</span>' : '') + '</button>';
  }
  function openLang() {
    var c = curLang();
    var s = openSheet('Choose language', langRow('en', 'English', c === 'en') + langRow('gu', '&#2711;&#2753;&#2716;&#2736;&#2750;&#2724;&#2752;', c === 'gu'));
    s.addEventListener('click', function (e) {
      var r = e.target.closest('[data-lang]');
      if (r) pickLang(r.getAttribute('data-lang'));
    });
  }
  function pickLang(code) {
    try { if (typeof window.setLang === 'function') window.setLang(code); } catch (e) {}
    if (curLang() !== code) {
      var b = $('langBtnTop');
      if (b) b.click();
    }
    closeSheet();
    setTimeout(sync, 200);
  }

  /* ---------- change PIN ---------- */
  function field(id, label, ac) {
    return '<div class="rmc-field"><label>' + esc(tr(label)) + '</label><input type="password" id="' + id +
      '" inputmode="numeric" maxlength="6" autocomplete="' + ac + '"></div>';
  }
  function openPin() {
    var body = field('rmcPin0', 'Current PIN', 'current-password') +
      field('rmcPin1', 'New PIN', 'new-password') +
      field('rmcPin2', 'Confirm new PIN', 'new-password') +
      '<div class="rmc-err" id="rmcPinErr"></div>';
    var foot = '<button type="button" class="rmc-b-sec" id="rmcPinCancel">' + esc(tr('Cancel')) + '</button>' +
      '<button type="button" class="rmc-b-pri" id="rmcPinSave">' + esc(tr('Save')) + '</button>';
    openSheet('Change PIN', body, foot);
    $('rmcPinCancel').addEventListener('click', closeSheet);
    $('rmcPinSave').addEventListener('click', savePin);
  }
  function savePin() {
    var o = $('rmcPin0').value.trim(), n = $('rmcPin1').value.trim(), c = $('rmcPin2').value.trim();
    var err = $('rmcPinErr'), btn = $('rmcPinSave');
    function fail(m) { err.textContent = tr(m); }
    if (!o) { fail('Enter your current PIN.'); return; }
    if (!/^[1-9][0-9]{3,5}$/.test(n)) { fail('New PIN must be 4 to 6 digits and cannot start with 0.'); return; }
    if (n !== c) { fail('New PIN and confirm PIN do not match.'); return; }
    if (!window.google || !google.script || !google.script.run) { fail('Cannot reach the server.'); return; }
    btn.disabled = true;
    err.textContent = '';
    google.script.run
      .withSuccessHandler(function (res) {
        btn.disabled = false;
        if (res && res.success) { closeSheet(); toast(tr(res.message || 'PIN changed.')); }
        else { fail((res && res.message) || 'Could not change PIN.'); }
      })
      .withFailureHandler(function () {
        btn.disabled = false;
        fail('Something went wrong. Please try again.');
      })
      .changeMyPin(token(), o, n);
  }

  /* ---------- bottom tab bar ---------- */
  var NAVS = [
    { re: /dash|home/i, ic: '&#127968;', c: '#1565c0', ct: '#e3f0fc' },
    { re: /team|worker|people|staff|employee/i, ic: '&#128101;', c: '#3949ab', ct: '#e8eaf6' },
    { re: /fill|entry|enter/i, ic: '&#128221;', c: '#2e7d32', ct: '#e6f4e7' },
    { re: /generate|report|summary/i, ic: '&#128202;', c: '#6a3fa0', ct: '#efe7f8' },
    { re: /area|ward|location/i, ic: '&#128205;', c: '#ef6c00', ct: '#fff1dc' },
    { re: /audit|log/i, ic: '&#129534;', c: '#455a64', ct: '#e8edf0' },
    { re: /admin|master|setup|setting/i, ic: '&#9881;&#65039;', c: '#455a64', ct: '#e8edf0' },
    { re: /society|premises|commercial|notice|charge/i, ic: '&#127970;', c: '#ad1457', ct: '#fce4ec' }
  ];
  var FALL = [
    { ic: '&#127968;', c: '#1565c0', ct: '#e3f0fc' },
    { ic: '&#128221;', c: '#2e7d32', ct: '#e6f4e7' },
    { ic: '&#128202;', c: '#6a3fa0', ct: '#efe7f8' },
    { ic: '&#128205;', c: '#ef6c00', ct: '#fff1dc' }
  ];
  var clickedIdx = 0;

  function navButtons() {
    var n = $('mainnav');
    return n ? toArr(n.querySelectorAll('button')) : [];
  }
  function isActive(b) {
    var c = b.classList;
    return c.contains('active') || c.contains('on') || c.contains('selected') || c.contains('current') ||
      b.getAttribute('aria-current') === 'page' || b.getAttribute('aria-selected') === 'true';
  }
  function styleFor(b, i) {
    var key = (b.getAttribute('onclick') || '') + ' ' + (b.getAttribute('data-action') || '') + ' ' + txt(b);
    for (var k = 0; k < NAVS.length; k++) { if (NAVS[k].re.test(key)) return NAVS[k]; }
    return FALL[i % FALL.length];
  }
  function tabHtml(label, s, on, attr) {
    return '<button type="button" class="rmc-tab' + (on ? ' on' : '') + '" ' + attr +
      ' style="--c:' + s.c + ';--ct:' + s.ct + '"><span class="ic">' + s.ic + '</span><span class="lb">' + esc(label) + '</span></button>';
  }
  function buildTabs() {
    var bar = $('rmcTabbar');
    if (!bar) {
      bar = document.createElement('nav');
      bar.id = 'rmcTabbar';
      document.body.appendChild(bar);
    }
    var nav = $('mainnav'), top = $('topbar'), btns = navButtons();
    var ok = mq.matches && btns.length > 0 && nav && nav.style.display !== 'none' && top && top.style.display !== 'none';
    document.body.classList.toggle('rmc-tabs', !!ok);
    if (!ok) {
      if (bar.__h !== '') { bar.innerHTML = ''; bar.__h = ''; }
      return;
    }
    var detected = btns.some(isActive);
    var h = '', moreOn = false;
    btns.forEach(function (b, i) {
      var on = detected ? isActive(b) : i === clickedIdx;
      if (i >= 4 && on) moreOn = true;
      if (btns.length <= 4 || i < 4) {
        h += tabHtml(tr(txt(b)), styleFor(b, i), on, 'data-i="' + i + '"');
      }
    });
    if (btns.length > 4) {
      h += tabHtml(tr('More'), { ic: '&#9776;', c: '#455a64', ct: '#e8edf0' }, moreOn, 'data-more="1"');
    }
    if (bar.__h !== h) { bar.innerHTML = h; bar.__h = h; }
  }
  function openMore() {
    var html = '';
    navButtons().forEach(function (b, i) {
      if (i < 4) return;
      var s = styleFor(b, i);
      html += '<button type="button" class="rmc-row" data-i="' + i + '"><span class="ic" style="--ct:' + s.ct + '">' + s.ic +
        '</span><span class="tx">' + esc(tr(txt(b))) + '</span><span class="ch">&rsaquo;</span></button>';
    });
    var sh = openSheet('More', html);
    sh.querySelector('.rmc-sh-body').addEventListener('click', function (e) {
      var r = e.target.closest('[data-i]');
      if (!r) return;
      var i = +r.getAttribute('data-i'), b = navButtons()[i];
      closeSheet();
      if (b) { clickedIdx = i; b.click(); setTimeout(buildTabs, 80); }
    });
  }
  function setTabH() {
    var bar = $('rmcTabbar');
    var h = (document.body.classList.contains('rmc-tabs') && mq.matches && bar) ? bar.offsetHeight : 0;
    document.documentElement.style.setProperty('--rmc-tabh', h + 'px');
  }

  /* ---------- pinned buttons ---------- */
  function pinButtons() {
    var els = ['tmAddWorkerBtn', 'tmSaveAct'].map($).filter(function (e) { return e && !e.closest('.er-actions'); });
    if (!els.length) return;
    var w = document.createElement('div');
    w.className = 'er-actions rmc-autopin';
    els[0].parentNode.insertBefore(w, els[0]);
    els.forEach(function (e) { w.appendChild(e); });
  }

  /* ---------- tables -> cards ---------- */
  function convertTables() {
    var app = $('app');
    if (!app) return;
    toArr(app.querySelectorAll('.rmc-cards')).forEach(function (c) {
      var n = c.nextElementSibling;
      if (!n || !n.classList.contains('rmc-orig')) c.remove();
    });
    toArr(app.querySelectorAll('table')).forEach(function (t) {
      if (t.closest('.rmc-cards,.report-desktop,.rmc-sheet')) return;
      var sig = t.innerHTML;
      if (t.__rmcSig === sig) return;
      if (t.__rmcDone) {
        var prev = t.previousElementSibling;
        if (prev && prev.classList.contains('rmc-cards')) prev.remove();
        t.classList.remove('rmc-orig');
      }
      t.__rmcSig = sig;
      t.__rmcDone = true;

      var rows = toArr(t.rows);
      var hr = (t.tHead && t.tHead.rows[0]) ? t.tHead.rows[0] : null;
      if (!hr && rows.length && rows[0].querySelector('th') && !rows[0].querySelector('td')) hr = rows[0];
      var heads = hr ? toArr(hr.cells).map(txt) : [];
      var body = rows.filter(function (r) { return r !== hr && r.querySelector('td'); });
      var cols = hr ? hr.cells.length : (body[0] ? body[0].cells.length : 0);
      var hasInput = !!t.querySelector('input,select,textarea');
      var hasBtn = !!t.querySelector('button,a.btn');

      if (!body.length || hasInput || (cols <= 2 && !hasBtn)) {
        if (!t.closest('.rmc-scroll,.status-table-wrap')) {
          var sc = document.createElement('div');
          sc.className = 'rmc-scroll';
          t.parentNode.insertBefore(sc, t);
          sc.appendChild(t);
        }
        return;
      }

      var wrap = document.createElement('div');
      wrap.className = 'rmc-cards';
      body.forEach(function (r) {
        var cells = toArr(r.cells);
        var isTotal = !!r.closest('tfoot') || /total/i.test(r.className) || /^\s*(total|કુલ)/i.test(txt(cells[0]));
        var card = document.createElement('div');
        card.className = 'rmc-rc' + (isTotal ? ' total' : '');
        var ttl = document.createElement('div');
        ttl.className = 'rmc-rc-title';
        ttl.innerHTML = cells[0] ? (cells[0].querySelector('button,a.btn') ? esc(txt(cells[0])) : cells[0].innerHTML) : '';
        card.appendChild(ttl);

        var chips = document.createElement('div');
        chips.className = 'rmc-chips';
        var acts = document.createElement('div');
        acts.className = 'rmc-acts';
        cells.forEach(function (c, i) {
          if (i === 0) return;
          var bs = toArr(c.querySelectorAll('button,a.btn'));
          if (bs.length) {
            bs.forEach(function (orig) {
              var cl = orig.cloneNode(true);
              cl.removeAttribute('onclick');
              cl.removeAttribute('id');
              cl.disabled = !!orig.disabled;
              cl.addEventListener('click', function (ev) {
                ev.preventDefault();
                ev.stopPropagation();
                orig.click();
              });
              acts.appendChild(cl);
            });
            return;
          }
          if (!txt(c)) return;
          var chip = document.createElement('span');
          chip.className = 'rmc-chip';
          chip.innerHTML = (heads[i] ? '<span class="k">' + esc(heads[i]) + '</span>' : '') + '<span class="v">' + c.innerHTML + '</span>';
          chips.appendChild(chip);
        });
        if (chips.children.length) card.appendChild(chips);
        if (acts.children.length) card.appendChild(acts);
        wrap.appendChild(card);
      });
      t.parentNode.insertBefore(wrap, t);
      t.classList.add('rmc-orig');
    });
  }

  /* ---------- sideways-scroll check ---------- */
  function desc(el) {
    var c = (typeof el.className === 'string' && el.className.trim()) ? '.' + el.className.trim().split(/\s+/)[0] : '';
    return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + c;
  }
  function overflowList() {
    var W = document.documentElement.clientWidth, out = [];
    toArr(document.querySelectorAll('body *')).forEach(function (el) {
      if (el.closest('#rmcChk')) return;
      var cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      var r = el.getBoundingClientRect();
      if (!r.width && !r.height) return;
      if (r.right > W + 1 || r.left < -1) {
        var p = el.parentElement, clipped = false;
        while (p && p !== document.body) {
          var o = getComputedStyle(p).overflowX;
          if (o === 'auto' || o === 'scroll' || o === 'hidden') { clipped = true; break; }
          p = p.parentElement;
        }
        if (!clipped) out.push(el);
      }
    });
    return out;
  }
  function showChk(ok, list) {
    var b = $('rmcChk');
    if (!b) {
      b = document.createElement('div');
      b.id = 'rmcChk';
      b.addEventListener('click', function () { b.remove(); });
      document.body.appendChild(b);
    }
    b.className = ok ? 'ok' : 'bad';
    b.textContent = ok ? 'OK: no sideways scroll' :
      'Sideways: ' + list.length + ' item(s): ' + list.slice(0, 3).map(desc).join(', ');
  }
  window.rmcCheck = function () {
    var list = overflowList();
    var ok = list.length === 0;
    console.log('rmcCheck', ok ? 'OK' : 'PROBLEM', list.map(desc));
    showChk(ok, list);
    return { ok: ok, offenders: list.map(desc) };
  };
  function checkOn() {
    try { return localStorage.getItem('dvcrs_check') === '1'; } catch (e) { return false; }
  }
  var scheduleCheck = debounce(function () {
    if (checkOn() && mq.matches) window.rmcCheck();
  }, 700);

  var taps = 0, tapTimer = null;
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    if (t.closest('#tbAvatar')) {
      if (!mq.matches) return;
      e.preventDefault();
      if ($('rmcPop')) closePop(); else openPop();
      return;
    }

    var tab = t.closest('.rmc-tab');
    if (tab) {
      closePop();
      if (tab.getAttribute('data-more')) { openMore(); return; }
      var i = +tab.getAttribute('data-i'), b = navButtons()[i];
      if (b) { clickedIdx = i; b.click(); setTimeout(buildTabs, 80); }
      return;
    }

    if (t.closest('.topbar .badge')) {
      taps++;
      clearTimeout(tapTimer);
      tapTimer = setTimeout(function () { taps = 0; }, 2500);
      if (taps >= 5) {
        taps = 0;
        var on = !checkOn();
        try { localStorage.setItem('dvcrs_check', on ? '1' : '0'); } catch (x) {}
        if (on) window.rmcCheck(); else { var c = $('rmcChk'); if (c) c.remove(); }
      }
    }
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closePop(); closeSheet(); }
  });

  /* ---------- keep everything in sync ---------- */
  function sync() {
    detectRole();
    buildTabs();
    if (mq.matches) { pinButtons(); convertTables(); }
    document.body.classList.toggle('rmc-haspin', mq.matches && !!document.querySelector('#app .er-actions'));
    setTabH();
    scheduleCheck();
  }
  var run = debounce(sync, 80);

  function watch(el, opts) { if (el) new MutationObserver(run).observe(el, opts); }
  watch($('app'), { childList: true, subtree: true, characterData: true });
  watch($('mainnav'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
  watch($('topbar'), { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style'] });

  function onMq() {
    if (!mq.matches) { closePop(); closeSheet(); }
    sync();
  }
  if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq);
  window.addEventListener('resize', run);
  window.addEventListener('orientationchange', run);
  window.addEventListener('load', sync);
  sync();
})();
