    // 仅使用脚本内置的图形路径，自定义名称和地址始终按文本渲染。
    const paths = {
        layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
        grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
        dock:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM7 8v8',
        tag:'M3 4a1 1 0 0 1 1-1h8l9 9-9 9-9-9zM8 8h.1',
        star:'M12 2l3 6.5 7 .9-5.2 5 1.3 7.1-6.1-3.4-6.1 3.4 1.3-7.1L2 9.4l7-.9z',
        compass:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM16 8l-2.4 5.6L8 16l2.4-5.6Z',
        keyboard:'M2 5h20v14H2ZM6 9h.2M10 9h.2M14 9h.2M18 9h.2M6 12h.2M10 12h.2M14 12h.2M18 12h.2M8 15h8',
        database:'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0ZM4 6v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
        shopping:'M4 7h16l1 14H3zM8 10V6a4 4 0 0 1 8 0v4',
        video:'M3 5h18v14H3ZM10 9l5 3-5 3Z',
        book:'M12 6Q8 3 2 5v15q6-2 10 1 4-3 10-1V5q-6-2-10 1v15',
        code:'M7 6l-6 6 6 6M17 6l6 6-6 6M14 3l-4 18',
        globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2q-9 10 0 20 9-10 0-20',
        chat:'M21 11a9 8 0 1 0-16 5l-2 5 6-2a9 8 0 0 0 12-8Z',
        translate:'M2 5h12M8 2v3M11 5Q10 14 3 17M5 9l6 6M12 21l5-12 5 12M14 17h6',
        image:'M3 3h18v18H3zM3 17l6-6 4 4 3-3 5 5M15 8h.1',
        more:'M5 12h.2M12 12h.2M19 12h.2', arrowLeft:'M21 12H3M11 4l-8 8 8 8',
        history:'M3 4v6h6M3 10a9 9 0 1 1 2 8M12 7v5l4 2',
        shield:'M12 2l9 4v6q-1 7-9 10-8-3-9-10V6ZM8 12l3 3 5-6',
        share:'M12 16V2M7 7l5-5 5 5M5 10H3v11h18V10h-2',
        launch:'M6 18L18 6M6 6h12v12', check:'M4 13l5 5L20 6',
        mark: 'M17.6 11a7.4 7.4 0 1 1-6.8-7.4 M15.4 15.4l5.2 5.2',
        search: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM15.7 15.7l6 6',
        grip: 'M9 5h.1M15 5h.1M9 12h.1M15 12h.1M9 19h.1M15 19h.1',
        pin: 'M8 3h8l-1 7 4 4v1H5v-1l4-4-1-7ZM12 15v6',
        pinOff: 'M3 3l18 18M9 3h7l-1 7 3 3M8 11l-3 3v1h10M12 15v6',
        settings: 'M3 7h3m6 0h9M3 17h9m6 0h3M12 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM18 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
        close:'M6 6l12 12M6 18 18 6', plus:'M5 12h14M12 5v14',
        up:'M6 15l6-6 6 6', down:'M6 9l6 6 6-6',
        edit:'M15 5l4 4M4 20l4-1L21 6l-3-3L5 16Z',
        copy:'M9 9h11v12H9zM5 15H3V3h11v2',
        trash:'M3 6h18m-15 0 1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7',
        eye:'M2 12Q12-4 22 12 12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
        eyeOff:'M3 3l18 18M10 5q7-1 12 7l-3 4M6 7l-4 5q6 10 15 6',
        reset:'M4 4v6h6M4 10a8.2 8.2 0 1 1 1 7',
        download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
        upload:'M12 15V3m-5 5 5-5 5 5M4 16v4h16v-4'
    };

    function el(tag, cls = '', text = '') {
        const node = document.createElement(tag);
        node.className = cls;
        node.textContent = text;
        return node;
    }

    function icon(key) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const path = document.createElementNS(svg.namespaceURI, 'path');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('stroke-width', key === 'grip' || key === 'more' ? '3.2' : '2.1');
        svg.setAttribute('aria-hidden', 'true');
        path.setAttribute('d', paths[key]);
        svg.append(path);
        if (key === 'mark') {
            const star = document.createElementNS(svg.namespaceURI,'path');
            star.setAttribute('d','M17 1v7.5m-3.75-3.75h7.5');
            star.setAttribute('stroke','var(--blue)');
            svg.append(star);
        }
        return svg;
    }

    function groupSymbol(group) {
        if (!group.thumbnail?.startsWith('data:image/png;base64,')) return icon(group.icon);
        const photo = el('img','group-photo');
        photo.alt = '';
        photo.draggable = false;
        photo.onerror = () => photo.replaceWith(icon(group.icon));
        photo.src = group.thumbnail;
        return photo;
    }

    function logo(engine) {
        const box = el('span', 'logo');
        box.dataset.id = engine.id;
        box.setAttribute('aria-hidden', 'true');
        const fallback = () => {
            box.classList.remove('art');
            box.textContent = engine.mark || Array.from(engine.name)[0].toUpperCase();
            if (engine.color) {
                box.style.backgroundColor = engine.color;
                box.style.color = engine.ink || 'white';
                if (box.textContent.length > 1) box.style.fontSize = '10px';
            }
        };
        const asset = engine.builtin && engine.logoFile && chrome.runtime.getURL('omni/sites/'+engine.logoFile);
        if (asset || engine.icon) {
            const img = el('img');
            img.alt = '';
            img.draggable = false;
            img.decoding = 'async';
            if (asset && isManager) img.loading = 'lazy';
            img.referrerPolicy = 'no-referrer';
            img.onerror = fallback;
            img.src = asset || (engine.builtin && engine.icon.startsWith('<svg')
                ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(engine.icon) : engine.icon);
            box.classList.add('art');
            if (asset) box.classList.add('site');
            if (asset && engine.backplate) box.classList.add('backplate');
            box.append(img);
        } else fallback();
        return box;
    }

    function button(label, glyph, action, cls = 'tool') {
        const btn = el('button', cls);
        btn.type = 'button';
        btn.setAttribute('aria-label', label);
        if (glyph) btn.append(icon(glyph));
        if (cls.includes('tool') || cls === 'mark') btn.title = label;
        else btn.append(label);
        btn.onclick = action;
        return btn;
    }

    function brand() {
        const title = el('div', 'line grow brand');
        const mark = el('span', 'mark');
        mark.append(icon('mark'));
        title.append(mark, 'OmniSearch');
        return title;
    }

    const host = el('div');
    host.id = embedded ? 'tablay-omnisearch' : overlay ? 'tablay-omni-overlay' : 'tablay-omni-sidebar';
    // 网页不应能通过 shadowRoot 直接读取草稿、常用引擎和搜索组。
    const root = host.attachShadow({mode:hasManagementTools && !overlay ? 'open' : 'closed'});
    const app = el('div');
    app.id = 'omni';
    if (embedded) app.classList.add('tablay');
    app.lang = 'zh-CN';
    root.append(el('style', '', styles), app);
    if (typeof I18n !== 'undefined') {
        app.lang = I18n.language === 'en' ? 'en' : 'zh-CN';
        I18n.bind(root);
        window.addEventListener('tablay:language', () => { app.lang = I18n.language === 'en' ? 'en' : 'zh-CN'; });
    }

    function part(id, parent = app, cls = '') {
        const node = el('div', cls);
        node.id = id;
        parent.append(node);
        return node;
    }

    const preview = part('preview');
    const dock = part('dock');
    const tab = button('展开 OmniSearch', null, () => reveal(true), 'tool surface');
    tab.id = 'tab';
    tab.removeAttribute('title');
    dock.append(tab);
    const rail = part('rail', dock, 'surface');
    rail.setAttribute('role','region');
    rail.setAttribute('aria-label','OmniSearch');
    const quickButton = button('编辑关键词', 'mark', () => quick.hidden ? openQuick() : closeQuick(true), 'mark');
    rail.append(quickButton, el('div', 'divider'));
    const list = part('engines', rail);
    // 横向停靠时，滚轮只在列表超宽时接管滚动。触控板的横向手势仍由浏览器处理。
    function scrollAcross(e) {
        const strip = e.currentTarget;
        if (!strip.closest('.horizontal') || e.ctrlKey || e.shiftKey ||
            Math.abs(e.deltaX) >= Math.abs(e.deltaY) || strip.scrollWidth <= strip.clientWidth) return;
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? strip.clientWidth : 1;
        strip.scrollLeft += e.deltaY * unit;
    }
    list.addEventListener('wheel', scrollAcross, {passive:false});
    const settings = button('设置', 'settings', openSettings);
    const pin = button('固定侧栏', 'pin', () => setPinned(!pinned));
    pin.id = 'pin';
    rail.append(el('div', 'divider'), settings, pin);
    // 仅当横排溢出时把两个分隔符变为翻页按钮，不挤占列表本身的空间。
    const arrows = [-1,1].map(direction => {
        const arrow = button(direction < 0 ? '向左滚动' : '向右滚动',direction < 0 ? 'up' : 'down',() => {
            list.scrollBy({left:direction * Math.max(40,list.clientWidth*.8),
                behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
        },'tool rail-arrow');
        arrow.hidden = true;
        (direction < 0 ? list.previousElementSibling : list.nextElementSibling).append(arrow);
        return arrow;
    });
    function scrollState() {
        const end = dock.classList.contains('horizontal') ? list.scrollWidth - list.clientWidth : 0;
        for (const arrow of arrows) arrow.hidden = end <= 1;
        arrows[0].disabled = list.scrollLeft < 1;
        arrows[1].disabled = list.scrollLeft >= end-1;
    }
    list.onscroll = () => { hideTip(); scrollState(); };
    list.onkeydown = e => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || dragging) return;
        const horizontal = across(position.side);
        const items = [...list.querySelectorAll('.engine')];
        const index = items.indexOf(e.target);
        if (index === -1) return;
        let next;
        if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = items.length-1;
        else if (e.key === (horizontal ? 'ArrowLeft' : 'ArrowUp')) next = index-1;
        else if (e.key === (horizontal ? 'ArrowRight' : 'ArrowDown')) next = index+1;
        else return;
        e.preventDefault();
        e.stopPropagation();
        const item = items[clamp(next,0,items.length-1)];
        item.focus({preventScroll:true});
        item.scrollIntoView({block:'nearest',inline:'nearest'});
    };
    const tooltip = part('tooltip');
    // Previewing a group from Tablay's modal studio must stay in the top layer.
    const quick = el(embedded ? 'dialog' : 'div', 'surface enter');
    quick.id = 'quick';
    quick.setAttribute('aria-label','OmniSearch 快搜');
    app.append(quick);
    const dialog = el(embedded ? 'div' : 'dialog');
    if (embedded) {
        dialog.id = 'workspace';
        dialog.setAttribute('role','region');
    }
    dialog.setAttribute('aria-label','OmniSearch 设置');
    app.append(dialog);
    const toast = part('toast');
    toast.setAttribute('role','status');
    preview.hidden = quick.hidden = tooltip.hidden = toast.hidden = true;

    let toastTimer;
    function notify(message) {
        (dialog.hasAttribute('open') ? dialog : app).append(toast);
        toast.textContent = message;
        toast.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.hidden = true, 2000);
    }


    // 常驻状态独立于临时展开，悬停和快捷键不会改写用户偏好。
    let pinned = !read('collapsed', true);
    let position = read('position', null);
    let rightGap = read('rightGap', 'auto');
    let dragging = false, cancelDockGesture;
    let openTimer, hideTimer, settleTimer, tipTimer;
    let keyboardOpen = false;
    let blockHover = false;
    const isOpen = () => dock.classList.contains('open');

    // 固定定位容器的内容宽度不含原生滚动条。覆盖式滚动条没有占宽，单独留出操作空间。
    function viewport() {
        const width = app.clientWidth, height = app.clientHeight;
        const overlay = width === innerWidth && document.scrollingElement?.scrollHeight > height;
        const extra = rightGap === 'auto' ? (overlay ? 16 : 0) : parseInt(rightGaps[rightGap], 10) || 0;
        return {width, height, rightGap:extra};
    }

    function orient(side, view) {
        if (dock.dataset.side !== side) {
            const horizontal = across(side);
            dock.dataset.side = side;
            dock.classList.toggle('right',side === 'right');
            dock.classList.toggle('horizontal',horizontal);
            hideTip();
        }
        dock.classList.toggle('inset',side === 'right' && view.rightGap > 0);
    }

    function place(animate = false) {
        if (dragging || !host.isConnected) return;
        const view = viewport();
        if (!validPosition(position)) {
            const old = Number.isFinite(position?.left) && Number.isFinite(position?.top);
            position = {
                side: old && position.left > view.width / 2 ? 'right' : 'left',
                center: old && view.height ? clamp((position.top + dock.offsetHeight / 2) / view.height, 0, 1) : .5
            };
        }
        orient(position.side,view);
        const {x,y} = dockPoint(view,position.side,position.center,dock.offsetWidth,dock.offsetHeight);
        clearTimeout(settleTimer);
        dock.classList.toggle('settle', animate);
        dock.style.left = x + 'px';
        dock.style.top = y + 'px';
        scrollState();
        if (animate) settleTimer = setTimeout(() => dock.classList.remove('settle'), 340);
        if (!quick.hidden) placeQuick();
    }

    function reveal(focus = false) {
        clearTimeout(hideTimer);
        clearTimeout(openTimer);
        dock.classList.add('open');
        tab.tabIndex = -1;
        tab.setAttribute('aria-expanded','true');
        rail.inert = false;
        if (focus) quickButton.focus({preventScroll:true});
    }

    function hide() {
        clearTimeout(openTimer);
        clearTimeout(hideTimer);
        if (pinned || dragging || !quick.hidden || keyboardOpen) return;
        hideTip();
        blockHover = dock.matches(':hover');
        dock.classList.remove('open');
        tab.tabIndex = 0;
        tab.setAttribute('aria-expanded','false');
        rail.inert = true;
    }

    function deferHide() {
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => {
            if (!dock.matches(':hover') && !rail.querySelector(':focus-visible')) hide();
        }, 440);
    }

    function updatePin() {
        pin.setAttribute('aria-pressed', String(pinned));
        pin.setAttribute('aria-label', pinned ? '取消固定，自动隐藏' : '固定侧栏');
        pin.replaceChildren(icon(pinned ? 'pinOff' : 'pin'));
        pinned ? reveal() : hide();
    }

    function setPinned(value) {
        pinned = value;
        write('collapsed', !value);
        hideTip();
        updatePin();
    }

    tab.onpointerenter = e => {
        if (!blockHover && e.pointerType === 'mouse' && !e.buttons && !isOpen()) openTimer = setTimeout(reveal, 135);
    };
    tab.onpointerleave = () => {
        blockHover = false;
        clearTimeout(openTimer);
    };
    dock.onpointerenter = () => clearTimeout(hideTimer);
    dock.onpointerleave = () => {
        blockHover = false;
        deferHide();
    };
    dock.addEventListener('focusout', deferHide);

    function hideTip() {
        clearTimeout(tipTimer);
        tooltip.hidden = true;
    }

    function hint(btn, text) {
        btn.removeAttribute('title');
        const show = () => {
            hideTip();
            tipTimer = setTimeout(() => {
                if (dragging || !isOpen() || !quick.hidden || dialog.hasAttribute('open') || !btn.isConnected) return;
                tooltip.textContent = text();
                tooltip.hidden = false;
                const rect = btn.getBoundingClientRect();
                const side = position.side, horizontal = across(side);
                const x = horizontal ? rect.left + (rect.width - tooltip.offsetWidth) / 2 :
                    side === 'right' ? rect.left - tooltip.offsetWidth - 17 : rect.right + 17;
                const y = !horizontal ? rect.top + (rect.height - tooltip.offsetHeight) / 2 :
                    side === 'bottom' ? rect.top - tooltip.offsetHeight - 17 : rect.bottom + 17;
                tooltip.style.left = clamp(x, 6, app.clientWidth - tooltip.offsetWidth - 6) + 'px';
                tooltip.style.top = clamp(y, 6, app.clientHeight - tooltip.offsetHeight - 6) + 'px';
            }, 280);
        };
        btn.onpointerenter = show;
        btn.onpointerleave = btn.onblur = hideTip;
        btn.onfocus = () => { if (btn.matches(':focus-visible')) show(); };
    }
    hint(quickButton, () => '编辑关键词  ·  拖动侧栏');
    hint(settings, () => '设置');
    hint(pin, () => pin.getAttribute('aria-label'));

    // 一次手势只执行一种操作。捕获指针后即使移出图标也能继续拖动。
    function gesture(target, event, begin) {
        if (!event.isPrimary || event.button !== 0 || dragging || cancelDockGesture) return;
        clearTimeout(openTimer);
        hideTip();
        const start = performance.now();
        const id = event.pointerId;
        target.setPointerCapture(id);
        let action;
        function move(e) {
            if (e.pointerId !== id) return;
            const dx = e.clientX - event.clientX, dy = e.clientY - event.clientY;
            if (!action) {
                if (Math.hypot(dx, dy) < (event.pointerType === 'touch' ? 8 : 5)) return;
                dragging = true;
                hideTip();
                action = begin(performance.now() - start);
            }
            action.move(e, dx, dy);
        }
        function end(e) {
            if (e.pointerId !== id) return;
            finish(e.type === 'pointerup');
        }
        const cancel = () => finish(false);
        function finish(commit) {
            if (cancelDockGesture === cancel) cancelDockGesture = null;
            target.removeEventListener('pointermove', move);
            target.removeEventListener('pointerup', end);
            target.removeEventListener('pointercancel', end);
            target.removeEventListener('lostpointercapture', end);
            if (!commit && target.hasPointerCapture(id)) target.releasePointerCapture(id);
            if (!action) return;
            // 指针释放后浏览器仍可能合成 click，阻止误搜索。
            const suppress = click => {
                click.preventDefault();
                click.stopImmediatePropagation();
            };
            root.addEventListener('click', suppress, true);
            setTimeout(() => root.removeEventListener('click', suppress, true), 0);
            dragging = false;
            action.finish(commit);
            deferHide();
        }
        if (dock.contains(target)) cancelDockGesture = cancel;
        target.addEventListener('pointermove', move);
        for (const name of ['pointerup','pointercancel','lostpointercapture']) target.addEventListener(name, end);
    }

    function moveDock(e) {
        if (e.target.closest('.engine, .tool:not(#tab)')) return;
        const folded = !isOpen();
        const rect = dock.getBoundingClientRect();
        gesture(e.target.closest('button') || dock, e, () => {
            closeQuick(false);
            dock.classList.remove('settle');
            dock.classList.add('dragging');
            if (folded) reveal();
            const origin = position.side;
            let side = origin, center = position.center;
            preview.hidden = false;
            return {
                move(ev, dx, dy) {
                    const view = viewport();
                    if (!view.width || !view.height) return;
                    const previous = side;
                    side = dockSide(view,previous,ev.clientX,ev.clientY);
                    orient(side,view);
                    if (side !== previous) scrollState();
                    const w = dock.offsetWidth, h = dock.offsetHeight;
                    // 同向拖动保留抓取点，转向或拖动折叠把手时以指针为中心。
                    const same = !folded && across(side) === across(origin);
                    const x = same ? rect.left + dx : ev.clientX - w/2;
                    const y = same ? rect.top + dy : ev.clientY - h/2;
                    const horizontal = across(side);
                    const fraction = horizontal ? (x+w/2)/view.width : (y+h/2)/view.height;
                    const snap = dockPoint(view,side,clamp(fraction,0,1),w,h);
                    center = horizontal ? (snap.x+w/2)/view.width : (snap.y+h/2)/view.height;
                    preview.dataset.side = side;
                    preview.style.width = rail.offsetWidth + 'px';
                    preview.style.height = rail.offsetHeight + 'px';
                    preview.style.left = (snap.x + rail.offsetLeft) + 'px';
                    preview.style.top = (snap.y + rail.offsetTop) + 'px';
                    dock.style.left = (horizontal ? snap.x : clamp(x,0,view.width-w)) + 'px';
                    dock.style.top = (horizontal ? clamp(y,0,view.height-h) : snap.y) + 'px';
                },
                finish(commit) {
                    preview.hidden = true;
                    dock.classList.remove('dragging');
                    if (commit) {
                        position = {side,center};
                        write('position', position);
                    }
                    place(true);
                    if (folded) deferHide();
                }
            };
        });
    }
    dock.onpointerdown = moveDock;

    function reorder(from, to, visibleOnly) {
        if (from === to) return;
        const order = allEngines().map(e => e.id);
        const ids = (visibleOnly ? visibleEngines() : allEngines()).map(e => e.id);
        const included = new Set(ids);
        ids.splice(to, 0, ids.splice(from, 1)[0]);
        let index = 0;
        write('order', order.map(id => included.has(id) ? ids[index++] : id));
        renderEngines();
    }

    function sortIcon(btn, from, event, isGroup = false) {
        gesture(btn, event, elapsed => {
            const horizontal = across(position.side);
            const point = horizontal ? 'clientX' : 'clientY';
            const axis = horizontal ? 'left' : 'top';
            const scrollKey = horizontal ? 'scrollLeft' : 'scrollTop';
            const translate = distance => (horizontal ? 'translateX(' : 'translateY(') + distance + 'px)';
            const scroll = list[scrollKey];
            const overflow = horizontal ? list.scrollWidth > list.clientWidth : list.scrollHeight > list.clientHeight;
            if (event.pointerType === 'touch' && overflow && elapsed < 240) {
                return {move: (_, dx, dy) => list[scrollKey] = scroll - (horizontal ? dx : dy), finish() {}};
            }
            const selector = isGroup ? '[data-rail-group]' : '[data-engine-id]';
            const items = [...list.querySelectorAll(selector)];
            const metrics = items.map(item => horizontal ? {start:item.offsetLeft,size:item.offsetWidth} :
                {start:item.offsetTop,size:item.offsetHeight});
            const offsets = sortOffsets(metrics,from);
            const gap = metrics.length > 1 ? metrics[1].start - metrics[0].start - metrics[0].size : 0;
            const step = metrics[from].size + gap;
            const bounds = list.getBoundingClientRect();
            rail.classList.add('reorder');
            btn.classList.add('sorting');
            let to = from, frame, pointer = event[point];
            function layout() {
                const delta = clamp(pointer - event[point] + list[scrollKey] - scroll, offsets[0], offsets.at(-1));
                to = offsets.reduce((best,offset,i) =>
                    Math.abs(offset-delta) < Math.abs(offsets[best]-delta) ? i : best,from);
                items.forEach((item, i) => {
                    const shift = i > from && i <= to ? -step : i < from && i >= to ? step : 0;
                    item.style.transform = translate(i === from ? delta : shift);
                });
            }
            // 拖入首尾图标的区域就滚动，无需瞄准列表的边线。
            const span = horizontal ? bounds.width : bounds.height;
            const edge = Math.min(36, span / 3);
            function scrollEdge() {
                const direction = pointer < bounds[axis] + edge ? -1 : pointer > bounds[axis] + span - edge ? 1 : 0;
                const previous = list[scrollKey];
                if (direction) list[scrollKey] += direction * 6;
                if (list[scrollKey] !== previous) layout();
                frame = requestAnimationFrame(scrollEdge);
            }
            if (overflow) frame = requestAnimationFrame(scrollEdge);
            return {
                move(e) { pointer = e[point]; layout(); },
                finish(commit) {
                    cancelAnimationFrame(frame);
                    rail.classList.remove('reorder');
                    btn.classList.remove('sorting');
                    const before = btn.getBoundingClientRect()[axis];
                    items.forEach(item => item.style.transform = '');
                    if (commit && from !== to) {
                        if (isGroup) {
                            const groups = getGroups();
                            const pinned = groups.filter(g => g.onRail);
                            if (!pinned.every((g,i) => items[i]?.dataset.railGroup === g.id) ||
                                pinned.length !== items.length) return;
                            pinned.splice(to,0,pinned.splice(from,1)[0]);
                            let index = 0;
                            saveGroups(groups.map(g => g.onRail ? pinned[index++] : g));
                        } else reorder(from, to, true);
                        const item = list.querySelectorAll(selector)[to];
                        if (!item) return;
                        const offset = before - item.getBoundingClientRect()[axis];
                        if (offset && embedded && typeof UIMotion !== 'undefined') {
                            if (UIMotion.enabled()) UIMotion.play(item, [{transform:translate(offset)},{transform:'none'}]);
                        } else if (offset && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
                            item.animate([{ transform: translate(offset) }, { transform: 'none' }],
                                { duration: 150, easing: 'ease-out' });
                        }
                    }
                }
            };
        });
    }

    function shortcut(index) {
        return index < 9 ? modifiers[read('modifier','alt')] + ' + ' + (index + 1) : '';
    }

    function bindSearch(btn, engine) {
        btn.onclick = e => search(engine, e);
        btn.onauxclick = e => {
            if (e.button === 1) {
                e.preventDefault();
                search(engine, e);
            }
        };
    }

    function renderEngines() {
        // 页面路由或其他标签页更新时，旧按钮移除后收不到 pointerup。
        cancelDockGesture?.();
        const active = currentEngine()?.id;
        const scroll = across(position?.side) ? list.scrollLeft : list.scrollTop;
        hideTip();
        list.replaceChildren(...visibleEngines().map((engine, i) => {
            const btn = el('button','engine');
            btn.dataset.engineId = engine.id;
            btn.setAttribute('aria-label', '使用' + engine.name + '搜索');
            if (engine.id === active) btn.setAttribute('aria-current', 'true');
            if (i < 9) btn.dataset.number = i + 1;
            btn.append(logo(engine));
            hint(btn, () => [engine.name, shortcut(i), '拖动排序'].filter(Boolean).join('   '));
            bindSearch(btn, engine);
            btn.onpointerdown = e => sortIcon(btn, i, e);
            btn.oncontextmenu = e => { if (dragging) e.preventDefault(); };
            return btn;
        }));
        const groups = getGroups().filter(g => g.onRail);
        if (groups.length) {
            const names = new Map(allEngines().map(e => [e.id,e.name]));
            list.append(el('div','divider'));
            groups.forEach((group,i) => {
                const btn = el('button','engine rail-group');
                btn.dataset.railGroup = group.id;
                btn.setAttribute('aria-label','搜索组「'+group.name+'」');
                btn.append(groupSymbol(group),el('span','group-name crop',group.name));
                hint(btn,() => group.name+' · '+group.ids.map(id => names.get(id)).filter(Boolean).join('、'));
                btn.onclick = e => searchGroup(group,e);
                btn.onpointerdown = e => sortIcon(btn,i,e,true);
                btn.oncontextmenu = e => { if (dragging) e.preventDefault(); };
                list.append(btn);
            });
        }
        place();
        if (across(position?.side)) list.scrollLeft = scroll;
        else list.scrollTop = scroll;
        scrollState();
    }

    const darkMedia = matchMedia('(prefers-color-scheme: dark)');
    function applyTheme() {
        const theme = read('theme','auto');
        app.classList.toggle('dark', theme === 'dark' || (theme === 'auto' && darkMedia.matches));
    }
