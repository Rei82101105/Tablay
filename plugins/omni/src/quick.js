    // 快搜面板
    const quickHeader = part('quickHeader',quick,'line');
    quickHeader.append(el('span','grow','OmniSearch'),button('关闭','close',() => closeQuick(true)));
    const queryBox = part('queryBox',quick,'line query');
    const queryInput = el('input');
    let queryEdited = false;
    queryInput.setAttribute('aria-label','搜索关键词');
    queryInput.autocomplete = 'off';
    const clear = button('清空','close',() => {
        queryEdited = true;
        queryInput.value = '';
        clear.hidden = true;
        queryInput.focus();
    });
    queryInput.oninput = () => {
        queryEdited = true;
        clear.hidden = !queryInput.value;
    };
    queryBox.append(icon('search'), queryInput, clear);
    const options = part('options',quick);
    const quickFoot = part('quickFoot',quick,'line foot');
    let selected = 0;
    let choices = [];

    function toggle(label, value, change) {
        const row = el('label','line toggle');
        const input = el('input','switch');
        input.type = 'checkbox';
        input.checked = value;
        input.setAttribute('aria-label',label);
        input.onchange = () => change(input.checked);
        row.append(input, label);
        return row;
    }

    function modePair(title, labels, active, change) {
        const pair = el('div','mode-pair');
        pair.setAttribute('role','group');
        pair.setAttribute('aria-label',title);
        labels.forEach((text,i) => {
            const btn = button(text,null,() => {
                if (btn.getAttribute('aria-pressed') === 'true') return;
                markMode(pair,!!i);
                change(!!i);
            },'mode-option');
            pair.append(btn);
        });
        markMode(pair,active);
        return pair;
    }

    function markMode(pair,active) {
        [...pair.children].forEach((btn,i) => btn.setAttribute('aria-pressed',String(active === !!i)));
    }

    function resultMode() {
        return modePair('单个平台打开位置',['当前标签页','新标签页'],read('newTab',false),v => write('newTab',v));
    }

    function placeQuick() {
        const rect = dock.getBoundingClientRect();
        const horizontal = !isManager && across(position.side);
        // 优先压缩结果区，给工具栏和快搜之间保留 10 px。小高度窗口允许覆盖。
        const room = app.clientHeight - rect.height - 20;
        quick.style.maxHeight = horizontal && room >= 236 ? room + 'px' : '';
        const w = quick.offsetWidth, h = quick.offsetHeight;
        const {width, height} = embedded ? {width:innerWidth,height:innerHeight} : viewport();
        if (isManager) {
            quick.style.left = (width - w) / 2 + 'px';
            quick.style.top = (height - h) / 2 + 'px';
            return;
        }
        const covered = horizontal ? room < h : (position.side === 'right' ? rect.left : width - rect.right) < w + 20;
        dock.classList.toggle('covered', covered);
        const x = covered ? (width - w) / 2 : horizontal ? rect.left + (rect.width - w) / 2 :
            position.side === 'right' ? rect.left - w - 10 : rect.right + 10;
        const y = covered ? (height - h) / 2 : !horizontal ? rect.top + (rect.height - h) / 2 :
            position.side === 'bottom' ? rect.top - h - 10 : rect.bottom + 10;
        quick.style.left = clamp(x, 10, width - w - 10) + 'px';
        quick.style.top = clamp(y, 10, height - h - 10) + 'px';
    }

    function selectChoice(index) {
        if (!choices.length) return;
        const previous = choices[selected]?.button;
        selected = (index + choices.length) % choices.length;
        const current = choices[selected].button;
        if (previous !== current) {
            previous?.classList.remove('selected');
            previous?.removeAttribute('aria-current');
        }
        current.classList.add('selected');
        current.setAttribute('aria-current','true');
        current.scrollIntoView({block:'nearest'});
    }

    function searchGroup(group, event, subset, confirmed = false) {
        if (!event.isTrusted) return;
        const members = new Map(allEngines().map(e => [e.id,e]));
        const query = currentQuery();
        if (!query) {
            if (!subset) openQuick(group.id);
            queryInput.placeholder = '输入关键词，回车搜索「'+group.name+'」';
            queryInput.focus();
            return;
        }
        const ids = group.ids.filter(id => members.has(id) && (!subset || subset.has(id)));
        const urls = new Set(ids.map(id => members.get(id).url.replaceAll('%s',encodeURIComponent(query))));
        if (!urls.size) return notify('请至少选择一个平台');
        const limit = read('limit','5');
        if (!confirmed && limit !== 'off' && urls.size > Number(limit)) {
            if (quick.hidden) openQuick(group.id);
            return pickMembers(group,ids);
        }
        openTabs([...urls], false);
        closeQuick(false);
        releaseKeys();
    }

    function pickMembers(group,ids = group.ids) {
        const chosen = new Set(ids);
        const byId = new Map(allEngines().map(e => [e.id,e]));
        const back = button('返回','arrowLeft',() => openQuick(group.id),'text');
        const bar = el('div','line');
        bar.append(back,el('strong','grow crop',group.name),el('small','','仅本次'));
        const run = event => searchGroup(group,event,chosen,true);
        const submit = button('确认搜索','launch',run,'btn primary');
        function update() {
            submit.textContent = '搜索 '+chosen.size+' 个平台';
            submit.disabled = !chosen.size;
        }
        update();
        choices = [{button:submit,run}];
        options.replaceChildren(bar);
        for (const id of group.ids) {
            const engine = byId.get(id);
            if (!engine) continue;
            const row = el('label','line pick-item');
            const checkbox = el('input');
            checkbox.type = 'checkbox';
            checkbox.checked = chosen.has(id);
            checkbox.onchange = () => {
                if (checkbox.checked) chosen.add(id);
                else chosen.delete(id);
                update();
            };
            row.append(checkbox,logo(engine),engine.name);
            options.append(row);
        }
        options.append(submit);
        selected = 0;
        options.scrollTop = 0;
        placeQuick();
        if (!currentQuery()) queryInput.focus();
        else back.focus({preventScroll:true});
    }

    function openQuick(id, showAll = false) {
        hideTip();
        reveal();
        const active = currentEngine()?.id;
        const engines = visibleEngines();
        if (quick.hidden) {
            queryEdited = false;
            queryInput.value = getQuery();
        }
        queryInput.placeholder = '输入关键词，回车搜索';
        clear.hidden = !queryInput.value;
        const enabled = getGroups().filter(group => group.visible || (group.onRail && group.id === id));
        const expanded = showAll || enabled.slice(3).some(g => g.id === id);
        const groups = expanded ? enabled : enabled.slice(0,3);
        choices = [];
        options.replaceChildren();
        const groupsFirst = read('quickOrder','engines') === 'groups';
        function appendEngines() {
            if (groups.length) options.append(el('div','quick-label','常用引擎'));
            engines.forEach((engine, i) => {
                const btn = el('button','choice');
                btn.append(logo(engine),el('span','grow crop',engine.name));
                if (engine.id === active) btn.append(el('small','','当前'));
                const key = shortcut(i);
                if (key) btn.append(el('kbd','',key));
                bindSearch(btn, engine);
                choices.push({button:btn,run:btn.onclick,id:engine.id});
                options.append(btn);
            });
        }
        if (!groupsFirst) appendEngines();
        if (groups.length) {
            const all = new Map(allEngines().map(e => [e.id,e]));
            const title = el('div','line quick-label');
            title.append(el('span','grow','搜索组'),button('管理',null,() => openSettings('groups'),'text'));
            options.append(title);
            for (const group of groups) {
                const row = el('div','line batch');
                const run = event => searchGroup(group,event);
                const btn = el('button','choice grow');
                btn.dataset.groupId = group.id;
                const members = group.ids.map(key => all.get(key)).filter(Boolean);
                btn.append(groupSymbol(group),el('span','grow crop',group.name));
                for (const e of members.slice(0,3)) btn.append(logo(e));
                if (members.length > 3) btn.append('+'+(members.length-3));
                btn.append(icon('launch'));
                btn.title = '搜索 '+members.length+' 个平台 · '+members.map(e => e.name).join('、');
                btn.setAttribute('aria-label',group.name+'，搜索 '+members.length+' 个平台');
                btn.onclick = run;
                choices.push({button:btn,run,id:group.id});
                row.append(btn,button('临时选择平台','more',() => pickMembers(group)));
                options.append(row);
            }
            if (enabled.length > 3) {
                options.append(button(expanded ? '收起' : '展开全部 '+enabled.length+' 个组',expanded?'up':'down',
                    () => {
                        const top = options.scrollTop;
                        openQuick(undefined,!expanded);
                        options.scrollTop = top;
                    },'text batch-more'));
            }
        }
        if (groupsFirst) appendEngines();
        quickFoot.replaceChildren(
            resultMode(),
            el('div','grow'),button('管理中心','settings',openSettings,'text')
        );
        quick.hidden = false;
        if (embedded && !quick.open) {
            // The embedded dialog is centred. Set its origin before native
            // autofocus can flush the starting style, even on rapid re-entry.
            const trigger = root.activeElement || document.activeElement;
            quick.inert = false;
            UIMotion.show(quick, trigger === document.body ? document.querySelector('#q') : trigger);
        }
        placeQuick();
        const index = choices.findIndex(c => c.id === (id || active));
        if (!id) options.scrollTop = 0;
        selectChoice(index < 0 ? (groupsFirst ? groups.length : 0) : index);
        queryInput.focus({preventScroll:true});
        queryInput.select();
    }

    function closeQuick(restore) {
        if (quick.hidden) return;
        quick.hidden = true;
        dock.classList.remove('covered');
        if (embedded) {
            quick.close();
            quick.inert = true;
            inputText = queryInput.value;
            // Native close restores the exact trigger, including a manager
            // button inside this shadow root. Only fall back for a page hotkey.
            if (restore && document.activeElement === document.body) document.querySelector('#q')?.focus({preventScroll:true});
        } else if (isManager) queueMicrotask(() => {
            if (!dialog.hasAttribute('open') && quick.hidden) openSettings('groups');
        });
        else if (restore) quickButton.focus({preventScroll:true});
        deferHide();
    }

    queryInput.onkeydown = e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            selectChoice(selected + (e.key === 'ArrowUp' ? -1 : 1));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (!e.repeat) choices[selected]?.run(e);
        }
    };
