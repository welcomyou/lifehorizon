'use strict';
/* Đợt 101 — khóa hành vi sau khi người dùng báo:
   (1) bấm ✕ xóa dòng là xóa luôn, bấm nhầm mất dữ liệu → MỌI nút ✕ phải hỏi lại trước khi xóa;
   (2) dialog xóa phải an toàn: Enter = giữ lại, chỉ nút "Xóa" mới xóa;
   (3) bản web trên điện thoại "không lưu được hồ sơ — Lỗi 405": Cloudflare Pages trả index.html (200)
       cho /api/profiles, app nhận nhầm là "có dịch vụ hồ sơ, thư mục trống". */
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {context}=require('./harness');
const root=path.resolve(__dirname,'..');
const tick=()=>new Promise(r=>setImmediate(r));

/* Nút ✕ giả: ghi lại handler, đếm số lần được focus */
function delButton(){
  const h={},b={isConnected:true,focusCount:0,
    addEventListener(t,f){h[t]=f;},focus(){b.focusCount++;}};
  return {b,h};
}
/* appDialog giả: ghi lại dialog đã mở, trả lời qua __answer */
function stubDialog(c){
  const opened=[];
  c.appDialog=opt=>{opened.push(opt);return new Promise(r=>{opt.__answer=r;});};
  return opened;
}

test('Nút ✕ luôn hỏi trước khi xóa: mở dialog "Giữ lại / Xóa" (danger), chưa đồng ý thì chưa xóa',async()=>{
  const c=context(),opened=stubDialog(c),{b,h}=delButton();
  let runs=0;
  c.bindDel(b,()=>{runs++;},()=>({title:'Xóa mốc thu nhập?',html:'Xóa <b>Giai đoạn A</b>'}));
  h.pointerdown({button:0,preventDefault(){}});
  assert.equal(opened.length,1,'bấm ✕ phải mở hộp thoại hỏi');
  assert.equal(opened[0].title,'Xóa mốc thu nhập?');
  assert.equal(opened[0].okText,'Xóa');
  assert.equal(opened[0].cancelText,'Giữ lại');
  assert.equal(opened[0].danger,true,'dialog xóa phải là danger (Enter = giữ lại)');
  assert.equal(runs,0,'chưa đồng ý thì chưa xóa');
  opened[0].__answer(false);await tick();
  assert.equal(runs,0,'bấm Giữ lại → không xóa');
  assert.equal(b.focusCount,1,'giữ lại → con trỏ quay về nút ✕ cho người dùng bàn phím');
});

test('Đồng ý mới xóa; câu hỏi lấy giá trị TỪ STATE tại lúc bấm; vẫn xóa đúng dòng khi danh sách đổi trong lúc hộp thoại mở',async()=>{
  const c=context(),opened=stubDialog(c),{b,h}=delButton();
  const list=[{id:'A',label:'Mốc cũ'},{id:'B',label:'Mốc B'}],row=list[0];
  let runs=0;
  const act=()=>{const i=list.indexOf(row);if(i>=0){list.splice(i,1);runs++;}};
  const ask=()=>({title:'Xóa mốc chi?',html:'Xóa <b>'+row.label+'</b>'});
  c.bindDel(b,act,ask);
  row.label='Mốc đã sửa tên';                 /* state đổi SAU khi gắn handler, TRƯỚC khi bấm */
  h.pointerdown({button:0,preventDefault(){}});
  h.click();                                  /* click phát ngay sau pointerdown → delGuard chặn, không hỏi 2 lần */
  assert.equal(opened.length,1,'pointerdown + click của cùng một cú bấm chỉ mở MỘT hộp thoại');
  h.pointerdown({button:2,preventDefault(){}});   /* chuột phải / giữa không làm gì */
  assert.equal(opened.length,1,'chuột phải không mở hộp thoại');
  /* Câu hỏi phải nêu đúng tên tại LÚC BẤM (đọc lại state qua hàm), không phải tên lúc gắn handler */
  assert.match(opened[0].html,/Mốc đã sửa tên/);
  list.unshift({id:'Z',label:'Mốc chèn trước'}); /* danh sách sắp xếp lại trong lúc hộp thoại mở */
  opened[0].__answer(true);await tick();
  assert.equal(runs,1,'đồng ý → xóa đúng MỘT dòng');
  assert.deepEqual(list.map(x=>x.id),['Z','B'],'xóa đúng dòng theo DANH TÍNH, không theo vị trí');
});

