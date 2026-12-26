const Suggestions=(()=>{
 return createSuggestions({
  accept:word=>!feature('full')||!PrivacySpace.command(word),
  beforeSearch(){if(workspace&&state.full)refreshActions()},
  showSource:!Core.via,
  prepend:workspace?localResults:undefined
 })
})()
