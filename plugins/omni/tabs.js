async function openTabs(urls, active) {
    let failed = 0;
    for (const value of new Set(urls)) {
        if (!localEnabled || disposed) return;
        try {
            const url = new URL(value);
            if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw Error();
            if (chrome.tabs) await chrome.tabs.create({url:url.href,active:!!active});
            else {
                const tab = window.open('about:blank','_blank');
                if (!tab) throw Error();
                tab.opener = null;
                tab.location.replace(url.href);
            }
        } catch { failed++ }
    }
    if (failed) notify(failed + ' 个页面未能打开，请检查弹窗设置');
    else if (!active) notify('已发起 ' + urls.length + ' 个搜索');
}