test('Kích hoạt bằng bàn phím (click độc lập sau pointerdown) cũng hỏi; nút không còn trong DOM thì không focus lại',async()=>{
  const c=context(),opened=stubDialog(c),{b,h}=delButton();
  let runs=0;
  c.bindDel(b,()=>{runs++;},()=>({title:'Xóa?',html:'x'}));
  c.delGuard=Date.now()-1000;              /* click độc lập (Enter/Space trên nút ✕), không phải click kế pointerdown */
  h.click();
  assert.equal(opened.length,1,'Enter/Space trên ✕ cũng phải hỏi');
  b.isConnected=false;                     /* danh sách đã vẽ lại trong lúc hộp thoại mở */
  opened[0].__answer(false);await tick();
  assert.equal(runs,0);
  assert.equal(b.focusCount,0,'nút cũ đã rời DOM → không focus');
});

test('ask() trả null = không hỏi (dòng neo — act tự mở dialog giải thích); không truyền ask = hỏi câu chung',async()=>{
  const c=context(),opened=stubDialog(c),{b,h}=delButton();
  let direct=0,generic=0;
  c.bindDel(b,()=>{direct++;},()=>null);
  h.pointerdown({button:0,preventDefault(){}});
  assert.equal(direct,1,'dòng neo: act chạy ngay để tự giải thích');
  assert.equal(opened.length,0,'dòng neo không hỏi');
  const k=delButton();
  c.delGuard=0;
  c.bindDel(k.b,()=>{generic++;});        /* quên truyền ask → vẫn phải hỏi, không được xóa im lặng */
  k.h.click();
  assert.equal(opened.length,1,'thiếu ask vẫn hỏi');
  assert.equal(opened[0].title,'Xóa dòng này?');
  assert.equal(opened[0].danger,true);
  assert.equal(generic,0);
  opened[0].__answer(true);await tick();
  assert.equal(generic,1);
});

/* DOM giả cho appDialog: một mask + .modal + hàng nút; press(key) bắn keydown như bàn phím */
function dialogDom(){
  const mk=()=>{const s=new Set();return {classList:{add(c){s.add(c);},remove(c){s.delete(c);},toggle(c,f){if(f)s.add(c);else s.delete(c);},contains(c){return s.has(c);}}};};
  const box=mk(),btns={children:[],
    set innerHTML(v){if(v==='')this.children=[];},get innerHTML(){return '';},
    appendChild(b){this.children.push(b);}};
  const mask=Object.assign(mk(),{onclick:null,querySelector:()=>box});
  const els={appModal:mask,amTitle:{},amBody:{},amBtns:btns};
  const doc={activeElement:null,handler:null,
    createElement(){const b={className:'',isConnected:true};b.focus=()=>{doc.activeElement=b;};return b;},
    addEventListener(t,f){doc.handler=f;},removeEventListener(){doc.handler=null;},
    press(key){if(doc.handler)doc.handler({key,preventDefault(){}});}};
  return {els,doc,mask,box,btns};
}
function dialogCtx(){
  const c=context(),d=dialogDom();
  c.$=id=>d.els[id];c.document=d.doc;
  return Object.assign(c,{d});
}

test('Dialog xóa (danger:true): con trỏ nằm ở nút hủy, Enter ở đâu cũng GIỮ LẠI trừ khi đang đứng trên nút OK; nút OK đỏ',async()=>{
  const c=dialogCtx();
  let done=null;const p=new Promise(r=>{done=r;});let result=null;
  c.appDialog({title:'Xóa?',html:'x',okText:'Xóa',cancelText:'Giữ lại',danger:true}).then(v=>{result=v;});
  const [cancel,ok]=c.d.btns.children;
  assert.equal(c.d.doc.activeElement,cancel,'mặc định trọng số về nút hủy');
  assert.equal(c.d.box.classList.contains('danger'),true,'.modal.danger → nút Xóa màu đỏ');
  c.d.doc.press('Enter');
  await tick();
  assert.equal(result,false,'Enter khi đang ở nút hủy → giữ lại');
  assert.equal(c.d.mask.classList.contains('show'),false);
  assert.equal(c.d.box.classList.contains('danger'),false,'đóng dialog phải gỡ class danger');
  assert.equal(c.d.doc.handler,null,'gỡ listener keydown');
  /* Enter khi con trỏ ĐANG đứng trên nút OK → người dùng chủ ý, được xóa */
  let result2=null;
  c.appDialog({title:'Xóa?',html:'x',okText:'Xóa',cancelText:'Giữ lại',danger:true}).then(v=>{result2=v;});
  assert.equal(c.d.btns.children.length,2,'mở dialog mới phải xóa hàng nút của dialog trước');
  c.d.btns.children[1].focus();c.d.doc.press('Enter');await tick();
  assert.equal(result2,true);
  /* Bấm nút vẫn hoạt động bình thường */
  let result3=null;
  c.appDialog({title:'Xóa?',html:'x',okText:'Xóa',cancelText:'Giữ lại',danger:true}).then(v=>{result3=v;});
  c.d.btns.children[0].onclick();await tick();
  assert.equal(result3,false);
});

