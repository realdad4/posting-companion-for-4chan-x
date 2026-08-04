// ==UserScript==
// @name         Posting Companion for 4chan X
// @namespace    posting-companion-for-4chan-x
// @version      1.0.0
// @description  Adds a configurable global posting delay, queued submission, cross-tab synchronization, and a lightweight settings panel for 4chan X.
// @license      MIT
// @match        https://boards.4chan.org/*
// @match        http://boards.4chan.org/*
// @match        https://boards.4channel.org/*
// @match        http://boards.4channel.org/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// @run-at       document-start
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  const VERSION = '1.0.0';

  const KEYS = {
    settings: 'postingCompanion.settings.v1',
    cooldownUntil: 'postingCompanion.cooldownUntil.v1',
    lastDelay: 'postingCompanion.lastDelay.v1',
    lastPostAt: 'postingCompanion.lastPostAt.v1',
    panelPosition: 'postingCompanion.panelPosition.v1'
  };

  const DEFAULTS = Object.freeze({
    enabled: true,
    bypass: false,
    queueDuringDelay: true,
    showSubmitCountdown: true,
    weightedShorter: true,
    minDelay: 31,
    maxDelay: 45
  });


  let settings = loadSettings();
  let cooldownUntil = Number(GM_getValue(KEYS.cooldownUntil, 0)) || 0;
  let queued = false;
  let queueReleaseGuardUntil = 0;
  let timerHandle = null;
  let settingsPanel = null;
  let lastSuccessHandledAt = 0;
  let savedToastHandle = null;

  function loadSettings() {
    const stored = GM_getValue(KEYS.settings, {});
    return Object.assign({}, DEFAULTS, stored && typeof stored === 'object' ? stored : {});
  }

  function saveSettings(showConfirmation = true) {
    GM_setValue(KEYS.settings, settings);
    render();
    scheduleTick();

    if (showConfirmation) {
      showSavedToast();
    }
  }


  function statusState() {
    const remaining = remainingSeconds();

    if (settings.bypass) {
      return { key: 'bypassed', label: 'Bypassed', detail: 'Delay is bypassed.' };
    }

    if (!settings.enabled) {
      return { key: 'disabled', label: 'Disabled', detail: 'Posting delay is off.' };
    }

    if (remaining > 0 && queued) {
      return { key: 'queued', label: `Queued (${remaining}s)`, detail: 'Post will submit when ready.' };
    }

    if (remaining > 0) {
      return { key: 'waiting', label: `Waiting (${remaining}s)`, detail: 'Please wait.' };
    }

    return { key: 'ready', label: 'Ready', detail: 'You can post.' };
  }

  function showSavedToast() {
    if (!settingsPanel) return;

    let toast = settingsPanel.querySelector('.pc-saved-toast');

    if (!toast) {
      toast = document.createElement('div');
      toast.className = 'pc-saved-toast';
      toast.textContent = '✓ Saved';
      settingsPanel.appendChild(toast);
    }

    toast.classList.add('is-visible');

    if (savedToastHandle !== null) {
      clearTimeout(savedToastHandle);
    }

    savedToastHandle = setTimeout(() => {
      toast.classList.remove('is-visible');
      savedToastHandle = null;
    }, 1400);
  }

  function clampInt(value, min, max, fallback) {
    const parsed = parseInt(value, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
  }

  function chooseDelay() {
    const min = clampInt(settings.minDelay, 1, 600, DEFAULTS.minDelay);
    const max = clampInt(settings.maxDelay, min, 600, DEFAULTS.maxDelay);

    if (!settings.weightedShorter || max - min < 4) {
      return min + Math.floor(Math.random() * (max - min + 1));
    }

    const span = max - min + 1;
    const lowerEnd = min + Math.max(0, Math.floor(span / 3) - 1);
    const middleEnd = min + Math.max(1, Math.floor((span * 2) / 3) - 1);
    const roll = Math.random();

    let low;
    let high;

    if (roll < 0.60) {
      low = min;
      high = lowerEnd;
    } else if (roll < 0.90) {
      low = lowerEnd + 1;
      high = middleEnd;
    } else {
      low = middleEnd + 1;
      high = max;
    }

    if (high < low) {
      low = min;
      high = max;
    }

    return low + Math.floor(Math.random() * (high - low + 1));
  }

  function remainingSeconds() {
    if (!settings.enabled || settings.bypass) return 0;
    return Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
  }

  function startCooldown() {
    if (!settings.enabled) return;

    const now = Date.now();
    // Ignore duplicate success events emitted in rapid succession.
    if (now - lastSuccessHandledAt < 1500) return;
    lastSuccessHandledAt = now;

    const delay = chooseDelay();

    cooldownUntil = now + (delay * 1000);
    queued = false;

    GM_setValue(KEYS.cooldownUntil, cooldownUntil);
    GM_setValue(KEYS.lastDelay, delay);
    GM_setValue(KEYS.lastPostAt, now);

    render();
    scheduleTick();
  }

  function clearCooldown() {
    cooldownUntil = 0;
    queued = false;
    GM_setValue(KEYS.cooldownUntil, 0);
    stopTick();
    render();
  }

  function getQRSubmit() {
    return document.querySelector(
      '#qr form input[type="submit"], #qr form button[type="submit"], #qr input[type="submit"]'
    );
  }

  function getQRForm() {
    return document.querySelector('#qr form');
  }

  function isSubmitTarget(target) {
    return Boolean(
      target &&
      target.matches &&
      target.matches(
        '#qr form input[type="submit"], #qr form button[type="submit"], #qr input[type="submit"]'
      )
    );
  }

  function isQRForm(target) {
    return Boolean(target && target.matches && target.matches('#qr form'));
  }

  function blockOrQueue(event) {
    if (Date.now() < queueReleaseGuardUntil) return;

    const remaining = remainingSeconds();
    if (remaining <= 0) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    queued = Boolean(settings.queueDuringDelay);
    render();
    scheduleTick();
  }

  function releaseQueuedPost() {
    if (!queued || remainingSeconds() > 0 || settings.bypass || !settings.enabled) return;

    const button = getQRSubmit();
    const form = getQRForm();

    queued = false;
    queueReleaseGuardUntil = Date.now() + 2000;

    if (button) {
      button.click();
    } else if (form) {
      if (typeof form.requestSubmit === 'function') {
        form.requestSubmit();
      } else {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }
    }

    setTimeout(() => {
      queueReleaseGuardUntil = 0;
    }, 2100);
  }

  function updateSubmitButton() {
    const button = getQRSubmit();
    if (!button) return;

    const remaining = remainingSeconds();

    if (remaining > 0) {
      if (!button.dataset.postingCompanionOriginalValue) {
        button.dataset.postingCompanionOriginalValue = button.value || button.textContent || 'Submit';
      }

      if (settings.showSubmitCountdown) {
        const label = queued ? `Queued ${remaining}s` : `Wait ${remaining}s`;
        if ('value' in button) button.value = label;
        else button.textContent = label;
      }

      button.title = queued
        ? 'Queued by Posting Companion. It will submit automatically when the delay ends.'
        : 'Human posting delay active. Click to queue this post.';

      button.classList.add('posting-companion-delay-active');
      button.classList.toggle('posting-companion-delay-queued', queued);
      button.disabled = false;
      return;
    }

    if (button.classList.contains('posting-companion-delay-active')) {
      const original = button.dataset.postingCompanionOriginalValue || 'Submit';

      if ('value' in button) button.value = original;
      else button.textContent = original;

      button.title = '';
      button.classList.remove('posting-companion-delay-active', 'posting-companion-delay-queued');
      delete button.dataset.postingCompanionOriginalValue;
    }
  }

  function updateSettingsPanel() {
    if (!settingsPanel) return;

    for (const key of [
      'enabled',
      'queueDuringDelay',
      'showSubmitCountdown',
      'weightedShorter',
      'bypass'
    ]) {
      const input = settingsPanel.querySelector(`[data-setting="${key}"]`);
      if (input) input.checked = Boolean(settings[key]);
    }

    settingsPanel.querySelector('[data-setting="minDelay"]').value = settings.minDelay;
    settingsPanel.querySelector('[data-setting="maxDelay"]').value = settings.maxDelay;

    const status = settingsPanel.querySelector('.pc-status');
    const liveStatus = settingsPanel.querySelector('.pc-live-status');
    const remaining = remainingSeconds();
    const lastDelay = Number(GM_getValue(KEYS.lastDelay, 0)) || 0;
    const lastPostAt = Number(GM_getValue(KEYS.lastPostAt, 0)) || 0;

    if (liveStatus) {
      const state = statusState();
      liveStatus.className = `pc-live-status status-${state.key}`;
      liveStatus.innerHTML = `
        <span class="pc-status-dot" aria-hidden="true"></span>
        <span>
          <strong>${state.label}</strong>
          <small>${state.detail}</small>
        </span>
      `;
    }

    const state = statusState();

    status.innerHTML = `
      <div><strong>Status:</strong> ${state.label}</div>
      <div><strong>Last selected delay:</strong> ${lastDelay ? `${lastDelay} seconds` : 'None yet'}</div>
      <div><strong>Last successful post:</strong> ${
        lastPostAt ? new Date(lastPostAt).toLocaleString() : 'None recorded'
      }</div>
    `;
  }

  function updateToolbarState() {
    const button = document.getElementById('posting-companion-toolbar-button');
    if (!button) return;

    const state = statusState();
    button.classList.remove(
      'pc-state-ready',
      'pc-state-waiting',
      'pc-state-queued',
      'pc-state-bypassed',
      'pc-state-disabled'
    );
    button.classList.add(`pc-state-${state.key}`);
    button.title = `Posting Companion: ${state.label}`;
  }

  function render() {
    updateToolbarState();
    updateSubmitButton();
    updateSettingsPanel();
  }

  function stopTick() {
    if (timerHandle !== null) {
      clearTimeout(timerHandle);
      timerHandle = null;
    }
  }

  function tick() {
    timerHandle = null;
    render();

    if (remainingSeconds() <= 0) {
      if (cooldownUntil !== 0) {
        cooldownUntil = 0;
        GM_setValue(KEYS.cooldownUntil, 0);
      }

      releaseQueuedPost();
      render();
      return;
    }

    scheduleTick();
  }

  function scheduleTick() {
    stopTick();

    if (remainingSeconds() <= 0 && !queued) return;

    // One update per second only while a timer or queue is active.
    const msToNextSecond = Math.max(100, 1000 - (Date.now() % 1000) + 10);
    timerHandle = setTimeout(tick, msToNextSecond);
  }

  function addStyle() {
    if (document.getElementById('posting-companion-style')) return;

    const style = document.createElement('style');
    style.id = 'posting-companion-style';
    style.textContent = `

      #posting-companion-toolbar-button {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        width: 20px !important;
        height: 20px !important;
        min-width: 20px !important;
        min-height: 20px !important;
        max-width: 20px !important;
        max-height: 20px !important;
        margin: 0 1px !important;
        padding: 0 !important;
        position: relative !important;
        top: 1px !important;
        vertical-align: middle !important;
        line-height: 0 !important;
        text-decoration: none !important;
        cursor: pointer !important;
        box-sizing: border-box !important;
        border: 1px solid transparent !important;
        border-radius: 50% !important;
      }

      #posting-companion-toolbar-button img {
        display: block !important;
        width: 18px !important;
        height: 18px !important;
        min-width: 18px !important;
        min-height: 18px !important;
        max-width: 18px !important;
        max-height: 18px !important;
        object-fit: contain !important;
        transform: none !important;
        filter: none !important;
      }

      #posting-companion-toolbar-button.pc-state-ready {
        border-color: transparent !important;
        box-shadow: none !important;
      }

      #posting-companion-toolbar-button.pc-state-waiting {
        border-color: #d6a514 !important;
      }

      #posting-companion-toolbar-button.pc-state-queued {
        border-color: #198de0 !important;
      }

      #posting-companion-toolbar-button.pc-state-bypassed {
        border-color: #d94a4a !important;
      }

      #posting-companion-toolbar-button.pc-state-disabled {
        border-color: transparent !important;
        opacity: .52 !important;
      }

      #posting-companion-toolbar-button:hover img {
        filter: brightness(1.12) !important;
      }

      #qr .posting-companion-delay-active {
        font-weight: bold !important;
      }

      #qr .posting-companion-delay-queued {
        outline: 1px solid currentColor !important;
      }

      #posting-companion-settings {
        position: fixed;
        z-index: 2147483647;
        top: 70px;
        left: 50%;
        transform: translateX(-50%);
        width: 340px;
        max-width: calc(100vw - 40px);
        background: #f0e0d6;
        color: #800000;
        border: 1px solid #d9bfb7;
        box-shadow: 0 3px 18px rgba(0,0,0,.35);
        font: 13px Arial, sans-serif;
      }

      html.yotsuba-b #posting-companion-settings {
        background: #d6daf0;
        color: #000;
        border-color: #b7c5d9;
      }

      html.tomorrow #posting-companion-settings {
        background: #282a2e;
        color: #c5c8c6;
        border-color: #5f5f5f;
      }

      #posting-companion-settings .pc-title {
        padding: 7px 9px;
        font-weight: bold;
        border-bottom: 1px solid currentColor;
        cursor: move;
        user-select: none;
      }

      #posting-companion-settings .pc-close {
        float: right;
        cursor: pointer;
        text-decoration: none;
      }

      #posting-companion-settings .pc-title-main {
        display: inline-block;
      }

      #posting-companion-settings .pc-version {
        margin-left: 6px;
        font-size: 10px;
        opacity: .52;
        font-weight: normal;
      }


      #posting-companion-settings .pc-live-status {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 10px;
        padding: 6px 9px;
        border: 1px solid currentColor;
        font-weight: normal;
      }

      #posting-companion-settings .pc-live-status strong,
      #posting-companion-settings .pc-live-status small {
        display: block;
      }

      #posting-companion-settings .pc-live-status small {
        margin-top: 1px;
        opacity: .75;
        line-height: 1.1;
      }

      #posting-companion-settings .pc-status-dot {
        width: 11px;
        height: 11px;
        border-radius: 50%;
        flex: 0 0 11px;
        background: currentColor;
      }

      #posting-companion-settings .status-ready { color: #78b833; }
      #posting-companion-settings .status-waiting { color: #e3ad18; }
      #posting-companion-settings .status-queued { color: #198de0; }
      #posting-companion-settings .status-bypassed { color: #e34a4a; }
      #posting-companion-settings .status-disabled { color: #aaa; }

      #posting-companion-settings .pc-section-title {
        margin: 12px 0 5px;
        padding-bottom: 3px;
        border-bottom: 1px solid currentColor;
        font-weight: bold;
      }

      #posting-companion-settings .pc-body {
        padding: 10px 12px 12px;
      }

      #posting-companion-settings label {
        display: block;
        margin: 7px 0;
      }

      #posting-companion-settings input[type="number"] {
        width: 62px;
      }

      #posting-companion-settings .pc-row {
        margin: 8px 0;
      }

      #posting-companion-settings .pc-delay-row {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: nowrap;
      }

      #posting-companion-settings .pc-delay-row input[type="number"] {
        width: 58px;
        margin: 0;
      }

      #posting-companion-settings .pc-actions {
        margin-top: 12px;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
      }

      #posting-companion-settings .pc-actions button {
        width: 100%;
        min-height: 30px;
        padding: 5px 8px;
      }

      #posting-companion-settings .pc-saved-toast {
        position: absolute;
        right: 10px;
        bottom: 10px;
        padding: 6px 9px;
        border: 1px solid currentColor;
        background: inherit;
        color: #78b833;
        opacity: 0;
        pointer-events: none;
        transform: translateY(4px);
        transition: opacity .15s ease, transform .15s ease;
        font-weight: bold;
      }

      #posting-companion-settings .pc-saved-toast.is-visible {
        opacity: 1;
        transform: translateY(0);
      }

      #posting-companion-settings .pc-status {
        margin-top: 10px;
        padding-top: 8px;
        border-top: 1px solid currentColor;
        line-height: 1.45;
      }
    `;

    document.documentElement.appendChild(style);
  }


  function clampPanelPosition(left, top, panel) {
    const margin = 6;
    const width = panel.offsetWidth || 340;
    const height = panel.offsetHeight || 250;
    const maxLeft = Math.max(margin, window.innerWidth - width - margin);
    const maxTop = Math.max(margin, window.innerHeight - height - margin);

    return {
      left: Math.max(margin, Math.min(maxLeft, left)),
      top: Math.max(margin, Math.min(maxTop, top))
    };
  }

  function applySavedPanelPosition(panel) {
    const saved = GM_getValue(KEYS.panelPosition, null);

    if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
      panel.style.transform = 'none';
      const pos = clampPanelPosition(saved.left, saved.top, panel);
      panel.style.left = `${pos.left}px`;
      panel.style.top = `${pos.top}px`;
      return;
    }

    panel.style.left = '50%';
    panel.style.top = '70px';
    panel.style.transform = 'translateX(-50%)';
  }

  function savePanelPosition(panel) {
    const rect = panel.getBoundingClientRect();
    GM_setValue(KEYS.panelPosition, {
      left: Math.round(rect.left),
      top: Math.round(rect.top)
    });
  }

  function resetPanelPosition() {
    GM_setValue(KEYS.panelPosition, null);

    if (settingsPanel) {
      settingsPanel.style.left = '50%';
      settingsPanel.style.top = '70px';
      settingsPanel.style.transform = 'translateX(-50%)';
    }
  }

  function makePanelDraggable(panel) {
    const handle = panel.querySelector('.pc-title');
    if (!handle) return;

    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;

    function beginDrag(event) {
      if (event.button !== 0) return;
      if (event.target.closest('.pc-close')) return;

      const rect = panel.getBoundingClientRect();
      dragging = true;
      offsetX = event.clientX - rect.left;
      offsetY = event.clientY - rect.top;

      panel.style.transform = 'none';
      panel.style.left = `${rect.left}px`;
      panel.style.top = `${rect.top}px`;

      document.addEventListener('mousemove', moveDrag, true);
      document.addEventListener('mouseup', endDrag, true);

      event.preventDefault();
    }

    function moveDrag(event) {
      if (!dragging) return;

      const pos = clampPanelPosition(
        event.clientX - offsetX,
        event.clientY - offsetY,
        panel
      );

      panel.style.left = `${pos.left}px`;
      panel.style.top = `${pos.top}px`;
    }

    function endDrag() {
      if (!dragging) return;
      dragging = false;

      document.removeEventListener('mousemove', moveDrag, true);
      document.removeEventListener('mouseup', endDrag, true);
      savePanelPosition(panel);
    }

    handle.addEventListener('mousedown', beginDrag);
  }

  function toggleSettings(event) {
    if (event) event.preventDefault();

    if (settingsPanel && settingsPanel.isConnected) {
      settingsPanel.remove();
      settingsPanel = null;
      return;
    }

    settingsPanel = null;

    const panel = document.createElement('div');
    panel.id = 'posting-companion-settings';
    panel.innerHTML = `
      <div class="pc-title">
        <span class="pc-title-main">Posting Companion</span>
        <span class="pc-version">v${VERSION}</span>
        <a class="pc-close" href="javascript:;" title="Close">×</a>
      </div>


      <div class="pc-body">
        <div class="pc-live-status" aria-live="polite"></div>
        <div class="pc-section-title">Posting</div>

        <label>
          <input type="checkbox" data-setting="enabled">
          Enable Human Posting Delay
        </label>

        <label>
          <input type="checkbox" data-setting="queueDuringDelay">
          Queue posts clicked during delay
        </label>

        <label>
          <input type="checkbox" data-setting="showSubmitCountdown">
          Show timer on Submit button
        </label>

        <label>
          <input type="checkbox" data-setting="weightedShorter">
          Favor shorter waits
        </label>

        <label>
          <input type="checkbox" data-setting="bypass">
          Bypass Human Posting Delay
        </label>

        <div class="pc-section-title">Delay</div>

        <div class="pc-row pc-delay-row">
          <span>Range</span>
          <input type="number" min="1" max="600" aria-label="Minimum delay" data-setting="minDelay">
          <span>to</span>
          <input type="number" min="1" max="600" aria-label="Maximum delay" data-setting="maxDelay">
          <span>sec</span>
        </div>

        <div class="pc-section-title">Controls</div>

        <div class="pc-actions">
          <button type="button" data-action="clear">Clear Timer</button>
          <button type="button" data-action="reset-position">Reset window position</button>
        </div>

        <div class="pc-status"></div>
      </div>
    `;

    panel.querySelector('.pc-close').addEventListener('click', toggleSettings);
    panel.querySelector('[data-action="clear"]').addEventListener('click', clearCooldown);
    panel.querySelector('[data-action="reset-position"]').addEventListener('click', resetPanelPosition);

    document.body.appendChild(panel);
    settingsPanel = panel;
    applySavedPanelPosition(panel);
    makePanelDraggable(panel);
    bindAutoSave(panel);
    updateSettingsPanel();
  }

  function applyPanelSettings() {
    if (!settingsPanel) return;

    for (const key of [
      'enabled',
      'queueDuringDelay',
      'showSubmitCountdown',
      'weightedShorter',
      'bypass'
    ]) {
      settings[key] = settingsPanel.querySelector(`[data-setting="${key}"]`).checked;
    }

    let min = clampInt(
      settingsPanel.querySelector('[data-setting="minDelay"]').value,
      1,
      600,
      DEFAULTS.minDelay
    );

    let max = clampInt(
      settingsPanel.querySelector('[data-setting="maxDelay"]').value,
      1,
      600,
      DEFAULTS.maxDelay
    );

    if (max < min) [min, max] = [max, min];

    settings.minDelay = min;
    settings.maxDelay = max;

    settingsPanel.querySelector('[data-setting="minDelay"]').value = min;
    settingsPanel.querySelector('[data-setting="maxDelay"]').value = max;

    saveSettings(true);
  }

  function bindAutoSave(panel) {
    panel.querySelectorAll('input[data-setting]').forEach(input => {
      input.addEventListener('change', applyPanelSettings);
    });
  }


  function registerMenu() {
    GM_registerMenuCommand('Settings', toggleSettings);
  }

  function addToolbarButton() {
    if (document.getElementById('posting-companion-toolbar-button')) return true;

    const container =
      document.querySelector('#shortcuts') ||
      document.querySelector('#header-bar') ||
      document.querySelector('#navtopright');

    if (!container) return false;

    const button = document.createElement('a');
    button.id = 'posting-companion-toolbar-button';
    button.href = 'javascript:;';
    button.title = 'Posting Companion settings';
    button.setAttribute('aria-label', 'Posting Companion settings');
    button.innerHTML = `
      <img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABIAAAASCAYAAABWzo5XAAAC20lEQVR42q1UzWtTeRQ9972XpMbGpk+rBh0dHGkdqO1CEYQutEURsf/BLIRxocIMaAmoDGQxzLhTXAhupPWjUrMRBfEDMV0oFLV11GD6kbaa1GRGTKuTtC/v5b13XCQilUYRvXC5P/jdC/ecw7lAlSApsVhMI6mR1CpvwdcESfVr/7SFNhERJx5P6d5abTsdpwkARFVHrIIdE5HpSg+rQolEIgoAJCemwulsLjtrkpZbzlmTTGdy2eTEVBgAIpGIsiDUaJQqSRkeT3fPWmQ6m2P3hT77cPho6XD4aKmnt8+e+i/HWZMcHk93k5Ro9BOYH3AnxlJdcxY5+M+w2bGj011cu4x+fzl93qXctm2PO/R02JyzyMTYZFdl1kdS5APeeDyu1wT0pKb46rr+2IdlHc+VFaHl8NQAJPD2lYMbZyawUtnsXrx8gYZR/H/UzId2NzaaAKD09/eX11MXtYdCK+tv37rNR0MDyqadP2B5o4KZrAUjX0JTuxeHLjcjU3ysXL96U6mvD9avVxedSWenj4xmMg1KIBAoEybys9cjfPb0CV0HKBku3v3roPf31zjVmcHQlQL8QcFPW2vwZOiZuK5Nj8+3ty5Yd1yzldPaQgqKAKIAqgdoWOeBvlpDcJUGCFDMu4Cn0oePVcvn86wwnrBKlJaWVrl6l7BtF/6gggN9IWg+geYTJO8VEb85h1/+bKGIKiWr1PPu7cyoY/HsfLKX6EmV3rpjf+1H628vFa/qx0BvHqUiUHjjYOBaCls2tbnnL52jYZjzyJ4v//hkl2GSA4n75smxNvfvB22sDTRQhU6fdyl37OqsKr9W5kScaJTqhnVyYnIy17x2zdq9D3OExw/n4KFfaRcVtLRulI72naqu695Ueqpnw/ofT0SjVEXErGqRxIuR8OCrO9mR6UEWnbJFCl+wiFQxLZmintOwfcbINLlwoanqiFGwY83Naz5v2m89I/heh+0984bUi5EYzkAAAAAASUVORK5CYII=" width="18" height="18" alt="" aria-hidden="true">
    `;
    button.addEventListener('click', toggleSettings);

    const spacer = document.createTextNode(' ');
    container.appendChild(spacer);
    container.appendChild(button);
    updateToolbarState();
    return true;
  }

  function installToolbarButton() {
    let attempts = 0;

    function tryInstall() {
      if (addToolbarButton()) return;

      attempts += 1;
      if (attempts < 20) {
        setTimeout(tryInstall, 500);
      }
    }

    tryInstall();
  }

  function init() {
    addStyle();
    registerMenu();
    installToolbarButton();
    render();
    scheduleTick();
  }


  window.addEventListener('resize', function () {
    if (!settingsPanel) return;

    const rect = settingsPanel.getBoundingClientRect();
    settingsPanel.style.transform = 'none';

    const pos = clampPanelPosition(rect.left, rect.top, settingsPanel);
    settingsPanel.style.left = `${pos.left}px`;
    settingsPanel.style.top = `${pos.top}px`;
    savePanelPosition(settingsPanel);
  });

  document.addEventListener('4chanXInitFinished', addToolbarButton, true);
  document.addEventListener('4chanXInitFinished_', addToolbarButton, true);

  // Start the delay after a confirmed successful post.
  document.addEventListener('QRPostSuccessful', startCooldown, true);
  document.addEventListener('QRPostSuccessful_', startCooldown, true);

  // Handle button and form submissions.
  document.addEventListener('click', event => {
    if (isSubmitTarget(event.target)) blockOrQueue(event);
  }, true);

  document.addEventListener('submit', event => {
    if (isQRForm(event.target)) blockOrQueue(event);
  }, true);

  // Synchronize timer and settings across tabs.
  GM_addValueChangeListener(KEYS.cooldownUntil, (_name, _oldValue, newValue) => {
    cooldownUntil = Number(newValue) || 0;
    render();
    scheduleTick();
  });

  GM_addValueChangeListener(KEYS.settings, (_name, _oldValue, newValue) => {
    settings = Object.assign({}, DEFAULTS, newValue || {});
    render();
    scheduleTick();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
