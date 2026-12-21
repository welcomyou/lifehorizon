'use strict';
/* [ui/common.js] Tiện ích giao diện dùng chung: nhãn loại giai đoạn (TYPES), đọc tiền BA TẦNG
   (moneyParse → moneyEditValue → focusGood), định dạng số/tiền (fmt*), esc.
   KHÔNG có lệnh nào chạy lúc nạp (an toàn cho Node VM); mọi hàm chỉ đụng DOM khi được gọi. */
var TYPES = {
  dn:{label:'Doanh nghiệp', color:'#2563eb'}, nn:{label:'NN/Sự nghiệp', color:'#059669'},
  tn:{label:'Tự nguyện', color:'#d97706'}, none:{label:'Nghỉ', color:'#94a3b8'}
};

function esc(s){return String(s===undefined?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}

/* Hiển thị tháng ở dạng người Việt quen thuộc: 01/2027 (không dùng "January 2027" của input month).
   Đợt 111 — an toàn HTML: chỉ nhận đúng chuỗi số năm-tháng (hoặc tháng/năm) và trả về CHUỖI SỐ đã chuẩn
   hóa; mọi giá trị khác → ''. Trước đây chuỗi lạ được trả nguyên tố → hồ sơ JSON bên ngoài có thể ghép
   thẳng tag vào ô nhập (ui/bhxh.js). Tháng "7" → "07". */
function ymToVN(s){
  var t = String(s == null ? '' : s), m = t.match(/^(\d{1,4})-(\d{1,2})$/);
  if(m) return ('0'+m[2]).slice(-2)+'/'+m[1];
  m = t.match(/^(\d{1,2})\/(\d{4})$/);
  return m ? ('0'+m[1]).slice(-2)+'/'+m[2] : '';
}
/* Đợt 111 — biến giả định là SỐ lấy từ state/hồ sơ chỉ được ghép vào markup khi THẬT SỰ là số (hiển thị
   y như String(), kể cả NaN); kiểu khác (chuỗi lạ trong file JSON bên ngoài) → ''. Dùng ở mọi chỗ
   ghép số vào HTML thay vì nối chuỗi trần — esc() chỉ đủ cho trường chữ, trường "đáng lẽ là số" dễ bị bỏ sót. */
function numText(v){ return typeof v === 'number' ? String(v) : ''; }
function vnToYM(s){ var i = parseYM(s); if(isNaN(i)) return null; return Math.floor(i/12) + '-' + (('0'+((i%12)+1)).slice(-2)); }

/* P1 (13/09/2026) — nhập nhanh mốc tháng: bộ parse MỀM dành cho ô nhập UI, thử parseYM chuẩn
   trước rồi các dạng gõ tắt. KHÔNG thay parseYM trong core (validation/golden phụ thuộc chữ ký
   nghiêm của nó). Chấp nhận thêm: "3/25"·"03-25" → 03/2025 (yy 00–69 = 20xx, 70–99 = 19xx);
   "3.2025"·"3-2025" (dấu ngăn cách bấm nhầm); một số đơn "3" → tháng 3 của NĂM GỢI Ý (hintYear —
   ô 'to' lấy năm của 'from', ô 'from' lấy năm kết thúc dòng kế trước, không có thì năm gốc NOW).
   Trả CHUỖI 'yyyy-mm' (cùng dạng vnToYM — state lưu chuỗi) hoặc NaN nếu không hiểu. */
function parseYMFlexible(s, hintYear){
  s = strTrim(s);
  var v = parseYM(s);
  if(!isNaN(v)) return vnToYM(s);
  var m = s.match(/^(\d{1,2})\s*[/.\-]\s*(\d{4})$/);            // 3.2025 · 03-2025
  if(m && +m[1] >= 1 && +m[1] <= 12) return (+m[2]) + '-' + (('0'+(+m[1])).slice(-2));
  m = s.match(/^(\d{1,2})\s*[/.\-]\s*(\d{2})$/);                // 3/25 · 03-25
  if(m && +m[1] >= 1 && +m[1] <= 12){
    var yy = +m[2];
    return (yy < 70 ? 2000+yy : 1900+yy) + '-' + (('0'+(+m[1])).slice(-2));
  }
  m = s.match(/^(\d{1,2})$/);                                   // "3" → tháng 3 năm gợi ý
  if(m && +m[1] >= 1 && +m[1] <= 12 && isFinite(hintYear))
    return hintYear + '-' + (('0'+(+m[1])).slice(-2));
  return NaN;
}

function fmtNumVN(x, dec){ /* 1234567.89 -> "1.234.567,9" (kiểu VN: ngàn = ".", thập phân = ",") */
  return (+x).toLocaleString('vi-VN', {minimumFractionDigits:dec, maximumFractionDigits:dec}); }
/* Đ7 (11/09) — mọi mốc hiển thị rút gọn LÀM TRÒN XUỐNG theo yêu cầu người dùng (7.154.000 đ → "7,1 trđ",
   không bao giờ hiển thị nhiều hơn số thật): bậc tỷ cắt tại 10 triệu, bậc trđ cắt tại 100 nghìn,
   dưới 1 triệu cắt tại đồng; số âm cắt về phía 0 để độ lớn không bị phóng đại. */
function floorTo(x, step){ return x >= 0 ? Math.floor(x/step)*step : Math.ceil(x/step)*step; }
function fmtTr(x){ if(!isFinite(x)) return '—';
  if(Math.abs(x) >= 1e9) return fmtNumVN(floorTo(x,1e7)/1e9, 2)+' tỷ đ';
  if(Math.abs(x) >= 1e6) return fmtNumVN(floorTo(x,1e5)/1e6, 1)+' trđ';
  return fmtNumVN(floorTo(x,1), 0)+' đ'; }
function fmtM1(x){ return fmtNumVN(x/1e6, 1); }
function fmtMoney(x){ return Math.round(+x||0).toLocaleString('vi-VN'); } /* 150000000 -> "150.000.000" */
/* F02 — tiền là đồng VND nguyên. Chuỗi có dấu âm, phần lẻ, ký hiệu khoa học, chữ hay quá 15 chữ số
   là KHÔNG hợp lệ: từ chối (NaN) thay vì âm thầm lọc ký tự rồi hiểu thành số khác.
   Chấp nhận: chữ số; chấm/phẩy làm dấu phân nhóm (nhóm đủ 3 chữ số); một dấu phân nhóm dư ở cuối khi đang gõ. */
function moneyParse(v){
  var s=String(v==null?'':v).replace(/\s/g,'');
  if(s==='')return 0;
  if(/[eE]/.test(s))return NaN;
  if(s.indexOf('-')>=0)return NaN;
  if(/[.,]\d{1,2}$/.test(s))return NaN;          // phần lẻ thập phân — không hỗ trợ đồng nguyên
  var t=s.replace(/[.,]$/,'');                   // dấu phân nhóm vừa gõ chưa có số theo sau
  if(!/^(\d{1,3}(?:[.,]\d{3})+|\d{1,15})$/.test(t))return NaN;
  var d=t.replace(/[.,]/g,'');
  if(d.length>15)return NaN;
  return +d;
}
function moneyErr(s){
  var t=String(s==null?'':s).replace(/\s/g,'');
  if(/\D/.test(t.replace(/[.,]/g,'')))return 'Ô tiền chỉ nhận chữ số — phần mềm tự thêm dấu chấm ngàn, không cần gõ.';
  if(/[eE]/.test(t))return 'Không hỗ trợ ký hiệu khoa học (ví dụ 1e6) — nhập số thường, ví dụ 1.000.000.';
  if(t.indexOf('-')>=0)return 'Ô tiền chỉ nhận số dương — không nhập dấu trừ.';
  if(/[.,]\d{1,2}$/.test(t))return 'Tiền tính theo đồng nguyên — bỏ phần lẻ sau dấu phẩy/chấm.';
  if(t.replace(/[.,]/g,'').length>15)return 'Quá 15 chữ số — kiểm tra lại số tiền.';
  return 'Giá trị tiền không hợp lệ.';
}
function setMoneyBad(el,why){
  if(!el||!el.classList)return;
  if(why){ if(!el.classList.contains('bad'))el.dataset.ot=el.getAttribute('title')||''; el.classList.add('bad'); el.setAttribute('title',why); }
  else if(el.classList.contains('bad')){ el.classList.remove('bad'); if(el.dataset.ot)el.setAttribute('title',el.dataset.ot); else el.removeAttribute('title'); delete el.dataset.ot; }
}
/* S04 (03/10/2026) — ô SỐ theo quy chuẩn VN: dấu . là nhóm ngàn, dấu , là thập phân.
   numParseVN đọc cả hai thói quen gõ: "6,5" và "6.5" đều = 6,5; "20.000.000" = 20 triệu;
   "2,000,000" = 2 triệu (kiểu EN, đủ nhóm 3 chữ số); nhận dấu -, +; sai cú pháp → NaN.
   numVal = numParseVN của el.value (ô class="num"); vnNumStr hiển thị ngược lại: , thập phân,
   . nhóm ngàn chỉ khi phần nguyên ≥ 10.000 để năm/tháng/tuổi không thành "2.052". */
function numParseVN(v,integer){
  var s=String(v==null?'':v).replace(/\s/g,'');
  if(s==='')return 0;
  var neg=s.charAt(0)==='-';
  if(neg||s.charAt(0)==='+')s=s.slice(1);
  if(!/^[0-9.,]+$/.test(s))return NaN;
  if(!integer&&/^\d*[.,]\d+$/.test(s))s=s.replace(',','.');
  else if(s.indexOf(',')>=0){
    if(s.indexOf('.')<0&&/^\d{1,3}(,\d{3})+$/.test(s))s=s.replace(/,/g,'');
    else s=s.replace(/\./g,'').replace(/,/g,'.');
  }else if(s.indexOf('.')>=0){
    if(/^\d{1,3}(\.\d{3})+$/.test(s))s=s.replace(/\./g,'');
    else if(!/^\d*\.\d*$/.test(s))return NaN;
  }
  if(!/^\d*\.?\d*$/.test(s)||s===''||s==='.')return NaN;
  var n=parseFloat(s);
  return isFinite(n)?(neg?-n:n):NaN;
}
function numVal(el){ return numParseVN(el&&el.value!==undefined?el.value:el,el&&el.inputMode==='numeric'); }
function vnNumStr(v){
  if(!isFinite(v))return '';
  var r=Math.round(v*1e6)/1e6, neg=r<0, a=String(Math.abs(r)), ip=a, dp='';
  var dot=a.indexOf('.');
  if(dot>=0){ ip=a.slice(0,dot); dp=a.slice(dot+1); }
  if(+ip>=10000)ip=fmtMoney(+ip);
  return (neg?'-':'')+(dp?ip+','+dp:ip);
}
/* Diễn giải chuỗi ĐANG BIÊN TẬP (dùng chung cho commit lẫn blur — S01): dãy số + dấu chấm được coi
   là "gõ dở một nhóm mới" (nhóm cuối ≥3 chữ số, nhóm giữa đủ 3, nhóm đầu 1–3) thì lấy nguyên dãy
   chữ số; dạng thập phân như '1.5' (nhóm cuối <3 chữ số) KHÔNG diễn giải — trả NaN. */
function moneyEditValue(raw){
  var t=String(raw==null?'':raw).replace(/\s/g,'');
  if(/^[0-9.]+$/.test(t) && t.indexOf('.') >= 0){
    var groups=t.split('.'), lastG=groups[groups.length-1];
    var midOk=groups.slice(1,-1).every(function(g){ return g.length===3; });
    if(groups[0].length>=1 && groups[0].length<=3 && midOk && lastG.length>=3){
      var d=t.replace(/\./g,'');
      if(d.length<=15) return +d;
    }
  }
  return NaN;
}
/* Đọc ô tiền (S01): strict-hợp lệ → đúng số đó; đang biên tập nhóm-dở → dãy chữ số (đồng bộ với blur);
   còn lại (chèn giữa tạo lai, thập phân, chữ…) → GIÁ TRỊ ĐẦU PHIÊN (focusGood) — không bao giờ dùng
   good trung gian có thể là diễn giải khác, cũng không rơi về NaN/0. */
function moneyVal(el){
  var v=moneyParse(el&&el.value);
  if(!isNaN(v)){ if(el&&el.dataset)el.dataset.good=String(v); return v; }
  var ev=moneyEditValue(el&&el.value);
  if(!isNaN(ev)){ if(el&&el.dataset)el.dataset.good=String(ev); return ev; }
  if(el&&el.dataset&&el.dataset.focusGood!==undefined)return +el.dataset.focusGood;
  if(el&&el.dataset&&el.dataset.good!==undefined)return +el.dataset.good;
  return 0;
}
function pct(x){ return (x*100).toFixed(1).replace('.',',')+'%'; }
function ageAt(idx){ return Math.floor(idx/12) - state.birthYear; }

/* Đợt 89 — chữ ký trạng thái cho "có thay đổi chưa lưu" (app.js đặt sau mỗi refresh; profiles.js so
   với baseline file, so bản nháp, băm mốc rủi ro): LOẠI TRƯỜNG THUẦN XEM — activePerson (đang mở
   tab con của người nào ở Tab 3) — vì đổi lựa chọn xem không đụng dữ liệu dòng tiền, không đáng bị
   báo "thay đổi chưa lưu". Giá trị vẫn nằm trong state và vẫn lưu vào file (mở hồ sơ trả về đúng
   tab con đã mở), chỉ không tham gia so khớp dirty/rủi ro/nháp. Thêm trường thuần xem mới sau này
   thì loại ở đây luôn. */
function stateSig(s){
  if(!s || typeof s !== 'object') return JSON.stringify(s);
  var c = {};
  for(var k in s){ if(k === 'activePerson') continue; c[k] = s[k]; }
  return JSON.stringify(c);
}

/* ---- DOM & danh sách dùng chung (bổ sung B4 — chuyển từ inline script) ---- */
function $(id){ return document.getElementById(id); }
/* ================= Dialog thông báo của app — KHÔNG dùng alert/confirm mặc định trình duyệt =================
   appDialog({title, html, okText, cancelText, danger, midText, cancelPrimary}) → Promise:
   true = bấm OK/Enter · false = bấm Huỷ/Esc/bấm ngoài · 'mid' = bấm nút giữa (đợt 105).
   Không truyền cancelText = dialog chỉ có 1 nút OK (dùng thay cho alert).
   danger:true (đợt 101) cho thao tác MẤT DỮ LIỆU (xóa dòng, xóa hồ sơ, đặt lại): mặc định an toàn — trọng số
   về nút huỷ, Enter ở đâu cũng là GIỮ LẠI trừ khi con trỏ đang đứng trên nút OK, nút OK màu đỏ.
   midText (đợt 105 — hộp thoại 3 lựa chọn khi chuyển hồ sơ đang có thay đổi): thêm nút giữa trả về 'mid';
   khi có nút giữa, Enter ở đâu cũng là "Không chuyển" (false) trừ khi đang đứng trên nút OK.
   cancelPrimary:true tô nút huỷ bằng màu xanh chính (đúng yêu cầu "Không chuyển (màu xanh)").
   okText:null ẩn nút OK (dùng khi không thể lưu — chỉ còn "Không chuyển" và nút giữa). */
function appDialog(opt){
  opt = opt || {};
  return new Promise(function(resolve){
    var mask = $('appModal'), tt = $('amTitle'), bb = $('amBody'), btns = $('amBtns');
    var box = mask.querySelector('.modal');
    if(box) box.classList.toggle('wide', !!opt.wide); // dialog rộng (Quản lý hồ sơ) — co theo màn hình, thân cuộn riêng
    if(box) box.classList.toggle('danger', !!opt.danger);
    if(box && opt.cls) box.classList.add(opt.cls);    // đợt 80 — class riêng cho popup (vd .lsum: cao giới hạn có cuộn)
    tt.textContent = opt.title || 'Thông báo';
    bb.innerHTML = opt.html || '';
    // Keep user-provided field values out of the HTML parser.
    Object.keys(opt.fieldValues || {}).forEach(function(id){
      var field = bb.querySelector('#' + id);
      if(field) field.value = opt.fieldValues[id];
    });
    btns.innerHTML = '';
    function done(v){ mask.classList.remove('show'); if(box){ box.classList.remove('wide'); box.classList.remove('danger'); if(opt.cls) box.classList.remove(opt.cls); } document.removeEventListener('keydown', onKey, true); resolve(v); }
    function mk(txt, cls, val){
      var b = document.createElement('button'); b.className = cls; b.textContent = txt;
      b.onclick = function(){ done(val); }; btns.appendChild(b); return b;
    }
    var cancelB = opt.cancelText ? mk(opt.cancelText, 'mcancel' + (opt.cancelPrimary ? ' mprimary' : ''), false) : null;
    var midB = opt.midText ? mk(opt.midText, 'mcancel', 'mid') : null;
    var okB = opt.okText === null ? null : mk(opt.okText || 'OK', 'mok', true);
    function onKey(e){
      if(e.key === 'Escape'){ e.preventDefault(); done(false); }
      else if(e.key === 'Enter'){ e.preventDefault(); done((opt.danger || midB) ? document.activeElement === okB : true); }
    }
    var pressedBackdrop = false;
    mask.onpointerdown = function(ev){ pressedBackdrop = ev.target === mask; };
    mask.onclick = function(ev){ if(pressedBackdrop && ev.target === mask) done(false); }; // bấm vùng nền mờ = huỷ
    mask.classList.add('show');
    try{ ((opt.danger || midB) && cancelB ? cancelB : okB).focus(); }catch(e){}
    document.addEventListener('keydown', onKey, true);
  });
}
/* Refresh sau khi ô nhập đổi giá trị phải TRÌ HOÃN qua hết chuỗi sự kiện con trỏ:
   change phát sinh ngay khi ô nhập mất trọng tâm — tức tại mousedown trên nút ✕ kế bên.
   Nếu vẽ lại danh sách ngay lúc đó, nút vừa bấm bị thay bằng node mới và trình duyệt
   bỏ mất click → cảm giác "không xóa được dòng". Gộp nhiều change liên tiếp thành một lần vẽ. */
var refreshQueued=false;
function scheduleRefresh(){
  if(refreshQueued)return;
  refreshQueued=true;
  setTimeout(function(){ refreshQueued=false; refresh(); }, 0);
}
/* F07 — vẽ lại danh sách theo diff: HTML không đổi thì bỏ qua (giữ nguyên node → focus/selection
   không mất). Khi phải dựng lại: ghi nhớ ô đang focus theo định danh ổn định (data-f/data-k + data-i)
   rồi focus lại và trả caret về đúng vị trí sau khi vẽ. */
/* S02 — định danh đối tượng ổn định cho từng dòng danh sách: token cố định theo tham chiếu đối tượng
   (WeakMap), sống qua các lần sắp xếp lại mảng. Focus sau redraw khôi phục theo (token + trường),
   không theo data-i vốn đổi ý nghĩa khi state.events/milestones/incomePeriods bị sort. */
var objTokens=new WeakMap(), objTokenSeq=0;
function objToken(o){ var t=objTokens.get(o); if(!t){ t='o'+(++objTokenSeq); objTokens.set(o,t); } return t; }
function refreshList(boxId, html, wire){
  var box=$(boxId); if(!box)return;
  if(box.__html===html)return;
  var fr=null,a=document.activeElement;
  if(a&&box.contains(a)&&a.tagName!=='BODY'&&a.dataset&&(a.dataset.f||a.dataset.k||(a.classList&&a.classList.contains('del')))){
    var row=a.closest?a.closest('[data-o]'):null;
    fr={f:a.dataset.f||a.dataset.k||'', del:!!(a.classList&&a.classList.contains('del')), o:row?row.getAttribute('data-o'):null, selA:a.selectionStart, selB:a.selectionEnd, isSel:a.tagName==='SELECT'};
  }
  box.__html=html; box.innerHTML=html;
  if(wire)wire(box);
  seedMoneyGood(box);   /* R02 — ô tiền mới render luôn có giá trị tốt từ state */
  if(fr){
    var scope=fr.o?box.querySelector('[data-o="'+fr.o+'"]'):null, root=scope||box;
    var el=fr.del
      ? root.querySelector('.del')
      : (root.querySelector('[data-f="'+fr.f+'"]') || root.querySelector('[data-k="'+fr.f+'"]'));
    if(el&&el.focus){try{el.focus();if(!fr.isSel&&!fr.del&&fr.selA!==undefined&&el.setSelectionRange)el.setSelectionRange(fr.selA,fr.selB);}catch(e){}}
  }
}
/* Trước khi xóa dòng: blur ô đang focus TRONG danh sách để change commit vào đúng chỉ số còn hợp lệ
   — tránh sự kiện change phát trên node đã gỡ ghi giá trị vào dòng khác (chỉ số đã dịch). */
function blurActiveIn(box){
  var a=document.activeElement;
  if(a&&box.contains(a)&&a.blur){try{a.blur();}catch(e){}}
}
/* R03/R04 — nút ✕ kích hoạt theo DANH TÍNH đối tượng được đóng lại lúc gắn handler (act), không theo
   data-i có thể cũ sau khi một change sắp xếp lại danh sách (đổi năm rồi xóa không nhầm dòng khác).
   Hoạt động bằng: chuột trái qua pointerdown (redraw giữa mousedown/mouseup không nuốt được), bàn
   phím Enter/Space qua click tự nhiên của button; click phát ngay sau pointerdown do chính nút này
   gây ra bị delGuard chặn để không xóa hai lần; chuột phải/giữa không xóa (pointerdown lọc button 0,
   và trình duyệt không phát click cho chuột phải).
   Đợt 101 — "bấm ✕ phải hỏi kỹ lại" (người dùng bấm nhầm mất dòng): LUÔN hỏi xác nhận trước khi chạy
   act. ask = hàm trả {title, html, okText?} mô tả đúng dòng sắp xóa, đọc từ state NGAY LÚC BẤM; thiếu
   ask thì hỏi câu chung; ask trả null = không hỏi (chỉ dùng cho dòng neo — act tự mở dialog giải thích).
   act chạy SAU khi đồng ý: mọi handler xóa theo danh tính đối tượng nên vẫn đúng dòng dù danh sách đã
   vẽ lại trong lúc hộp thoại mở (mở hộp thoại làm ô đang nhập mất focus → change → refresh). */
var delGuard=0;
function confirmDelete(b, ask, act){
  var q = typeof ask === 'function' ? ask() : ask;
  if(q === null){ act(); return; }
  q = q || {title:'Xóa dòng này?', html:'Dòng này sẽ bị xóa khỏi kế hoạch. Thao tác không hoàn tác được.'};
  appDialog({title:q.title, html:q.html, okText:q.okText || 'Xóa', cancelText:'Giữ lại', danger:true})
    .then(function(ok){
      if(ok){ act(); return; }
      if(b && b.isConnected){ try{ b.focus(); }catch(e){} }   /* giữ lại → trả con trỏ về nút ✕ (người dùng bàn phím) */
    });
}
function bindDel(b, act, ask){
  var run = function(){ confirmDelete(b, ask, act); };
  b.addEventListener('pointerdown', function(ev){
    if(ev.button !== 0) return;
    ev.preventDefault();
    if(ev.pointerType === 'touch') return;
    delGuard = Date.now();
    run();
  });
  b.addEventListener('click', function(ev){ if((!ev || ev.pointerType !== 'touch') && Date.now() - delGuard < 400) return; run(); });
}

/* R02 — gieo giá trị tốt ban đầu cho mọi ô tiền từ chính giá trị đã render (= state) */
function seedMoneyGood(root){
  var els = root && root.querySelectorAll ? root.querySelectorAll('input.money') : [];
  Array.prototype.forEach.call(els, function(el){
    if(el.dataset.good !== undefined) return;
    var v = moneyParse(el.value);
    if(!isNaN(v)) el.dataset.good = String(v);
  });
}

// Dùng chung cho lần chạy mới và kết quả lưu trong hồ sơ.
function riskSummaryHtml(r){
  var d=r.detail,n=Number(r.n);
  if(!d||!Number.isInteger(d.rising)||!Number.isInteger(d.steady))return 'Cách tính đã đổi. Hãy chạy lại để xem kết quả.';
  function row(label,value){
    return '<div class="risk-row"><span>'+label+'</span><b>'+value+'</b></div>';
  }
  function age(x){return x==null?'Chưa rõ':vnNumStr(Number(x))+' tuổi';}
  var html='<div class="risk-lead"><strong>Đến '+age(ageAt(NOW+state.simYears*12-1))+'</strong>'+
    row('Tài sản tăng hoặc đi ngang',pct((d.rising+d.steady)/n))+
    row('Tài sản giảm dần nhưng vẫn đủ chi',pct(d.declining/n))+
    row('Không đủ chi theo kế hoạch',pct(d.affected/n))+'</div>';
  html+='<div class="hint">'+fmtMoney(n-d.affected)+'/'+fmtMoney(n)+' kịch bản đủ chi'+
    (d.soldToCover?', trong đó '+fmtMoney(d.soldToCover)+' kịch bản đã bán BĐS sớm để tránh thiếu tiền':'')+'. ';
  var span=trendMonths(state.simYears*12),years=Math.floor(span/12),months=span%12;
  var duration=[years?years+' năm':'',months?months+' tháng':''].filter(Boolean).join(' ');
  if(n>d.affected)html+='Trong '+duration+' cuối của '+state.simYears+' năm, tài sản ròng sau lạm phát tăng ở '+fmtMoney(d.rising)+' kịch bản đủ chi, đi ngang ở '+fmtMoney(d.steady)+' và giảm ở '+fmtMoney(d.declining)+'.';
  html+='</div>';
  if(d.declining||d.affected){
    html+='<h4>Độ tuổi trung bình trong</h4>';
    if(d.declining)html+=row('Nhóm kịch bản tài sản giảm dần · Trung bình tuổi mà tài sản bắt đầu giảm',age(d.declineAge));
    if(d.affected)html+=row('Nhóm kịch bản không đủ chi · Trung bình tuổi mà tài sản bắt đầu giảm',age(d.beforeGapAge))+
      row('Nhóm kịch bản không đủ chi · Trung bình tuổi bắt đầu thiếu tiền',age(d.emptyAge));
  }
  var capital=d.capital;
  if(!capital||typeof capital!=='object'||!Array.isArray(capital.levels))return html;   /* đợt 111 — lastRiskRun nằm trong file hồ sơ, không tin kiểu */
  html+='<h4>Vốn cần thêm theo tỷ lệ kịch bản đạt mục tiêu</h4>'+
    '<div class="hint">Vốn thanh khoản hiện có <b>'+fmtMoney(capital.initial)+' đ</b>. Mỗi ô là một phương án riêng. Mở ô để xem tổng vốn và số dư từng nhóm ở Tab 2.</div>'+
    '<div class="risk-table"><table><thead><tr><th>% Kịch bản</th><th>Không cạn tiền</th><th>Không cạn tiền và không giảm cuối kỳ</th><th title="Đủ chi suốt kỳ và có xu hướng tăng cuối kỳ. Vẫn có thể có tháng giảm.">Đủ chi và tăng cuối kỳ</th></tr></thead><tbody>';
  capital.levels.forEach(function(level){
    if(!level||typeof level!=='object')return;
    html+='<tr><th scope="row">Đạt '+fmtMoney(level.rate)+'%</th>';
    (Array.isArray(level.goals)?level.goals:[]).forEach(function(g){
      if(!g||typeof g!=='object'){html+='<td>'+(capital.initial?'Chưa tìm thấy':'Chưa có vốn')+'</td>';return;}
      var a=g.assets||{};
      html+='<td><details><summary>'+(g.percent?'<b>+'+fmtMoney(g.percent)+'%</b><br>'+fmtMoney(g.extra)+' đ':'Đã đạt')+
        '</summary><div>Tổng <b>'+fmtMoney(g.total)+' đ</b></div>'+
        '<div>MMF '+fmtMoney(a.mmf)+' đ</div><div>Tiết kiệm '+fmtMoney(a.tk)+' đ</div>'+
        '<div>Trái phiếu '+fmtMoney(a.tp)+' đ</div><div>Cổ phiếu '+fmtMoney(a.cp)+' đ</div>'+
        '<div>Vàng '+fmtMoney(g.goldChi)+' chỉ</div></details></td>';
    });
    html+='</tr>';
  });
  html+='</tbody></table></div><div class="hint">Mỗi lần kiểm tra dùng bộ kịch bản mới nên kết quả có thể khác.</div>';
  if(capital.limit!=null)html+='<div class="hint">Giới hạn dữ liệu cho phép thử thêm tối đa '+numText(capital.limit)+'% vốn.</div>';
  return html;
}

/* new2-ui/trail.js đo khung thật để giữ chữ trên biểu đồ dễ đọc khi màn hình hẹp. */
function chartW(box, def){
  try{ if(typeof uiChartWidth === 'function' && box) return uiChartWidth(box, def); }catch(e){}
  return def;
}


// Place finger previews outside the contact area, with room for the sticky navigation.
function positionTouchTip(tip, finger){
  var host = tip.parentElement.getBoundingClientRect();
  var top = finger.clientY - tip.offsetHeight - 58;
  if(top < 52) top = finger.clientY + 54;
  tip.style.left = Math.max(4, (host.width-tip.offsetWidth)/2)+'px';
  tip.style.top = Math.max(52,Math.min(top,innerHeight-tip.offsetHeight-8))-host.top+'px';
}
