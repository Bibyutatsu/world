function makeSigilSvg(icon, fg) {
  if (icon === 'stag' || icon === 'sun') {
    return `<svg viewBox="0 0 36 36" width="24" height="24"><circle cx="18" cy="18" r="8" fill="${fg}"/><path d="M18 2v6M18 28v6M2 18h6M28 18h6M6 6l5 5M25 25l5 5M30 6l-5 5M11 25l-5 5" stroke="${fg}" stroke-width="2.5" stroke-linecap="round"/></svg>`;
  }
  if (icon === 'dragon') {
    return `<svg viewBox="0 0 36 36" width="24" height="24"><path d="M18 4L31 20L22 17L26 31L18 24L10 31L14 17L5 20Z" fill="${fg}"/></svg>`;
  }
  if (icon === 'wolf' || icon === 'lion') {
    return `<svg viewBox="0 0 36 36" width="24" height="24"><path d="M8 6L14 13H22L28 6L29 22L18 32L7 22Z" fill="${fg}"/></svg>`;
  }
  if (icon === 'falcon') {
    return `<svg viewBox="0 0 36 36" width="24" height="24"><path d="M23 7A11 11 0 1 0 23 29A8.5 8.5 0 1 1 23 7Z" fill="${fg}"/><path d="M12 20L27 11L19 23Z" fill="${fg}"/></svg>`;
  }
  return `<svg viewBox="0 0 36 36" width="24" height="24"><polygon points="18,4 31,18 18,32 5,18" fill="none" stroke="${fg}" stroke-width="3"/><circle cx="18" cy="18" r="4.5" fill="${fg}"/></svg>`;
}

/**
 * Mounts the Game of Thrones interactive toolbar, Lore & House Inspector card,
 * hover tooltip, and GIS attribution line. Tears everything down on dispose().
 */
export function createGotUI({
  attribution,
  onToggleTour,
  onToggleUnfoldAll,
  onToggleRegions,
  onTogglePlaques,
  onReplayRise,
  onNextStop,
}) {
  const root = document.createElement('div');
  root.className = 'got-ui-root';

  const toolbar = document.createElement('div');
  toolbar.className = 'got-toolbar glass';
  toolbar.innerHTML = `
    <button type="button" class="got-btn" data-act="tour">▶ Title Tour</button>
    <button type="button" class="got-btn" data-act="unfold">⚙ Unfold All</button>
    <button type="button" class="got-btn active" data-act="regions">Kingdom Tints</button>
    <button type="button" class="got-btn active" data-act="plaques">Map Plaques</button>
  `;

  const inspector = document.createElement('aside');
  inspector.className = 'got-inspector glass hidden';
  inspector.setAttribute('aria-live', 'polite');

  const hoverTip = document.createElement('div');
  hoverTip.className = 'got-hover-tip glass hidden';

  const credit = document.createElement('div');
  credit.className = 'got-credit';
  credit.textContent = attribution || '';

  root.append(toolbar, inspector, hoverTip, credit);
  document.body.appendChild(root);

  const tourBtn = toolbar.querySelector('[data-act="tour"]');
  const unfoldBtn = toolbar.querySelector('[data-act="unfold"]');
  const regionsBtn = toolbar.querySelector('[data-act="regions"]');
  const plaquesBtn = toolbar.querySelector('[data-act="plaques"]');

  let unfoldAll = false;
  let regionsOn = true;
  let plaquesOn = true;

  tourBtn.addEventListener('click', () => onToggleTour?.());

  unfoldBtn.addEventListener('click', () => {
    unfoldAll = !unfoldAll;
    unfoldBtn.classList.toggle('active', unfoldAll);
    onToggleUnfoldAll?.(unfoldAll);
  });

  regionsBtn.addEventListener('click', () => {
    regionsOn = !regionsOn;
    regionsBtn.classList.toggle('active', regionsOn);
    onToggleRegions?.(regionsOn);
  });

  plaquesBtn.addEventListener('click', () => {
    plaquesOn = !plaquesOn;
    plaquesBtn.classList.toggle('active', plaquesOn);
    onTogglePlaques?.(plaquesOn);
  });

  let activeLandmark = null;

  function showInspector(lm) {
    activeLandmark = lm;
    const [fg, bg] = lm.sigilColors || ['#d4a64a', '#1b1d22'];
    inspector.innerHTML = `
      <div class="got-insp-head">
        <div class="got-sigil-badge" style="background:${bg}">${makeSigilSvg(lm.sigilIcon, fg)}</div>
        <div class="got-insp-titles">
          <div class="got-insp-name">${lm.name}</div>
          <div class="got-insp-sub">${lm.house}</div>
        </div>
        <button type="button" class="got-close-btn" aria-label="Close">×</button>
      </div>
      <div class="got-insp-meta">
        <span class="got-pill">${lm.region}</span>
        <span class="got-pill">${lm.heroTier === 'hero' ? 'Hero Clockwork' : 'Stronghold'}</span>
      </div>
      <p class="got-insp-body">${lm.seat ? `<strong>${lm.seat}:</strong> ` : ''}${lm.lore}</p>
      <div class="got-insp-mech"><strong>Clockwork Mechanism:</strong> ${lm.mechanism}</div>
      <div class="got-insp-actions">
        <button type="button" class="got-btn" data-insp="replay">↻ Replay Rise</button>
        <button type="button" class="got-btn" data-insp="next">Next Stop →</button>
      </div>
    `;
    inspector.classList.remove('hidden');

    inspector.querySelector('.got-close-btn').addEventListener('click', () => {
      hideInspector();
    });
    inspector.querySelector('[data-insp="replay"]').addEventListener('click', () => {
      if (activeLandmark) onReplayRise?.(activeLandmark.id);
    });
    inspector.querySelector('[data-insp="next"]').addEventListener('click', () => {
      onNextStop?.(activeLandmark?.id);
    });
  }

  function hideInspector() {
    activeLandmark = null;
    inspector.classList.add('hidden');
  }

  function setTourActive(active) {
    tourBtn.classList.toggle('tour-active', active);
    tourBtn.textContent = active ? '❚❚ Stop Tour' : '▶ Title Tour';
  }

  function setHoverTip(lm, clientX, clientY) {
    if (!lm) {
      hoverTip.classList.add('hidden');
      return;
    }
    hoverTip.textContent = `${lm.name} · ${lm.region}`;
    hoverTip.style.left = `${clientX}px`;
    hoverTip.style.top = `${clientY}px`;
    hoverTip.classList.remove('hidden');
  }

  return {
    setTourActive,
    showInspector,
    hideInspector,
    setHoverTip,
    dispose() {
      root.remove();
    },
  };
}
