// New-tab API only. Preview data and extension data deliberately have separate storage.
const native = ['chrome-extension:', 'moz-extension:'].includes(location.protocol)
const canSidebar = native && supportsSidebar
const originAccess = {origins:['http://*/*','https://*/*']}
const sidebarKey = 'tablay.omni.sidebar'
const base = new URL('.',document.currentScript.src)
const api = native ? globalThis.browser || globalThis.chrome : previewStorage()
let enabled = false, installed = true
let pending, factory, controller, openPanel
let generation = 0, sidebarRequest = 0

function previewStorage() {
    const key = 'tablay.omni.preview'
    const listeners = new Set()
    const read = () => JSON.parse(localStorage.getItem(key) || '{}')
    function notify(next, prev) {
        const diff = {}
        for(const [id,value] of Object.entries(next)){
            if(JSON.stringify(prev[id])!==JSON.stringify(value)) diff[id]={oldValue:prev[id],newValue:value}
        }
        for(const fn of listeners) fn(diff,'local')
    }
    function changed(e){
        if(e.key===key && e.newValue) notify(JSON.parse(e.newValue),JSON.parse(e.oldValue || '{}'))
    }
    return {
        storage: {
            local:{
                async get(names){
                    const data=read()
                    return Object.fromEntries(names.filter(id=>Object.hasOwn(data,id)).map(id=>[id,data[id]]))
                },
                async set(changes){
                    const old=read()
                    localStorage.setItem(key,JSON.stringify({...old,...changes}))
                    notify(changes,old)
                }
            },
            onChanged:{
                addListener(fn){
                    if(!listeners.size)window.addEventListener('storage',changed)
                    listeners.add(fn)
                },
                removeListener(fn){
                    listeners.delete(fn)
                    if(!listeners.size)window.removeEventListener('storage',changed)
                }
            }
        },
        runtime:{
            getURL:path=>new URL(path,document.baseURI).href,
            getManifest:()=>({version:'5.6.1'})
        }
    }
}

async function init(token){
    if(!globalThis.createTablayOmni) await (factory ??= new Promise((resolve,reject)=>{
        const script=document.createElement('script')
        script.src=new URL('manager.js',base).href
        script.onload=resolve
        script.onerror=()=>{factory=null;reject(Error('无法加载 OmniSearch'))}
        document.head.append(script)
    }))
    if(token!==generation)return null
    const ui=await globalThis.createTablayOmni(api, openPanel)
    if(!ui)throw Error('无法读取 OmniSearch 配置')
    if(token!==generation){ui.dispose();return null}
    controller=ui
    ui.enable(enabled)
    return ui
}
function load(){
    if(!installed)return null
    if(!pending){
        const token=generation
        pending=init(token).catch(err=>{
            if(token!==generation)return null
            pending=null
            throw err
        })
    }
    return pending
}
async function sidebar(){
    if(!canSidebar || !enabled)return false
    const request=sidebarRequest
    const flags=await api.storage.local.get([sidebarKey])
    return flags[sidebarKey]===sidebarConsent && await api.permissions.contains(originAccess) &&
        request===sidebarRequest && enabled
}
async function setSidebar(on){
    if(!canSidebar || (on && !enabled))return false
    const request=++sidebarRequest
    // Keep request() in the user gesture. A later disable / uninstall wins,
    // even if the user accepts this prompt after reinstalling the plugin.
    if(on && !await api.permissions.request(originAccess))return false
    if(request!==sidebarRequest)return false
    await api.storage.local.set({[sidebarKey]:on?sidebarConsent:false})
    return !!on && enabled && request===sidebarRequest
}
async function enable(on, present=installed){
    const wasEnabled=enabled
    installed=!!present
    enabled=installed && !!on
    if(!installed){
        generation++
        controller?.dispose()
        pending=controller=null
    }else controller?.enable(enabled)
    if(!enabled){
        const request=++sidebarRequest
        if(canSidebar && (wasEnabled || (await api.storage.local.get([sidebarKey]))[sidebarKey]===sidebarConsent)
            && request===sidebarRequest)await setSidebar(false)
        return
    }
    await load()
}
globalThis.TablayOmni=Object.freeze({
    enable, sidebar, setSidebar, canSidebar,
    active:()=>!!controller?.active(),
    connect:navigate=>{openPanel=navigate},
    open:(page='favorites',keyword='')=>installed && openPanel(page,keyword),
    async mount(container,page,keyword){
        const ui=controller || await load()
        if(ui && ui===controller && container.isConnected)ui.mount(container,page,keyword)
    },
    unmount:()=>controller?.unmount() ?? true,
    async quick(keyword=''){
        if(!enabled)return
        const ui=await load()
        if(enabled && ui && ui===controller)ui.quick(keyword)
    },
    async get(){
        if(!enabled)return null
        const ui=await load()
        if(!enabled || !ui || ui!==controller)return null
        const result=await ui.get()
        return enabled && ui===controller ? result : null
    }
})
