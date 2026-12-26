// 新北「會辦」選人頁。呼叫端綁定來源視窗、文號與期限，本模組每次只執行一項 DOM 操作。
(function (root) {
  'use strict';
  const prefix = 'ctl00_SubPlace_';
  const group = 'ctl00$SubPlace$Flow';
  const issued = new WeakMap(), progress = new WeakMap(), submitted = new WeakSet();
  const clean = value => typeof value === 'string' ? value.trim() : '';
  const person = /^([A-Za-z]{2}\d{4})_([^_\r\n]+)$/;
  const matches = (display, unit) => {
    const parsed = person.exec(display);
    return !!parsed && (display === unit || parsed[2] === unit);
  };
  const usable = node => node.isConnected && node.getClientRects().length > 0 &&
    !node.closest('[hidden],[inert],[disabled],[aria-disabled=true],[aria-hidden=true],.disabled,.k-disabled') &&
    !node.matches(':disabled') && node.ownerDocument.defaultView.getComputedStyle(node).visibility === 'visible' &&
    node.ownerDocument.defaultView.getComputedStyle(node).pointerEvents !== 'none' &&
    (!node.checkVisibility || node.checkVisibility({opacityProperty:true,visibilityProperty:true}));
  const available = option => !option.closest('optgroup[disabled],[hidden],[aria-disabled=true]') && !option.disabled;
  function valid(plan) {
    if (plan?.action !== '會辦' || !Array.isArray(plan.targets) || !plan.targets.length ||
        plan.method !== (plan.targets.length === 1 ? '順會' : '並會')) return false;
    const names = new Set(), codes = new Set();
    for (const target of plan.targets) {
      const unit = clean(target?.unit), parent = clean(target?.parent);
      if (!unit || unit !== target.unit || !parent || parent !== target.parent ||
          /請改姓名|範例|待填|未指定|[{}｛｝\r\n]/.test(parent + unit) || names.has(unit)) return false;
      names.add(unit);
      const account = person.exec(unit)?.[1]?.toLowerCase();
      if ((unit.includes('_') && !account) || (account && codes.has(account))) return false;
      if (account) codes.add(account);
    }
    return true;
  }

  function read(doc, plan, prior) {
    let index = 0;
    const blocked = message => ({ phase:'blocked', index, message });
    const wait = message => ({ phase:'wait', index, message });
    if (!valid(plan)) return blocked('請指定完整的會辦處室、人員與相符的會辦方式。');
    if (submitted.has(doc)) return blocked('本頁已按過送出會辦，請核對處理結果，勿重送。');
    const key = JSON.stringify(plan.targets.map(t => [t.parent, t.unit]));
    const prev = progress.get(doc);
    if (prev && prev.key !== key) return blocked('本次會辦對象已變更。');
    const only = selector => {
      const list = doc.querySelectorAll(selector);
      return list.length === 1 ? list[0] : null;
    };
    const byId = suffix => only('#' + prefix + suffix);
    const form = only('#aspnetForm'), dept = byId('cdrpDept_drpCodeName');
    const left = byId('dlReadUsr_LeftListBox'), right = byId('dlReadUsr_RightListBox');
    const serial = byId('rdoFlow'), parallel = byId('rdoSub'), send = byId('bbtnSendFlow');
    const middle = only('#dlReadUsr_middle_button');
    const widgets = [dept,left,right,serial,parallel,send];
    if (!form?.matches('form') || !middle?.matches('table') || !form.contains(middle) ||
        !widgets.every(w => w && form.contains(w) && w.form === form) ||
        !dept.matches('select:not([multiple])') || ![left,right].every(w => w.matches('select[multiple]')) ||
        !send.matches('input[type=submit]') || clean(send.value) !== '送出會辦') {
      return blocked('會辦表單或必要欄位缺少、重複或格式不符。');
    }
    index = right.options.length;
    const radioOK = (r, name) => {
      const label = only('label[for="' + r.id + '"]');
      return r.matches('input[type=radio]') && r.name === group && form.contains(label) &&
        clean(label.textContent) === name;
    };
    if (!radioOK(serial,'順會') || !radioOK(parallel,'並會') ||
        form.querySelectorAll('input[type=radio][name="' + group + '"]').length !== 2)
      return blocked('無法辨識唯一的順會、並會選項。');
    const arrows = middle.querySelectorAll('a > img[src$="icon-fwd.gif"]');
    if (arrows.length !== 1) return blocked('無法辨識唯一的會辦右移箭頭。');
    const image = arrows[0], forward = image.parentElement;
    const { targets } = plan;
    const departments = [];
    for (const target of targets) {
      const options = [...dept.options].filter(o => clean(o.text) === target.parent);
      if (options.length !== 1 || !available(options[0])) return blocked('會辦處室不存在、重複或無法使用。');
      departments.push(options[0]);
    }

    // 抽回後原站可能把上次的整份名單放回右欄。首次接手時先比對，
    // 只有本次指定的完整名單才可沿用，不補人、不移除或重排原站既有人員。
    const labels = [...right.options].map(o => clean(o.text));
    const reuse = !prev && prior?.length === 0 && index > 0;
    if (reuse && index !== targets.length) return blocked('右側既有人數與本次會辦名單不符。');
    const history = reuse ? undefined : prior === undefined ? prev?.expected : prior;
    if (index > targets.length || history !== undefined && (!Array.isArray(history) ||
        history.length > targets.length || index > history.length || history.length - index > 1 ||
        history.some((s,i) => typeof s !== 'string' || !matches(s,targets[i].unit)))) {
      return blocked('右側人員數量或本次選人紀錄不符。');
    }
    const codes = new Set();
    for (let i = 0; i < index; i++) {
      const label = labels[i], unit = targets[i].unit;
      if (!matches(label,unit) || !available(right.options[i]) ||
          history && label !== history[i] || prev?.expected[i] && prev.expected[i] !== label)
        return blocked('右側人員與本次會辦名單或順序不符。');
      // 沒有跨頁紀錄時，單靠姓名不能替既有右欄推定處室。
      if (!history && label !== unit) {
        const proof = [...left.options].filter(o => matches(clean(o.text),unit));
        if (!departments[i].selected || proof.length !== 1 || clean(proof[0].text) !== label)
          return blocked('無法核對右側既有人員的原處室。');
      }
      const code = person.exec(label)[1].toLowerCase();
      if (codes.has(code)) return blocked('右側人員重複。');
      codes.add(code);
    }
    if (history?.length > index || prev?.expected.length > index) return wait('等待右側會辦名單更新。');
    if (!usable(dept) || !usable(left) || !usable(right)) return wait('等待會辦名單可用。');
    const refs = [form, ...widgets, middle, forward, image, ...departments, ...right.options];
    const snapshot = [key, ...labels, ...[...right.options].map(o => o.value),
      dept.selectedIndex, dept.value, serial.checked, parallel.checked];
    function step(phase, node, option, choice) {
      if (!usable(node)) return wait('等待會辦控制項可用。');
      refs.push(node, option);
      const signature = JSON.stringify([...snapshot, option?.value, choice]);
      return { phase, index, message:'', refs, signature, node, option, choice, key, left, labels };
    }
    if (reuse) return step('reuse',right);
    if (index === targets.length) {
      const mode = plan.method === '順會' ? serial : parallel;
      if (!mode.checked) return prev?.phase === 'mode' ? wait('等待會辦方式更新。') : step('mode',mode);
      if (!usable(mode)) return wait('等待會辦方式可用。');
      return step('ready',send);
    }
    const target = targets[index], department = departments[index];
    if (!department.selected) {
      if (prev?.index === index && prev.phase !== 'move') return blocked('已選處室發生變更。');
      return step('department',dept,department);
    }
    const found = [...left.options].filter(o => matches(clean(o.text),target.unit));
    if (!found.length) return wait('等待指定處室的人員清單載入。');
    // 處室下拉改值後，舊名單可能仍留在原處。即使姓名相同也不得套用。
    if (prev?.oldOptions && found.some(o => prev.oldOptions.has(o) || prev.oldChoices.has(clean(o.text))))
      return wait('等待原處室人員清單更新。');
    if (found.length !== 1 || !available(found[0])) return blocked('指定人員同名或不可使用，請核對完整帳號與姓名。');
    const option = found[0], choice = clean(option.text);
    const code = person.exec(choice)[1].toLowerCase();
    if (codes.has(code) || [...left.options].filter(o => person.exec(clean(o.text))?.[1].toLowerCase() === code).length !== 1)
      return blocked('相同帳號已加入或無法唯一識別。');
    if (prev?.phase === 'person' && prev.choice !== choice) return blocked('指定人員的帳號已變更。');
    if (left.selectedOptions.length !== 1 || !option.selected)
      return prev?.phase === 'person' ? wait('等待左側人員選取完成。') : step('person',left,option,choice);
    if (!usable(image)) return wait('等待會辦右移箭頭可用。');
    return step('move',forward,option,choice);
  }

  function inspect(doc, plan, prior) {
    const data = read(doc,plan,prior);
    const result = { phase:data.phase, index:data.index, message:data.message };
    if (data.phase === 'reuse') {
      result.index=0;
      result.choices=Object.freeze([...data.labels]);
    }
    if (data.phase === 'move') result.choice = data.choice;
    if (data.node) issued.set(result,{doc, data, prior:prior?.slice()});
    return Object.freeze(result);
  }
  function execute(doc, plan, observed) {
    const ticket = issued.get(observed);
    if (!ticket || ticket.doc !== doc) return false;
    issued.delete(observed);
    const old = ticket.data, now = read(doc,plan,ticket.prior);
    if (now.phase !== old.phase || now.index !== old.index || now.signature !== old.signature ||
        now.refs.length !== old.refs.length || now.refs.some((el,i) => el !== old.refs[i])) return false;
    const {phase,node,option,key,index,choice,left,labels} = now;
    const expected = phase === 'move' ? [...labels,choice] : labels;
    const state = {phase,key,index,choice,expected};
    if (phase === 'department') {
      state.oldOptions = new WeakSet(left.options);
      state.oldChoices = new Set([...left.options].map(o => clean(o.text))
        .filter(s => matches(s,plan.targets[index].unit)));
    }
    progress.set(doc,state);
    if (phase === 'reuse') return true; // 僅接手名單，不點選任何控制項。
    if (phase === 'department' || phase === 'person') {
      if (node.multiple) for (const o of node.options) if (o.selected && o !== option) o.selected = false;
      option.selected = true;
      if (!option.selected || node.selectedOptions.length !== 1) return false;
      node.dispatchEvent(new doc.defaultView.Event('change',{bubbles:true}));
    } else {
      if (phase === 'ready') submitted.add(doc);
      node.click();
    }
    return true;
  }
  root.GW_NTPC_CO = Object.freeze({inspect,execute});
})(globalThis);
