(function () {
  'use strict';

  const PER_PAGE = 5;
  const state = {
    data: null,
    activeTab: 'preview',
    statusIndex: 0,
    helpCatId: null,
    helpSubcatId: null,
    helpPage: 0,
    protectRoleEnabled: true,
    protectRoleSim: '',
    cmdFilter: 'all',
    cmdSearch: '',
    emojiFormat: 'svg',
    activeFile: 'CleedBot/bot.py',
    antinuke: {
      enabled: true,
      punishment: 'ban',
      denyBotJoins: true,
      modules: {
        mass_kicks: true,
        mass_bans: false,
        webhooks: false,
        emoji_deletes: false,
        channels: false,
        role_deletes: false,
        vanity: false,
      },
      whitelist: ['@SuperX\\C', '@SecondOwner'],
      admins: ['@SecurityLead'],
    },
    pfb: {
      punishment: 'quarantine',
      nightEnabled: true,
      start: '23:00',
      end: '06:00',
      trustedBots: ['CleedBot', 'Carl-bot'],
    },
    rulemaker: {
      antibypass: true,
      selectedCodes: [],
      limits: {},
    },
    permsBuilder: {
      target: '@StaffMember',
      works: ['lock_unlock', 'slowmode'],
      channels: ['#general', 'Moderation (Category)'],
      wholeServer: false,
      in1hr: 5,
      in24hr: 20,
      savedNotice: '',
    },
    myPermsGrants: [
      {
        typeLabel: 'Channel Perms',
        works: ['lock_unlock', 'purge', 'slowmode'],
        channels: ['#general', '#bot-commands'],
        limit1h: 5,
        used1h: 1,
        limit24h: 20,
        used24h: 4,
      },
      {
        typeLabel: 'Role Perms',
        works: ['add', 'remove', 'role_ping'],
        channels: ['Whole Server (All Channels)'],
        limit1h: 3,
        used1h: 0,
        limit24h: 10,
        used24h: 2,
      },
    ],
    memberApprovalStatus: 'pending',
    demoWarnCount: 0,
    feed: [],
  };

  const MODULE_LABELS = [
    ['mass_kicks', 'Mass Kicks'],
    ['mass_bans', 'Mass Bans'],
    ['webhooks', 'Webhooks'],
    ['emoji_deletes', 'Emoji Deletes'],
    ['channels', 'Channels'],
    ['role_deletes', 'Role Deletes'],
    ['vanity', 'Vanity'],
  ];

  const SAMPLE_CHANNELS = [
    '#general',
    '#announcements',
    '#staff-chat',
    '#bot-commands',
    '🎙️ General VC',
    'Moderation (Category)',
  ];

  const QUICK_COMMANDS = [
    { label: '/help', cmd: '/help' },
    { label: '/play', cmd: '/play lofi beats' },
    { label: '/userinfo', cmd: '/userinfo @Member01' },
    { label: '/jail', cmd: '/jail @Member01 Spam' },
    { label: '/hackwin', cmd: '/hackwin @Winner' },
    { label: '/freeanimated', cmd: '/freeanimated list' },
    { label: '/protectrole', cmd: '/protectrole enable' },
    { label: '/antinuke config', cmd: '/antinuke config' },
    { label: '/automod panel', cmd: '/automod panel' },
    { label: '/night schedule', cmd: '/night schedule status' },
    { label: '/masterpanel', cmd: '/masterpanel' },
    { label: '/logging panel', cmd: '/logging panel' },
    { label: '/rulemaker panel', cmd: '/rulemaker panel' },
    { label: '/myperms', cmd: '/myperms' },
    { label: '/setup verify', cmd: '/setup verification' },
    { label: '/setuprole', cmd: '/setuprole' },
  ];

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function em(name, sizeClass = 'ce-inline', fmt = 'svg') {
    return window.CleedEmojis.render(name, sizeClass, fmt);
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
  }

  function nowTime() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function copyText(text, label = 'Copied') {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast(`${label}: ${text}`)).catch(() => showToast('Copy failed'));
    } else {
      showToast(text);
    }
  }

  // ---------- Tab Navigation ----------
  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `tab-${tab}`);
    });
    document.querySelectorAll('.nav-link, .bottom-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------- Rotating 5s Bot Status ----------
  function updateRotatingStatus(step = false) {
    const msgs = state.data?.meta?.statusMessages || ['Create  By  SuperX\\C', '%help'];
    if (step) state.statusIndex = (state.statusIndex + 1) % msgs.length;
    const el = document.getElementById('rotatingStatus');
    if (!el) return;
    el.style.opacity = '0.35';
    setTimeout(() => {
      el.textContent = msgs[state.statusIndex];
      el.style.opacity = '1';
    }, 140);
  }

  // ---------- Discord Feed Renderer ----------
  function getCategories() {
    return state.data?.categories || [];
  }

  function getSubcategories(catId = null) {
    const cats = getCategories();
    if (catId) {
      const cat = cats.find((c) => c.id === catId) || cats[0];
      return cat ? cat.subcategories || [] : [];
    }
    return cats.flatMap((c) => (c.subcategories || []).map((sc) => ({ ...sc, catId: c.id, catName: c.name })));
  }

  function renderHelpEmbed() {
    const cats = getCategories();
    if (!cats.length) return '';

    const activeCat = state.helpCatId ? cats.find((c) => c.id === state.helpCatId) || null : null;
    const subcats = activeCat ? activeCat.subcategories || [] : [];
    const activeMod = activeCat && state.helpSubcatId
      ? subcats.find((s) => s.id === state.helpSubcatId) || null
      : null;

    const catOptions = [
      `<option value="" ${!activeCat ? 'selected' : ''}>Select a category...</option>`,
      ...cats.map((c) => `<option value="${esc(c.id)}" ${activeCat && c.id === activeCat.id ? 'selected' : ''}>${esc(c.name)}</option>`),
    ].join('');

    // Level 1: Home overview (6 categories + clickable module pills)
    if (!activeCat) {
      const totalCmds = cats.reduce(
        (sum, c) => sum + (c.subcategories || []).reduce((s, m) => s + (m.commands || []).length, 0),
        0
      );
      const totalMods = cats.reduce((sum, c) => sum + (c.subcategories || []).length, 0);
      const sections = cats
        .map((c) => {
          const mods = c.subcategories || [];
          const modCount = mods.reduce((s, m) => s + (m.commands || []).length, 0);
          const pills = mods
            .map(
              (m) =>
                `<button type="button" class="hd-pill" data-action="help-open-mod" data-cat="${esc(c.id)}" data-mod="${esc(m.id)}">${esc(m.name)}</button>`
            )
            .join('');
          return `
            <div class="hd-section">
              <div class="hd-section-title">
                <button type="button" class="hd-section-btn" data-action="help-open-cat" data-cat="${esc(c.id)}">
                  ${em(c.emoji || 'cleed_shield')}
                  <span>${esc(c.name)}</span>
                </button>
                <span class="hd-section-count">${mods.length} mod · ${modCount} cmds</span>
              </div>
              <div class="hd-pill-row">${pills}</div>
            </div>`;
        })
        .join('');

      return `
        <div class="bleed-embed" data-embed="help" data-help-level="home">
          <div class="embed-header-row">
            <div>
              <div class="embed-title">${em('cleed_shield')} CleedBot Helpdesk</div>
              <div class="embed-sub">${em('cleed_dot')} Prefix <code>%</code> · ${cats.length} categories · ${totalMods} modules · ${totalCmds} commands</div>
            </div>
            <img src="/assets/images/cleedbot-avatar.jpg" alt="CleedBot icon" class="embed-thumb" referrerpolicy="no-referrer" />
          </div>
          <div>${sections}</div>
          <div class="help-controls">
            <select class="embed-select" data-action="help-cat" aria-label="Select a category">
              ${catOptions}
            </select>
          </div>
          <div class="embed-footer-row">
            <span>Monochrome Helpdesk • By SuperX\\C</span>
            <span>Pick a category or module</span>
          </div>
        </div>
      `;
    }

    const modOptions = [
      `<option value="" ${!activeMod ? 'selected' : ''}>Select a module...</option>`,
      ...subcats.map((m) => `<option value="${esc(m.id)}" ${activeMod && m.id === activeMod.id ? 'selected' : ''}>${esc(m.name)}</option>`),
    ].join('');

    // Level 2: Category overview (list of modules)
    if (!activeMod) {
      const modRows = subcats
        .map(
          (m) => `
          <button type="button" class="hd-mod-row" data-action="help-open-mod" data-cat="${esc(activeCat.id)}" data-mod="${esc(m.id)}">
            <div>
              <div class="hd-mod-name">${esc(m.name)}</div>
              <div class="hd-mod-desc">${esc(m.description || 'Tap to view commands')}</div>
            </div>
            <span class="hd-mod-count">${m.commands.length} cmds →</span>
          </button>`
        )
        .join('');

      return `
        <div class="bleed-embed" data-embed="help" data-help-level="category">
          <div class="embed-header-row">
            <div>
              <div class="embed-title">${em(activeCat.emoji || 'cleed_shield')} ${esc(activeCat.name)}</div>
              <div class="embed-sub">${em('cleed_dot')} ${subcats.length} module(s) · Select a module to browse commands</div>
            </div>
            <img src="/assets/images/cleedbot-avatar.jpg" alt="CleedBot icon" class="embed-thumb" referrerpolicy="no-referrer" />
          </div>
          <div class="hd-mod-list">${modRows}</div>
          <div class="help-controls">
            <select class="embed-select" data-action="help-cat" aria-label="Select a category">
              ${catOptions}
            </select>
            <select class="embed-select" data-action="help-subcat" aria-label="Select a module">
              ${modOptions}
            </select>
          </div>
          <div class="hd-nav-bar">
            <div class="hd-nav-btns">
              <button type="button" class="discord-action-btn" data-action="help-back">Back</button>
              <button type="button" class="discord-action-btn" data-action="help-home">Home</button>
            </div>
            <span class="hd-section-count">Category View</span>
          </div>
        </div>
      `;
    }

    // Level 3: Module commands (5 per page)
    const totalPages = Math.max(1, Math.ceil(activeMod.commands.length / PER_PAGE));
    state.helpPage = Math.max(0, Math.min(state.helpPage, totalPages - 1));
    const slice = activeMod.commands.slice(state.helpPage * PER_PAGE, (state.helpPage + 1) * PER_PAGE);

    const cmdRows = slice
      .map(
        (c) => `
        <div class="help-cmd-item">
          ${em('cleed_arrow')}
          <div><code>${esc(c.cmd)}</code> — ${esc(c.desc)}</div>
        </div>`
      )
      .join('');

    return `
      <div class="bleed-embed" data-embed="help" data-help-level="module">
        <div class="embed-header-row">
          <div>
            <div class="embed-title">${em(activeMod.emoji || activeCat.emoji || 'cleed_shield')} ${esc(activeMod.name)}</div>
            <div class="embed-sub">${em('cleed_dot')} ${esc(activeCat.name)} · Prefix <code>%</code> · ${activeMod.commands.length} commands</div>
          </div>
          <img src="/assets/images/cleedbot-avatar.jpg" alt="CleedBot icon" class="embed-thumb" referrerpolicy="no-referrer" />
        </div>
        <div class="help-cmd-list">${cmdRows}</div>
        <div class="help-controls">
          <select class="embed-select" data-action="help-cat" aria-label="Select a category">
            ${catOptions}
          </select>
          <select class="embed-select" data-action="help-subcat" aria-label="Select a module">
            ${modOptions}
          </select>
        </div>
        <div class="hd-nav-bar">
          <div class="hd-nav-btns">
            <button type="button" class="discord-action-btn" data-action="help-prev" aria-label="Previous page" ${state.helpPage === 0 ? 'disabled' : ''}>◀</button>
            <span class="hd-page-pill">${state.helpPage + 1}/${totalPages}</span>
            <button type="button" class="discord-action-btn" data-action="help-next" aria-label="Next page" ${state.helpPage >= totalPages - 1 ? 'disabled' : ''}>▶</button>
          </div>
          <div class="hd-nav-btns">
            <button type="button" class="discord-action-btn" data-action="help-back">Back</button>
            <button type="button" class="discord-action-btn" data-action="help-home">Home</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderProtectRoleEmbed() {
    const on = Boolean(state.protectRoleEnabled);
    const simHtml = state.protectRoleSim
      ? `<div class="embed-kv-sub" style="margin-top:8px;padding:8px;border:1px solid #E1E4E8;border-radius:6px;background:#F8F9FA">${state.protectRoleSim}</div>`
      : '';
    return `
      <div class="bleed-embed" data-embed="protect-role">
        <div class="embed-header-row">
          <div>
            <div class="embed-title">${em('cleed_role')} Protect Role</div>
            <div class="embed-sub">Independent guard · Zero-tolerance permission protection</div>
          </div>
        </div>
        <div class="embed-kv-row">
          <div>
            <div class="embed-kv-title">${on ? 'Enabled' : 'Disabled'}</div>
            <div class="embed-kv-sub">Adding ANY permission to ANY role triggers instant revert + kick.</div>
          </div>
          <button type="button" class="toggle-btn" data-action="toggle-protect-role" aria-pressed="${on}" aria-label="Toggle Protect Role">
            <span class="toggle-switch" aria-hidden="true"></span>
          </button>
        </div>
        <div class="pager-btns" style="margin-top:8px">
          <button type="button" class="discord-action-btn" data-action="sim-protect-role">Simulate Role Perm Grant</button>
        </div>
        ${simHtml}
      </div>
    `;
  }

  function renderAntinukeConfigEmbed() {
    const togglesHtml = MODULE_LABELS.map(([key, label]) => {
      const isOn = Boolean(state.antinuke.modules[key]);
      return `
        <button type="button" class="mod-toggle" data-action="toggle-module" data-module="${esc(key)}" aria-pressed="${isOn}" aria-label="Toggle ${esc(label)}">
          <span class="toggle-switch" aria-hidden="true"></span>
          <span>${esc(label)}</span>
        </button>`;
    }).join('');

    const selectOpts = MODULE_LABELS.map(([key, label]) => `<option value="${esc(key)}">${esc(label)} (${state.antinuke.modules[key] ? 'On' : 'Off'})</option>`).join('');

    return `
      <div class="bleed-embed" data-embed="antinuke-config">
        <div class="embed-header-row">
          <div>
            <div class="embed-title">${em('cleed_shield')} Antinuke</div>
            <div class="embed-sub">Punishment: <code>${esc(state.antinuke.punishment)}</code> · Status: <strong>${state.antinuke.enabled ? 'Enabled' : 'Disabled'}</strong></div>
          </div>
        </div>

        <div>
          <div class="embed-kv-title" style="margin-bottom:6px">Modules</div>
          <div class="modules-wrap">${togglesHtml}</div>
        </div>

        <select class="embed-select" data-action="select-module" aria-label="Edit an antinuke module">
          <option value="">Edit a module</option>
          ${selectOpts}
        </select>

        <div class="embed-kv-row">
          <div>
            <div class="embed-kv-title">Deny Bot Joins</div>
            <div class="embed-kv-sub">Rule 1: Ban bot + inviter instantly</div>
          </div>
          <button type="button" class="toggle-btn" data-action="toggle-deny-bots" aria-pressed="${state.antinuke.denyBotJoins}" aria-label="Toggle Deny Bot Joins">
            <span class="toggle-switch" aria-hidden="true"></span>
          </button>
        </div>

        <hr class="embed-divider" />

        <div class="embed-kv-row">
          <div>
            <div class="embed-kv-title">Watched Permissions</div>
            <div class="embed-kv-sub">When Granted: Admin, Manage Roles, Ban/Kick<br />When Removed: Role Stripped + Kick</div>
          </div>
        </div>

        <div class="embed-kv-row">
          <div><span class="embed-kv-title">Whitelist:</span> <span class="embed-kv-sub">${state.antinuke.whitelist.length ? `${state.antinuke.whitelist.length} trusted` : 'None'}</span></div>
          <button type="button" class="discord-action-btn" data-action="view-whitelist">View</button>
        </div>

        <div class="embed-kv-row">
          <div><span class="embed-kv-title">Admins:</span> <span class="embed-kv-sub">${state.antinuke.admins.length ? `${state.antinuke.admins.length} assigned` : 'None'}</span></div>
          <button type="button" class="discord-action-btn" data-action="view-admins">View</button>
        </div>

        <div class="embed-kv-row">
          <div><span class="embed-kv-title">Mod Log:</span> <span class="embed-kv-sub">All Modules</span></div>
          <button type="button" class="discord-action-btn" data-action="cycle-punish">Change: ${esc(state.antinuke.punishment)}</button>
        </div>
      </div>
    `;
  }

  function renderPunishmentEmbed() {
    const options = ['kick', 'ban', 'strip_role', 'quarantine', 'warn']
      .map((p) => `<option value="${p}" ${state.antinuke.punishment === p ? 'selected' : ''}>${p.replace('_', ' ')}</option>`)
      .join('');
    return `
      <div class="bleed-embed">
        <div class="embed-title">${em('cleed_ban')} Antinuke Punishment</div>
        <div class="embed-sub">Any manual trigger action applies this punishment immediately: <strong>${esc(state.antinuke.punishment)}</strong>.</div>
        <select class="embed-select" data-action="set-punish" aria-label="Select antinuke punishment">
          ${options}
        </select>
      </div>
    `;
  }

  function renderPfbEmbed() {
    return `
      <div class="bleed-embed">
        <div class="embed-header-row">
          <div>
            <div class="embed-title">${em('cleed_bot')} Panel For Bots (PFB)</div>
            <div class="embed-sub">Hourly (1h) &amp; Daily (24h) limits for all non-trusted bots</div>
          </div>
        </div>
        <div class="embed-kv-row">
          <div>
            <div class="embed-kv-title">Channel Create / Delete</div>
            <div class="embed-kv-sub">Limit: 3 / hr · 10 / 24h</div>
          </div>
          <code>${esc(state.pfb.punishment)}</code>
        </div>
        <div class="embed-kv-row">
          <div>
            <div class="embed-kv-title">Role / Kick / Ban Quotas</div>
            <div class="embed-kv-sub">Roles: 3/10 · Kick/Ban: 2/6</div>
          </div>
          <code>Active</code>
        </div>
        <hr class="embed-divider" />
        <div class="embed-kv-row">
          <div>
            <div class="embed-kv-title">${em('cleed_night')} Night Protect (${esc(state.pfb.start)} → ${esc(state.pfb.end)})</div>
            <div class="embed-kv-sub">Strips perms &amp; quarantines untrusted bots</div>
          </div>
          <button type="button" class="toggle-btn" data-action="toggle-night" aria-pressed="${state.pfb.nightEnabled}" aria-label="Toggle Night Protect">
            <span class="toggle-switch" aria-hidden="true"></span>
          </button>
        </div>
        <div class="embed-kv-row">
          <div class="embed-kv-sub">Trusted Bots: ${esc(state.pfb.trustedBots.join(', '))}</div>
          <button type="button" class="discord-action-btn danger" data-action="brutal-panic">Brutal Panic</button>
        </div>
      </div>
    `;
  }

  function getRuleMakerActions() {
    return state.data?.rulemakerActions || [];
  }

  function getRuleLimit(action) {
    const saved = state.rulemaker.limits[action.code];
    if (saved) return saved;
    return {
      in1hr: Number(action.default1h ?? 2),
      in24hr: Number(action.default24h ?? 6),
    };
  }

  function renderRuleMakerEmbed() {
    const actions = getRuleMakerActions();
    const selectedSet = new Set(state.rulemaker.selectedCodes || []);
    const selectedActions = actions.filter((a) => selectedSet.has(a.code));
    const firstLimit = selectedActions.length ? getRuleLimit(selectedActions[0]) : { in1hr: 2, in24hr: 6 };

    const rowsHtml = actions
      .map((a) => {
        const lim = getRuleLimit(a);
        const isSel = selectedSet.has(a.code);
        return `
          <label class="rulemaker-row selectable ${isSel ? 'selected' : ''}">
            <div class="rulemaker-row-main">
              <input type="checkbox" class="rm-check" data-action="rm-toggle-code" value="${esc(a.code)}" ${isSel ? 'checked' : ''} />
              ${em('cleed_arrow')}
              <span>${esc(a.label)} — code ${esc(a.code)}</span>
            </div>
            <span class="rulemaker-cap">${lim.in1hr}/1h · ${lim.in24hr}/24h</span>
          </label>`;
      })
      .join('');

    const summaryText = selectedActions.length
      ? `${selectedActions.length} selected (${selectedActions.map((a) => a.code).join(', ')})`
      : 'Select 1 or more action(s) above';

    const formHtml = selectedActions.length
      ? `
        <form class="rulemaker-limit-form" data-action="rm-save-limit">
          <div class="rulemaker-form-title">Edit <strong>${selectedActions.length}</strong> action(s): <code>${esc(selectedActions.map((a) => a.code).join(', '))}</code></div>
          <div class="rulemaker-form-grid">
            <label class="rm-field">
              <span>:in1hr: limit</span>
              <input type="number" name="in1hr" min="0" max="999" value="${firstLimit.in1hr}" required />
            </label>
            <label class="rm-field">
              <span>:in24hr: limit</span>
              <input type="number" name="in24hr" min="0" max="9999" value="${firstLimit.in24hr}" required />
            </label>
          </div>
          <div class="pager-btns">
            <button type="submit" class="discord-action-btn primary-accent">Save Limits (${selectedActions.length})</button>
            <button type="button" class="discord-action-btn" data-action="rm-cancel-edit">Clear Selection</button>
          </div>
        </form>`
      : '';

    const antibypassLabel = state.rulemaker.antibypass ? 'ENABLED' : 'DISABLED';
    const antibypassBtnLabel = state.rulemaker.antibypass ? 'Disable Antibypass' : 'Enable Antibypass';

    return `
      <div class="rm-message-stack" data-embed="rulemaker">
        <div class="bleed-embed rulemaker-embed">
          <div class="rulemaker-frame-head">
            <div class="rulemaker-frame-inner">
              ${em('cleed_crown')}
              <span>CleedBot</span>
            </div>
          </div>
          <div class="embed-title">${em('cleed_shield')} Rule Maker for Whitelist user</div>
          <div class="embed-kv-sub">Multi-select enabled — tap one or more rows to edit their <code>:in1hr:</code> and <code>:in24hr:</code> caps together.</div>
          <div class="rulemaker-code-list">${rowsHtml}</div>
          <div class="rulemaker-status-line">Antibypass: <strong>${antibypassLabel}</strong> · <span>${esc(summaryText)}</span></div>
          <div class="embed-footer-row" style="border-top:0;padding-top:2px;">
            <span>${em('cleed_staff')} ${em('cleed_crown')} CleedBot V0.1 · Test Server <code>${esc(state.data?.meta?.testGuildId || '1586741785655509168')}</code></span>
          </div>
        </div>

        ${formHtml}

        <div class="rm-btn-row">
          <button type="button" class="discord-action-btn danger" data-action="rm-reset">Reset all</button>
          <button type="button" class="discord-action-btn" data-action="rm-toggle-antibypass">${antibypassBtnLabel}</button>
        </div>
      </div>
    `;
  }

  function renderPermsChannelEmbed() {
    const workOptions = state.data?.channelWorkOptions || [];
    const pb = state.permsBuilder;

    const workChecks = workOptions
      .map((w) => {
        const checked = pb.works.includes(w.value);
        return `
          <label class="ms-chip ${checked ? 'selected' : ''}">
            <input type="checkbox" data-action="pb-toggle-work" value="${esc(w.value)}" ${checked ? 'checked' : ''} />
            <span>${esc(w.label)}</span>
          </label>`;
      })
      .join('');

    const channelChecks = SAMPLE_CHANNELS.map((ch) => {
      const checked = !pb.wholeServer && pb.channels.includes(ch);
      return `
        <label class="ms-chip ${checked ? 'selected' : ''}">
          <input type="checkbox" data-action="pb-toggle-channel" value="${esc(ch)}" ${checked ? 'checked' : ''} />
          <span>${esc(ch)}</span>
        </label>`;
    }).join('');

    const noticeHtml = pb.savedNotice
      ? `<div class="pb-saved-note">${em('cleed_check')} ${esc(pb.savedNotice)}</div>`
      : '';

    return `
      <div class="rm-message-stack" data-embed="permschannel">
        <div class="bleed-embed rulemaker-embed">
          <div class="embed-header-row">
            <div>
              <div class="embed-title">${em('cleed_channel')} /permschannel Multi-Select Grant</div>
              <div class="embed-sub">Uses Discord's native <code>ChannelSelect</code> picker (fixes <em>"A specified channel ID is invalid"</em>).</div>
            </div>
          </div>
          <div class="embed-kv-sub"><strong>Target User:</strong> <code>${esc(pb.target)}</code> · <strong>Selected Works:</strong> ${pb.works.length} · <strong>Channels:</strong> ${pb.wholeServer ? 'Whole Server' : pb.channels.length}</div>

          <div class="ms-group">
            <div class="ms-label">1. Work(s) — multi-select dropdown</div>
            <div class="ms-grid">${workChecks}</div>
          </div>

          <div class="ms-group">
            <div class="ms-label-row">
              <span class="ms-label">2. Channel(s) / Category — multi-select</span>
              <button type="button" class="text-btn" data-action="pb-toggle-whole">${pb.wholeServer ? 'Pick specific channels' : 'Whole Server'}</button>
            </div>
            <div class="ms-grid">${channelChecks}</div>
          </div>

          <form class="rulemaker-limit-form" data-action="pb-save-grant">
            <div class="rulemaker-form-grid">
              <label class="rm-field">
                <span>:in1hr: limit</span>
                <input type="number" name="in1hr" min="0" max="999" value="${pb.in1hr}" required />
              </label>
              <label class="rm-field">
                <span>:in24hr: limit</span>
                <input type="number" name="in24hr" min="0" max="9999" value="${pb.in24hr}" required />
              </label>
            </div>
            <div class="rm-btn-row">
              <button type="submit" class="discord-action-btn primary-accent">Save Perms Grant</button>
              <button type="button" class="discord-action-btn" data-action="pb-open-myperms">Preview /myperms</button>
            </div>
          </form>
          ${noticeHtml}
        </div>
      </div>
    `;
  }

  function renderMyPermsEmbed() {
    const grants = state.myPermsGrants || [];
    const rows = grants.length
      ? grants
          .map((g) => {
            const rem1 = Math.max(0, g.limit1h - g.used1h);
            const rem24 = Math.max(0, g.limit24h - g.used24h);
            const workStr = g.works.map((w) => `<code>${esc(w)}</code>`).join(' ');
            const chStr = g.channels.map((c) => `<code>${esc(c)}</code>`).join(' ');
            return `
              <div class="myperm-card">
                <div class="myperm-head">
                  <strong>${em('cleed_arrow')} ${esc(g.typeLabel)}</strong>
                  <span class="rulemaker-cap">1h: ${g.used1h}/${g.limit1h} (${rem1} left) · 24h: ${g.used24h}/${g.limit24h} (${rem24} left)</span>
                </div>
                <div class="myperm-meta">Work(s): ${workStr}</div>
                <div class="myperm-meta">Channel(s): ${chStr}</div>
              </div>`;
          })
          .join('')
      : `<div class="embed-kv-sub">No active CleedBot proxy permissions granted yet.</div>`;

    return `
      <div class="bleed-embed rulemaker-embed" data-embed="myperms">
        <div class="embed-header-row">
          <div>
            <div class="embed-title">${em('cleed_staff')} My Perms · /myperms &amp; %myperms</div>
            <div class="embed-sub">Live view of your granted actions, allowed channels, and remaining 1h/24h limits.</div>
          </div>
        </div>
        <div class="myperm-list">${rows}</div>
      </div>
    `;
  }

  function renderMemberApprovalEmbed() {
    const statusText = state.memberApprovalStatus === 'pending'
      ? '24h timeout applied · waiting for Owner approval.'
      : state.memberApprovalStatus === 'approved'
        ? 'Approved by Owner · member kicked.'
        : 'Denied by Owner · 24h timeout kept.';
    return `
      <div class="bleed-embed" data-embed="member-approval">
        <div class="embed-header-row">
          <div>
            <div class="embed-title">${em('cleed_ban')} Kick / Ban Owner Approval</div>
            <div class="embed-sub">Staff cannot directly kick or ban — target is timed out for 24h pending Owner decision.</div>
          </div>
        </div>
        <div class="embed-kv-row">
          <div>
            <div class="embed-kv-title">Pending Request: <code>/member kick @Raider01</code></div>
            <div class="embed-kv-sub">${esc(statusText)}</div>
          </div>
        </div>
        <div class="pager-btns">
          <button type="button" class="discord-action-btn danger" data-action="member-approve" ${state.memberApprovalStatus !== 'pending' ? 'disabled' : ''}>Approve Kick</button>
          <button type="button" class="discord-action-btn" data-action="member-deny" ${state.memberApprovalStatus !== 'pending' ? 'disabled' : ''}>Deny (Keep 24h Timeout)</button>
        </div>
        <hr class="embed-divider" />
        <div class="embed-kv-sub">${em('cleed_role')} Proxy grants now require <code>:in1hr: &lt;amt&gt; :in24hr: &lt;amt&gt;</code> on <code>/permschannel</code>, <code>/role</code>, <code>/member</code>, <code>/sticker</code>, <code>/categoryadmin</code>, and <code>/vcadmin</code>.</div>
      </div>
    `;
  }

  function renderSimpleEmbed(emojiName, title, bodyHtml) {
    return `
      <div class="bleed-embed">
        <div class="embed-title">${em(emojiName)} ${esc(title)}</div>
        <div class="embed-sub" style="color:var(--ink);font-size:13.5px">${bodyHtml}</div>
      </div>
    `;
  }

  function renderFeedItem(item) {
    let body = '';
    switch (item.kind) {
      case 'help':
        body = renderHelpEmbed();
        break;
      case 'antinuke_config':
        body = renderAntinukeConfigEmbed();
        break;
      case 'antinuke_punish':
        body = renderPunishmentEmbed();
        break;
      case 'pfb_panel':
        body = renderPfbEmbed();
        break;
      case 'rulemaker_panel':
        body = renderRuleMakerEmbed();
        break;
      case 'permschannel':
        body = renderPermsChannelEmbed();
        break;
      case 'myperms':
        body = renderMyPermsEmbed();
        break;
      case 'member_approval':
        body = renderMemberApprovalEmbed();
        break;
      case 'protect_role':
        body = renderProtectRoleEmbed();
        break;
      case 'quarantine':
        body = renderSimpleEmbed(
          'cleed_quarantine',
          'Quarantine Setup Ready',
          `Role created: <code>🛑     QUARENTINE     🛑</code><br/>Drag it directly below CleedBot's top role. Unauthorized removal auto-quarantines the remover; owner removal DMs both owner and user.`
        );
        break;
      case 'honeypot':
        body = renderSimpleEmbed(
          'cleed_honey',
          'Honeypot Trap Active',
          `Any non-whitelisted message or rename in <code>#trap-here</code> triggers instant <strong>ban</strong>. Whitelisted members share one <code>🍯</code> role.`
        );
        break;
      case 'warn':
        body = renderSimpleEmbed(
          'cleed_owl',
          'Warn & Jail System',
          `Default escalation active: <strong>Warn #3 → kick</strong> · <strong>Warn #5 → ban</strong> · DMs: <strong>Enabled</strong>.<br/>Managers: <code>🦉</code> (<code>/warn_manager_remove</code>) · <code>🧑‍✈️</code> (<code>/jail_manager_remove</code>) · Reset: <code>/warn_reset</code> / <code>%warnreset</code>.`
        );
        break;
      case 'raid':
        body = renderSimpleEmbed(
          'cleed_raid',
          'Raid Protection Ready',
          `Apply-to-Join screening, <code>/acceptall</code>, <code>/acceptallandjail</code>, <code>/denyall</code>, <code>/denyandban</code>, <code>/muteall #vc</code>, inviter <code>/blacklist</code>, and <code>/protect server</code>. Manager role: <code>☢️</code>.`
        );
        break;
      case 'setuprole':
        body = renderSimpleEmbed(
          'cleed_check',
          'All Special Roles Verified',
          `No duplicates created:<br/><code>🛑     QUARENTINE     🛑</code> · <code>🧱  JAIL  🧱</code> · <code>🍯</code> · <code>🦉</code> · <code>🧑‍✈️</code> · <code>☢️</code> · <code>© category admin</code> · <code>© vc admin</code>`
        );
        break;
      case 'custom':
        body = renderSimpleEmbed(item.emoji || 'cleed_sparkle', item.title, item.html);
        break;
      default:
        body = renderHelpEmbed();
    }

    return `
      <div class="discord-msg">
        <div class="slash-invoked">
          <span><strong>SuperX\\C</strong> used</span>
          <span class="slash-cmd-name">${esc(item.cmdLabel)}</span>
        </div>
        <div class="msg-row">
          <img src="/assets/images/cleedbot-avatar.jpg" alt="CleedBot" class="msg-avatar" referrerpolicy="no-referrer" />
          <div>
            <div class="msg-head">
              <span class="msg-author">CleedBot</span>
              <span class="app-tag">APP</span>
              <span class="msg-time">${esc(item.time)}</span>
            </div>
            ${body}
          </div>
        </div>
      </div>
    `;
  }

  function renderFeed(scrollToNew = false) {
    const feed = document.getElementById('discordFeed');
    if (!feed) return;
    const prevTop = feed.scrollTop;
    feed.innerHTML = state.feed.map(renderFeedItem).join('');
    if (scrollToNew) {
      const lastMsg = feed.lastElementChild;
      feed.scrollTop = lastMsg ? Math.max(0, lastMsg.offsetTop - feed.offsetTop - 10) : feed.scrollHeight;
    } else {
      feed.scrollTop = prevTop;
    }
  }

  function pushCommand(rawInput) {
    const cmd = rawInput.trim().toLowerCase();
    if (!cmd) return;
    let item = { cmdLabel: rawInput.trim(), time: nowTime(), kind: 'help' };

    if (cmd.startsWith('/help') || cmd.startsWith('%help')) {
      item.kind = 'help';
    } else if (cmd.includes('antinuke config') || cmd === '/antinuke') {
      item.kind = 'antinuke_config';
    } else if (cmd.includes('punish')) {
      item.kind = 'antinuke_punish';
    } else if (cmd.includes('brutal panic')) {
      item = {
        ...item,
        kind: 'custom',
        emoji: 'cleed_panic',
        title: 'Brutal Panic Executed',
        html: `Kicked all non-trusted bots immediately. Trusted bots (${esc(state.pfb.trustedBots.join(', '))}) were spared.`,
      };
    } else if (cmd.startsWith('/pfb')) {
      item.kind = 'pfb_panel';
    } else if (cmd.startsWith('/rulemaker')) {
      item.kind = 'rulemaker_panel';
    } else if (cmd.startsWith('/permschannel')) {
      state.permsBuilder.savedNotice = '';
      item.kind = 'permschannel';
    } else if (cmd.startsWith('/myperms') || cmd.startsWith('%myperms') || cmd.startsWith('/myperm')) {
      item.kind = 'myperms';
    } else if (cmd.startsWith('/member')) {
      state.memberApprovalStatus = 'pending';
      item.kind = 'member_approval';
    } else if (cmd.startsWith('/quarantine')) {
      item.kind = 'quarantine';
    } else if (cmd.includes('honeypot')) {
      item.kind = 'honeypot';
    } else if (cmd.startsWith('/warn ') || cmd.startsWith('%warn ')) {
      state.demoWarnCount = (state.demoWarnCount % 3) + 1;
      const c = state.demoWarnCount;
      const kicked = c >= 3;
      item = {
        ...item,
        kind: 'custom',
        emoji: kicked ? 'cleed_kick' : 'cleed_warn',
        title: kicked ? `Warning #${c} — Kicked Automatically` : `Warning #${c}`,
        html: `<strong>Member:</strong> <code>@Member01</code> · <strong>Total:</strong> ${c}/3<br/><strong>Action:</strong> ${kicked ? 'Kicked automatically (reached Warn #3).' : `No punishment yet (${3 - c} more until auto-kick).`}`,
      };
    } else if (cmd.includes('whitelist')) {
      item = {
        ...item,
        kind: 'custom',
        emoji: 'cleed_check',
        title: 'Whitelist Controls',
        html: `Manage trusted users cleanly:<br/><code>/whitelist add @user</code> · <code>/whitelist remove @user</code> · <code>/whitelist list</code><br/>Honeypot: <code>/wlhoneypot_remove @user</code> · PFB: <code>/pfb untrust @bot</code>`,
      };
    } else if (cmd.startsWith('/play') || cmd.startsWith('%play') || cmd.startsWith('/music')) {
      item = {
        ...item,
        kind: 'custom',
        emoji: 'cleed_sparkle',
        title: 'Now Playing · Music Player',
        html: `<strong>Track:</strong> Late Night Lo-Fi Beats · <code>03:42</code><br/><strong>Engine:</strong> yt-dlp + PyNaCl + FFmpegPCMAudio<br/><strong>Controls:</strong> <code>Pause/Resume</code> · <code>Skip</code> · <code>Stop</code> · <code>Shuffle</code> · <code>Loop</code> · <code>Queue</code>`,
      };
    } else if (cmd.startsWith('/userinfo') || cmd.startsWith('%userinfo') || cmd.startsWith('/serverinfo') || cmd.startsWith('/avatar')) {
      item = {
        ...item,
        kind: 'custom',
        emoji: 'cleed_dot',
        title: 'Bleed Utils · Member Info',
        html: `<strong>User:</strong> <code>@Member01</code> · <strong>Roles:</strong> 3<br/><strong>Joined:</strong> 12 days ago · <strong>Account:</strong> 2 years old<br/>Also try: <code>/serverinfo</code> · <code>/banner</code> · <code>/snipe</code> · <code>/purge</code> · <code>/timeout</code>`,
      };
    } else if (cmd.startsWith('/hackwin') || cmd.startsWith('%hackwin')) {
      item = {
        ...item,
        kind: 'custom',
        emoji: 'cleed_crown',
        title: 'Giveaway Hackwin Set (Owner Only)',
        html: `Locked winner <code>@Winner</code> silently for active giveaway (ephemeral).<br/>Supports slash <code>/hackwin</code> &amp; prefix <code>%hackwin</code> (no-arg lists active giveaways).`,
      };
    } else if (cmd.startsWith('/freeanimated') || cmd.startsWith('/animated')) {
      item = {
        ...item,
        kind: 'custom',
        emoji: 'cleed_sparkle',
        title: 'Free Animated Emoji Webhook',
        html: `Type <code>:e1:</code>, <code>:e2:</code> ... <code>:e25:</code> in any channel to post HD monochrome animated emojis via a safe <code>NO_PING</code> webhook.<br/>Browse codes: <code>/animated list</code> (7 per page).`,
      };
    } else if (cmd.startsWith('/jail') || cmd.startsWith('%jail')) {
      item = {
        ...item,
        kind: 'custom',
        emoji: 'cleed_lock',
        title: 'Member Jailed (Strict Mode)',
        html: `<strong>Role:</strong> <code>🧱  JAIL  🧱</code> positioned strictly <strong>just below Quarantine</strong>.<br/>• Saved &amp; stripped all other removable roles (restored on <code>/rfjail</code>).<br/>• Denied send/message/thread/reaction/media/command/VC perms in every channel + new channels.`,
      };
    } else if (cmd.includes('warn')) {
      item.kind = 'warn';
    } else if (cmd.startsWith('/protectrole') || cmd.includes('protect role') || cmd.includes('protectrole')) {
      if (cmd.includes('disable')) state.protectRoleEnabled = false;
      if (cmd.includes('enable')) state.protectRoleEnabled = true;
      item.kind = 'protect_role';
    } else if (cmd.startsWith('/automod')) {
      item = {
        ...item,
        kind: 'custom',
        emoji: 'cleed_warn',
        title: 'Auto-Mod Panel',
        html: `Engine: <strong>ON</strong><br/>• Anti-Link (timeout) · Anti-Spam (5 msgs / 5s)<br/>• Mass Mention (5 / 10s) · Caps (70%, min 10) · Bad Words`,
      };
    } else if (cmd.startsWith('/night') || cmd.startsWith('/lockdown') || cmd.startsWith('/panic')) {
      item = {
        ...item,
        kind: 'custom',
        emoji: 'cleed_night',
        title: 'Night Mode, Lockdown & Panic',
        html: `IST Schedule: <code>23:00 → 07:00</code> (strips management perms only, zero quarantine).<br/>Commands: <code>/night mode</code> · <code>/lockdown</code> · <code>/panic</code>`,
      };
    } else if (cmd.startsWith('/logging') || cmd.startsWith('/backup')) {
      item = {
        ...item,
        kind: 'custom',
        emoji: 'cleed_channel',
        title: '7-Channel Logging & Backups',
        html: `Click <strong>AUTO CREATE (7 Channels)</strong> to create <code>channel-logs</code>, <code>role-logs</code>, <code>member-logs</code>, <code>vc-logs</code>, <code>permission-logs</code>, <code>timeline</code> &amp; <code>message-logs</code>.<br/>SQLite Backups: <code>/backup create | list | info | delete</code>`,
      };
    } else if (cmd.startsWith('/masterpanel')) {
      item = {
        ...item,
        kind: 'custom',
        emoji: 'cleed_shield',
        title: 'CleedBot Master Panel',
        html: `• Antinuke: <strong>${state.antinuke.enabled ? 'ON' : 'OFF'}</strong> · Protect Role: <strong>${state.protectRoleEnabled ? 'ON' : 'OFF'}</strong><br/>• Auto-Mod: <strong>ON</strong> · Night Schedule: <strong>IST 23:00–07:00</strong><br/>• Logging: <strong>7 Channels Ready</strong> · Community: Tickets, JTC, Giveaways, Counters`,
      };
    } else if (cmd.startsWith('/setup verification') || cmd.includes('verify')) {
      item = {
        ...item,
        kind: 'custom',
        emoji: 'cleed_check',
        title: 'Verification Gate',
        html: `Creates <code>Unverified</code> role + <code>#verify-here</code> channel, hides all other channels from new joins, and verifies via <strong>Verify Me</strong> button + thank-you DM.`,
      };
    } else if (cmd.includes('raid') || cmd.includes('protect') || cmd.includes('blacklist')) {
      item.kind = 'raid';
    } else if (cmd.includes('setuprole')) {
      item.kind = 'setuprole';
    } else if (cmd.includes('setupemojis')) {
      item = {
        ...item,
        kind: 'custom',
        emoji: 'cleed_sparkle',
        title: 'Animated HD Emoji Setup',
        html: `${em('cleed_check')} Uploaded <strong>25</strong> crisp animated GIF emojis and saved their IDs in SQLite.`,
      };
    } else {
      item = {
        ...item,
        kind: 'custom',
        emoji: 'cleed_dot',
        title: 'Unknown Preview Command',
        html: `Try <code>/help</code>, <code>/protectrole enable</code>, <code>/antinuke config</code>, <code>/automod panel</code>, <code>/night schedule status</code>, <code>/logging panel</code>, <code>/masterpanel</code>, or <code>/warn @Member01</code>.`,
      };
    }

    // Keep last 4 messages crisp & mobile-scannable
    state.feed.push(item);
    if (state.feed.length > 4) state.feed = state.feed.slice(-4);
    renderFeed(true);

    document.querySelectorAll('.quick-cmd-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cmd === rawInput.trim());
    });
  }

  function initDefaultFeed() {
    state.feed = [
      { cmdLabel: '/antinuke config', time: '09:49', kind: 'antinuke_config' },
      { cmdLabel: '%help', time: '09:50', kind: 'help' },
    ];
    renderFeed(false);
    const feed = document.getElementById('discordFeed');
    if (feed) feed.scrollTop = 0;
  }

  // ---------- Render Profile Helpers ----------
  function renderProfileExtras() {
    const bar = document.getElementById('quickCmdBar');
    if (bar) {
      bar.innerHTML = QUICK_COMMANDS.map(
        (q) => `<button type="button" class="quick-cmd-btn" data-cmd="${esc(q.cmd)}">${esc(q.label)}</button>`
      ).join('');
      bar.addEventListener('click', (e) => {
        const btn = e.target.closest('.quick-cmd-btn');
        if (btn) pushCommand(btn.dataset.cmd);
      });
    }

    const rolesEl = document.getElementById('profileRolesList');
    if (rolesEl && state.data?.roles) {
      rolesEl.innerHTML = state.data.roles
        .slice(0, 6)
        .map((r) => `<div class="role-row"><span class="role-name-text">${esc(r.name)}</span><span>Auto</span></div>`)
        .join('');
    }
  }

  // ---------- Render Commands & Rules Tab ----------
  function renderCommandsTab() {
    const subcats = getSubcategories();
    const filterBar = document.getElementById('cmdFilterBar');
    const container = document.getElementById('commandsContainer');
    if (!filterBar || !container) return;

    const filterBtns = [
      { id: 'all', name: 'All' },
      ...subcats.map((s) => ({ id: s.id, name: s.name })),
    ];
    filterBar.innerHTML = filterBtns
      .map(
        (b) => `<button type="button" class="filter-btn ${state.cmdFilter === b.id ? 'active' : ''}" data-filter="${esc(b.id)}">${esc(b.name)}</button>`
      )
      .join('');

    const q = state.cmdSearch.trim().toLowerCase();
    const filtered = subcats
      .filter((s) => state.cmdFilter === 'all' || s.id === state.cmdFilter)
      .map((s) => ({
        ...s,
        commands: s.commands.filter(
          (c) => !q || c.cmd.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q)
        ),
      }))
      .filter((s) => s.commands.length > 0);

    if (filtered.length === 0) {
      container.innerHTML = `<div class="subcat-card"><p class="subtitle">No commands matched "<strong>${esc(state.cmdSearch)}</strong>".</p></div>`;
    } else {
      container.innerHTML = filtered
        .map(
          (s) => `
          <article class="subcat-card">
            <div class="subcat-head">
              <div class="subcat-title">${em(s.emoji)} <span>${esc(s.name)}</span></div>
              <button type="button" class="text-btn" data-try-subcat="${esc(s.id)}">Try in Preview</button>
            </div>
            <div class="cmd-table">
              ${s.commands
                .map(
                  (c) => `
                <div class="cmd-row">
                  <div class="cmd-row-main">
                    <code>${esc(c.cmd)}</code>
                    <p>${esc(c.desc)}</p>
                  </div>
                  <button type="button" class="text-btn" data-copy-cmd="${esc(c.cmd)}">Copy</button>
                </div>`
                )
                .join('')}
            </div>
          </article>`
        )
        .join('');
    }

    const triggersEl = document.getElementById('triggersList');
    if (triggersEl) {
      triggersEl.innerHTML = (state.data.antinukeTriggers || []).map((t) => `<li>${esc(t)}</li>`).join('');
    }
    const rulesEl = document.getElementById('antinukeRulesList');
    if (rulesEl) {
      rulesEl.innerHTML = (state.data.antinukeRules || [])
        .map((r) => `<li><strong>${esc(r.title)}:</strong> ${esc(r.detail)}</li>`)
        .join('');
    }
    const qRulesEl = document.getElementById('quarantineRulesList');
    if (qRulesEl) {
      qRulesEl.innerHTML = (state.data.quarantineRules || []).map((r) => `<li>${esc(r.detail)}</li>`).join('');
    }
    const catEl = document.getElementById('catAdminList');
    if (catEl) {
      catEl.innerHTML = (state.data.categoryAdminCmds || []).map((c) => `<code>${esc(c)}</code>`).join('');
    }
    const vcEl = document.getElementById('vcAdminList');
    if (vcEl) {
      vcEl.innerHTML = (state.data.vcAdminCmds || []).map((c) => `<code>${esc(c)}</code>`).join('');
    }
  }

  // ---------- Render 25 HD Monochrome Animated Emojis Tab ----------
  function renderEmojisTab() {
    const grid = document.getElementById('emojiGrid');
    if (!grid || !state.data?.emojis) return;
    grid.innerHTML = state.data.emojis
      .map(
        (e) => `
        <article class="emoji-card">
          <div class="emoji-stage">${em(e.name, 'ce-gallery', state.emojiFormat)}</div>
          <div class="emoji-name">${esc(e.label)}</div>
          <div class="emoji-code">&lt;a:${esc(e.name)}:ID&gt;</div>
          <div class="emoji-usage">${esc(e.usage)}</div>
          <div class="emoji-actions">
            <button type="button" class="text-btn" data-copy-emoji=":${esc(e.name)}:">Copy</button>
            <a class="text-btn" href="/api/emoji/${encodeURIComponent(e.name)}.gif" download="${esc(e.name)}.gif">GIF</a>
          </div>
        </article>`
      )
      .join('');
  }

  // ---------- Files & ZIP Source Viewer Tab ----------
  function renderFileTree() {
    const tree = document.getElementById('fileTree');
    const summary = document.getElementById('zipSummary');
    if (summary && state.data?.zipSize) {
      const cogCount = state.data.files.filter((f) => f.path.startsWith('CleedBot/cogs/') && f.path.endsWith('.py') && !f.path.endsWith('__init__.py')).length;
      summary.textContent = `${state.data.files.length} files (${formatBytes(state.data.zipSize)} ZIP) — Python + SQLite bot, ${cogCount} cogs, and 25 animated GIF emojis.`;
    }
    if (!tree || !state.data?.files) return;
    tree.innerHTML = state.data.files
      .map(
        (f) => `
        <button type="button" class="file-item ${f.path === state.activeFile ? 'active' : ''}" data-file-path="${esc(f.path)}">
          <span>${esc(f.path.replace(/^CleedBot\//, ''))}</span>
          <span class="file-size">${formatBytes(f.size)}</span>
        </button>`
      )
      .join('');
  }

  async function loadFile(filePath) {
    state.activeFile = filePath;
    renderFileTree();
    const titleEl = document.getElementById('activeFileName');
    const bodyEl = document.getElementById('codeViewerBody');
    const copyBtn = document.getElementById('copyCodeBtn');
    if (titleEl) titleEl.textContent = filePath;
    try {
      const res = await fetch(`/api/file?path=${encodeURIComponent(filePath)}`);
      if (!res.ok) throw new Error('File load failed');
      const payload = await res.json();
      if (payload.lang === 'gif') {
        if (copyBtn) copyBtn.hidden = true;
        bodyEl.innerHTML = `
          <div class="gif-preview-stage">
            <img src="${esc(payload.gifUrl)}" alt="${esc(filePath)}" />
            <span class="embed-kv-sub">Animated GIF89a (${formatBytes(payload.size)})</span>
            <a href="${esc(payload.gifUrl)}" download class="btn btn-ghost">Download GIF</a>
          </div>`;
      } else {
        if (copyBtn) copyBtn.hidden = false;
        bodyEl.innerHTML = `<pre><code id="codeContent">${esc(payload.content)}</code></pre>`;
      }
    } catch {
      bodyEl.innerHTML = `<pre><code>Could not load file contents.</code></pre>`;
    }
  }

  // ---------- Event Delegation ----------
  function bindEvents() {
    document.getElementById('brandLink')?.addEventListener('click', (e) => {
      e.preventDefault();
      switchTab('preview');
    });

    document.querySelectorAll('.nav-link, .bottom-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.getElementById('stepStatusBtn')?.addEventListener('click', () => updateRotatingStatus(true));

    document.getElementById('clearChatBtn')?.addEventListener('click', () => {
      initDefaultFeed();
      showToast('Preview reset');
    });

    document.getElementById('cmdForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('cmdInput');
      if (!input.value.trim()) return;
      pushCommand(input.value);
      input.value = '';
    });

    // Interactions inside Discord embeds
    const feed = document.getElementById('discordFeed');
    feed?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;

      if (action === 'toggle-module') {
        const key = btn.dataset.module;
        state.antinuke.modules[key] = !state.antinuke.modules[key];
        renderFeed();
      } else if (action === 'toggle-deny-bots') {
        state.antinuke.denyBotJoins = !state.antinuke.denyBotJoins;
        renderFeed();
        showToast(`Deny Bot Joins: ${state.antinuke.denyBotJoins ? 'Enabled' : 'Disabled'}`);
      } else if (action === 'view-whitelist') {
        showToast(`Whitelist: ${state.antinuke.whitelist.join(', ')}`);
      } else if (action === 'view-admins') {
        showToast(`Admins: ${state.antinuke.admins.join(', ')}`);
      } else if (action === 'cycle-punish') {
        const list = ['kick', 'ban', 'strip_role', 'quarantine', 'warn'];
        const next = list[(list.indexOf(state.antinuke.punishment) + 1) % list.length];
        state.antinuke.punishment = next;
        renderFeed();
        showToast(`Punishment set to ${next}`);
      } else if (action === 'help-prev') {
        state.helpPage = Math.max(0, state.helpPage - 1);
        renderFeed();
      } else if (action === 'help-next') {
        state.helpPage += 1;
        renderFeed();
      } else if (action === 'help-home') {
        state.helpCatId = null;
        state.helpSubcatId = null;
        state.helpPage = 0;
        renderFeed();
      } else if (action === 'help-back') {
        if (state.helpSubcatId) {
          state.helpSubcatId = null;
        } else {
          state.helpCatId = null;
        }
        state.helpPage = 0;
        renderFeed();
      } else if (action === 'help-open-cat') {
        state.helpCatId = btn.dataset.cat || null;
        state.helpSubcatId = null;
        state.helpPage = 0;
        renderFeed();
      } else if (action === 'help-open-mod') {
        state.helpCatId = btn.dataset.cat || state.helpCatId;
        state.helpSubcatId = btn.dataset.mod || null;
        state.helpPage = 0;
        renderFeed();
      } else if (action === 'toggle-night') {
        state.pfb.nightEnabled = !state.pfb.nightEnabled;
        renderFeed();
      } else if (action === 'brutal-panic') {
        pushCommand('/pfb brutal panic');
      } else if (action === 'member-approve') {
        state.memberApprovalStatus = 'approved';
        renderFeed();
        showToast('Owner approved kick');
      } else if (action === 'member-deny') {
        state.memberApprovalStatus = 'denied';
        renderFeed();
        showToast('Denied — kept 24h timeout');
      } else if (action === 'rm-reset') {
        state.rulemaker.limits = {};
        state.rulemaker.selectedCodes = [];
        renderFeed();
        showToast('Rule Maker limits reset to defaults');
      } else if (action === 'rm-toggle-antibypass') {
        state.rulemaker.antibypass = !state.rulemaker.antibypass;
        renderFeed();
        showToast(`Antibypass: ${state.rulemaker.antibypass ? 'ENABLED' : 'DISABLED'}`);
      } else if (action === 'rm-cancel-edit') {
        state.rulemaker.selectedCodes = [];
        renderFeed();
      } else if (action === 'pb-toggle-whole') {
        state.permsBuilder.wholeServer = !state.permsBuilder.wholeServer;
        if (state.permsBuilder.wholeServer) state.permsBuilder.channels = [];
        renderFeed();
      } else if (action === 'pb-open-myperms') {
        pushCommand('/myperms');
      } else if (action === 'toggle-protect-role') {
        state.protectRoleEnabled = !state.protectRoleEnabled;
        state.protectRoleSim = '';
        renderFeed();
        showToast(`Protect Role: ${state.protectRoleEnabled ? 'Enabled' : 'Disabled'}`);
      } else if (action === 'sim-protect-role') {
        state.protectRoleSim = state.protectRoleEnabled
          ? '<strong>Blocked!</strong> @RogueMod granted <code>Manage Roles</code> to @Helper.<br/>Role permissions <strong>reverted</strong> and @RogueMod <strong>kicked immediately</strong>.'
          : '<strong>Allowed (Guard OFF)</strong> — Enable Protect Role to auto-revert and kick.';
        renderFeed();
      }
    });

    feed?.addEventListener('change', (e) => {
      const sel = e.target.closest('[data-action]');
      if (!sel) return;
      const action = sel.dataset.action;
      if (action === 'help-cat') {
        state.helpCatId = sel.value || null;
        state.helpSubcatId = null;
        state.helpPage = 0;
        renderFeed();
      } else if (action === 'help-subcat') {
        state.helpSubcatId = sel.value || null;
        state.helpPage = 0;
        renderFeed();
      } else if (action === 'select-module' && sel.value) {
        state.antinuke.modules[sel.value] = !state.antinuke.modules[sel.value];
        showToast(`Toggled ${sel.value.replace('_', ' ')}`);
        renderFeed();
      } else if (action === 'set-punish') {
        state.antinuke.punishment = sel.value;
        renderFeed();
        showToast(`Antinuke punishment: ${sel.value}`);
      } else if (action === 'rm-toggle-code') {
        const code = sel.value;
        const set = new Set(state.rulemaker.selectedCodes || []);
        if (sel.checked) set.add(code);
        else set.delete(code);
        state.rulemaker.selectedCodes = Array.from(set).sort();
        renderFeed();
      } else if (action === 'pb-toggle-work') {
        const val = sel.value;
        const set = new Set(state.permsBuilder.works);
        if (sel.checked) set.add(val);
        else set.delete(val);
        state.permsBuilder.works = Array.from(set);
        state.permsBuilder.savedNotice = '';
        renderFeed();
      } else if (action === 'pb-toggle-channel') {
        const val = sel.value;
        state.permsBuilder.wholeServer = false;
        const set = new Set(state.permsBuilder.channels);
        if (sel.checked) set.add(val);
        else set.delete(val);
        state.permsBuilder.channels = Array.from(set);
        state.permsBuilder.savedNotice = '';
        renderFeed();
      }
    });

    feed?.addEventListener('submit', (e) => {
      const rmForm = e.target.closest('[data-action="rm-save-limit"]');
      if (rmForm) {
        e.preventDefault();
        const codes = state.rulemaker.selectedCodes || [];
        if (!codes.length) return;
        const fd = new FormData(rmForm);
        const in1hr = Math.max(0, Math.min(999, parseInt(fd.get('in1hr'), 10) || 0));
        const in24hr = Math.max(in1hr, Math.min(9999, parseInt(fd.get('in24hr'), 10) || 0));
        for (const code of codes) {
          state.rulemaker.limits[code] = { in1hr, in24hr };
        }
        state.rulemaker.selectedCodes = [];
        renderFeed();
        showToast(`Saved ${codes.length} rule(s): ${in1hr}/1h · ${in24hr}/24h`);
        return;
      }

      const pbForm = e.target.closest('[data-action="pb-save-grant"]');
      if (pbForm) {
        e.preventDefault();
        if (!state.permsBuilder.works.length) {
          showToast('Select at least 1 work permission');
          return;
        }
        if (!state.permsBuilder.wholeServer && !state.permsBuilder.channels.length) {
          showToast('Select channel(s) or toggle Whole Server');
          return;
        }
        const fd = new FormData(pbForm);
        const in1hr = Math.max(0, Math.min(999, parseInt(fd.get('in1hr'), 10) || 0));
        const in24hr = Math.max(in1hr, Math.min(9999, parseInt(fd.get('in24hr'), 10) || 0));
        state.permsBuilder.in1hr = in1hr;
        state.permsBuilder.in24hr = in24hr;
        const chs = state.permsBuilder.wholeServer ? ['Whole Server (All Channels)'] : [...state.permsBuilder.channels];
        state.myPermsGrants.unshift({
          typeLabel: 'Channel Perms',
          works: [...state.permsBuilder.works],
          channels: chs,
          limit1h: in1hr,
          used1h: 0,
          limit24h: in24hr,
          used24h: 0,
        });
        state.permsBuilder.savedNotice = `Saved ${state.permsBuilder.works.length} work(s) across ${chs.length} scope(s) (${in1hr}/1h · ${in24hr}/24h). Tap Preview /myperms.`;
        renderFeed();
        showToast('Perms grant saved to /myperms');
      }
    });

    // Commands tab filter & search
    document.getElementById('cmdFilterBar')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-btn');
      if (!btn) return;
      state.cmdFilter = btn.dataset.filter;
      renderCommandsTab();
    });

    document.getElementById('cmdSearch')?.addEventListener('input', (e) => {
      state.cmdSearch = e.target.value;
      renderCommandsTab();
    });

    document.getElementById('commandsContainer')?.addEventListener('click', (e) => {
      const copyBtn = e.target.closest('[data-copy-cmd]');
      if (copyBtn) {
        copyText(copyBtn.dataset.copyCmd, 'Copied');
        return;
      }
      const tryBtn = e.target.closest('[data-try-subcat]');
      if (tryBtn) {
        const match = getSubcategories().find((s) => s.id === tryBtn.dataset.trySubcat);
        if (match?.catId) state.helpCatId = match.catId;
        state.helpSubcatId = tryBtn.dataset.trySubcat;
        state.helpPage = 0;
        switchTab('preview');
        pushCommand('/help');
      }
    });

    // Emojis tab toggle & copy
    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.emojiFormat = btn.dataset.format;
        document.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        renderEmojisTab();
      });
    });

    document.getElementById('emojiGrid')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-copy-emoji]');
      if (btn) copyText(btn.dataset.copyEmoji, 'Copied');
    });

    // File tree click & code copy
    document.getElementById('fileTree')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-file-path]');
      if (btn) loadFile(btn.dataset.filePath);
    });

    document.getElementById('copyCodeBtn')?.addEventListener('click', () => {
      const code = document.getElementById('codeContent')?.textContent || '';
      if (code) copyText('Source code', 'Copied');
      navigator.clipboard?.writeText(code).catch(() => {});
    });
  }

  // ---------- PWA Install Prompt & Service Worker ----------
  function initPwa() {
    const installBtn = document.getElementById('installBtn');
    const iosModal = document.getElementById('iosModal');
    const closeIos = document.getElementById('closeIosModalBtn');
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    let deferredPrompt = null;

    if (!isStandalone && isIOS && installBtn) {
      installBtn.hidden = false;
      installBtn.textContent = 'Install iOS';
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      if (!isStandalone && installBtn) {
        installBtn.hidden = false;
        installBtn.textContent = 'Install App';
      }
    });

    installBtn?.addEventListener('click', async () => {
      if (deferredPrompt) {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          installBtn.hidden = true;
        }
        deferredPrompt = null;
      } else if (isIOS && iosModal) {
        iosModal.hidden = false;
      }
    });

    closeIos?.addEventListener('click', () => {
      if (iosModal) iosModal.hidden = true;
    });

    window.addEventListener('appinstalled', () => {
      if (installBtn) installBtn.hidden = true;
      showToast('CleedBot installed!');
    });

    // Offline banner
    const offlineBanner = document.getElementById('offlineBanner');
    const syncOnline = () => {
      if (offlineBanner) offlineBanner.hidden = navigator.onLine;
    };
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    syncOnline();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }

  // ---------- Boot ----------
  async function boot() {
    bindEvents();
    initPwa();
    try {
      const res = await fetch('/api/bot-data');
      state.data = await res.json();
    } catch {
      showToast('Unable to load bot data');
      return;
    }

    renderProfileExtras();
    initDefaultFeed();
    renderCommandsTab();
    renderEmojisTab();
    renderFileTree();
    loadFile(state.activeFile);

    // Real 5-second rotating status just like CleedBot in Discord
    setInterval(() => updateRotatingStatus(true), 5000);
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
