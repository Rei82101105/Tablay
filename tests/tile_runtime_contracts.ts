// Type-only examples for "npm run typecheck". No test data is shipped.
// Negative cases are intentional. A weakened union makes tsc report an
// unused @ts-expect-error instead of silently accepting a broken layout.
{
 const picture = {card:'imageCard', size:'w', media:'a'.repeat(32), fit:'cover', fx:50, fy:50} as const
 const timing = {effect:'cube', order:'wave', idle:30, hold:10, loop:true} as const
 const clip = {...picture, kind:'video', poster:'b'.repeat(32)} as const
 const groups:TileGroup[] = [
  {pins:[]},
  {pins:[picture, {...clip, play:'hover'}], live:{...timing, source:'wallpaper'}},
  {pins:[{...picture, kind:'animated'}], live:{...timing, source:'media', media:clip}},
  {pins:[{...picture, slides:['c'.repeat(32)], interval:5}]},
  // @ts-expect-error A clip and a slideshow have separate playback paths.
  {pins:[{...clip, slides:['c'.repeat(32)], interval:5}]},
  // @ts-expect-error A normalized slideshow always carries its interval.
  {pins:[{...picture, slides:['c'.repeat(32)]}]},
  // @ts-expect-error Only video can reference a generated poster.
  {pins:[{...picture, kind:'animated', poster:'b'.repeat(32)}]},
  // @ts-expect-error A wallpaper window never stores a second source.
  {pins:[], live:{...timing, source:'wallpaper', media:picture}},
  // @ts-expect-error A shared media back must reference a real source.
  {pins:[], live:{...timing, source:'media'}},
  // @ts-expect-error A group back is decorative and cannot open links.
  {pins:[], live:{...timing, source:'media', media:{...picture, href:'https://example.org'}}},
  // @ts-expect-error The group controls the player's start and stop.
  {pins:[], live:{...timing, source:'media', media:{...clip, play:'hover'}}},
 ]
 const mount:TileMedia.Deck['mount'] = (host,pin,options,manual)=>{
  options?.onReady?.()
  return {play(){}, pause(){}, destroy(){}}
 }
 // @ts-expect-error Every mounted player must support releasing its resources.
 const incomplete:typeof mount = ()=>({play(){},pause(){}})
 // @ts-expect-error Interrupt keeps the watcher reusable. Disposal is also required.
 const leaked:ReturnType<typeof watchLiveTileGroups> = {interrupt(){}}
}
