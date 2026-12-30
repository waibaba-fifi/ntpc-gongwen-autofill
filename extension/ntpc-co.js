// 新北「會辦」選人頁。呼叫端綁定來源視窗、文號與期限，本模組每次只執行一項 DOM 操作。
(function (root) {
  'use strict';
  const prefix = 'ctl00_SubPlace_';
  const group = 'ctl00$SubPlace$Flow';
  const issued = new WeakMap(), progress = new WeakMap(), submitted = new WeakSet();
  const jobs=new WeakMap();
  function begin(doc,nonce){
    if(!nonce || jobs.get(doc)===nonce)return;
    jobs.set(doc,nonce);
    progress.delete(doc);
    submitted.delete(doc);
  }
  const clean = value => typeof value === 'string' ? value.trim() : '';
  const person = /^([^_\s]+)_(.+)$/;
  const accountOf=s=>person.exec(s)?.[1]?.toLowerCase();
  const matches = (display, unit) => {
    const parsed = person.exec(display);
    return display===unit || !!parsed && (accountOf(unit) ? accountOf(display)===accountOf(unit) : parsed[2]===unit);
  };
  const usable = node => !!node && node.isConnected && node.getClientRects().length > 0 &&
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
    const pick=(scope,selector)=>{
      const nodes=[...scope.querySelectorAll(selector)];
      return nodes.find(usable)||nodes[0];
    };
    const form=pick(doc,'#aspnetForm');
    if(!form)return wait('等待會辦表單載入。');
    const byId=suffix=>pick(form,'#'+prefix+suffix);
    const dept=byId('cdrpDept_drpCodeName');
    const left = byId('dlReadUsr_LeftListBox'), right = byId('dlReadUsr_RightListBox');
    const serial = byId('rdoFlow'), parallel = byId('rdoSub'), send = byId('bbtnSendFlow');
    const middle = pick(form,'#dlReadUsr_middle_button');
    if(!right?.matches('select'))return wait('等待會辦名單載入。');
    const recipients=[...right.options].filter(o=>clean(o.text));
    index=recipients.length;
    const image=middle && pick(middle,'a > img[src$="icon-fwd.gif"]');
    const forward=image?.parentElement;
    const targets = [...plan.targets];


    // 抽回後沿用已選人員，並會可從任意子集接續，只補尚未選的人。
    const known=prior?.length?prior:prev?.expected;

    if(plan.method==='並會'){
      const order=known?.length ? known : index<targets.length ? recipients.map(o=>clean(o.text)) : [];
      const pos=t=>{const i=order.findIndex(s=>matches(s,t.unit));return i<0?targets.length:i;};
      targets.sort((a,b)=>pos(a)-pos(b));
      const rank=o=>targets.findIndex((t,i)=>matches(clean(o.text),known?.[i]||t.unit));
      recipients.sort((a,b)=>rank(a)-rank(b));
    }
    const labels=recipients.map(o=>clean(o.text));
    const reuse = !prev && prior?.length === 0 && index > 0;

    const history = reuse ? undefined : prior === undefined ? prev?.expected : prior;
    if (index > targets.length || history !== undefined && (!Array.isArray(history) ||
        history.length > targets.length || index > history.length ||
        history.some((s,i) => typeof s !== 'string' || !matches(s,targets[i].unit)))) {
      return blocked('右側人員數量或本次選人紀錄不符。');
    }
    const codes = new Set();
    for (let i = 0; i < index; i++) {
      const label = labels[i], unit = targets[i].unit;
      if (!matches(label,history?.[i] || prev?.expected[i] || unit) || !available(recipients[i]))
        return blocked('右側人員與本次會辦名單不符。');
      const code = accountOf(label)||label.toLowerCase();
      if (codes.has(code)) return blocked('右側人員重複。');
      codes.add(code);
    }
    if (history?.length > index || prev?.expected.length > index) return wait('等待右側會辦名單更新。');
    if (!usable(right) || index<targets.length && (!usable(dept) || !usable(left))) return wait('等待會辦名單可用。');
    function step(phase, node, option, choice) {
      if (!usable(node)) return wait('等待會辦控制項可用。');
      const signature = JSON.stringify([key,...labels.map(accountOf),accountOf(choice)]);
      return { phase, index, message:'', signature, node, option, choice, key, left, labels, targetUnit:targets[index]?.unit };
    }
    if (reuse) return step('reuse',right);
    if (index === targets.length) {
      const mode = plan.method === '順會' ? serial : parallel;
      if(!mode)return wait('等待會辦方式。');
      if (!mode.checked)return step('mode',mode);
      if(!send || clean(send.value||send.textContent).replace(/\s/g,'')!=='送出會辦')return wait('等待送出會辦。');
      
      return step('ready',send);
    }
    const target = targets[index];
    const options = [...dept.options].filter(o => clean(o.text) === target.parent);
    if(!options.length)return wait('等待處室清單載入。');
    if (options.length !== 1 || !available(options[0])) return blocked('會辦處室不存在、重複或無法使用。');
    const department=options[0];
    if (!department.selected) {
      return step('department',dept,department);
    }
    if(prev?.loading===left && !prev.refreshed())return wait('等待指定處室的人員清單載入。');
    const found = [...left.options].filter(o => matches(clean(o.text),target.unit));
    if (!found.length) return wait('等待指定處室的人員清單載入。');
    if (found.length !== 1 || !available(found[0])) return blocked('指定人員同名或不可使用，請核對完整帳號與姓名。');
    const option = found[0], choice = clean(option.text);
    const code = accountOf(choice)||choice.toLowerCase();
    if (codes.has(code) || [...left.options].filter(o => (accountOf(clean(o.text))||clean(o.text).toLowerCase()) === code).length !== 1)
      return blocked('相同帳號已加入或無法唯一識別。');
    if (prev?.phase === 'person' && (accountOf(prev.choice)||prev.choice.toLowerCase()) !== code) return blocked('指定人員的帳號已變更。');
    if (left.selectedOptions.length !== 1 || !option.selected)
      return step('person',left,option,choice);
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
    if (data.node) issued.set(result,{doc, data, prior:prior?.slice(),job:jobs.get(doc)});
    return Object.freeze(result);
  }
  function execute(doc, plan, observed) {
    const ticket = issued.get(observed);
    if (!ticket || ticket.doc !== doc || ticket.job!==jobs.get(doc)) return false;
    issued.delete(observed);
    const old = ticket.data, now = read(doc,plan,ticket.prior);
    if (now.phase !== old.phase || now.index !== old.index || now.signature !== old.signature) return false;
    const {phase,node,option,key,index,choice,left,labels} = now;
    const expected = phase === 'move' ? [...labels,choice] : labels;
    const state = {phase,key,index,choice,expected};
    if(phase==='department' && !accountOf(now.targetUnit) && left.options.length){
      let changed=false;
      const watch=new doc.defaultView.MutationObserver(()=>{changed=true;watch.disconnect();});
      watch.observe(left,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['value','label','disabled']});
      state.loading=left;
      state.refreshed=()=>{if(watch.takeRecords().length){changed=true;watch.disconnect();}return changed;};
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
  root.GW_NTPC_CO = Object.freeze({inspect,execute,begin});
})(globalThis);
