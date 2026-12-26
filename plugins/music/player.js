// Local files only. Opening or reloading a tab never starts playback.
(() => {
  'use strict'
  const key = 'tablay.music.v1'
  const tab = crypto.randomUUID()
  const slot = () => document.getElementById('nowPlaying')
  const art = '<span class="bgm-art" aria-hidden="true"><span></span></span>'
  const paths = {
    plus:'M12 5v14M5 12h14',
    close:'M6 6l12 12M6 18 18 6',
    prev:'M5 5v14M19 5 9 12l10 7Z',
    next:'M19 5v14M5 5l10 7-10 7Z',
    play:'M6 4v16l14-8Z',
    pause:'M6 5h4v14H6ZM14 5h4v14h-4Z',
    mute:'M3 9h4l5-4v14l-5-4H3ZM16 10l5 5m0-5-5 5',
    volume:'M3 9h4l5-4v14l-5-4H3ZM16 9q3 3 0 6m3-9q6 6 0 12',
    list:'M3 6h18M3 12h10M3 18h10M17 11v8l5-4Z',
    music:'M8 17V5l12-2v12M8 17a3 3 0 1 1-3-3h3M20 15a3 3 0 1 1-3-3h3',
    trash:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5'
  }
  function symbol(name) {
    const fill = ['play','pause','prev','next'].includes(name) ? 'currentColor' : 'none'
    return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="' + fill +
      '" stroke="currentColor" stroke-width="' + (fill === 'none' ? 2.2 : 1.8) + '" stroke-linejoin="round" stroke-linecap="round"><path d="' +
      paths[name] + '"/></svg>'
  }
  function button(id, label, glyph, text = '') {
    return '<button type="button" class="bgm-' + id + '" data-bgm="' + id + '" title="' + label +
      '" aria-label="' + label + '">' + symbol(glyph) + text + '</button>'
  }
  function read(k) {
    try { return localStorage.getItem(key + k) } catch { return null }
  }
  function write(k, value) {
    try { localStorage.setItem(key + k, value) } catch { /* Playback works without preferences. */ }
  }
  function timestamp(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00'
    return Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0')
  }
  const modes = { once:'顺序播放', loop:'列表循环', one:'单曲循环' }
  const prefs = { mode:'once', volume:32, compact:false }
  function loadPrefs() {
    try {
      const next = JSON.parse(read('.prefs'))
      if (next && Object.hasOwn(modes, next.mode)) prefs.mode = next.mode
      if (typeof next?.compact === 'boolean') prefs.compact = next.compact
      if (Number.isFinite(next?.volume)) prefs.volume = Math.max(0, Math.min(100, next.volume))
    } catch { /* Retain the last usable preferences. */ }
  }
  function savePrefs() { write('.prefs', JSON.stringify(prefs)) }

  let dbPromise
  function database() {
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      const r = indexedDB.open(key, 1)
      r.onupgradeneeded = () => r.result.createObjectStore('queue', { keyPath:'id', autoIncrement:true })
      r.onsuccess = () => {
        r.result.onversionchange = () => { r.result.close(); dbPromise = null }
        resolve(r.result)
      }
      r.onerror = () => { dbPromise = null; reject(r.error) }
      r.onblocked = () => reject(Error('Database blocked'))
    })
    return dbPromise
  }
  // Commit a batch atomically. The records contain File handles backed by
  // IndexedDB blobs. Only the playing item gets a short-lived object URL.
  async function records(change) {
    const db = await database()
    return new Promise((resolve, reject) => {
      const tx = db.transaction('queue', change ? 'readwrite' : 'readonly')
      const store = tx.objectStore('queue')
      const get = store.getAll()
      let latest = get
      if (change) get.onsuccess = () => {
        change(store, get.result)
        latest = store.getAll()
      }
      tx.oncomplete = () => resolve(latest.result)
      tx.onabort = () => reject(tx.error)
    })
  }

  let queue = [], chosen = 0, audio, url, channel, sheet
  let enabled = false, loaded = false, lifted = false, showList = false
  let note = '', memory = false, activeRequest = 0, refreshId = 0
  const track = () => queue.find(t => t.id === chosen)
  const playing = () => !!audio && !audio.paused && !audio.ended
  function roots() {
    return [slot(), sheet].filter(el => el?.isConnected && !el.hidden)
  }
  function notify(text) {
    note = text
    for (const root of roots()) {
      const line = root.querySelector('.bgm-note')
      if (line) { line.hidden = !text; line.textContent = text }
    }
  }
  function showError(text) {
    if (enabled && !slot()?.querySelector('.bgm-panel') && !document.querySelector('dialog[open]')) {
      lifted = true
      mini()
      update()
    }
    notify(text)
  }
  function syncQueue(items) {
    queue = items
    if (!track()) {
      reset()
      chosen = queue[0]?.id || 0
    }
    loaded = true
    render()
  }
  async function refresh() {
    const token = ++refreshId
    try {
      const items = await records()
      if (token !== refreshId) return
      if (!loaded) chosen = Number(read('.chosen')) || 0
      syncQueue(items)
    } catch {
      if (token !== refreshId) return
      memory = true
      syncQueue(queue)
      notify('本地存储不可用，新增曲目仅在此标签页有效。')
    }
  }
  async function editQueue(files, removeId) {
    const present = files?.filter(f => f.size && (f.type.startsWith('audio/') ||
      /\.(mp3|m4a|aac|flac|wav|ogg|opus)$/i.test(f.name)))
    if (files && !present.length) { showError('请选择非空的音频文件。'); return }
    const token = ++refreshId
    let count = 0
    function edit(store, list) {
      if (!files) {
        if (removeId === 'all') store.clear()
        else store.delete(removeId)
        return
      }
      const signature = f => JSON.stringify([f.name, f.size, f.lastModified])
      const known = new Set(list.map(t => signature(t.file)))
      for (const file of present) {
        if (known.has(signature(file))) continue
        known.add(signature(file))
        store.add({ file })
        count++
      }
    }
    try {
      let items
      if (memory) {
        items = queue.slice()
        edit({
          add: row => items.push({ ...row, id:(items.at(-1)?.id || 0) + 1 }),
          clear: () => { items = [] },
          delete: id => { items = items.filter(t => t.id !== id) }
        }, items)
      } else {
        items = await records(edit)
        write('.queue', crypto.randomUUID())
      }
      if (token !== refreshId) { if (listeners && !memory) await refresh(); return }
      note = memory ? '本地存储不可用，歌单仅在此标签页有效。' :
        files && !count ? '这些曲目已在歌单中。' : ''
      syncQueue(items)
    } catch {
      showError('未能写入本地歌单。请检查浏览器可用空间。')
    }
  }

  function reset() {
    activeRequest++
    if (audio) {
      const old = audio
      audio = null
      old.pause()
      old.removeAttribute('src')
      old.load()
    }
    if (url) URL.revokeObjectURL(url)
    url = null
  }
  function pause() {
    activeRequest++
    audio?.pause()
    update()
  }
  function select(id) {
    if (chosen === id) return
    reset()
    chosen = id
    write('.chosen', String(id))
    note = ''
    render()
  }
  function skip(step) {
    if (!queue.length) return
    const resume = playing()
    const i = queue.findIndex(t => t.id === chosen)
    select(queue[(i + step + queue.length) % queue.length].id)
    if (resume) play()
  }
  function play() {
    if (!enabled || !track()) return
    if (!audio) {
      const player = audio = new Audio()
      player.preload = 'metadata'
      url = URL.createObjectURL(track().file)
      player.src = url
      player.volume = prefs.volume / 100
      player.ontimeupdate = player.ondurationchange = progress
      player.onplay = player.onpause = update
      player.onerror = () => {
        if (player !== audio) return
        reset()
        update()
        showError('无法播放这首曲目。请尝试浏览器支持的其他音频格式。')
      }
      player.onended = () => {
        if (player !== audio || !enabled) return
        const i = queue.findIndex(t => t.id === chosen)
        if (prefs.mode === 'one') { player.currentTime = 0; play() }
        else if (i + 1 < queue.length || prefs.mode === 'loop') {
          select(queue[(i + 1) % queue.length].id)
          play()
        } else update()
      }
    }
    if (audio.ended) audio.currentTime = 0
    const request = ++activeRequest
    notify('')
    write('.owner', tab)
    channel?.postMessage(tab)
    audio.play().catch(() => {
      if (request === activeRequest) {
        pause()
        showError('未能播放。请检查文件格式或浏览器的播放权限。')
      }
    })
    update()
  }
  function takeOver(id) {
    if (id !== tab && read('.owner') !== tab && audio) {
      pause()
      notify('已切换到另一个标签页播放。')
    }
  }
  function progress() {
    const duration = audio?.duration || 0
    const time = audio?.currentTime || 0
    for (const root of roots()) {
      const seek = root.querySelector('.bgm-seek')
      if (!seek) continue
      seek.disabled = !Number.isFinite(duration) || !duration
      seek.value = duration ? Math.round(1000 * time / duration) : 0
      const t = timestamp(time), end = timestamp(duration)
      seek.setAttribute('aria-valuetext', t + ' / ' + end)
      root.querySelector('.bgm-elapsed').textContent = t
      root.querySelector('.bgm-duration').textContent = end
    }
  }
  function update() {
    const running = playing()
    const name = track()?.file.name || '背景音乐'
    for (const root of roots()) {
      root.classList.toggle('bgm-running', running)
      for (const b of root.querySelectorAll('[data-bgm=play]')) {
        b.title = running ? '暂停' : '播放'
        b.setAttribute('aria-label', b.title)
        b.innerHTML = symbol(running ? 'pause' : 'play')
      }
      for (const txt of root.querySelectorAll('.bgm-name')) {
        txt.textContent = !track() && txt.closest('.bgm-current') ? '还没有选择音乐' : name.replace(/\.[^.]+$/, '')
        txt.title = name
      }
      for (const b of root.querySelectorAll('[data-bgm=item]')) {
        const current = Number(b.dataset.id) === chosen
        b.setAttribute('aria-pressed', String(current))
        const side = b.querySelector('.bgm-track-state')
        side.innerHTML = current ? symbol(running ? 'pause' : 'play') : b.dataset.n
      }
      const range = root.querySelector('.bgm-vol')
      if (range) {
        range.value = prefs.volume
        range.setAttribute('aria-valuetext', prefs.volume + '%')
        root.querySelector('.bgm-percent').textContent = prefs.volume + '%'
        const mute = root.querySelector('.bgm-mute')
        mute.title = prefs.volume ? '静音' : '取消静音'
        mute.setAttribute('aria-label', mute.title)
        mute.innerHTML = symbol(prefs.volume ? 'volume' : 'mute')
      }
    }
    progress()
    if(typeof DesktopWidgets!=='undefined')DesktopWidgets.players()
  }

  const fileInput = '<input type="file" multiple hidden accept="audio/*,.mp3,.m4a,.aac,.flac,.wav,.ogg,.opus" aria-label="选择本地音频">'
  const alertLine = '<div class="bgm-note" role="status" hidden></div>'
  const volume = '<div class="bgm-level">' + button('mute','静音','volume') +
    '<input class="bgm-vol" type="range" aria-label="播放音量" min="0" max="100"><span class="bgm-percent"></span></div>'
  function transport() {
    const cards = '<div class="bgm-current">' + art + '<div class="bgm-track">' +
      '<strong class="bgm-name"></strong><span class="bgm-sub">' +
      (track() ? (queue.findIndex(t => t.id === chosen) + 1) + ' / ' + queue.length + '　·　' + modes[prefs.mode] :
        '从本机选择音频，按播放后开始') + '</span></div></div>'
    if (!track() || !enabled) return '<div class="bgm-player">' + cards + '</div>'
    return '<div class="bgm-player">' + cards +
      '<div class="bgm-controls">' + button('prev','上一首','prev') +
      button('play','播放','play') + button('next','下一首','next') + '</div>' +
      '<div class="bgm-progress"><span class="bgm-elapsed"></span>' +
      '<input type="range" class="bgm-seek" aria-label="播放进度" min="0" max="1000">' +
      '<span class="bgm-duration"></span></div></div>'
  }
  function drawList(root) {
    const list = root.querySelector('div.bgm-list')
    if (!list) return
    for (const [i, row] of queue.entries()) {
      const line = document.createElement('div')
      line.className = 'bgm-row'
      line.innerHTML = '<button type="button" data-bgm="item"><span class="bgm-track-state"></span>' +
        '<span class="bgm-file"></span></button>' + button('remove','移出歌单','trash')
      const b = line.firstElementChild, remove = line.lastElementChild
      b.dataset.n = String(i + 1).padStart(2, '0')
      b.dataset.id = remove.dataset.id = String(row.id)
      b.title = (enabled ? '播放或暂停 ' : '选择 ') + row.file.name
      b.setAttribute('aria-label', b.title)
      remove.setAttribute('aria-label','移出歌单 ' + row.file.name)
      line.querySelector('.bgm-file').textContent = row.file.name
      list.append(line)
    }
  }
  function mini() {
    const root = slot()
    if (!root) return
    root.hidden = !enabled
    root.classList.toggle('bgm-compact', prefs.compact)
    if (!enabled) { root.replaceChildren(); return }
    root.innerHTML = '<div class="bgm-pill"><button type="button" class="bgm-display" ' +
      'aria-expanded="' + lifted + '" title="背景音乐" aria-label="背景音乐" data-bgm="display">' +
      art + '<span class="bgm-name"></span></button>' +
      (track() ? button('play','播放','play') + button('next','下一首','next') : button('add','添加本地音乐','plus')) +
      '</div>' + fileInput +
      (lifted ? '<div class="bgm-panel"><div class="bgm-heading"><b>背景音乐</b>' +
        button('close','收起播放器','close') + '</div>' + transport() + alertLine +
        (track() ? volume + '<div class="bgm-bottom">' + button('list','展开或收起歌单','list','歌单 · '+queue.length) +
          button('add','添加本地音乐','plus','添加') + '</div>' + (showList ? '<div class="bgm-list"></div>' : '') :
          button('add','添加本地音乐','plus','添加本地音乐')) + '</div>' : '')
    drawList(root)
    bind(root)
  }
  function panel() {
    if (!sheet?.isConnected) return
    sheet.innerHTML = '<div class="bgm-hero">' + transport() + '</div>' + alertLine +
      (!enabled ? '<p class="bgm-muted">启用背景音乐后可播放。</p>' : '') +
      '<div class="bgm-options"><div><b>播放音量</b>' + volume + '</div>' +
      '<div><b>播放模式</b><div class="bgm-modes">' + Object.entries(modes).map(([id, text]) =>
        '<button type="button" data-bgm="mode" data-mode="' + id + '" aria-pressed="' + (prefs.mode === id) + '">' + text + '</button>').join('') +
      '</div></div><div><b>播放器样式</b><div class="bgm-modes" role="group" aria-label="播放器样式">' +
      ['自动适应','仅唱片图标'].map((label,i) =>
        '<button type="button" data-bgm="compact" value="'+i+'" aria-pressed="'+(prefs.compact===!!i)+'">'+label+'</button>'
      ).join('') + '</div></div></div>' +
      '<div class="bgm-heading"><b>本地歌单 <span>' + queue.length + '</span></b>' +
      (queue.length ? button('clear','清空本地歌单','trash','清空') : '') +
      button('add','添加本地音乐','plus','添加音乐') + fileInput + '</div>' +
      (queue.length ? '<div class="bgm-list"></div>' : '<div class="bgm-empty">' + symbol('music') + '暂未添加音乐</div>') +
      '<p class="bgm-muted">音频仅存于本机，不随配置导出。移除不会删除原文件。</p>'
    drawList(sheet)
    bind(sheet)
  }
  function render() {
    mini()
    panel()
    update()
    notify(note)
  }
  function volumeAt(value) {
    prefs.volume = value
    if (audio) audio.volume = value / 100
    savePrefs()
    update()
  }
  let beforeMute = 32
  function togglePanel(open) {
    lifted = open
    if (!open) showList = false
    mini()
    update()
    notify(note)
    slot()?.querySelector(open ? '.bgm-close' : '.bgm-display')?.focus({ preventScroll:true })
  }
  function bind(root) {
    const input = root.querySelector('input[type=file]')
    input.onchange = () => {
      const files = Array.from(input.files)
      input.value = ''
      if (!files.length || !root.isConnected || !listeners) return
      if (root === slot()) lifted = true
      editQueue(files)
    }
    root.onclick = e => {
      const b = e.target.closest('button[data-bgm]')
      if (!b) return
      switch (b.dataset.bgm) {
        case 'display': togglePanel(!lifted); break
        case 'close': togglePanel(false); break
        case 'list': showList = !showList; mini(); update(); notify(note); break
        case 'add': input.click(); break
        case 'remove': editQueue(null, Number(b.dataset.id)); break
        case 'clear':
          if (confirm('清空歌单并删除本机的音频副本？原文件将保留。')) editQueue(null, 'all')
          break
        case 'item':
          select(Number(b.dataset.id))
          if (enabled) playing() ? pause() : play()
          break
        case 'play': playing() ? pause() : play(); break
        case 'prev': skip(-1); break
        case 'next': skip(1); break
        case 'mute':
          if (prefs.volume) { beforeMute = prefs.volume; volumeAt(0) }
          else volumeAt(beforeMute)
          break
        case 'mode': prefs.mode = b.dataset.mode; savePrefs(); render(); break
        case 'compact':
          prefs.compact = b.value === '1'
          savePrefs()
          mini()
          for (const option of root.querySelectorAll('[data-bgm=compact]')) option.setAttribute('aria-pressed', String(option === b))
          update()
          break
      }
    }
    root.oninput = e => {
      if (e.target.matches('.bgm-vol')) volumeAt(e.target.valueAsNumber)
      if (e.target.matches('.bgm-seek') && Number.isFinite(audio?.duration)) {
        audio.currentTime = audio.duration * e.target.valueAsNumber / 1000
        progress()
      }
    }
  }

  function dispose() {
    sync(false)
    listeners?.abort()
    listeners = null
    sheet = null
    refreshId++
    if (!memory) {
      queue = []
      loaded = false
      dbPromise?.then(db => db.close(), () => {})
      dbPromise = null
    }
    const root = slot()
    if (root) root.onclick = root.oninput = null
  }
  function sync(on) {
    if (on) listen()
    if (!!on === enabled) return
    enabled = !!on
    if (enabled) {
      loadPrefs()
      try {
        channel = new BroadcastChannel(key)
        channel.onmessage = e => takeOver(e.data)
      } catch { /* Storage events also coordinate tabs. */ }
      refresh()
    } else {
      channel?.close()
      channel = null
      lifted = showList = false
      reset()
      note = ''
    }
    render()
  }
  function settings(container) {
    listen()
    loadPrefs()
    sheet = document.createElement('div')
    sheet.className = 'bgm-settings'
    container.replaceChildren(sheet)
    panel()
    update()
    notify(note)
    if (!loaded) refresh()
  }

  let listeners
  function listen() {
    if (listeners) return
    listeners = new AbortController()
    const { signal } = listeners
    window.addEventListener('storage', e => {
      if (!enabled && !sheet?.isConnected) return
      if (e.key === key + '.owner') takeOver(e.newValue)
      if (e.key === key + '.queue' && !memory) refresh()
      if (e.key === key + '.prefs') {
        loadPrefs()
        if (audio) audio.volume = prefs.volume / 100
        render()
      }
    }, { signal })
    window.addEventListener('pagehide', () => { reset(); update() }, { signal })
    document.addEventListener('pointerdown', e => {
      if (lifted && !slot()?.contains(e.target)) {
        lifted = showList = false
        mini()
        update()
      }
    }, { capture:true, signal })
    document.addEventListener('keydown', e => {
      if (!lifted || e.key !== 'Escape' || e.isComposing || document.querySelector('dialog[open]')) return
      e.preventDefault()
      e.stopPropagation()
      togglePanel(false)
    }, { capture:true, signal })
  }
  window.TablayMusic = Object.freeze({ sync, settings, dispose })
})()
