    function caption(title, note) {
        const box = el('div','grow');
        box.append(el('strong','',title));
        if (note) box.append(el('small','',note));
        return box;
    }

    // The studio and the webpage manager each have their own shadow root.
    function anchorActions(box, trigger) {
        box.popover = 'auto';
        box.classList.add('anchored-actions');
        box.onbeforetoggle = e => {
            if (e.newState !== 'open') return;
            box.style.visibility = 'hidden';
            requestAnimationFrame(() => {
                if (!box.matches(':popover-open')) return;
                const r = (trigger?.isConnected ? trigger : section).getBoundingClientRect();
                const x = Math.min(innerWidth - box.offsetWidth - 8, r.right - box.offsetWidth);
                const y = r.bottom + box.offsetHeight + 14 <= innerHeight ? r.bottom + 6 : r.top - box.offsetHeight - 6;
                box.style.left = Math.max(8, x) + 'px';
                box.style.top = Math.max(8, Math.min(innerHeight - box.offsetHeight - 8, y)) + 'px';
                box.style.visibility = 'visible';
                box.querySelector('button:not(:disabled):not([hidden])')?.focus({preventScroll:true});
            });
        };
        box.onkeydown = e => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            box.hidePopover();
            trigger?.focus({preventScroll:true});
        };
        box.addEventListener('click', e => {
            if (e.target.closest('button') && box.matches(':popover-open')) box.hidePopover();
        }, true);
    }

    function confirmAction(text, label, action, trigger = root.activeElement) {
        const box = el('div','line confirm');
        const cancel = button('取消',null,() => trigger?.focus({preventScroll:true}),'btn');
        box.append(el('span','',text),cancel,button(label,null,action,'btn danger'));
        section.querySelector('.confirm')?.remove();
        anchorActions(box, trigger);
        box.ontoggle = e => { if (e.newState === 'closed') box.remove(); };
        section.append(box);
        box.showPopover();
    }

    function editEngine(engine) {
        const form = el('form');
        const field = (label, value, example, max) => {
            const wrapper = el('label','',label);
            const input = el('input','field');
            input.value = value || '';
            input.placeholder = example;
            input.maxLength = max;
            input.required = true;
            wrapper.append(input);
            form.append(wrapper);
            return input;
        };
        const name = field('引擎名称',engine?.name,'例如 团队文档',20);
        const url = field('搜索网址',engine?.url,'https://example.com/search?q=%s',500);
        const topics = field('标签（可选）',engine?.tags?.join(' '),'例如 开发 文档 团队，最多 6 个，用空格分隔',110);
        topics.required = false;
        const error = el('div','error');
        error.setAttribute('role','alert');
        const actions = el('div','line');
        const save = button('保存',null,null,'btn primary');
        save.type = 'submit';
        actions.append(el('div','grow'),button('取消',null,() => { onLeave(null); showPage('library'); },'btn'),save);
        let pinNew = true;
        if (!engine) form.append(toggle('添加到常用引擎',true,value => pinNew = value));
        const snapshot = () => JSON.stringify([name.value,url.value,topics.value,pinNew]);
        const initial = snapshot();
        onLeave(() => snapshot() === initial || window.confirm('放弃尚未保存的引擎修改？'));
        form.append(el('small','','将搜索结果网址中的关键词替换为 %s。'), error, actions);
        form.onsubmit = e => {
            e.preventDefault();
            const customs = read('engines',[]);
            const template = url.value.trim();
            const tags = [...new Set(topics.value.split(/[\s,，、]+/).filter(Boolean))];
            if (tags.length > 6 || tags.some(t => t.length > 16)) {
                return error.textContent = '最多添加 6 个标签，每个标签不超过 16 个字符';
            }
            if (!name.value.trim()) return error.textContent = '请填写引擎名称';
            if (!validTemplate(template)) return error.textContent = '请填写含 %s 的完整 HTTP 或 HTTPS 网址';
            if (template !== engine?.url && allEngines().some(item => item.id !== engine?.id && item.url === template)) {
                return error.textContent = '这个搜索网址已存在';
            }
            const item = engine ? customs.find(c => c.id === engine.id) : {id:'ec_' + Date.now().toString(36)};
            if (engine && JSON.stringify(customEngine(item)) !== JSON.stringify(engine)) {
                return error.textContent = '此引擎已在其他页面修改或删除。请复制需要保留的内容，然后重新打开编辑。';
            }
            if (!engine) customs.push(item);
            if (item.url !== template) item.icon = '';
            Object.assign(item,{name:name.value.trim(),url:template,tags});
            if (!engine && !pinNew) write('hidden',[...readIds('hidden'),item.id]);
            write('engines',customs);
            syncVisibility(true);
            onLeave(null);
            showPage('library','自定义');
            notify('已保存引擎');
        };
        section.replaceChildren(el('strong','',engine ? '编辑引擎' : '添加引擎'),form);
        name.focus();
    }
