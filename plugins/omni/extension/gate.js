    // 在网页本地判断地址。只有命中搜索路由才唤醒后台，消息不包含当前网址。
    if (globalThis.omniGate || window !== top) return;
    globalThis.omniGate = true;
    const watched = [keys.scope, keys.engines, keys.enabledOptional, keys.groups];
    let mounting = false;
    let disposed = false;
    async function eligible(here) {
        if (matchesPreset(here) || bewlyCatParams(here)) return true;
        const data = await chrome.storage.local.get(watched);
        if (data[keys.scope] === 'all') return true;
        const enabled = new Set(data[keys.enabledOptional]);
        for (const group of data[keys.groups] || []) {
            if (group.visible || group.onRail) for (const id of group.ids) enabled.add(id);
        }
        for (const id of enabled) {
            if (Object.hasOwn(templates,id) && templateQuery({id,url:templates[id]},here) !== null) return true;
        }
        return (data[keys.engines] || []).some(engine => templateQuery(engine, here) !== null);
    }

    async function checkRoute() {
        if (disposed || mounting || globalThis.omniSidebar) return;
        const here = new URL(location.href);
        let started = false;
        try {
            if (!await eligible(here) || here.href !== location.href || disposed || mounting || globalThis.omniSidebar) return;
            started = true;
            mounting = true;
            const result = await chrome.runtime.sendMessage({type:'mount'});
            if (!result?.ok) throw Error('无法注入侧栏');
        } catch (error) {
            if (chrome.runtime?.id) console.warn('OmniSearch 加载失败',error);
        } finally {
            if (globalThis.omniSidebar) {
                window.navigation?.removeEventListener('currententrychange',checkRoute);
                for (const type of events) window.removeEventListener(type,checkRoute);
                chrome.storage.local.onChanged.removeListener(onSettings);
            }
            if (started) mounting = false;
        }
    }
    function onSettings(changes) {
        if (changes['tablay.omni.sidebar'] && changes['tablay.omni.sidebar'].newValue !== sidebarConsent) {
            disposed = true;
            window.navigation?.removeEventListener('currententrychange',checkRoute);
            for (const type of events) window.removeEventListener(type,checkRoute);
            chrome.storage.local.onChanged.removeListener(onSettings);
            delete globalThis.omniGate;
            return;
        }
        if (watched.some(key => Object.hasOwn(changes,key))) checkRoute();
    }
    const events = ['popstate','hashchange','pageshow'];
    window.navigation?.addEventListener('currententrychange',checkRoute);
    for (const type of events) window.addEventListener(type,checkRoute);
    chrome.storage.local.onChanged.addListener(onSettings);
    // A previously issued executeScript may arrive after the flag change.
    // Register the listener first so a late result cannot revive a stale gate.
    chrome.storage.local.get('tablay.omni.sidebar').then(flags => {
        if (disposed) return;
        if (flags['tablay.omni.sidebar'] === sidebarConsent) checkRoute();
        else onSettings({'tablay.omni.sidebar':{newValue:false}});
    }).catch(() => onSettings({'tablay.omni.sidebar':{newValue:false}}));
