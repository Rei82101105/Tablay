// Registration is local to this page. Only the reviewed scripts selected
// by the installer can supply handlers. Configuration holds no executable URLs.
const {handlers:moduleHandlers,register:registerPlugin}=createPluginRuntime(feature,Core.adapters)