test('Dialog thường giữ nguyên hành vi cũ: con trỏ ở nút OK, Enter = đồng ý',async()=>{
  const c=dialogCtx();let result=null;
  c.appDialog({title:'Thông báo',html:'x',okText:'Đã hiểu',cancelText:'Huỷ'}).then(v=>{result=v;});
  assert.equal(c.d.doc.activeElement,c.d.btns.children[1],'trọng số ở nút OK như trước');
  assert.equal(c.d.box.classList.contains('danger'),false);
  c.d.doc.press('Enter');await tick();
  assert.equal(result,true);
  let result2=null;
  c.appDialog({title:'Thông báo',html:'x'}).then(v=>{result2=v;});
  assert.equal(c.d.btns.children.length,1,'không có cancelText thì chỉ một nút OK');
  c.d.doc.press('Escape');await tick();
  assert.equal(result2,false,'Esc = đóng');
});

/* Đợt 105 — hộp thoại 3 lựa chọn khi chuyển hồ sơ còn thay đổi chưa lưu */
test('appDialog 3 nút: nút giữa trả về "mid", "Không chuyển" xanh là mặc định, Enter ở đâu cũng ở lại trừ khi đứng trên nút OK',async()=>{
  const c=dialogCtx();let result=null;
  c.appDialog({title:'Có thay đổi chưa lưu',html:'x',cancelText:'Không chuyển',cancelPrimary:true,midText:'Chuyển không lưu',okText:'Chuyển có lưu'}).then(v=>{result=v;});
  const [stay,mid,ok]=c.d.btns.children;
  assert.equal(c.d.btns.children.length,3,'ba nút: Không chuyển / Chuyển không lưu / Chuyển có lưu');
  assert.equal(stay.className,'mcancel mprimary','"Không chuyển" mang màu xanh chính');
  assert.equal(mid.className,'mcancel');
  assert.equal(ok.className,'mok');
  assert.equal(c.d.doc.activeElement,stay,'mặc định trọng số về "Không chuyển"');
  c.d.doc.press('Enter');await tick();
  assert.equal(result,false,'Enter khi đang ở "Không chuyển" → ở lại');
  assert.equal(c.d.doc.handler,null,'đóng dialog gỡ listener keydown');
  let result2=null;
  c.appDialog({title:'x',html:'x',cancelText:'Không chuyển',cancelPrimary:true,midText:'Chuyển không lưu',okText:'Chuyển có lưu'}).then(v=>{result2=v;});
  assert.equal(c.d.btns.children.length,3,'mở dialog mới phải xóa hàng nút của dialog trước');
  c.d.btns.children[1].onclick();await tick();
  assert.equal(result2,'mid','nút giữa = chuyển luôn không lưu');
  let result3=null;
  c.appDialog({title:'x',html:'x',cancelText:'Không chuyển',cancelPrimary:true,midText:'Chuyển không lưu',okText:'Chuyển có lưu'}).then(v=>{result3=v;});
  c.d.btns.children[2].focus();c.d.doc.press('Enter');await tick();
  assert.equal(result3,true,'Enter ngay trên "Chuyển có lưu" → lưu và chuyển');
  let result4=null;
  c.appDialog({title:'x',html:'x',cancelText:'Không chuyển',cancelPrimary:true,midText:'Chuyển không lưu',okText:'Chuyển có lưu'}).then(v=>{result4=v;});
  c.d.btns.children[0].onclick();await tick();
  assert.equal(result4,false,'bấm "Không chuyển" → ở lại');
  /* Không thể lưu (okText:null) — chỉ còn hai nút, nút giữa là "chuyển luôn" */
  let result5=null;
  c.appDialog({title:'x',html:'x',cancelText:'Không chuyển',cancelPrimary:true,midText:'Chưa có hồ sơ để lưu — chuyển luôn',okText:null}).then(v=>{result5=v;});
  assert.equal(c.d.btns.children.length,2,'không thể lưu thì ẩn nút "Chuyển có lưu"');
  c.d.btns.children[1].onclick();await tick();
  assert.equal(result5,'mid');
});

