// The host controls which storage modes are available in this page.
if(privateHost) PaperMedia.useImageStorage(PaperMedia.imageData)
Core.adapters.push({
 restore(data,out){TablayBase.restoreMedia(data,out,!privateHost)},
 exportConfig:TablayBase.exportMedia,
 importConfig(next){TablayBase.importMedia(next,state)}
})
