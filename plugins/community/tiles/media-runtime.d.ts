// Internal declarations for the single desktop closure. Raw imports still go
// through TilePictures.normalize and normalizeLiveGroup before reaching it.
declare namespace TileMedia {
 interface BasePicture extends TileOffset {
  card: 'imageCard'
  uid?: never
  size: 'm' | 'w' | 'tall' | 'l' | 'full' | 'panorama'
  media: string
  fit: 'cover' | 'contain'
  fx: number
  fy: number
  href?: string
  zoom?: number
  mirror?: true
 }
 // The first slide is always media. slides contains only subsequent images.
 type Picture = BasePicture & (
  | {kind:'video', poster?:string, slides?:never, interval?:never, play?:'hover'}
  | {kind:'animated', poster?:never, slides?:never, interval?:never, play?:'hover'}
  | {kind?:never, poster?:never, slides:string[], interval:number, play?:'hover'}
  | {kind?:never, poster?:never, slides?:never, interval?:never, play?:never}
 )
 // The front owns navigation. The shared plane is driven by the idle timer.
 type Back = Picture & {href?:never, play?:never}
 interface Timing {
  effect: 'cube' | 'flip' | 'fade' | 'blinds' | 'left' | 'right' | 'up' | 'down'
  order: 'together' | 'wave' | 'sequence'
  idle: number
  hold: number
  loop: boolean
 }
 type Live = Timing & (
  | {source:'wallpaper', media?:never}
  | {source:'media', media:Back}
 )
 interface Player {
  play(): void
  pause(): void
  destroy(): void
 }
 interface Frame {
  img: HTMLImageElement | HTMLCanvasElement
  url: string
 }
 interface Callbacks {
  onReady?(): void
  onError?(): void
 }
 interface Surface {
  live(host:HTMLElement, pin:Back, options:Required<Callbacks>): Player
  covered(host:HTMLElement, value:boolean): void
 }
 interface Deck {
  mount(host:Host, pin:Picture, options?:Callbacks & {prior?:Frame}, manual?:boolean): Player
  covered(host:HTMLElement, value:boolean): void
  // release(true) suspends the board. destroy() ends this mount permanently.
  release(all?:boolean): void
  resume(): void
  destroy(): void
  collect(frames:Map<string,Frame[]>): void
  take(pin:Picture): Frame | undefined
 }
 type Host = HTMLElement & {entry?:Picture}
 interface Watch {
  interrupt(): void
  dispose(): void
 }
}

// Minimal host surface supplied by desktop.js and pictures.js in the bundle.
declare const TilePictures: {
 read(id:string): Promise<Blob>
 animated(blob:Blob): Promise<boolean>
}
declare function make<K extends 'div'|'span'>(tag:K, cls:string, parent:HTMLElement): HTMLElementTagNameMap[K]
declare function styleTileFrame(node:TileMedia.Frame['img'], pin:TileMedia.Picture): void
