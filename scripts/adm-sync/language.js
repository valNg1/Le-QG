// Langage commun GitHub -> ADM. Module pur, partagé par la fonction Edge, le client CI et les tests.
export const TOOLS=['chatgpt','codex','claude-code','val'];
const KEY=/^[A-Z]{3}-\d{4}$/;
const PRIO={must:'must',indispensable:'must',haute:'high',high:'high',moyenne:'medium',medium:'medium',basse:'low',low:'low'};
const plain=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
export const slugTitle=s=>plain(s).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export const FICHE_PATH=/^adm\/needs\/[A-Za-z0-9][A-Za-z0-9_-]*\.md$/;

export function parseCommit(message){
  const lines=String(message||'').normalize('NFC').split(/\r?\n/);
  const out={title:(lines[0]||'').trim().slice(0,200),commands:[],errors:[],po:null,tool:'inconnu',linked:false};
  for(const l of lines){
    let m;
    if((m=l.match(/^\s*PO\s*:\s*["«“]\s*(.*?)\s*["»”]\s*$/i))&&m[1].trim())out.po=m[1].trim().slice(0,1000);
    else if((m=l.match(/^\s*Outil\s*:\s*(\S+)\s*$/i))&&TOOLS.includes(m[1].toLowerCase()))out.tool=m[1].toLowerCase();
  }
  for(const l of lines){
    const m=l.match(/^\s*ADM\s*:\s*(.+?)\s*$/i);if(!m)continue;
    out.linked=true;
    const raw=m[1],err=t=>out.errors.push('« '+raw.slice(0,120)+' » : '+t);
    const v=raw.match(/^(NEED|GO\s+DEV|GO\s+PROD|VALID[ÉéEe]|REFUS[ÉéEe]|BUG)(?=\s|$|:)\s*(.*)$/iu);
    if(!v){err('commande inconnue');continue;}
    const verb=plain(v[1]).toUpperCase().replace(/\s+/g,' '),rest=v[2].trim();
    if(verb==='NEED'){
      if(!FICHE_PATH.test(rest)){err('fiche attendue : adm/needs/<nom>.md');continue;}
      out.commands.push({verb,key:null,text:null,file:rest});continue;
    }
    const cut=rest.indexOf(':'),head=cut<0?rest:rest.slice(0,cut),text=cut<0?'':rest.slice(cut+1).trim();
    const keys=head.split(/[\s,]+/).filter(Boolean).map(k=>k.toUpperCase());
    if(!keys.length||!keys.every(k=>KEY.test(k))){err('clé attendue, par exemple ESG-0096');continue;}
    if((verb==='VALIDE'||verb==='REFUSE')&&!out.po){err('ligne PO: "phrase exacte" manquante');continue;}
    if(verb==='REFUSE'&&!text){err('motif manquant');continue;}
    if(verb==='BUG'&&!text){err('description manquante');continue;}
    for(const key of new Set(keys))out.commands.push({verb,key,text:text.slice(0,3000)||null,file:null});
  }
  return out;
}

const HEAD=/^##\s+(?:([A-Z]{3}-\d{4})\s*[—–-]\s*)?(.+?)\s*$/;
export function parseFiche(text,path){
  const f={path,title:'',type:'need',need:'',functional:[],technical:'',us:[],errors:[]};
  let body=String(text||'').replace(/\r\n/g,'\n');
  const fm=body.match(/^---\n([\s\S]*?)\n---\n?/);
  if(fm){
    body=body.slice(fm[0].length);
    for(const l of fm[1].split('\n')){const m=l.match(/^(\w+)\s*:\s*(.*?)\s*$/);if(!m)continue;
      if(m[1]==='titre')f.title=m[2].slice(0,200);if(m[1]==='type')f.type=m[2]==='us'?'us':'need';}
  }
  const sec={};let cur=null;
  for(const l of body.split('\n')){
    const h=l.match(/^#\s+(.+?)\s*$/);
    if(h){const k=slugTitle(h[1]);cur=k==='need'||k==='besoin'?'need':k.startsWith('spec fonctionnelle')?'functional':k.startsWith('spec technique')?'technical':k==='us'||k.startsWith('user stories')?'us':null;if(cur)sec[cur]=sec[cur]||[];continue;}
    if(cur)sec[cur].push(l);
  }
  const blocks=lines=>{const r=[];for(const l of lines||[]){const h=l.match(HEAD);if(h)r.push({key:h[1]||null,title:h[2].slice(0,200),lines:[]});else if(r.length)r[r.length-1].lines.push(l);}return r;};
  f.need=(sec.need||[]).join('\n').trim();f.technical=(sec.technical||[]).join('\n').trim();
  f.functional=blocks(sec.functional).map(b=>({title:b.title,statement:b.lines.join('\n').trim()||b.title}));
  if(!f.functional.length&&(sec.functional||[]).join('').trim())f.functional=[{title:f.title,statement:sec.functional.join('\n').trim()}];
  f.us=blocks(sec.us).map(b=>{
    const u={key:b.key,title:b.title,priority:'medium',description:'',acceptance:''};const d=[],a=[];let inA=false;
    for(const l of b.lines){const p=l.match(/^\s*Priorit[ée]\s*:\s*(\S+)/i);
      if(p){u.priority=PRIO[plain(p[1]).toLowerCase()]||'medium';continue;}
      if(/^\s*Crit[èe]res d['’]acceptation\s*:?\s*$/i.test(l)){inA=true;continue;}
      (inA?a:d).push(l);}
    u.description=d.join('\n').trim();u.acceptance=a.join('\n').trim();return u;
  });
  if(!f.title)f.errors.push('titre manquant');
  if(!f.us.length)f.errors.push('aucune US');
  if(f.type==='need'){if(!f.need)f.errors.push('section Need vide');if(!f.functional.length)f.errors.push('section Spec fonctionnelle vide');if(!f.technical)f.errors.push('section Spec technique vide');}
  if(f.us.some(u=>!u.acceptance&&!u.key))f.errors.push('US sans critères d’acceptation');
  if(new Set(f.us.map(u=>slugTitle(u.title))).size!==f.us.length)f.errors.push('deux US portent le même titre');
  return f;
}

export function writeKeys(text,us){
  const by=new Map((us||[]).map(u=>[slugTitle(u.title),u.key]));let inUs=false;
  return String(text).split('\n').map(l=>{
    const s=l.match(/^#\s+(.+?)\s*$/);if(s){const k=slugTitle(s[1]);inUs=k==='us'||k.startsWith('user stories');return l;}
    const h=inUs&&l.match(HEAD);if(!h||h[1])return l;
    const k=by.get(slugTitle(h[2]));return k?'## '+k+' — '+h[2]:l;
  }).join('\n');
}
