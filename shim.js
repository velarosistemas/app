/* Velaro web: login por link no e-mail (Supabase Auth) e a mesma interface de dados do app do Claude. */
(()=>{
const SB_URL='https://rzwpycxttbzbknvgoyxe.supabase.co';
const SB_KEY='sb_publishable_tQKti_yWSjVLCH_I0nHS1w_CrCekR1T';
const sb=window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:'implicit'}});
window.sb=sb;
const $=s=>document.querySelector(s);
let pronto,resolvePronto;pronto=new Promise(r=>resolvePronto=r);
const ME={email:'',nome:'',funcao:null};window.VELARO_ME=ME;

/* ---------- login ---------- */
function telaLogin(msg){document.body.classList.add('auth');$('#login').hidden=false;if(msg)$('#lmsg').textContent=msg}
async function entrar(session){
  ME.email=String(session.user.email||'').toLowerCase();
  const {data,error}=await sb.from('app_usuarios').select('nome,funcao').eq('email',ME.email).maybeSingle();
  if(error||!data){telaLogin(`O e-mail ${ME.email} não tem acesso. Peça ao gestor para cadastrar você.`);$('#lform').hidden=true;$('#lsair').hidden=false;return}
  ME.nome=data.nome;ME.funcao=data.funcao;
  document.body.classList.remove('auth');$('#login').hidden=true;
  $('#quem').textContent=`${ME.nome} · ${ME.funcao==='admin'?'Gestor':ME.funcao==='edicao'?'Edição':'Leitura'}`;$('#quem').hidden=false;$('#sair').hidden=false;
  resolvePronto(true);
}
document.addEventListener('DOMContentLoaded',async()=>{
  $('#lform').onsubmit=async e=>{e.preventDefault();const email=$('#lemail').value.trim().toLowerCase();const b=$('#lbtn');
    if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){$('#lemail').focus();return}
    b.disabled=true;$('#lmsg').textContent='Enviando…';
    try{const {data:ok}=await sb.rpc('app_pode_entrar',{p_email:email});
      if(!ok){$('#lmsg').textContent='Este e-mail não está cadastrado. Peça acesso ao gestor.';return}
      const {error}=await sb.auth.signInWithOtp({email,options:{emailRedirectTo:location.origin+location.pathname,shouldCreateUser:true}});
      $('#lmsg').textContent=error?`Não foi possível enviar (${error.message}).`:`Pronto! Abra o e-mail que enviamos para ${email} e toque no link para entrar.`}
    finally{b.disabled=false}};
  const sair=async()=>{await sb.auth.signOut();location.reload()};$('#sair').onclick=sair;$('#lsair').onclick=sair;
  const {data:{session}}=await sb.auth.getSession();
  if(session)entrar(session);else telaLogin();
  sb.auth.onAuthStateChange((ev,s)=>{if(ev==='SIGNED_IN'&&s&&!ME.funcao)entrar(s)});
});

/* ---------- banco: mesma interface do app (coleções e documentos) ---------- */
const subs=new Map();const cache=new Map();const timers=new Map();
const snapDoc=(id,data)=>({id,exists:data!=null,data:()=>data==null?undefined:structuredClone(data),metadata:{fromCache:false}});
const snapCol=rows=>({docs:rows.map(r=>snapDoc(r.id,r.data)),metadata:{fromCache:false},size:rows.length,empty:!rows.length});
const err=e=>{const x=new Error(e?.message||String(e));x.code=e?.code||'erro';return x};
async function carregar(col){
  let rows=[],from=0;
  for(;;){const {data,error}=await sb.from('app_docs').select('id,data').eq('col',col).range(from,from+999);if(error)throw err(error);rows=rows.concat(data);if(data.length<1000)break;from+=1000}
  cache.set(col,rows);return rows}
function avisar(col){const ls=subs.get(col);if(!ls)return;const rows=cache.get(col)||[];
  for(const s of ls){try{if(s.id!=null){const r=rows.find(x=>x.id===s.id);s.cb(snapDoc(s.id,r?r.data:null))}else s.cb(snapCol(rows))}catch(e){console.error(e)}}}
