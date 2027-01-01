    function selectSetting(label, key, choices, change) {
        const row = el('label','line setting');
        const control = el('select','field');
        control.setAttribute('aria-label',label);
        for (const [value,title] of Object.entries(choices)) control.append(new Option(title,value));
        control.value = read(key,key === 'limit' ? '5' : Object.keys(choices)[0]);
        control.onchange = () => {
            write(key,control.value);
            change?.(control.value);
        };
        row.append(caption(label),control);
        section.append(row);
    }

    function preferencePage() {
        pageHead('外观与交互');
        const swatches = el('div','themes');
        for (const key of ['light','dark','auto']) {
            const btn = button(themes[key],null,() => {
                write('theme',key);
                applyTheme();
                for (const item of swatches.children) item.setAttribute('aria-pressed',String(item===btn));
            },'theme-choice');
            btn.setAttribute('aria-pressed',String(read('theme','auto') === key));
            const mini = el('div','theme-mini '+key);
            const pane = el('div','mini-paper');
            for (const engine of visibleEngines().slice(0,3)) {
                const line = el('div','line');
                line.append(logo(engine),el('div','mini-text'));
                pane.append(line);
            }
            mini.append(pane);
            btn.prepend(mini);
            swatches.append(btn);
        }
        section.append(swatches,el('h3','pref-heading','侧栏'));
        if (embedded) section.append(el('slot'));
        selectSetting('显示范围','scope',scopes,() => syncVisibility());
        const pos = el('div','line setting dock-setting');
        const edges = Object.keys(dockSides);
        const sides = filters(Object.values(dockSides),label => {
            const side = edges.find(key => dockSides[key] === label);
            const center = across(side) === across(position?.side) ? position?.center ?? .5 : .5;
            position = {side,center};
            write('position',position);
            place(true);
        },'sides');
        sides.setAttribute('role','group');
        sides.setAttribute('aria-label','停靠位置');
        [...sides.children].forEach((btn,i) => {
            btn.dataset.side = edges[i];
            btn.prepend(icon('dock'));
            btn.setAttribute('aria-pressed',String(edges[i] === (position?.side || 'left')));
        });
        pos.append(caption('停靠位置'),
            button('居中','reset',() => {
                position = {side:position?.side || 'left', center:.5};
                write('position',position);
                place(true);
            },'text'), sides);
        section.append(pos);
        selectSetting('右侧留白','rightGap',rightGaps,value => {rightGap = value; place();});
        function modeRow(title,pair) {
            const row = el('div','line setting');
            row.append(caption(title),pair);
            section.append(row);
        }
        modeRow('侧栏显示方式',
            modePair('侧栏显示方式',['自动隐藏','固定显示'],pinned,setPinned));
        section.append(el('h3','pref-heading','搜索与预设'));
        selectSetting('快搜排列顺序','quickOrder',quickOrders);
        modeRow('方案推荐引擎',
            modePair('方案推荐引擎',['按需固定','默认固定'],read('pinRecommendations',false),v => write('pinRecommendations',v)));
        modeRow('单个平台打开位置',resultMode());
        selectSetting('批量搜索提醒','limit',
            {'3':'超过 3 个标签页','5':'超过 5 个标签页','10':'超过 10 个标签页',off:'不提醒'});
    }

    function keysPage() {
        pageHead('快捷键',button('恢复默认','reset',() => {
            confirmAction('恢复默认修饰键并清除所有搜索组快捷键？','恢复默认',() => {
                write('modifier','alt');
                saveGroups(getGroups().map(g => ({...g,shortcut:''})));
                showPage('keys');
            });
        },'btn'));
        section.append(el('h3','key-title','通用操作'));
        selectSetting('展开侧栏','modifier',modifiers,() => showPage('keys'));
        const modifier = read('modifier','alt');
        const keyRow = (name,text) => {
            const row = el('div','line setting');
            row.append(el('span','grow',name),el('kbd','keycap',text));
            section.append(row);
        };
        keyRow('切换常用引擎',modifiers[modifier]+' + 1–9');
        if (modifier === 'alt') keyRow('在新标签页搜索','Shift + Alt + 1–9');
        keyRow('关闭面板','Esc');
        section.append(el('h3','key-title','搜索组快捷键'),
            el('small','','支持 Alt、Alt + Shift 或 Ctrl + Shift 加字母。请避开浏览器快捷键。'));
        const groups = getGroups().filter(g => g.visible || g.onRail || g.shortcut);
        if (!groups.length) section.append(button('前往搜索组','layers',() => showPage('groups'),'text'));
        for (const g of groups) {
            const row = el('div','line setting');
            const btn = button(g.shortcut || '设置快捷键',g.shortcut?'edit':'plus',() => {
                btn.textContent = '按下组合键…';
                btn.focus();
                btn.onblur = () => {
                    btn.textContent = g.shortcut || '设置快捷键';
                    btn.onkeydown = null;
                };
                btn.onkeydown = event => {
                    event.preventDefault();
                    if (event.key === 'Escape') return btn.blur();
                    if (['Alt','Shift','Control'].includes(event.key)) return;
                    const key = groupKey(event);
                    if (!key) return notify('请使用修饰键加字母');
                    if (getGroups().some(other => other.id !== g.id && other.shortcut === key)) {
                        return notify('快捷键已被其他搜索组使用');
                    }
                    bind(key);
                };
            },'btn');
            function bind(key) {
                saveGroups(getGroups().map(item => item.id === g.id ? {...item,shortcut:key} : item));
                showPage('keys');
            }
            row.append(groupSymbol(g),el('span','grow crop',g.name),btn);
            if (!g.visible && !g.onRail) {
                btn.disabled = true;
                row.insertBefore(el('small','','已隐藏，快捷键停用'),btn);
            }
            if (g.shortcut) row.append(button('清除快捷键','close',() => bind('')));
            section.append(row);
        }
    }
