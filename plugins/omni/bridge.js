// New-tab API only. Preview data and extension data deliberately have separate storage.
const native = ['chrome-extension:', 'moz-extension:'].includes(location.protocol)
const canSidebar = native && supportsSidebar
const originAccess = {origins:['http://*/*','https://*/*']}
const sidebarKey = 'tablay.omni.sidebar'
const base = new URL('.',document.currentScript.src)
const api = native ? globalThis.browser || globalThis.chrome : previewStorage()
let enabled = false
let pending, controller, openPanel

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
    window.addEventListener('storage',e=>{
        if(e.key===key && e.newValue) notify(JSON.parse(e.newValue),JSON.parse(e.oldValue || '{}'))
    })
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
                addListener:fn=>listeners.add(fn),
                removeListener:fn=>listeners.delete(fn)
            }
        },
        runtime:{
            getURL:path=>new URL(path,document.baseURI).href,
            getManifest:()=>({version:'5.6.1'})
        }
    }
}

async function init(){
    if(!globalThis.createTablayOmni) await new Promise((resolve,reject)=>{
        const script=document.createElement('script')
        script.src=new URL('manager.js',base).href
        script.onload=resolve
        script.onerror=()=>reject(Error('无法加载 OmniSearch'))
        document.head.append(script)
    })
    controller=await globalThis.createTablayOmni(api, openPanel)
    if(!controller)throw Error('无法读取 OmniSearch 配置')
    controller.enable(enabled)
    return controller
}
function load(){
    if(!pending)pending=init().catch(err=>{pending=null;throw err})
    return pending
}
async function sidebar(){
    if(!canSidebar)return false
    const flags=await api.storage.local.get([sidebarKey])
    return flags[sidebarKey]===true && await api.permissions.contains(originAccess)
}
async function setSidebar(on){
    if(!canSidebar)return false
    if(on && !enabled)return false
    // request() must run directly within the click handler.
    if(on && !await api.permissions.request(originAccess))return false
    const value=!!on && enabled
    await api.storage.local.set({[sidebarKey]:value})
    return value
}
async function enable(on){
    enabled=!!on
    if(controller)controller.enable(enabled)
    if(!enabled){
        if(canSidebar && (await api.storage.local.get([sidebarKey]))[sidebarKey]===true)await setSidebar(false)
        return
    }
    await load()
}
globalThis.TablayOmni=Object.freeze({
    enable, sidebar, setSidebar, canSidebar,
    active:()=>!!controller?.active(),
    connect:navigate=>{openPanel=navigate},
    open:(page='favorites',keyword='')=>openPanel(page,keyword),
    async mount(container,page,keyword){
        const ui=controller || await load()
        if(container.isConnected)ui.mount(container,page,keyword)
    },
    unmount:()=>controller?.unmount() ?? true,
    quick:async(keyword='')=>(await load()).quick(keyword),
    get:async()=>(await load()).get()
})
