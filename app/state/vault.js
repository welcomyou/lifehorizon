'use strict';
// Web Crypto only. Keys live in this closure until the document is discarded.
const profileVault = (() => {
  const slot = 'lifehorizon.vault.v1';
  const dialog = document.getElementById('vaultDialog');
  const el = id => document.getElementById(id);
  const bytes = value => new TextEncoder().encode(value);
  const random = size => crypto.getRandomValues(new Uint8Array(size));
  const decode = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
  function encode(arr) {
    let s = '';
    for (let i=0; i<arr.length; i+=8192) s += String.fromCharCode(...arr.subarray(i,i+8192));
    return btoa(s);
  }
  async function derive(password, salt) {
    if (salt.length !== 16) throw Error('salt');
    const base = await crypto.subtle.importKey('raw',bytes(password),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},
      base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  async function seal(kind, value, secret, salt) {
    const iv = random(12);
    const data = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes(kind)},secret,bytes(value));
    return {kind,salt:encode(salt),iv:encode(iv),data:encode(new Uint8Array(data))};
  }
  async function open(kind, box, secret) {
    const iv = decode(box.iv);
    if (box.kind !== kind || iv.length !== 12) throw Error('format');
    const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:bytes(kind)},secret,decode(box.data));
    return new TextDecoder('utf-8',{fatal:true}).decode(plain);
  }
  function snapshot() {
    const map = new Map();
    for (const name of Object.keys(localStorage).sort()) {
      if (name===SAVE_KEY || name===PROFILE_META_KEY || name.startsWith(SAVE_KEY+'_backup_') ||
          name.startsWith('lifehorizon.profiles.v1.')) map.set(name,localStorage.getItem(name));
    }
    return map;
  }
  let key, salt, records, previous, passwordHint, pending = Promise.resolve(), dirty = false, revision = 0;
  const warn = message => { el('vaultNotice').textContent=message; el('vaultNotice').hidden=!message; };
  function changed() {
    const seq = ++revision;
    dirty = true;
    pending = pending.catch(()=>{}).then(async()=>{
      if (seq!==revision) return;
      const box = await seal(slot,JSON.stringify([...records]),key,salt);
      const next = JSON.stringify({...box,hint:passwordHint});
      await navigator.locks.request(slot,()=>{
        if (localStorage.getItem(slot)!==previous) throw Error('conflict');
        localStorage.setItem(slot,next);
        previous = next;
        if (seq===revision) { dirty=false; warn(''); }
      });
    });
    pending.catch(()=>warn('Chưa lưu được kho mã hóa. Kiểm tra dung lượng hoặc tab khác. Hãy xuất JSON trước khi rời trang.'));
  }
  const memory = {
    get length(){return records.size;},
    key(i){return [...records.keys()][i] ?? null;},
    getItem(k){return records.get(k) ?? null;},
    setItem(k,v){if(records.get(k)!==v){records.set(k,v);changed();}},
    removeItem(k){if(records.delete(k)) changed();}
  };
  function storage() {
    if (records) return memory;
    if (localStorage.getItem(slot)!==null) throw Error('Kho đã khóa. Tải lại trang để mở khóa.');
    return localStorage;
  }
  function ask(mode, action) {
    const setup = mode==='setup', unlock = mode==='unlock', disabling = mode==='disable';
    const password=el('vaultPassword'), repeat=el('vaultRepeat'), ok=el('vaultOk'), cancel=el('vaultCancel');
    el('vaultTitle').textContent=setup?'Mã hóa hồ sơ':disabling?'Tắt mã hóa':unlock?'Mở khóa hồ sơ':'Mở bản sao mã hóa';
    el('vaultHelp').textContent=setup?'Đóng các tab LifeHorizon khác. Dùng cụm mật khẩu riêng từ 8 ký tự. Nếu quên, bạn sẽ mất quyền truy cập cả hồ sơ và bản sao mã hóa.':'Nhập mật khẩu đã dùng khi mã hóa. Mật khẩu chỉ được xử lý trên thiết bị này.';
    if(disabling)el('vaultHelp').textContent='Nhập mật khẩu hiện tại. Hồ sơ, bản nháp và bản tự lưu còn lại sẽ lưu ở dạng rõ trên trình duyệt này. Các file đã xuất vẫn cần mật khẩu cũ.';
    if(mode==='import' && !key)el('vaultHelp').textContent+=' Kho hiện tại chưa mã hóa. Nếu tiếp tục, dữ liệu nhập sẽ lưu ở dạng rõ. Bạn có thể hủy và bật mã hóa trước.';
    const hint=el('vaultHint'), hintText=el('vaultHintText');
    hint.value='';
    hint.hidden=el('vaultHintHelp').hidden=!setup;
    hintText.hidden=!unlock;
    hintText.textContent=unlock && passwordHint ? 'Gợi ý mật khẩu: '+passwordHint : 'Kho này chưa có gợi ý mật khẩu.';
    const recovery=el('vaultRecovery');
    recovery.hidden=!unlock;
    recovery.open=false;
    password.value=repeat.value='';
    password.autocomplete=setup?'new-password':'current-password';
    repeat.hidden=!setup;
    ok.textContent=setup?'Bật mã hóa':disabling?'Tắt mã hóa':'Mở khóa';
    cancel.hidden=unlock;
    ok.disabled=cancel.disabled=false;
    const error=el('vaultError');
    error.textContent='';
    dialog.oncancel=e=>{if(unlock || ok.disabled)e.preventDefault();};
    cancel.onclick=()=>dialog.close();
    dialog.onclose=()=>{password.value=repeat.value=hint.value='';};
    ok.onclick=async()=>{
      if(ok.disabled)return;
      if (!password.value || (setup && (password.value.trim().length<8 || password.value!==repeat.value))) {
        error.textContent='Kiểm tra độ dài và nhập lại mật khẩu trùng khớp.';return;
      }
      const reminder=hint.value.trim();
      if(setup && (!reminder || reminder.toLowerCase().includes(password.value.trim().toLowerCase()))){
        error.textContent='Nhập gợi ý dễ nhớ và không ghi mật khẩu trong gợi ý.';return;
      }
      ok.disabled=cancel.disabled=true;
      error.textContent='Đang xử lý…';
      try {
        const done=await action(password.value,reminder);
        password.value=repeat.value='';
        dialog.close();
        if(done) done();
      } catch(e) {
        ok.disabled=cancel.disabled=false;
        error.textContent=disabling?'Không thể tắt mã hóa. Kiểm tra mật khẩu, dung lượng và các tab khác.':setup?'Không thể bật mã hóa. Kiểm tra dung lượng, HTTPS và các tab khác.':'Sai mật khẩu hoặc dữ liệu không đọc được. Hãy thử lại.';
      }
    };
    dialog.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();ok.click();}};
    dialog.showModal();password.focus();
  }
  async function disable(password) {
    await pending;
    const saved = previous, seq = revision;
    const box = JSON.parse(saved);
    await open(slot,box,await derive(password,decode(box.salt)));
    await navigator.locks.request(slot,()=>{
      if(dirty || seq!==revision || localStorage.getItem(slot)!==saved)throw Error('conflict');
      if(snapshot().size)throw Error('plaintext conflict');
      const written=[];
      try {
        for(const [name,value] of records){
          localStorage.setItem(name,value);
          written.push(name);
        }
        localStorage.removeItem(slot);
      } catch(error) {
        for(const name of written)localStorage.removeItem(name);
        throw error;
      }
      records=key=salt=previous=null;
    });
    return ()=>location.reload();
  }
  function ready() {
    el('vaultDisable').hidden=false;
    el('vaultDisable').onclick=()=>ask('disable',disable);
    el('vaultToggle').textContent='Khóa ngay';
    el('vaultToggle').onclick=async()=>{
      try { await pending; if(!dirty)location.reload(); } catch { /* warning already visible */ }
    };
  }
  async function setup(password, reminder) {
    const s=random(16), k=await derive(password,s);
    await navigator.locks.request(slot,async()=>{
      const data=snapshot(), raw=JSON.stringify([...data]);
      const box=await seal(slot,raw,k,s), serialized=JSON.stringify({...box,hint:reminder});
      if(await open(slot,JSON.parse(serialized),k)!==raw || localStorage.getItem(slot)!==null ||
          JSON.stringify([...snapshot()])!==raw) throw Error('changed');
      localStorage.setItem(slot,serialized);
      if(localStorage.getItem(slot)!==serialized) throw Error('write');
      key=k;salt=s;records=data;previous=serialized;passwordHint=reminder;
      for(const [name,value] of data) if(localStorage.getItem(name)===value)localStorage.removeItem(name);
    });
    return ready;
  }
  function start(boot) {
    window.addEventListener('pageshow',e=>{if(e.persisted && key)location.reload();});
    window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
    window.addEventListener('storage',e=>{
      if(e.key===slot || e.key===null)warn('Kho đã thay đổi ở tab khác. Xuất bản đang chỉnh rồi tải lại trang.');
    });
    el('vaultToggle').onclick=()=>ask('setup',setup);
    try {previous=localStorage.getItem(slot);} catch {warn('Trình duyệt chặn lưu trữ. Hãy bật lưu trữ rồi tải lại.');return;}
    if(previous===null){boot();return;}
    if(!window.crypto?.subtle || !navigator.locks){
      document.body.inert=true;
      warn('Không thể mở kho. Hãy dùng trình duyệt hỗ trợ Web Crypto và Web Locks trên HTTPS hoặc localhost.');
      return;
    }
    try {
      const savedHint=JSON.parse(previous).hint;
      if(typeof savedHint==='string')passwordHint=savedHint.slice(0,120);
    } catch { /* unlock displays the existing unreadable-data error */ }
    ask('unlock',async password=>{
      const box=JSON.parse(previous), s=decode(box.salt), k=await derive(password,s);
      const data=new Map(JSON.parse(await open(slot,box,k)));
      records=data;key=k;salt=s;
      return ()=>{ready();boot();if(snapshot().size)warn('Còn bản chưa mã hóa do tab cũ. Đóng các tab cũ và kiểm tra dữ liệu trình duyệt.');};
    });
  }
  const fileKind='lifehorizon.backup.v1';
  return {start,storage,flush:()=>pending,get enabled(){return !!key;},
    backup:raw=>seal(fileKind,raw,key,salt),
    read(raw,accept){
      let box;
      try{box=JSON.parse(raw);}catch{ return accept(raw); }
      if(box?.kind!==fileKind)return accept(raw);
      ask('import',async password=>{
        const plain=await open(fileKind,box,await derive(password,decode(box.salt)));
        return ()=>accept(plain);
      });
    }};
})();
