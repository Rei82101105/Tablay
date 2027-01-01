// The sync coordinator only sees validated snapshots, a revision guard,
// and decisions. Browser dialogs, accounts and the live desktop stay out.
import type {DavSnapshot, DavBasis} from './webdav-snapshot.js'

type Engine = typeof import('./webdav-engine.js')
type Client = ReturnType<Engine['connect']>
type Head = NonNullable<Awaited<ReturnType<Client['inspect']>>>
type Grants = {selected: Set<string>, allowed: Set<string>}
type Result = {show(): void}
type Guard = {current(): boolean, assets: Map<string, Blob>}
type Recovery = Guard & {data?: never, hydrate?: never}
type Snapshot = Guard & DavSnapshot & {hydrate?(): Promise<void>}
type Preview = {
  summary: string
  note: string
  choices: string
  access: {silent(): Promise<Grants | null>}
  apply(grant: Grants, valid: () => boolean): Promise<Result>
}

export type {DavSnapshot}
export type SyncServices = {
  engine: Pick<Engine, 'plan'>
  snap: ReturnType<typeof import('./webdav-snapshot.js')>
  local: {
    capture(): Promise<Snapshot>
    guard(): Promise<Recovery>
    preview(input: DavSnapshot, here: Guard, changes?: Set<string>): Promise<Preview>
  }
  ui: {
    names(keys: Iterable<string>): string
    direction(input: {plan:string, head:Head|null, here:Snapshot, writable:boolean}): Promise<string>
    branch(head: Head, previous:boolean, writable?:boolean): Promise<string>
    review(input: {preview:Preview, changes?:Set<string>, previous:boolean, merge:boolean, forked:boolean}): Promise<Grants>
    conflict(input: {head:Head, conflicts:string[], ours:Set<string>, theirs:Set<string>, writable:boolean}): Promise<string>
  }
}
export type SyncOptions = {
  profile: {base?: DavBasis|null, writable:boolean}
  mode: 'sync'|'auto'|'previous'|'pull'|'verify'
  initial?: Head|null
  client: Client
  progress(message:string): void
  active(): boolean
  applied(outcome:Result): void
}
