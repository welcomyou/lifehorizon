'use strict';
/* [state/defaults.js] Định nghĩa trạng thái mặc định (schemaVersion 12 — sinh lãi vay thả nổi) + NOW = tháng gốc mô phỏng.
   Global định nghĩa ở đây: state, defaultState, NOW (setNow neo NOW để kiểm thử).
   defaultState cũng dùng để đọc các hồ sơ thiếu trường. Dữ liệu minh họa chỉ thêm khi tạo hồ sơ từ mẫu. */
var NOW = (function(){ var d = new Date(); return d.getFullYear()*12 + d.getMonth(); })(); // tháng hiện tại (tự động)
function setNow(idx){ NOW = idx; if(typeof state!=='undefined')state.startMonth=idx; } // dùng cho kiểm thử: neo NOW về một tháng cố định

var state = {
  schemaVersion:12, startMonth:NOW, investmentPlan:newInvestmentPlan(NOW), scenarioSeed:20260908, seriesSeeds:{gold:313131,cp:323232,land:333333}, sellRule:'nearPeak', goldSpread:2,
  birthYear:1990, gender:'male', simYears:40, infl:5,
  /* M1 (11/09/2026) — gia đình nhiều người: người chính giữ hồ sơ Tab 1 (năm sinh/giới tính) +
     state.periods + state.pensionSimple; mỗi thành viên thêm là một phần tử extraPeople với
     hồ sơ BHXH riêng (name/birthYear/gender/periods/pension cùng hình dạng pensionSimple).
     Tab 4 có tab con chọn người; mô phỏng cộng hưu của MỌI người đúng thời điểm từng người nhận.
     activePerson: sub-tab đang mở (0 = người chính, i = extraPeople[i-1]); mainName = tên hiển thị
     của người chính (chỉ dùng nhãn). Pha thu nhập mở "đến nghỉ hưu" (toY=null) vẫn chạy đến hết
     tháng đủ tuổi của NGƯỜI CHÍNH — thu nhập riêng của người thêm nhập pha năm tường minh. */
  mainName:'Nguyễn Văn A', extraPeople:[], activePerson:0,
  /* Tab 2 — chỉ lương đóng BHXH; lương thực tế đã bỏ (tài sản hiện tại phản ánh tích luỹ quá khứ) */
  periods:[
    {from:'2013-01', to:'2020-06', type:'dn', bh:10000000, growth:5},
    {from:'2020-07', to:'2026-09', type:'nn', bh:9000000,  growth:3},
    {from:'2027-01', to:'',        type:'dn', bh:20000000, growth:6}
  ],
  /* Pha thu nhập cũ để đọc hồ sơ. Thu nhập của hồ sơ mẫu nằm trong lifePlan (Tab 5). */
  incomePeriods:[],
  milestones:[
    {y:0,  label:'Độc thân',   monthly:9000000},
    {y:10, label:'Lấy vợ',     monthly:15000000},
    {y:12, label:'Có con 1',   monthly:20000000},
    {y:17, label:'Có con 2',   monthly:25000000}
  ],
  /* Tab 4 — chi phí CỐ ĐỊNH không theo lạm phát (trả góp ngân hàng, phí bảo hiểm theo hợp đồng…):
     cùng shape milestones, mỗi mốc là TỔNG mức danh nghĩa đang áp dụng, thay thế mốc trước;
     không nhân lạm phát. Không bắt buộc mốc năm 0; muốn kết thúc khoản, thêm mốc mức 0 ở
     năm thứ SAU năm trả cuối (mốc có hiệu lực từ đầu năm thứ của nó). */
  fixedMilestones:[],
  events:[
    {y:20, kind:'thu', label:'Thừa kế',   amount:300000000},
    {y:32, kind:'chi', label:'Vốn con 1', amount:500000000},
    {y:37, kind:'chi', label:'Vốn con 2', amount:500000000}
  ],
  fundAge:{tp:24,cp:24},
  assets:{mmf:150000000, tk:50000000, tp:200000000, cp:300000000},
  goldChi:4, goldPrice:14000000,
  /* Bất động sản (v8 — mọi số theo GIÁ HIỆN TẠI tại tháng gốc): mỗi BĐS một khung gồm
     tên · năm sở hữu (null = đã có từ đầu kỳ — BĐS nhận sau chỉ vào NAV/thuê/bán từ năm đó) ·
     diện tích (tham khảo) · giá trị · Có thể bán (bán sớm nếu dự báo thiếu tiền trong 12 tháng, thay cấu hình chung) ·
     cho thuê với giá thuê/tháng + tăng thuê %/năm (tính từ năm sở hữu) · năm bán + giá bán (trống =
     theo giá mô phỏng) · danh mục chi phí sửa chữa/duy tu/bảo trì/đầu tư thêm {năm, nội dung, số tiền}. */
  landPlots:[
    {id:'initial-property', label:'Đất vườn', ownYear:null, area:100, total:2500000000, sellable:true, saleYear:null, salePrice:null, rent:true, rentVnd:2000000, rentFromYear:null, rentGrowth:2, expenses:[]}
  ],
  /* startMonth=null: dư nợ hôm nay; số tháng còn trả tính từ tháng mô phỏng đầu.
     startMonth có giá trị: giải ngân trong tương lai, kỳ trả đầu ở tháng kế tiếp.
     plotId: BĐS mua bằng khoản vay (tự ghi chi mua) hoặc BĐS hiện có gắn nợ.
     rateMode=fixed: rate suốt kỳ; fixed-floating: sau introMonths dùng kịch bản Tab 6. */
  debts:[],
  debtFloatingRates:[{fromY:0,rate:12}],
  debtRateGenerator:{center:12,swing:4},
  rates:{mmf:5, tk:7.5, tp:7, tkShort:4.5, tkMedium:6.5},
  seriesMeta:{gold:{cagr:.07,sigma:.15},cp:{cagr:.09,sigma:.24},land:{cagr:.06,sigma:.12}},
  series:{gold:[], cp:[], land:[]},
  seriesV:MODEL_VERSION, /* giữ nguyên các chuỗi tháng đã lưu khi nâng cấp */
  /* Chế độ lương hưu: 'simple' = nhập trực tiếp (MẶC ĐỊNH — dòng tiền chính xác từ nguồn của người dùng);
     'estimate' = ước tính nhanh từ giai đoạn đóng theo luật — chỉ tham khảo */
  pensionMode:'simple',
  /* Lương hưu hai giai đoạn (BAN_GIAO_CPI_LUONG_HUU_2026-09-10.md): amount = đ/tháng theo SỨC MUA
     tại tháng gốc NOW — phần mềm nhân lạm phát (Tab 2) đến tháng bắt đầu hưởng, sau đó tăng growth
     mỗi đúng 12 tháng hưởng. amountSource: 'manual' người dùng nhập | 'fromPeriods' tự điền từ giai
     đoạn đóng (khi từ chối tự tính, mức cũ được giữ và coi như nhập tay). amountBasis: 'baseMonth'
     = giá hiện tại; 'unknown' = bản lưu cũ chưa rõ nghĩa — Tab 4 hỏi lại, không suy đoán. */
  pensionSimple:{ amount:0, startYear:2052, startMonth:1, growth:8, amountSource:'manual', amountBasis:'baseMonth' },
  pensionIdx:5.5, lumpsum:false,
  allocPolicy:{ lumpEnabled:false, lumpAlloc:{tk:30, tp:30, cp:30, gold:10, mmf:0} },
  /* Tab 8 — Tối ưu đóng BHXH: cấu hình what-if độc lập, KHÔNG đụng runSim (lãi tiết kiệm thay thế
     x%/năm, tăng lương hưu y%/năm, tuổi thọ, tỷ lệ nộp, mức đóng b + quy tắc tăng, bước quét, BHYT/tử
     tuất quy đổi). Giai đoạn đóng/giới tính/năm sinh/lạm phát luôn đọc động từ hồ sơ (Tab 3/1/4). */
  compareCfg:newCompareCfg()
};

