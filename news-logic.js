'use strict';
/* Affichage des actualités : les textes viennent d'éditeurs tiers et ne doivent jamais être interprétés comme du code. */
(function(root){
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const web=v=>/^https?:\/\//i.test(String(v??''))?esc(v):'';
 const vignette='width:72px;height:72px;border-radius:var(--r-sm);flex-shrink:0;';
 function card(a){
  const url=web(a.url),image=web(a.image);
  return `
    <a ${url?`href="${url}" target="_blank" rel="noopener noreferrer"`:''} style="display:flex;gap:12px;background:var(--surface);border-radius:var(--r-sm);border:1px solid var(--border);padding:12px;margin-bottom:8px;cursor:pointer;transition:border-color .15s;text-decoration:none;color:inherit;">
      ${image?`<img src="${image}" alt="" style="${vignette}object-fit:cover;" onerror="this.style.display='none'">`:`<div style="${vignette}background:var(--surface2);display:flex;align-items:center;justify-content:center;font-size:28px;">📰</div>`}
      <div style="flex:1;min-width:0;">
        <div style="font-size:10px;font-weight:700;color:var(--yellow);text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px;">${esc(a.source)}</div>
        <div style="font-size:13px;font-weight:600;color:var(--text);line-height:1.4;margin-bottom:4px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${esc(a.title)}</div>
        ${a.desc?`<div style="font-size:11px;color:var(--muted);line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${esc(a.desc)}</div>`:''}
        <div style="font-size:10px;color:var(--muted2);margin-top:4px;">${esc(a.date)}</div>
      </div>
    </a>`;
 }
 const api={card};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.NewsLogic=api;
})(typeof window!=='undefined'?window:globalThis);
