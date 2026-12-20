'use strict';

// The chart renderer uses this hook before the first profile is restored.
function uiChartWidth(box, fallback) {
  return box.clientWidth || fallback;
}

document.addEventListener('DOMContentLoaded', () => {
  const actions = $('profileActions');
  const trigger = actions.querySelector('summary');
  document.addEventListener('click', event => {
    if (!actions.contains(event.target)) actions.open = false;
  });
  actions.addEventListener('click', event => {
    if (event.target.closest('button')) actions.open = false;
  });
  actions.addEventListener('keydown', event => {
    if (event.key === 'Escape' && actions.open) {
      actions.open = false;
      trigger.focus();
    }
  });
  actions.addEventListener('focusout', event => {
    if (event.relatedTarget && !actions.contains(event.relatedTarget)) actions.open = false;
  });
  const steps = [...document.querySelectorAll('nav [data-tab]')];
  const picker = $('navTabsSelect');
  $('stepPicker').append(picker);
  const help = $('helpPicker');
  for (const button of $('guideTabs').children) {
    help.add(new Option(button.textContent, button.id));
  }
  help.onchange = () => $(help.value).click();
  $('aboutBtn').addEventListener('click', () => {
    help.value = 'guide-tab-' + picker.value;
    if (help.offsetWidth) help.focus();
  });
  let current = -1;

  function updateChapter() {
    const index = steps.findIndex(button => button.classList.contains('active'));
    if (index < 0 || index === current) return;
    const previous = current;
    current = index;
    steps.forEach((button, i) => {
      if (i === index) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    $('chapter').textContent = picker.options[index].textContent.replace(/^\d+\s*·\s*/, '');
    $('backStep').disabled = index === 0;
    $('nextStep').disabled = index === steps.length - 1;
    if (previous < 0) return;
    const main = document.querySelector('main');
    const bar = document.querySelector('.stepper');
    const offset = bar.offsetHeight || document.querySelector('nav').offsetHeight;
    if (main.getBoundingClientRect().top < offset) {
      window.scrollTo(0, main.offsetTop - offset);
    }
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const shift = index > previous ? 12 : -12;
      $(steps[index].dataset.tab).animate([
        {opacity: .6, transform: 'translateX(' + shift + 'px)'},
        {opacity: 1, transform: 'none'}
      ], {duration: 210, easing: 'ease-out'});
    }
  }
  // Đợt 102 — hai nút chuyển mục dưới chân trang (prevChapter/nextChapter) đã bỏ theo yêu cầu người dùng.
  $('backStep').onclick = () => steps[current - 1]?.click();
  $('nextStep').onclick = () => steps[current + 1]?.click();
  const navigation = new MutationObserver(updateChapter);
  steps.forEach(step => navigation.observe(step, {attributeFilter: ['class']}));
  updateChapter();

  // refreshList replaces rows when events are added, sorted or recalculated.
  for (const list of [$('evChiList'), $('evThuList')]) {
    function showDates() {
      for (const row of list.querySelectorAll('.event-value-row')) {
        if (row.querySelector('.calendar')) continue;
        const cell = document.createElement('div');
        cell.className = 'calendar';
        const field = row.querySelector('[data-k="e"]');
        if (field) {
          const date = NOW + Math.round(state.events[field.dataset.i].y * 12);
          const output = document.createElement('output');
          output.setAttribute('aria-label', 'Tháng/năm');
          output.textContent = String(date % 12 + 1).padStart(2, '0') + '/' + Math.floor(date / 12);
          cell.innerHTML = '<span class="event-mobile-label">Tháng/năm</span>';
          cell.append(output);
        } else {
          cell.textContent = 'Tháng/năm';
        }
        row.firstElementChild.after(cell);
      }
    }
    new MutationObserver(showDates).observe(list, {childList:true});
    showDates();
  }

  // Keep the original dates and markers. Only thin the printed years when space is tight.
  const timeline = $('lifeTL');
  function fitTimeline() {
    const width = timeline.clientWidth;
    if (!width) return;
    const years = [...timeline.querySelectorAll('.scale span')];
    years.forEach(year => { year.hidden = false; });
    const labels = [...years, ...timeline.querySelectorAll('.flag,.nowflag')];
    const positions = labels.map(label => {
      const size = label.offsetWidth;
      const start = label.offsetLeft - (label.matches('.s0,.s1') ? 0 : size / 2);
      const left = Math.max(0, Math.min(start, width - size));
      return {left, right: left + size, shift: left - start};
    });
    const crowded = years.some((_, i) => i > 0 && positions[i].left < positions[i - 1].right + 7);
    labels.forEach((label, i) => {
      label.style.translate = positions[i].shift + 'px';
      if (i < years.length) label.hidden = crowded && i % 2 === 1;
    });
  }
  new ResizeObserver(fitTimeline).observe(timeline);
  new MutationObserver(fitTimeline).observe(timeline, {childList:true});
  document.fonts.ready.then(fitTimeline);

  function updateOutcome() {
    const sim = yearActionSim;
    const outcome = $('concl').closest('.outcome');
    const warning = sim && (sim.firstEmergencySale >= 0 || sim.months.some(month => month.failedPurchases));
    outcome.dataset.mood = !sim || warning ? 'review' : 'win';
    if (sim && sim.firstShort >= 0) outcome.dataset.mood = 'short';
  }
  new MutationObserver(updateOutcome).observe($('concl'), {childList:true});
  updateOutcome();

  const gold = $('scGold');
  new ResizeObserver(() => {
    const svg = gold.querySelector('svg');
    if (gold.clientWidth && svg && svg.viewBox.baseVal.width !== gold.clientWidth) renderInvestmentCharts();
  }).observe(gold);
  const chart = $('chartBox');
  new ResizeObserver(() => {
    if (!yearActionSim || !chart.clientWidth) return;
    if (chart.querySelector('svg')?.viewBox.baseVal.width === chart.clientWidth) return;
    drawMainChart(yearActionSim);
    drawAllocChart(yearActionSim);
  }).observe(chart);
});