test('prGuardDirty: MỘT hộp thoại ba lựa chọn thay hai hộp — Không chuyển / Chuyển không lưu / Chuyển có lưu',async()=>{
  const c=dialogCtx(),opened=stubDialog(c);
  vm.runInContext(fs.readFileSync(path.join(root,'ui/profiles.js'),'utf8'),c,{filename:'ui/profiles.js'});
  c.prDirty=()=>true;c.prOpen=null;c.prService={browser:true};
  let saved=0,switched=0;
  c.prDoSave=()=>{saved++;return Promise.resolve(true);};
  const then=()=>{switched++;};
  c.prGuardDirty(then);
  assert.equal(opened.length,1,'chỉ mở MỘT hộp thoại (trước đây 2)');
  const opt=opened[0];
  assert.equal(opt.cancelText,'Không chuyển');
  assert.equal(opt.cls,'profile-switch');
  assert.equal(opt.midText,'Chuyển không lưu');
  assert.equal(opt.okText,'Chuyển có lưu');
  opt.__answer('mid');await tick();
  assert.equal(switched,1,'Chuyển không lưu → chuyển luôn');
  assert.equal(saved,0,'không gọi lưu');
  c.prGuardDirty(then);
  opened[1].__answer(true);await tick();
  assert.equal(saved,1,'Chuyển có lưu → lưu trước');
  assert.equal(switched,2,'lưu thành công mới chuyển');
  c.prGuardDirty(then);
  opened[2].__answer(false);await tick();
  assert.equal(switched,2,'Không chuyển → ở lại');
  /* Không thể lưu (không có dịch vụ hồ sơ và chưa mở hồ sơ): ẩn "Chuyển có lưu" */
  c.prService=null;
  c.prGuardDirty(then);
  assert.equal(opened[3].okText,null);
  assert.equal(opened[3].midText,'Chưa có hồ sơ để lưu — chuyển luôn');
  opened[3].__answer('mid');await tick();
  assert.equal(switched,3);
});

/* ===== Bản web: dò dịch vụ hồ sơ ===== */
function uiProfiles(fetchImpl){
  const c=context();
  c.fetch=fetchImpl;
  vm.runInContext(fs.readFileSync(path.join(root,'ui/profiles.js'),'utf8'),c,{filename:'ui/profiles.js'});
  return c;
}
const resp=(status,text)=>Promise.resolve({ok:status>=200&&status<300,status,text:()=>Promise.resolve(text)});

test('prApi: 200 nhưng thân là trang HTML (Cloudflare Pages trả index.html cho /api/*) → KHÔNG phải dịch vụ hồ sơ',async()=>{
  const c=uiProfiles(()=>resp(200,'<!DOCTYPE html><html><head><title>LifeHorizon</title></head><body></body></html>'));
  await assert.rejects(c.prApi('GET','/api/profiles'),e=>e.notService===true);
  const c2=uiProfiles(()=>resp(200,''));                 /* thân rỗng cũng không phải dịch vụ */
  await assert.rejects(c2.prApi('GET','/api/profiles'),e=>e.notService===true);
  assert.equal(c.prServiceList(null),null);
  assert.equal(c.prServiceList({}),null,'JSON nhưng không có mảng profiles → không coi là dịch vụ');
  assert.equal(c.prServiceList({dir:'x',profiles:'không phải mảng'}),null);
});

test('prApi: dịch vụ thật trả JSON thì nhận như cũ; luôn gửi Accept: application/json; lỗi HTTP vẫn ném kèm status',async()=>{
  let seen=null;
  const c=uiProfiles((url,opt)=>{seen=opt;
    return opt.method==='PUT'?resp(405,''):resp(200,JSON.stringify({ok:true,dir:'D:/ho-so',profiles:[{file:'a.json',ok:true}]}));});
  const r=await c.prApi('GET','/api/profiles');
  assert.equal(JSON.stringify(r),JSON.stringify({ok:true,dir:'D:/ho-so',profiles:[{file:'a.json',ok:true}]}));
  assert.equal(seen.headers.Accept,'application/json','gửi Accept JSON để trang tĩnh không trả HTML');
  const svc=c.prServiceList(r);
  assert.equal(svc.dir,'D:/ho-so');assert.equal(svc.list.length,1);
  await assert.rejects(c.prApi('PUT','/api/profiles/file/x.json','{}'),e=>e.status===405);
  assert.equal(seen.headers['Content-Type'],'application/json');
  const c2=uiProfiles(()=>resp(404,'{"ok":false,"error":"Không tìm thấy hồ sơ"}'));
  await assert.rejects(c2.prApi('GET','/api/profiles/file/x.json'),e=>e.status===404&&e.message==='Không tìm thấy hồ sơ');
});

