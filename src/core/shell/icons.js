(() => {
  window.ZhiwoBrand = `<svg width="42" height="42" viewBox="0 0 46 46" fill="currentColor" aria-hidden="true">
    <path d="M3 12 22 1l20 11-7 4-13-7-12 7zM3 16l7 4v9l8 5v8L3 33zM43 15v18L23 45v-9l13-7V19z"/>
    <path d="M13 17h19v4l-10 7h10l-8 5h-11v-5l10-7H13z" fill="var(--ink)"/>
  </svg>`;
  const paths = {
    dashboard:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    'analysis-lab':'M8 3h8 M10 3v7l-6 9q-1 2 2 2h12q3 0 2-2l-6-9V3 M8 14h8 M11 17h.5',
    'ai-hub':'M6 6h12v12H6z M9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4 M10 10h4v4h-4z',
    waketime:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l4 2',
    fitness:'M2 12h5l3-8 4 16 3-8h5',
    workorder:'M9 4H5v17h14V4h-4 M9 3h6v4H9z M8 11l1 1 2-2m2 1h3 M8 16l1 1 2-2m2 1h3',
    vault:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5',
    rack:'M3 6h6m4 0h8M3 12h12m4 0h2M3 18h3m4 0h11M9 4h4v4H9zM15 10h4v4h-4zM6 16h4v4H6z'
  };
  window.ZhiwoIcon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
  window.ZhiwoDockArt = `<svg viewBox="0 0 200 164" aria-hidden="true">
    <g stroke="var(--accent)" fill="none">
      <ellipse cx="100" cy="143" rx="74" ry="13" opacity=".4"/><ellipse cx="100" cy="143" rx="54" ry="8" stroke-dasharray="10 4" stroke-width="2"/>
      <path d="M100 42V26m-76 32h9m-4-5v10m132 31h12m-6-6v12" stroke-width="2"/>
      <circle cx="100" cy="23" r="5" fill="var(--trace)"/>
      <g fill="var(--raised)" stroke-width="2"><rect x="41" y="62" width="118" height="26" rx="10"/>
        <path d="M73 95q-12 44 27 44t27-44z"/><path d="M65 100q-17 4-11 22l11-6zM135 100q17 4 11 22l-11-6z"/>
        <rect x="50" y="39" width="100" height="64" rx="26" fill="var(--ink2)"/></g>
      <rect x="58" y="48" width="84" height="46" rx="19" fill="var(--field)" stroke="none"/>
      <path d="M79 66v9m42-9v9" stroke-width="7" stroke-linecap="round"/>
      <path d="M94 76q6 7 12 0" stroke-width="2.5"/><path d="M100 110l7 6-7 6-7-6z" fill="var(--trace)" stroke="none"/>
    </g></svg>`;
})();
