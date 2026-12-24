// Returned by createTablayOmni, after the shared UI and storage are ready.
let localEnabled = false;
let inputText = '';
function showQuick(keyword) {
    inputText = String(keyword || '');
    openQuick();
    queryInput.value = inputText;
    queryEdited = true;
    clear.hidden = !inputText;
    queryInput.select();
}
quick.addEventListener('cancel', event => {
    event.preventDefault();
    closeQuick(true);
});
quick.addEventListener('click', event => {
    if (event.target !== quick) return;
    const rect = quick.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) closeQuick(false);
});
function localShortcut(event) {
    if (!localEnabled || dialog.open || !quick.hidden || event.defaultPrevented ||
        !event.isTrusted || event.isComposing || event.repeat) return;
    const field=document.querySelector('#q');
    const target=event.composedPath()[0];
    if (document.querySelector('dialog[open]') || (target !== field &&
        (target.isContentEditable || target.matches?.('input,textarea,select,[role=textbox]')))) return;
    const key = groupKey(event);
    const group = key && getGroups().find(g => (g.visible || g.onRail) && g.shortcut === key);
    const digit = event.code.match(/^(?:Digit|Numpad)([1-9])$/)?.[1];
    const engine = digit && hasModifier(event) && visibleEngines()[Number(digit)-1];
    if (!group && !engine) return;
    event.preventDefault();
    inputText=field?.value || '';
    if (group) searchGroup(group,event);
    else search(engine,event);
}
return {
    active:()=>dialog.open || !quick.hidden,
    enable(value) {
        localEnabled=!!value;
        if (localEnabled) document.addEventListener('keydown',localShortcut);
        else {
            document.removeEventListener('keydown',localShortcut);
            if (!quick.hidden) closeQuick(false);
        }
    },
    open(page,keyword){
        inputText = String(keyword || '');
        if (dialog.open) showPage(Object.hasOwn(pages,page) ? page : 'favorites');
        else openSettings(page);
    },
    quick:showQuick,
    async get() {
        await flushSettings();
        const all = allEngines().map(e=>({...e, icon:e.logoFile ? chrome.runtime.getURL('omni/sites/'+e.logoFile) : e.icon}));
        const byId = new Map(all.map(e=>[e.id,e]));
        return {
            engines:visibleEngines().map(e=>byId.get(e.id)),
            groups:getGroups().filter(g=>g.visible || g.onRail),
            allEngines:all,
            modifier:read('modifier','alt'),
            quickOrder:read('quickOrder','engines'),
            newTab:read('newTab',false),
            limit:read('limit','5')
        };
    }
};
