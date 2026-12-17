
(function(){
  const DATA = window.SITE_DATA || {};
  const assignments = DATA.numericAssignments || [];
  const others = DATA.otherProjects || [];

  function el(tag, className, text){
    const n = document.createElement(tag);
    if(className) n.className = className;
    if(text !== undefined) n.textContent = text;
    return n;
  }

  function renderStats(){
    const root = document.getElementById('statsGrid');
    if(!root) return;
    const scanned = (DATA.numericFolderCount || 0) + (DATA.otherFolderCount || 0);
    const stats = [
      {value: scanned, label:'實際掃描資料夾', meta:`01–14 編號資料夾 ${DATA.numericFolderCount || 0} 個；其他命名專案 ${DATA.otherFolderCount || 0} 個`},
      {value: DATA.topicCount || 0, label:'整理技術主題', meta:'由實際 README / 程式碼 / 筆記歸納，隨資料異動重算'},
      {value: '0 / 2', label:'期中／期末文件', meta:'根目錄未找到期中作業.md 與期末作業.md'},
      {value: DATA.scannedFileCount || 0, label:'掃描檔案數', meta:'排除 node_modules、.git、快取與系統檔'},
    ];
    stats.forEach(s=>{
      const card=el('div','stat-card');
      card.appendChild(el('div','stat-value',String(s.value)));
      card.appendChild(el('div','stat-label',s.label));
      card.appendChild(el('div','stat-meta',s.meta));
      root.appendChild(card);
    });
  }

  function cardNode(item, compact){
    const card=el('article','card' + (compact?' card-compact':''));
    card.dataset.topics = (item.topics || []).join('|');

    const head=el('div','card-head');
    head.appendChild(el('span','card-no', compact ? 'PROJECT' : (item.id + ' / 作業')));
    head.appendChild(el('span','card-kind', (item.fileCount || 0) + ' 個檔案'));
    card.appendChild(head);
    card.appendChild(el('h3',null,item.title));
    card.appendChild(el('p','card-summary',item.summary));

    if(item.excerpt){
      const ex=el('p','excerpt',item.excerpt);
      card.appendChild(ex);
    }

    const tags=el('div','tags');
    (item.topics||[]).forEach(t=>tags.appendChild(el('span','tag',t)));
    card.appendChild(tags);

    const list=el('ul','file-list');
    (item.files||[]).forEach(f=>list.appendChild(el('li',null,f)));
    card.appendChild(list);

    const toggle=el('button','card-toggle','查看重點摘要與檔案清單');
    toggle.type='button';
    toggle.setAttribute('aria-expanded','false');
    toggle.addEventListener('click',()=>{
      const open=card.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
      toggle.textContent = open ? '收起重點摘要與檔案清單' : '查看重點摘要與檔案清單';
    });
    card.appendChild(toggle);

    if(item.files && item.files.length > 18){
      card.appendChild(el('p','card-footer-note','檔案清單為前 18 項摘錄，檔案數為實際掃描總數。'));
    }
    return card;
  }

  function renderAssignments(){
    const grid=document.getElementById('assignmentsGrid');
    if(grid) assignments.forEach(a=>grid.appendChild(cardNode(a,false)));
    const og=document.getElementById('othersGrid');
    if(og) others.forEach(a=>og.appendChild(cardNode(a,true)));
  }

  function renderFilters(){
    const root=document.getElementById('filters');
    if(!root || !assignments.length) return;
    const counts={};
    assignments.forEach(a=>(a.topics||[]).forEach(t=>counts[t]=(counts[t]||0)+1));
    const names=Object.keys(counts).sort((a,b)=>counts[b]-counts[a] || a.localeCompare(b));
    const all=el('button','filter-btn active','全部');
    all.type='button';
    root.appendChild(all);
    names.forEach(n=>{
      const b=el('button','filter-btn', n);
      b.type='button';
      b.dataset.topic=n;
      b.appendChild(el('span','filter-count',String(counts[n])));
      root.appendChild(b);
    });

    root.addEventListener('click',e=>{
      const btn=e.target.closest('.filter-btn');
      if(!btn) return;
      root.querySelectorAll('.filter-btn').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active');
      const topic=btn.dataset.topic;
      const cards=document.querySelectorAll('#assignmentsGrid .card');
      cards.forEach(c=>{
        const ok=!topic || (c.dataset.topics||'').split('|').includes(topic);
        c.style.display=ok?'':'none';
      });
    });
  }

  function renderTimeline(){
    const root=document.getElementById('timelineList');
    if(!root) return;
    const items=[
      {step:'01–04',title:'基礎工具與前端起步',desc:'curl HTTP 客戶端、校務系統、每日待辦清單與 Git 版控練習，建立請求、資料持久化與協作基礎。',tags:['HTTP','Flask','HTML/JS','Git']},
      {step:'06–08',title:'系統部署與品質驗證',desc:'Docker Compose 多服務部署、Express 筆記應用與完整測試、單檔任務管理 Pro，將前端功能推向工程化。',tags:['Docker','Testing','Express','localStorage']},
      {step:'09–11',title:'雲端與 AI 应用',desc:'Cloudflare Workers + Workers AI 食譜生成服務，把模型推論、API 設計與靜態資產整合同一平台。',tags:['Cloudflare Workers','Workers AI','API']},
      {step:'12–13',title:'LLM／Agent 與形式化證明',desc:'從 LLM API、Prompt、Tool Calling、RAG 到 Agent 評估；再以 Lean 探討何謂可被 kernel 檢查的真正證明。',tags:['LLM','Agent','Lean','Formal Proof']},
      {step:'期中／期末',title:'獨立文件與附錄資源',desc:'期中與期末作業預期以根目錄 Markdown 文件獨立展示，IC 設計 EDA.pdf 列為可檢視/下載附錄；目前兩類檔案皆未掃描到，已於頁面標示。',tags:['期中','期末','EDA.pdf']},
    ];
    items.forEach(i=>{
      const wrap=el('div','timeline-item');
      wrap.appendChild(el('div','timeline-step',i.step));
      const card=el('div','timeline-card');
      card.appendChild(el('h3',null,i.title));
      card.appendChild(el('p',null,i.desc));
      const tags=el('div','timeline-tags');
      i.tags.forEach(t=>tags.appendChild(el('span','tag',t)));
      card.appendChild(tags);
      wrap.appendChild(card);
      root.appendChild(wrap);
    });
  }

  function renderMarkdown(text, target){
    if(!target || !text) return;
    const lines=text.replace(/\r/g,'').split('\n');
    let html='';
    let inTable=false;
    for(let i=0;i<lines.length;i++){
      const line=lines[i];
      const h=line.match(/^(#{1,6})\s+(.*)$/);
      if(h){ const lv=Math.min(h[1].length+1,6); html+=`<h${lv}>${escapeHtml(h[2])}</h${lv}>`; continue; }
      if(line.trim().startsWith('|')){
        const cells=line.trim().replace(/^\||\|$/g,'').split('|').map(s=>s.trim());
        if(cells.every(c=>/^:?-+:?$/.test(c))) continue;
        if(!inTable){ html+='<table><thead><tr>'; cells.forEach(c=>html+=`<th>${escapeHtml(c)}</th>`); html+='</tr></thead><tbody>'; inTable=true; }
        else { html+='<tr>'; cells.forEach(c=>html+=`<td>${escapeHtml(c)}</td>`); html+='</tr>'; }
        continue;
      } else if(inTable){ html+='</tbody></table>'; inTable=false; }
      if(/^\s*$/.test(line)) continue;
      if(/^```/.test(line)) continue;
      html+=`<p>${escapeHtml(line)}</p>`;
    }
    if(inTable) html+='</tbody></table>';
    target.innerHTML=html;
  }
  function escapeHtml(s){
    return String(s).replace(/[&<>\"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]));
  }

  function initMenu(){
    const toggle=document.getElementById('menuToggle');
    const nav=document.getElementById('navLinks');
    if(!toggle||!nav) return;
    toggle.addEventListener('click',()=>{
      const open=nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded',String(open));
    });
    nav.querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>{
      nav.classList.remove('open');
      toggle.setAttribute('aria-expanded','false');
    }));
  }

  document.addEventListener('DOMContentLoaded',()=>{
    renderStats();
    renderAssignments();
    renderFilters();
    renderTimeline();
    renderMarkdown(DATA.weeklyChecklist, document.getElementById('weeklyMarkdown'));
    initMenu();
  });
})();
