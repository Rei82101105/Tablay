<p align="center">
  <img src="assets/Tablay-Original.svg" width="76" alt="">
</p>

<h1 align="center">Tablay</h1>

<p align="center">Your new tab, shaped around your day. Keep the sites you use close, group project material into tiles, and press <kbd>Alt</kbd> + <kbd>M</kbd> when only a search box will do.</p>

<p align="center">
  <a href="https://github.com/Rei82101105/Tablay/releases/tag/v0.9.5"><strong>Download v0.9.5</strong></a> ·
  <a href="#download-and-installation">Install</a> ·
  <a href="#tile-desktop">Tiles</a> ·
  <a href="docs/user-guide.md">Manual</a> ·
  <a href="docs/development.md">Build</a> ·
  <a href="README.zh.md">简体中文</a>
</p>

![A Phone desktop on the Qinglan wallpaper, with the clock and search box above icons for daily sites and folders for coding, research, and shopping](docs/images/readme/en/desktop.png)

Tablay is a **new-tab extension for Edge, Chrome, and Firefox**, and can also be used as a **Via home page on Android**. On desktop it first opens as a minimal search page with the Qinglan wallpaper. To use the layout above, open **Settings → Appearance → Open new tabs as → Desktop**. The screenshot uses the **Phone desktop** style, with pages switched from the dots at the bottom.

> The interface is available in English and Simplified Chinese. Change it in **Settings → Appearance → Interface language**. Every screenshot in this README uses English; [README.zh.md](README.zh.md) has a separate set in Chinese. The detailed guides linked below are currently in Simplified Chinese.

## Download and installation