test('profileBarInit: bản web (HTML 200) → chế độ offline — ẩn Lưu, không còn "Thư mục hồ sơ trống"',async()=>{
  const els=new Map(),el=id=>{if(!els.has(id))els.set(id,{});return els.get(id);};
  const c=uiProfiles(()=>resp(200,'<!DOCTYPE html><html></html>'));
  c.$=el;c.window={addEventListener(){}};
  c.profileBarInit();
  await tick();await tick();
  assert.equal(c.prService,null,'không được bật chế độ dịch vụ hồ sơ');
  assert.equal(el('prSave').hidden,true,'bản web: ẩn nút Lưu');assert.equal(el('prSave').disabled,true);
  assert.equal(el('profileSelect').disabled,true);
  assert.match(el('profileSelect').innerHTML,/bản lưu trong trình duyệt/);
  assert.doesNotMatch(el('profileStatus').innerHTML,/Thư mục hồ sơ trống|Tạo hồ sơ đầu tiên/);
  assert.match(el('profileStatus').innerHTML,/Tự lưu trong trình duyệt/);
});

test('profileBarInit: dịch vụ thật (danh sách JSON) → bật chế độ dịch vụ, menu hiện Lưu hồ sơ khi chưa chọn bản nào',async()=>{
  const els=new Map(),el=id=>{if(!els.has(id))els.set(id,{});return els.get(id);};
  const c=uiProfiles(()=>resp(200,JSON.stringify({ok:true,dir:'D:/ho-so',profiles:[{file:'a.json',id:'a',name:'Hồ sơ A',ok:true}]})));
  c.$=el;c.window={addEventListener(){}};
  c.profileBarInit();
  await tick();await tick();
  assert.equal(c.prService&&c.prService.dir,'D:/ho-so');
  assert.equal(c.prList.length,1);
  assert.equal(el('prSave').hidden,false);assert.equal(el('prSave').disabled,false);
  assert.equal(el('prDiscard').disabled,true);
  assert.equal(typeof el('prManage').onclick,'function');
  c.prOpen={file:'a.json',name:'Hồ sơ A'};
  c.stateSignature='a'; c.prSavedSignature='a'; c.prRenderBar();
  assert.equal(el('prSave').disabled,true);
  c.stateSignature='b'; c.prRenderBar();
  assert.equal(el('prSave').disabled,false);
  assert.equal(el('prDiscard').disabled,false);
  assert.match(el('profileStatus').innerHTML,/Có thay đổi chưa lưu/);
  assert.equal(el('profileSelect').disabled,false);
  assert.match(el('profileSelect').innerHTML,/Hồ sơ A/);
});

/* Rà tĩnh: mọi chỗ chọn nút .del trong ui/*.js đều phải gắn qua bindDel (bindDel luôn hỏi) — thêm nút ✕
   mà tự viết onclick là vi phạm "bấm ✕ phải hỏi lại" */
test('Mọi nút .del trong ui/*.js đều được gắn qua bindDel (không có handler xóa tự viết)',()=>{
  for(const f of ['ui/setup.js','ui/bhxh.js','ui/strategy.js','ui/debt.js','ui/investment.js','ui/results.js','ui/compare.js','ui/profiles.js']){
    const src=fs.readFileSync(path.join(root,f),'utf8');
    const sites=(src.match(/querySelector(?:All)?\((?:'[^']*\.del[^']*'|\[data-f="delPerson"\])/g)||[]).length;
    const bound=(src.match(/\bbindDel\(/g)||[]).length;
    assert.ok(bound>=sites,f+': có '+sites+' chỗ chọn .del nhưng chỉ '+bound+' bindDel');
  }
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.doesNotMatch(html,/id="(?:backStep|nextStep)">[←→]/,'mũi tên ← → là ký tự font (lệch trên điện thoại) — vẽ tam giác bằng CSS');
});
