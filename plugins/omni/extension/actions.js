// 后台只执行固定的本地脚本，消息不能指定文件、目标标签或任意扩展页面。
let sidebarRevision = 0;
chrome.storage.local.onChanged.addListener(changes => {
    if (changes['tablay.omni.sidebar'] && changes['tablay.omni.sidebar'].newValue !== sidebarConsent) sidebarRevision++;
});
async function showManager(target, page, revision) {
    const [frame] = await chrome.scripting.executeScript({target, files:['omni/options.js']});
    // 脚本加载期间若网页发生跳转，不能把弹层打开在新文档里。
    if (revision !== sidebarRevision) throw Error('侧栏已关闭');
    const [opened] = await chrome.scripting.executeScript({
        target:{tabId:target.tabId, documentIds:[frame.documentId]},
        func:page => globalThis.omniOpenManager(page),
        args:[page]
    });
    if (!opened?.result) throw Error('管理中心无法打开');
}

async function dispatch(message, sender) {
    const revision = sidebarRevision;
    if ((await chrome.storage.local.get('tablay.omni.sidebar'))['tablay.omni.sidebar'] !== sidebarConsent ||
        revision !== sidebarRevision) throw Error('侧栏已关闭');
    const tab = sender.tab;
    if (message.type === 'mount' || message.type === 'settings') {
        if (!/^https?:/.test(sender.url) || !sender.documentId) throw Error('无效网页');
        const target = {tabId:tab.id, documentIds:[sender.documentId]};
        if (message.type === 'mount') await chrome.scripting.executeScript({target, files:['omni/content.js']});
        else await showManager(target, message.page === 'groups' ? 'groups' : 'favorites', revision);
        return {ok:true};
    }
    if (!Array.isArray(message.urls) || !message.urls.length ||
        (message.active && message.urls.length !== 1)) throw Error('无效搜索');
    const urls = new Set(message.urls.map(value => {
        const url = new URL(value);
        if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw Error('无效搜索网址');
        return url.href;
    }));
    let failed = 0, index = tab.index + 1;
    for (const url of urls) {
        if (revision !== sidebarRevision) throw Error('侧栏已关闭');
        try {
            await chrome.tabs.create({url, index, windowId:tab.windowId, active:message.active === true});
            index++;
        } catch { failed++; }
    }
    return {ok:true, failed, count:urls.size};
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id || !sender.tab || sender.frameId !== 0 ||
        !['mount','settings','openTabs'].includes(message?.type)) return;
    dispatch(message, sender).then(reply, () => reply({ok:false}));
    return true;
});
