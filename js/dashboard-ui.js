(() => {
  const paths = {
    people:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4"/><circle cx="9" cy="7" r="4"/><path d="M17 3a4 4 0 0 1 0 8"/>',
    pin:'<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
    activity:'<path d="M3 12h4l3-7 4 14 3-7h4"/>',
    file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8m-8 4h8"/>',
    mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    shield:'<path d="M12 22s7-3 7-10V5l-7-3-7 3v7c0 7 7 10 7 10Z"/><path d="m9 12 2 2 4-4"/>'
  };
  const tones=['blue','gold','red','green','indigo'];
  const format=value=>Number(value ?? 0).toLocaleString('fr-CD');
  window.dashboardUI = {
    metrics(target, rows) {
      target.classList.add('dash-kpis');
      target.innerHTML=rows.map(([label,value,icon='activity'],i)=>`<div class="dash-metric tone-${tones[i%tones.length]}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[icon] || paths.activity}</svg>
        <strong>${esc(typeof value==='number' ? format(value) : value)}</strong><span>${esc(label)}</span></div>`).join('');
    },
    cover() {
      return '<div class="profile-cover" aria-hidden="true"><img src="public/images/logo-cdd-asbl.png" alt=""></div>';
    },
    provinceState(p) {
      return p.president ? 'Présidence pourvue' : 'Présidence non renseignée';
    }
  };
})();