function recarregar(col){clearTimeout(timers.get(col));timers.set(col,setTimeout(async()=>{try{await carregar(col);avisar(col)}catch(e){for(const s of subs.get(col)||[])s.err?.(e)}},250))}
let canal=null;
function ouvir(){if(canal)return;canal=sb.channel('app_docs').on('postgres_changes',{event:'*',schema:'public',table:'app_docs'},p=>{const col=(p.new&&p.new.col)||(p.old&&p.old.col);if(col)recarregar(col);else for(const c of subs.keys())recarregar(c)}).subscribe()}
function inscrever(col,id,cb,er){ouvir();const s={id,cb,err:er};if(!subs.has(col))subs.set(col,new Set());subs.get(col).add(s);
  if(cache.has(col))setTimeout(()=>avisar(col),0);else carregar(col).then(()=>avisar(col)).catch(e=>er?.(err(e)));
  return()=>subs.get(col)?.delete(s)}
const split=p=>{const i=p.indexOf('/');return[p.slice(0,i),p.slice(i+1)]};
async function gravar(col,id,data){const {error}=await sb.from('app_docs').upsert({col,id,data},{onConflict:'col,id'});if(error)throw err(error);
  const rows=cache.get(col);if(rows){const r=rows.find(x=>x.id===id);if(r)r.data=data;else rows.push({id,data});avisar(col)}}
function docRef(path){const [col,id]=split(path);return{id,
  async get(){const {data,error}=await sb.from('app_docs').select('data').eq('col',col).eq('id',id).maybeSingle();if(error)throw err(error);return snapDoc(id,data?data.data:null)},
  set:data=>gravar(col,id,JSON.parse(JSON.stringify(data))),
  async update(part){const {data,error}=await sb.from('app_docs').select('data').eq('col',col).eq('id',id).maybeSingle();if(error)throw err(error);if(!data)throw err({code:'not-found',message:'documento não existe'});
    const novo={...data.data};for(const [k,v] of Object.entries(part)){if(v&&typeof v==='object'&&v.__delete__)delete novo[k];else novo[k]=JSON.parse(JSON.stringify(v))}return gravar(col,id,novo)},
  async delete(){const {error}=await sb.from('app_docs').delete().eq('col',col).eq('id',id);if(error)throw err(error);const rows=cache.get(col);if(rows){cache.set(col,rows.filter(r=>r.id!==id));avisar(col)}},
  onSnapshot:(cb,er)=>inscrever(col,id,cb,er)}}
function colRef(col,filtros=[]){return{
  doc:id=>docRef(col+'/'+(id??(Date.now().toString(36)+Math.random().toString(36).slice(2,8)))),
  where:(f,op,v)=>colRef(col,[...filtros,[f,op,v]]),
  async get(){const rows=await carregar(col);return snapCol(rows.filter(r=>filtros.every(([f,op,v])=>op==='=='?r.data?.[f]===v:true)))},
  async add(data){const id=Date.now().toString(36)+Math.random().toString(36).slice(2,8);await gravar(col,id,JSON.parse(JSON.stringify(data)));return{id}},
  onSnapshot:(cb,er)=>inscrever(col,null,cb,er)}}
const DB={collection:c=>colRef(c),doc:p=>docRef(p)};

/* ---------- arquivos ---------- */
const DL={async save({filename,data}){const url=URL.createObjectURL(data instanceof Blob?data:new Blob([data]));const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000)}};

const USER={isOwner:async()=>ME.funcao==='admin',canEdit:async()=>ME.funcao==='admin',can:async k=>k==='data.write'?['admin','edicao'].includes(ME.funcao):null,id:async()=>ME.email,me:async()=>({id:ME.email,name:ME.nome,email:ME.email})};
window.claude={use:async name=>{await pronto;return name==='db'?DB:name==='downloads'?DL:name==='user'?USER:null}};
})();