Version **0.9.5** includes interface language switching, mixed and dynamic tiles, group collages, multi-keyword local bookmark search, [optional WebDAV sync](docs/webdav.md) in Full, and automatic local wallpaper discovery on Windows and macOS. It keeps the per-profile storage introduced in 0.8.x and [background resource cleanup](docs/performance.md#后台驻留). Export your settings before trying a source build. Export again before returning to 0.7.x, since that series cannot read the newer partitioned format. See [upgrades and rollback](docs/local-storage.md).

Start with **Full** for a first try. Choose **Lite** if you only need search and wallpapers. Both editions load directly after unzipping and do not require Node.js.

| Edition | Best for | v0.9.5 packages |
| --- | --- | --- |
| **Full** | Switching desktops, placing widgets, and using bookmarks and search groups | [Edge](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Full-0.9.5-edge.zip) · [Chrome](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Full-0.9.5-chrome.zip) · [Firefox](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Full-0.9.5-firefox.zip) |
| **Lite** | Basic search, suggestions, wallpapers, and appearance, with no bundled plugins | [Edge](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Lite-0.9.5-edge.zip) · [Chrome](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Lite-0.9.5-chrome.zip) · [Firefox](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Lite-0.9.5-firefox.zip) |
| **Via** | An Android home page built from local HTML | [Standard](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Via-0.9.5.zip) · [Core](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Core-0.9.5-via.zip) |
| **Local Kit** | Installing plugins on demand or removing them from disk | [Local Kit](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Local-Kit-0.9.5.zip) |

- **Edge / Chrome**　Extract the ZIP to a permanent folder. Open `edge://extensions/` or `chrome://extensions/`, turn on Developer mode, and choose **Load unpacked**. For both Full and Lite, select the extracted folder that contains `manifest.json`.
- **Firefox**　Temporarily load `manifest.json` from the extracted folder at `about:debugging#/runtime/this-firefox`. Reload it after restarting the browser.
- **Via**　Open `Tablay.html` in Via, copy its address, and set it as your custom home page. An experimental userscript is included. The Via shell's own menus are Simplified Chinese; use the browser extension for an English interface. [Installation and bookmark notes](via/README.md)
- **Local wallpapers**　On Edge and Chrome for Windows and macOS, open **Settings → Wallpaper Engine → Find wallpapers automatically** and grant access when prompted to scan your downloaded local projects. Windows looks in Steam libraries; macOS looks in the default Wallpaper Machine library. You can also choose a folder manually. [Discovery and playback requirements](docs/wallpaper-engine.md)
- **Custom install**　Prepare Node.js 22 or newer. On Windows, double-click `Tablay-Manager.cmd`, select your browser and plugins, click **Generate extension**, then load the folder it gives you. [Local plugin manager](docs/local-plugin-manager.md)
- **Interface language**　Follows your browser language by default. Change it in **Settings → Appearance → Interface language** to **Follow system**, **简体中文**, or **English**.

> **Before upgrading**, export your settings in **Settings → Data & backup**. Extract the new ZIP and copy everything into the folder your browser already loads, keeping the folder path unchanged, then click **Reload** on the extensions page. When upgrading from v0.7.1 Full, that folder is usually the old `Tablay` subfolder. Keep `manifest.json` in the same location so the extension ID does not change. Custom installs should update the original installation through the manager. GitHub's Source code archives are source only. [Browse all files and checksums](https://github.com/Rei82101105/Tablay/releases/tag/v0.9.5)

## Start with your daily sites

Your everyday sites should be the first thing after a new tab. Both desktop styles mix site icons, folders, and widgets with the clock and search box. Choose one under **Settings → Desktop → Desktop style**:

- **Phone desktop**　Keeps the grid centered and switches pages with the dots at the bottom. Drag one site onto the center of another to merge them into a folder; long-press or enter edit mode to rearrange. The screenshot at the top uses this style.
- **Windows desktop**　Flows from the upper-left corner. Dropping a site on another previews a swap; a folder cover shows its first four icons, and dragging across empty space selects several tiles. Right-click to sort by name, type, or domain.

**Moving, sorting, hiding, and unpinning only affect the layout where you make the change.** Desktops that share a source also share site names and URLs; deleting a site record removes it from those desktops too. Use **Hide** to put an icon away temporarily, and **Alt + M** to drop back to minimal search.

## Tile desktop

Full includes a tile board you can open as a **Start menu**: click the Start icon in the lower-left corner or press **Ctrl + Win**, then click it again or press Esc to return. Clicking empty space keeps the menu open. To open tiles whenever you make a new tab, choose **Settings → Appearance → Open new tabs as → Tile desktop**.

New Full installs start with sample groups that mix square icons and bookmark rows. Upgrades keep your existing layout. Icons, bookmark rows, images, and widgets can share a group. The board below puts daily links, development references, academic sources, and reading material side by side.

![Four tile groups for daily sites, development, research, and media, including clock and search cards, icons, and detailed bookmark rows](docs/images/readme/en/tiles.png)

- **Change everything at once**　Click **Batch adjust tiles** in the tile sidebar to turn sites and folders in every group into square icons, full-row bookmarks, or two-line bookmarks. Images and widgets stay where they are. Press Ctrl + Z to undo the whole change.
- **Adjust one tile or one group**　Right-click a tile and choose **Resize**, or right-click a group name and choose **Site layout**.
- **Dynamic tiles**　Drag in images, GIFs, videos, or several images. Adjust the framing, choose a muted loop or play on hover, and add an optional link. You can also right-click a group to set an idle collage; moving an item into the group shows the collage instead of its usual entry. [Tile media guide](docs/dynamic-tiles.md)

### Turn folders into groups

Newly imported bookmark copies are grouped by their top-level folders, with nested folders kept inside each group. Loose sites go into Uncategorized and are split into groups by count. A three-column group holds up to 12 items; a four-column group holds up to 16. For long lists, only tiles on or near the current screen are rendered. [Import and grouping rules](docs/user-guide.md#从收藏夹和文件导入)

To lay out the subfolders as groups as well, open **Settings → Tile desktop → Convert folders to groups**, review the count, and confirm. Each folder that directly contains sites becomes a group with the same name. Browser bookmarks and existing tile sizes stay unchanged. Running it again regroups from the current desktop layout.

### Batch-create tile icons (experimental)

**Tile Workshop (experimental)** is available in Full. Click the Workshop button in the tile sidebar, click a pattern preview, then click names to select them. Choose one icon as a template, take the current accent color, and click **Unify background color** to recolor the whole set. To edit just one site, right-click its tile to start there. Changes apply only to the site source used by tiles; browser bookmarks and icons on other desktops stay as they are. [Tracing and asset pack import/export](docs/user-guide.md#磁贴工坊)

## Choose a site source for each desktop

Open **Settings → Bookmark manager → Import bookmarks bar**. Choose how copies should update, select one or more installed desktops, click **Preview changes**, review additions, edits, and deletions in the copies, then click **Confirm import**. You can also switch each desktop individually under **Settings → Desktop, Web navigation, or Tile desktop → Site source**.

![Bookmark manager showing a real browser bookmark folder, the original bookmark tree, and site source controls for Desktop, Web navigation, and Tile desktop](docs/images/readme/en/bookmarks.png)

| Site source | When it updates |
| --- | --- |
| Local sites | Keeps the content you arranged yourself; switch back at any time |
| Follow browser updates | While Tablay is open, follows additions, renames, URL changes, and deletions in the browser bookmark bar; changes made while it was closed are applied the next time it opens |
| Manual copy | Click **Check for updates** to see differences, then **Apply updates** to change the copy |
| File copy | Stored separately for each desktop; sites are added only when you copy them from the local bookmark library |

**After switching browsers or reinstalling**, import your settings in **Settings → Data & backup** and allow bookmark access to reconnect to the current bookmark bar. If an older build reports that the source changed, automatic sync rematches on a new tab, and manual copies can use **Check for updates**. Unmatched old items stay on the desktop.

**Editing a copy on a desktop never changes browser bookmarks.** To edit bookmarks in the browser directly, use **Browser original**. [Permissions and update rules](docs/user-guide.md#书签管理)

### Use bookmarks shared by others

Choose or drag files in **Settings → Bookmark manager → Import file**. By default they are stored only in the local bookmark library and need no bookmark permission. With WebDAV sync enabled, the independent library also syncs to your cloud storage. You can include the whole library in home-page search, or copy only a few folders to a desktop, Web navigation, or tiles. Each desktop's file copy can be edited separately.

HTML, JSON, CSV, TSV, Markdown, and URL lists are supported. For a large library, use **Search and desktop entry** to open the whole library from a chosen desktop while keeping its original order. [Importing, switching sources, and backups](docs/user-guide.md#导入分享的书签)

## The same sites, arranged your way

The same site source can feed different layouts, each with its own arrangement. **Web navigation** is designed for larger collections organized by folder. Type a name or URL to filter the current page. The top-right corner switches between classic rows, tiled groups, two-column cards, and an icon grid.

![Web navigation showing the same daily sites in folder groups for Coding, Research, and Shopping](docs/images/readme/en/navigation.png)

**Minimal mode** can show just a search box, or add time and date. Press **Alt + M** to switch between minimal mode and your most recent desktop. The blue Start icon at the lower left still opens the tile board when you need it.

![Minimal mode with the Deep Sea wallpaper, a white clock and date, and a search box underneath](docs/images/readme/en/minimal.png)

The screenshot uses the Deep Sea wallpaper. To unify clock size and font across desktops, open **Settings → Clock & date → Unify size and font**. Each desktop still keeps its own clock position. [Layouts, editing, and shortcuts](docs/user-guide.md#切换桌面风格)

## Type once, search multiple sites

New Full installs enable **OmniSearch** by default. Try typing `retrieval augmented generation`, switch to **Search group**, and choose **Academic research**. For this search, keep only Google Scholar and arXiv checked and click **Search these 2 sites**; the results open separately. Only this run changes, so the preset still includes Semantic Scholar next time.

| Choose a search group | Choose the sites for this search |
| --- | --- |
| ![Choosing the Academic research search group after typing a research question](docs/images/readme/en/search-groups.png) | ![The search confirmation with Google Scholar and arXiv selected and Semantic Scholar cleared](docs/images/readme/en/search-sites.png) |

OmniSearch can also find local bookmarks and sites already on your desktops, including matches spread across several keywords. New browser extension installs use **Bing online suggestions** by default. Keywords you are typing are sent to Bing; pressing Enter still searches with the engine you selected. For suggestions generated only on this device, choose **Settings → Basic search → Suggestion source → Local only**. Turning off search suggestions still leaves local bookmark search available. [Search panel and shortcuts](docs/user-guide.md#搜索面板)

## Make it yours

Settings for the whole page live under **Settings → Appearance**. Choose how new tabs open, switch the interface style, pick an accent color, change the interface language, and choose a wallpaper. **Tablay** style uses solid panels; **WinUI** lets a softened version of the wallpaper show through. The accent color highlights selected states, group bars, switches, and primary actions while regular text stays neutral.

![Appearance settings with English selected as the interface language and the Qinglan wallpaper palette visible](docs/images/readme/en/appearance.png)

Wallpapers include light, dark, and bright gradients, imported pictures and videos, and dynamic gradients. **Wallpaper library** adds an online gallery and Bing's daily image; **Wallpaper Engine** is a separate Full plugin for local projects. Compatible [WebWallGL](https://github.com/oneincase/webwallgl) scenes can render live in the desktop extension, with day/night, pointer, and music effects under **Adjust wallpaper**. [Wallpaper playback and folders](docs/wallpaper-engine.md)

## Plugins you choose

![Plugin manager with eight enabled plugins, including OmniSearch, Desktop, Web navigation, Bookmark manager, wallpapers, and Tile desktop](docs/images/readme/en/plugins.png)

New Full installs enable all eight plugins by default. Reading browser bookmarks and discovering local wallpapers each request permission separately. Turning a plugin off keeps its settings.

| What you want to do | How |
| --- | --- |
| Stop using a feature for now | Turn it off in **Plugin manager**; its settings are kept |
| Stop loading a plugin | Click **⋯ → Remove plugin**. Restore it later from **Removed**; it returns disabled, so click **Enable and open** |
| Delete plugin files for real | Deselect it in the local manager and apply, then reload the extension. Choose **Core only** to remove every plugin |
| Install a different set | Use the local manager to choose browser and plugins, rebuild, and reload the extension |

The **Online wallpaper library** provides a gallery and Bing's daily image. The **Wallpaper Engine** plugin can list local wallpapers on Edge and Chrome for Windows and macOS after you grant permission: Windows finds Steam libraries, while macOS finds the default Wallpaper Machine library. Click a thumbnail to switch. Videos are read on demand. [Playback scope and folder management](docs/wallpaper-engine.md)

## More documentation

- [User manual](docs/user-guide.md) · [Local plugin manager](docs/local-plugin-manager.md) · [Local wallpaper projects](docs/wallpaper-engine.md)
- [Data, permissions, and backup scope](docs/user-guide.md#数据和权限) · [Via for Android](via/README.md)
- [Local build and tests](docs/development.md) · [Plugin development guide](docs/plugin-development.md) · [Icon and asset credits](docs/development.md#资源与历史记录)

UI screenshots were captured from the v0.9.5 Full build in isolated demo profiles using synthetic sites and bookmarks, with English interface and sample labels in this README and a separate Chinese set in [README.zh.md](README.zh.md). Site icons and brand marks belong to their respective owners.
