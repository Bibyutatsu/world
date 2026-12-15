function makeCrestSvg(icon, fg) {
  if (icon === 'eye') {
    return `<svg viewBox="0 0 36 36" width="24" height="24"><ellipse cx="18" cy="18" rx="14" ry="7.5" fill="none" stroke="${fg}" stroke-width="2.5"/><ellipse cx="18" cy="18" rx="3" ry="7.5" fill="${fg}"/></svg>`;
  }
  if (icon === 'tree') {
    return `<svg viewBox="0 0 36 36" width="24" height="24"><path d="M18 30V11M18 19L10 11M18 19L26 11M18 14L12 8M18 14L24 8" stroke="${fg}" stroke-width="2.2" stroke-linecap="round"/><circle cx="18" cy="6" r="2.2" fill="${fg}"/></svg>`;
  }
  if (icon === 'star') {
    return `<svg viewBox="0 0 36 36" width="24" height="24"><path d="M18 3v30M3 18h30M8 8l20 20M28 8L8 28" stroke="${fg}" stroke-width="2.2" stroke-linecap="round"/></svg>`;
  }
  if (icon === 'hobbit') {
    return `<svg viewBox="0 0 36 36" width="24" height="24"><circle cx="18" cy="18" r="11" fill="none" stroke="${fg}" stroke-width="3"/><circle cx="18" cy="18" r="2.5" fill="${fg}"/></svg>`;
  }
  if (icon === 'leaf') {
    return `<svg viewBox="0 0 36 36" width="24" height="24"><path d="M18 4C28 13 28 24 18 32C8 24 8 13 18 4Z" fill="${fg}"/></svg>`;
  }
  if (icon === 'crown') {
    return `<svg viewBox="0 0 36 36" width="24" height="24"><path d="M6 26V12l7 6 5-10 5 10 7-6v14Z" fill="${fg}"/></svg>`;
  }
  if (icon === 'volcano' || icon === 'mountain') {
    return `<svg viewBox="0 0 36 36" width="24" height="24"><polygon points="5,28 14,9 22,9 31,28" fill="${fg}"/></svg>`;
  }
  return `<svg viewBox="0 0 36 36" width="24" height="24"><polygon points="18,4 30,18 18,32 6,18" fill="none" stroke="${fg}" stroke-width="2.6"/><circle cx="18" cy="18" r="4" fill="${fg}"/></svg>`;
}

/**
 * Mounts the Middle-earth interactive toolbar, Quest Route legend, Lore Inspector,
 * hover tooltip, and GIS attribution. Tears everything down cleanly on dispose().
 */
export function createLotrUI({
  attribution,
  quests,
  onToggleTour,
  onToggleBeacons,
  onToggleQuests,
  onToggleParchment,
  onTogglePlaques,
  onFocusLandmark,
  onNextStop,
}) {
  const root = document.createElement('div');
  root.className = 'lotr-ui-root';

  const toolbar = document.createElement('div');
  toolbar.className = 'lotr-toolbar glass';
  toolbar.innerHTML = `
    <button type="button" class="lotr-btn" data-act="tour">▶ Fellowship Tour</button>
    <button type="button" class="lotr-btn" data-act="beacons">🔥 Light Beacons</button>
    <button type="button" class="lotr-btn active" data-act="quests">🧭 Quest Routes</button>
    <button type="button" class="lotr-btn" data-act="parchment">📜 Parchment Mode</button>
    <button type="button" class="lotr-btn active" data-act="plaques">🏷 Map Plaques</button>
  `;

  const legend = document.createElement('div');
  legend.className = 'lotr-quest-legend glass';
  legend.innerHTML = (quests || [])
    .map(
      (q) =>
        `<span class="lotr-quest-item"><span class="lotr-quest-dot" style="background:${q.color};color:${q.color}"></span>${q.name}</span>`,
    )
    .join('');

  const inspector = document.createElement('aside');
  inspector.className = 'lotr-inspector glass hidden';
  inspector.setAttribute('aria-live', 'polite');

  const hoverTip = document.createElement('div');
  hoverTip.className = 'lotr-hover-tip glass hidden';

  const credit = document.createElement('div');
  credit.className = 'lotr-credit';
  credit.textContent = attribution || '';

  root.append(toolbar, legend, inspector, hoverTip, credit);
  document.body.appendChild(root);

  const tourBtn = toolbar.querySelector('[data-act="tour"]');
  const beaconsBtn = toolbar.querySelector('[data-act="beacons"]');
  const questsBtn = toolbar.querySelector('[data-act="quests"]');
  const parchmentBtn = toolbar.querySelector('[data-act="parchment"]');
  const plaquesBtn = toolbar.querySelector('[data-act="plaques"]');

  let beaconsOn = false;
  let questsOn = true;
  let parchmentOn = false;
  let plaquesOn = true;

  tourBtn.addEventListener('click', () => onToggleTour?.());

  beaconsBtn.addEventListener('click', () => {
    beaconsOn = !beaconsOn;
    beaconsBtn.classList.toggle('beacons-active', beaconsOn);
    beaconsBtn.textContent = beaconsOn ? '🔥 Beacons Lit' : '🔥 Light Beacons';
    onToggleBeacons?.(beaconsOn);
  });

  questsBtn.addEventListener('click', () => {
    questsOn = !questsOn;
    questsBtn.classList.toggle('active', questsOn);
    legend.classList.toggle('hidden', !questsOn);
    onToggleQuests?.(questsOn);
  });

  parchmentBtn.addEventListener('click', () => {
    parchmentOn = !parchmentOn;
    parchmentBtn.classList.toggle('active', parchmentOn);
    onToggleParchment?.(parchmentOn);
  });

  plaquesBtn.addEventListener('click', () => {
    plaquesOn = !plaquesOn;
    plaquesBtn.classList.toggle('active', plaquesOn);
    onTogglePlaques?.(plaquesOn);
  });

  let activeLandmark = null;

  function showInspector(lm) {
    activeLandmark = lm;
    const [fg, bg] = lm.sigilColors || ['#f0d07a', '#1b2029'];
    inspector.innerHTML = `
      <div class="lotr-insp-head">
        <div class="lotr-crest-badge" style="background:${bg}">${makeCrestSvg(lm.sigilIcon, fg)}</div>
        <div class="lotr-insp-titles">
          <div class="lotr-insp-name">${lm.name}</div>
          <div class="lotr-insp-sub">${lm.house}</div>
        </div>
        <button type="button" class="lotr-close-btn" aria-label="Close">×</button>
      </div>
      <div class="lotr-insp-meta">
        <span class="lotr-pill">${lm.region}</span>
        <span class="lotr-pill">${lm.realm || 'Middle-earth'}</span>
      </div>
      <p class="lotr-insp-body">${lm.lore}</p>
      <div class="lotr-insp-mech"><strong>Architecture & Lore:</strong> ${lm.mechanism}</div>
      <div class="lotr-insp-actions">
        <button type="button" class="lotr-btn" data-insp="focus">⌖ Fly Closer</button>
        <button type="button" class="lotr-btn" data-insp="next">Next Stop →</button>
      </div>
    `;
    inspector.classList.remove('hidden');

    inspector.querySelector('.lotr-close-btn').addEventListener('click', hideInspector);
    inspector.querySelector('[data-insp="focus"]').addEventListener('click', () => {
      if (activeLandmark) onFocusLandmark?.(activeLandmark.id);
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
    tourBtn.textContent = active ? '❚❚ Stop Tour' : '▶ Fellowship Tour';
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
