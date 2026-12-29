// 只管理小幫手清單中的檔案副本。原始選檔、網站表單與上傳由外部程式各自管理。
(function (root) {
  'use strict';
  const mounted = new WeakMap();
  const extension = name => name.match(/\.[a-z0-9]+$/i)?.[0] || '';

  function mount(list, originals, onChanged, context = {}) {
    if (list?.tagName !== 'OL' || !Array.isArray(originals) ||
        !originals.every(f=>f instanceof root.File) || typeof onChanged !== 'function')
      throw new TypeError('請提供待附檔清單、原檔與更新函式。');
    mounted.get(list)?.destroy();
    const doc = list.ownerDocument, parser = root.GongwenParser;
    const review = files => root.GW_NOTICE_FILES.review(files);
    const original = originals.slice();
    const files = () => items.map(item=>item.file);
    const usedNames = new Set(original.map(f=>f.name.toLowerCase()));
    const subject = context?.subject || context?.title || '';
    const letter = {subject, paragraphs:{說明:String(context?.body || '').split(/\r?\n/).map(text=>({text}))}};
    let items = [], locked = false, closed = false;
    let handlers;
    const add = (parent,tag,text='',cls='') => {
      const el = doc.createElement(tag);
      if (cls) el.className = cls;
      el.textContent = text;
      parent.append(el);
      return el;
    };
    const allowed = (el,event) => event.isTrusted === true && !closed && !locked &&
      list.isConnected && list.contains(el) && !el.disabled;
    function listen(el,type,fn) {
      el.addEventListener(type,e=>{
        if (type==='click') e.stopPropagation();
        if (allowed(el,e)) fn(e);
      },{signal:handlers.signal});
    }
    function button(parent,label,cls,fn) {
      const b=add(parent,'button',label,cls);
      b.type='button';
      listen(b,'click',fn);
      return b;
    }
    function renamed(file,name) {
      const source=context.sources?.get(file) || file;
      if(source.name===name)return source;
      if(file.name===name)return file;
      const copy=new root.File([source],name,{type:source.type,lastModified:source.lastModified});
      context.sources?.set(copy,source);
      return copy;
    }
    // SPEED 已按整案命名。校網增減附件不重算原序號，手選檔仍保留建議與手動修改。
    function uniqueName(name,rows,item){
      const ext=extension(name), stem=name.slice(0,name.length-ext.length);
      let index=1;
      while(rows.some(o=>o!==item && o.file.name.toLowerCase()===name.toLowerCase()))name=stem+' ('+(index++)+')'+ext;
      return name;
    }
    function suggest(file,index,entry) {
      if (!parser?.renameAttachment || !review([file]).ok) return '';
      if(context.namedBySpeed && context.automatic?.has(file))return '';
      const meta={};
      const proposed = parser.renameAttachment(file.name,letter,{order:index+1,total:original.length,usedNames,meta});
      if(context.automatic?.has(file)){
        const target=uniqueName(proposed,entries,entry);
        if(target!==file.name && extension(target)===extension(file.name)){
          const copy=renamed(file,target);
          const next=entries.map(x=>x===entry?copy:x.file);
          if(review(next).ok)entry.file=copy;
        }
      }
      if (proposed!==file.name && review([renamed(file,proposed)]).ok) return proposed;
      return '';
    }
    const entries = original.map(file=>({original:context.sources?.get(file)||file,file,suggestion:''}));
    for(const [i,item] of entries.entries()){
      item.suggestion=suggest(item.file,i,item);
      item.initial=item.file;
    }
    // SPEED 已命名的副本只掃描連結，手選檔仍可取得改名建議。
    const scanLinks=typeof context.onScan==='function' && !!root.GW_NOTICE?.attachmentLink;
    let scanning=scanLinks && entries.some(({file})=>/\.pdf$/i.test(file.name) && typeof file.arrayBuffer==='function');
    const links=()=>items.flatMap(item=>(item.links||[]).map(link=>({...link,from:item.file.name})));
    async function readTitles(){
      if(!root.pdfjsWorker?.WorkerMessageHandler || !root.pdfjsLib || !parser?.extractAttachmentTitle)return;
      for(const item of entries){
        if(closed || locked || !list.isConnected)return;
        const file=item.original;
        if(!/\.pdf$/i.test(file.name) || !review([file]).ok || !file.arrayBuffer)continue;
        const needsTitle=!(context.namedBySpeed && context.automatic?.has(item.file)) &&
          (parser.isMeaninglessAttachName(file.name) || /^[a-z\d_-]*\d{5,}[a-z\d_-]*\.pdf$/i.test(file.name));
        if(!needsTitle && !scanLinks)continue;
        try{
          const bytes=new Uint8Array(await file.arrayBuffer());
          if(closed || locked || !list.isConnected)return;
          const pdf=await parser.readPdf(root.pdfjsLib,bytes,{maxPages:scanLinks?10:2});
          if(closed || locked || !list.isConnected || context.canChange?.()===false)return;
          if(parser.looksLikeGongwen(pdf))continue;
          if(scanLinks)item.links=parser.labelLinks(pdf).map(root.GW_NOTICE.attachmentLink).filter(Boolean);
          if(!needsTitle || !items.includes(item) || item.file!==item.initial || item.edited || !item.canUpdate?.())continue;
          const title=parser.extractAttachmentTitle(pdf,{maxPages:2});
          if(!title)continue;
          const name=parser.sanitizeFileName(title)+extension(file.name), copy=renamed(file,name);
          const next=items.map(entry=>entry===item?copy:entry.file);
          if(!review(next).ok || name===item.file.name)continue;
          item.suggestion=name;
          item.refresh();
        }catch{/* 掃描、加密、格式錯誤等情形保留原檔及手動改名。 */}
      }
    }

    function render(focusIndex,focusClass) {
      handlers?.abort();
      handlers=new root.AbortController();
      list.replaceChildren();
      const changed=items.length!==entries.length || items.some((item,i)=>
        item!==entries[i] || item.file!==item.original);
      function changedOrder(index,cls) {
        render(index,cls);
        onChanged(files());
      }
      let last;
      for (const [i,item] of items.entries()) {
        const source=item.original, ext=extension(source.name);
        const row=last=add(list,'li','','order-row');
        row.style.cssText='margin:8px 0 12px;overflow-wrap:anywhere';
        const edit=add(row,'input','','order-name');
        edit.type='text';
        edit.autocomplete='off';
        edit.spellcheck=false;
        edit.style.cssText='box-sizing:border-box;width:100%;padding:5px 7px';
        edit.setAttribute('aria-label','第 '+(i+1)+' 件附件檔名，保留副檔名 '+ext);
        const meta=add(row,'div','','order-meta');
        meta.style.cssText='font-size:13px;color:#406158;margin:3px 0';
        const tools=add(row,'div','','order-actions');
        tools.style.cssText='display:flex;flex-wrap:wrap;gap:4px';
        const note=add(row,'div','','order-note');
        note.setAttribute('aria-live','polite');
        note.style.cssText='font-size:13px;color:#80420a;margin-top:3px';
        function move(delta) {
          const pos=i+delta;
          if (pos<0 || pos>=items.length) return;
          [items[pos],items[i]]=[item,items[pos]];
          changedOrder(pos,delta<0?'ord-up':'ord-down');
        }
        const up=button(tools,'上移','ord-up',()=>move(-1));
        const down=button(tools,'下移','ord-down',()=>move(1));
        up.disabled=i===0;
        down.disabled=i===items.length-1;
        const restore=button(tools,'還原檔名','order-original',()=>changeName(source.name));
        const remove=button(tools,'移除','order-remove',()=>{
          item.edited=true;
          items.splice(i,1);
          changedOrder(Math.min(i,items.length-1),'order-name');
        });
        let suggestion;
        function update() {
          edit.value=edit.title=item.file.name;
          meta.textContent=source.size.toLocaleString()+' 位元組'+
            (source!==item.file?'　原檔 '+source.name:'');
          restore.disabled=source===item.file;
          if(item.suggestion){
            if(!suggestion){
              suggestion=button(tools,'','order-suggest',()=>changeName(item.suggestion));
              suggestion.style.cssText='overflow-wrap:anywhere;text-align:left';
            }
            suggestion.hidden=item.suggestion===item.file.name;
            suggestion.textContent='建議用「'+item.suggestion+'」';
          }
          for (const b of [up,down,restore,remove])
            b.setAttribute('aria-label','第 '+(i+1)+' 件「'+item.file.name+'」'+b.textContent);
          const result=review([item.file]);
          note.textContent=result.ok ? result.warnings.join(' ') : result.message;
        }
        item.canUpdate=()=>edit.isConnected && edit.value===item.file.name &&
          edit.getRootNode().activeElement!==edit;
        item.refresh=update;
        function changeName(input) {
          item.edited=true;
          const reject = message => {
            edit.value=item.file.name;
            note.textContent=message+' 已保留「'+item.file.name+'」。';
          };
          if (input===item.file.name) { edit.value=input;return; }
          // 來源檔本身未通過檢查時，不可用改名略過。只允許直接移除此件。
          const initial=review([source]);
          if (!initial.ok) return reject(initial.message);
          if (!ext || extension(input).toLowerCase()!==ext.toLowerCase())
            return reject('請保留原副檔名 '+ext+'。');
          const stem=input.slice(0,-ext.length);
          if (!stem.trim() || stem.trim()!==stem || stem.endsWith('.'))
            return reject('請輸入完整檔名。');
          const name=uniqueName(stem+ext,items,item);
          if (name===item.file.name) { edit.value=name;return; }
          const candidate=renamed(source,name);
          const next=files();
          next[i]=candidate;
          const checked=review(next);
          if (!checked.ok) return reject(checked.message);
          item.file=candidate;
          update();
          onChanged(files());
        }
        listen(edit,'change',()=>changeName(edit.value));
        listen(edit,'keydown',e=>{
          if (e.isComposing) return;
          if (e.key==='Enter') { e.preventDefault(); changeName(edit.value); }
          if (e.key==='Escape') { e.stopPropagation(); edit.value=item.file.name; }
        });
        update();
      }
      if (changed) {
        if (!last) {
          last=add(list,'li','已移除所有待附檔。 ','order-empty');
          last.style.listStyle='none';
        }
        const reset=button(last,'復原整份清單','order-reset',()=>{
          for (const item of entries) {item.edited=true;item.file=item.original;}
          items=entries.slice();
          changedOrder(0,'order-name');
        });
        reset.style.marginTop='6px';
        if (!items.length) reset.focus();
      }
      if (focusIndex>=0) {
        const row=list.children[focusIndex];
        const target=row.querySelector('.'+focusClass);
        (target?.disabled ? row.querySelector('.order-name') : target)?.focus();
      }
    }
    function lock() {
      if (closed || locked) return;
      locked=true;
      handlers.abort();
      for (const control of list.querySelectorAll('input,button')) control.disabled=true;
      for (const [i,item] of items.entries()) list.children[i].querySelector('.order-name').value=item.file.name;
    }
    function destroy() {
      if (closed) return;
      closed=true;
      handlers.abort();
      items.length=entries.length=original.length=0;
      usedNames.clear();
      list.replaceChildren();
      mounted.delete(list);
    }
    items=entries.slice();
    render();
    const api=Object.freeze({files,links,reading:()=>scanning,lock,destroy});
    mounted.set(list,api);
    void readTitles().finally(()=>{
      if(!scanning)return;
      scanning=false;
      if(!closed && !locked && list.isConnected)context.onScan();
    });
    return api;
  }
  root.GW_NTPC_ATTACHMENT_ORDER=Object.freeze({mount});
})(globalThis);