state.lifePlan=newLifePlan(NOW);
state.lifePlanArchive=null;
var defaultState=JSON.parse(JSON.stringify(state));

var samplePeriods=defaultState.periods.map(function(p){return Object.assign({},p,{growth:p.to?p.growth:0});});
var samplePension=pensionFromPeriods({birthYear:defaultState.birthYear,gender:defaultState.gender,periods:samplePeriods});

function createSampleState(start){
  var sample=JSON.parse(JSON.stringify(defaultState));
  sample.startMonth=start;
  sample.investmentPlan=newInvestmentPlan(start);
  sample.lifePlan=newLifePlan(start);
  sample.periods=JSON.parse(JSON.stringify(samplePeriods));
  sample.milestones=[
    {y:0,label:'Độc thân',monthly:10000000},
    {y:10,label:'Lấy vợ',monthly:20000000},
    {y:12,label:'Có con 1',monthly:25000000},
    {y:17,label:'Có con 2',monthly:35000000},
    {y:18,label:'Mốc mới',monthly:18000000}
  ];
  var debtRate=sample.debtRateGenerator;
  sample.debtFloatingRates=generateDebtFloatingRates(sample.simYears,debtRate.center,debtRate.swing,sample.scenarioSeed);

  var retirement=retireAgeMonths(sample.birthYear,sample.gender);
  var stopWorking=(Math.floor(retirement/12)-8)*12+start%12;
  if(start<stopWorking){
    var first=sample.lifePlan.rows[0];
    first.incomeLabel='Thu nhập đi làm';
    first.income={amount:20000000,growth:0,anchor:start};
    sample.lifePlan.rows.push({id:'life-retirement',from:stopWorking,label:'Ngừng thu nhập đi làm',
      income:{amount:0,growth:0,anchor:stopWorking},allocation:null});
  }
  if(samplePension){
    Object.assign(sample.pensionSimple,{startYear:samplePension.startYear,startMonth:samplePension.startMonth,
      amount:samplePension.p0/pensionFactor(retirement,start,sample.infl),amountSource:'fromPeriods'});
  }

  var purchaseYear=Math.floor(start/12)+1;
  sample.landPlots.push({id:'sample-purchased-land',label:'Đất mua có vay',ownYear:purchaseYear,acquisition:'loan',
    area:100,total:800000000,sellable:false,saleYear:null,salePrice:null,rent:false,rentVnd:0,
    rentFromYear:null,rentGrowth:0,expenses:[]});
  sample.debts.push({id:'sample-land-loan',label:'Vay mua đất',startMonth:purchaseYear*12,amount:500000000,
    termMonths:120,rateMode:'fixed-floating',rate:8,introMonths:12,floatingSpread:0,plotId:'sample-purchased-land'});
  return sample;
}

state=createSampleState(NOW);
