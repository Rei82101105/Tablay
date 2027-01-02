<p align="center">
  <img src="assets/Tablay-Original.svg" width="76" alt="">
</p>

<h1 align="center">Tablay</h1>

<p align="center">The same sites, arranged as icons, folders, or tiles. When you want to focus, press <kbd>Alt</kbd> + <kbd>M</kbd> to return to minimal search.</p>

<p align="center">
  <a href="https://github.com/Rei82101105/Tablay/releases/tag/v0.9.5"><strong>Download v0.9.5</strong></a> ·
  <a href="#download-and-installation">Install</a> ·
  <a href="#tile-desktop">Tiles</a> ·
  <a href="docs/user-guide.md">Manual</a> ·
  <a href="docs/development.md">Build</a> ·
  <a href="README.zh.md">简体中文</a>
</p>

![A desktop on the Qinglan wallpaper, with the clock and search box above two rows of site icons and folders](docs/images/phone.png)

Tablay is a **new tab extension for Edge, Chrome, and Firefox**, and can also be used as a **Via home page on Android**. On desktop it opens in minimal mode with the Qinglan wallpaper by default. To use the icon layout shown above, click the settings button in the lower-left corner and choose **Appearance → Open new tabs as → Desktop**.

> Tablay's interface is available in English and Simplified Chinese. Choose **Settings → Appearance → Interface language** to switch. The detailed guides linked below are currently in Simplified Chinese.

## Download and installation

Version **0.9.5** supports [dynamic tiles and group collages](docs/dynamic-tiles.md), multi-keyword local bookmark search, [optional WebDAV sync](docs/webdav.md) in the Full browser extension, and automatic local wallpaper discovery on Windows and macOS. It retains the per-profile storage introduced in 0.8.x, [background resource cleanup](docs/performance.md#后台驻留), and [icon reuse while editing](docs/performance.md#编辑时的图标与输入). The table below lists the packages for this version. Before trying a source build, [export your settings](docs/user-guide.md#数据和权限). Desktop extensions with plugins may save large workspaces in partitioned storage. Export again before going back to 0.7.x, since that series cannot read the newer partitioned format. See [upgrades and rollback](docs/local-storage.md).

Start with **Full** for a first try. Choose **Lite** if you only need search and wallpapers. Both editions load directly after unzipping and do not require Node.js.

| Edition | Best for | v0.9.5 packages |
| --- | --- | --- |
| **Full** | Switching desktops, placing widgets, and using bookmarks and search groups | [Edge](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Full-0.9.5-edge.zip) · [Chrome](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Full-0.9.5-chrome.zip) · [Firefox](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Full-0.9.5-firefox.zip) |
| **Lite** | Basic search, suggestions, wallpapers, and appearance, with no bundled plugins | [Edge](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Lite-0.9.5-edge.zip) · [Chrome](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Lite-0.9.5-chrome.zip) · [Firefox](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Lite-0.9.5-firefox.zip) |
| **Via** | An Android home page built from local HTML | [Standard](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Via-0.9.5.zip) · [Core](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Core-0.9.5-via.zip) |
| **Local Kit** | Installing plugins on demand or removing them from disk | [Local Kit](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Local-Kit-0.9.5.zip) |

- **Edge / Chrome**　Extract the ZIP to a permanent folder. Open `edge://extensions/` or `chrome://extensions/`, turn on Developer mode, and choose **Load unpacked**. For both Full and Lite, select the extracted folder that contains `manifest.json`.
- **Firefox**　Temporarily load `manifest.json` from the extracted folder at `about:debugging#/runtime/this-firefox`. Reload it after restarting the browser.
- **Via**　Open `Tablay.html` in Via, copy its address, and set it as your custom home page. An experimental userscript is included. [Installation and bookmark notes](via/README.md)
- **Local wallpapers**　On Edge and Chrome for Windows and macOS, open **Settings → Wallpaper Engine → Find wallpapers automatically** and grant access when prompted to scan your downloaded local projects. Windows looks in Steam libraries; macOS looks in the default Wallpaper Machine library. You can also choose a folder manually. [Discovery and playback requirements](docs/wallpaper-engine.md)
- **Custom install**　Prepare Node.js 22 or newer. On Windows, double-click `Tablay-Manager.cmd`, select your browser and plugins, click **Generate extension**, then load the folder it gives you. [Local plugin manager](docs/local-plugin-manager.md)
- **Interface language**　Follows your browser language by default. Change it in **Settings → Appearance → Interface language** to **System**, **简体中文**, or **English**.

> **Before upgrading**, export your settings in **Settings → Data & backup**. Extract the new ZIP and copy everything into the folder your browser already loads, keeping the folder path unchanged, then click **Reload** on the extensions page. When upgrading from v0.7.1 Full, that folder is usually the old `Tablay` subfolder. Keep `manifest.json` in the same location so the extension ID does not change. Custom installs should update the original installation through the manager. GitHub's Source code archives are source only. [Browse all files and checksums](https://github.com/Rei82101105/Tablay/releases/tag/v0.9.5)

## Tile desktop

Full uses tiles as its Start menu by default. Click the Start icon in the lower-left corner or press **Ctrl + Win** to open it; press again or press Esc to close it. Clicking empty space keeps the menu open. Reloading or opening a new tab still shows the original desktop. To open tiles directly in new tabs, choose **Settings → Appearance → Open new tabs as → Tile desktop**.

On a fresh install, the sample board uses square icons for common sites and bookmark rows for folders and reference material. Upgrades preserve your existing layout. Icons, bookmark rows, and images can share a group. Right-click a site and choose **Edit site** to add a description: two-line bookmarks show it under the name, while full-row bookmarks show it to the right. When no description is set, Tablay prefers a completed summary and falls back to the domain.

![A mixed sample with four tile groups containing icons, bookmarks, folders, and a landscape picture with a link](docs/images/tiles-mixed.png)

- **Change everything at once**　Click **Batch adjust tiles** in the tile sidebar to turn sites and folders in every group into square icons, full-row bookmarks, or two-line bookmarks. Images and widgets stay where they are. Press Ctrl + Z to undo the whole change.
- **Adjust one tile or one group**　Right-click a tile and choose **Resize**, or right-click a group name and choose **Site layout**.
- **Dynamic tiles**　Drag in images, GIFs, videos, or multiple images. You can adjust the framing, choose a muted loop or play on hover, and add an optional link. You can also right-click a group to configure an idle collage; moving an item into the group shows the collage instead of its usual entry. [Tile media guide](docs/dynamic-tiles.md)

### Turn folders into groups

Newly imported bookmark copies are grouped by their top-level folders, with nested folders kept inside each group. Loose sites go into Uncategorized and are split into groups by count. A three-column group holds up to 12 items; a four-column group holds up to 16. For long lists, only tiles on or near the current screen are rendered. [Import and grouping rules](docs/user-guide.md#从收藏夹和文件导入)

![Three-column tiles with today's clock and calendar alongside groups for development, research, media, design, reading, search, shopping, and translation](docs/images/tiles.png)

The 40 sites in this example originally lived in **8 folders**. Open **Settings → Tile desktop → Convert folders to groups** in the lower-left corner, review the count, and confirm. The sites then spread out under their original folder names. The other desktop layouts keep their folders. After conversion, each layout stores its own arrangement, and converting again regroups from the desktop layout.

- **Move**　Drag onto an empty space inside a group or onto a tile edge to insert. When a row is full, drag below the last row until you see the new position, then release. Moving a tile away lets a completely empty row collapse.
- **Merge**　Drag one site onto the center of another site or folder and release. The folder expands in place. Click **Name folder** to enter a name. Sites inside can be dragged directly into other folders.
- **Create a group**　Drag into the gap between two groups or below a column and release when the group bar appears. Releasing against the bottom edge of the previous group appends a row.
- **Convert between groups and folders**　Right-click a group name and choose **Convert to folder**, or right-click a folder and choose **Convert to group**. Widgets stay in place, and browser bookmarks are unchanged.
- **Rename**　Right-click a site tile, folder, or group name. A tile's name applies only to the desktop where you set it. Small tiles show only the icon. [Sizes, groups, and shortcuts](docs/user-guide.md#磁贴桌面)

### Batch-create tile icons (experimental)

**Tile Workshop (experimental)** is available in the Full edition. Click the Workshop button in the tile sidebar, click a pattern preview, then click names to select them. Choose one icon as a template, take the current accent color, and click **Unify background color** to recolor the whole set. To edit just one site, right-click its tile to start there.

![Tile Workshop with a batch of sites on the left and an icon preview with controls on the right](docs/images/tile-workshop.png)

You can also open it from **Settings → Tile desktop → Open Workshop**. Changes apply only to the current site source used by tiles; browser bookmarks and icons on other desktops stay as they are. [Tracing and asset pack import/export](docs/user-guide.md#磁贴工坊)

## Choose a site source for each desktop

Open **Settings → Bookmark manager → Import bookmark bar**. Choose how copies should update, select one or more installed desktops, click **Preview changes**, review additions, edits, and deletions in the copies, then click **Confirm import**. You can also switch each desktop individually under **Settings → Desktop, Web navigation, or Tile desktop → Site source**.

| Site source | When it updates |
| --- | --- |
| Local sites | Keeps the content you arranged yourself; switch back at any time |
| Follow browser updates | While Tablay is open, follows additions, renames, URL changes, and deletions in the browser bookmark bar; changes made while it was closed are applied the next time it opens |
| Manual copy | Click **Check for updates** to see differences, then **Apply updates** to change the copy |
| File copy | Stored separately for each desktop; sites are added only when you copy them from the local bookmark library |

| Manage bookmarks on the left, choose a source on the right | Review first, then import |
| --- | --- |
| ![Three desktops with their own site sources in Bookmark manager](docs/images/bookmarks.png) | ![Selecting several targets and previewing changes while importing the bookmark bar](docs/images/bookmark-sources.png) |

**After switching browsers or reinstalling**, import your settings in **Settings → Data & backup** and allow bookmark access to reconnect to the current bookmark bar. If an older build reports that the source changed, automatic sync rematches on a new tab, and manual copies can use **Check for updates**. Unmatched old items stay on the desktop.

**Editing a copy on a desktop never changes browser bookmarks.** To edit bookmarks in the browser directly, use **Browser original**. [Permissions and update rules](docs/user-guide.md#书签管理)

### Use bookmarks shared by others

Choose or drag files in **Settings → Bookmark manager → Import file**. By default they are stored only in the local bookmark library and need no bookmark permission. With WebDAV sync enabled, the independent library also syncs to your cloud storage. You can include the whole library in home-page search, or copy only a few folders to a desktop, Web navigation, or tiles. Each desktop's file copy can be edited separately.

![Choosing frequently used folders in the local bookmark library](docs/images/book-files.png)

HTML, JSON, CSV, TSV, Markdown, and URL lists are supported. For a large library, use **Search and desktop entry** to open the whole library from a chosen desktop while keeping its original order. [Importing, switching sources, and backups](docs/user-guide.md#导入分享的书签)

## The same sites, arranged your way

**Desktop** has two styles. Switch between them in **Settings → Desktop → Desktop style**. Sites, folders, and widgets work in both.

- **Windows desktop**　The grid is centered horizontally, with icons flowing from the top-left down. Dragging onto another site previews a swap; move away to reset, or release to confirm. A folder cover shows its first four icons, and dropping a site onto it files the site away. Drag across empty space to select several tiles. Right-click to sort by name, type, or domain. When a screen is full, scroll down and use the numbers at the bottom to switch desktops. [Controls and shortcuts](docs/user-guide.md#windows-桌面)
- **Phone desktop**　Keeps paging, long-press editing, large folders, and icon styles. Drag a site onto the center of another site and release to combine them into a folder. [Editing guide](docs/user-guide.md#手机桌面)

| Editing the phone desktop | Adding widgets |
| --- | --- |
| ![Home screen in edit mode with neighboring pages and a bottom toolbar](docs/images/phone-edit.png) | ![Clock, week, month, search box, and brand logo widgets in the widget gallery](docs/images/widgets.png) |

**Web navigation** is designed for large collections organized by category. Type a name or URL to filter the current page. The top-right corner switches between classic rows, tiled groups, two-column cards, and an icon grid, so you do not need another level of folders.

![Classic rows in Web navigation, listing development, Chinese papers, and shopping comparisons in folders](docs/images/navigation.png)

**Moving, sorting, hiding, and unpinning only affect the layout where you make the change.** Desktops that share a source also share site names and URLs; deleting a site record removes that record from those desktops too. To put an icon away temporarily, use **Hide**.

**Minimal mode** can show just a search box, or add time and date. The screenshot below uses the Deep Sea wallpaper. To unify clock size and font across desktops, open **Settings → Clock and date → Unify size and font**. Each desktop still keeps its own clock position.

![Minimal mode with the Deep Sea gradient, a white clock and date, and a search box underneath](docs/images/minimal.png)

## Type once, search multiple sites

New Full installs enable **OmniSearch** by default. Try typing `CSS Grid`, switch to **Search groups**, and choose **Development**. For this search, check only GitHub and Stack Overflow and click **Search these 2 sites** to open the results separately. The preset still includes Juejin the next time you use it.

| Choose a search group | Choose the sites for this search |
| --- | --- |
| ![Selecting the Development search group in the suggestions panel](docs/images/search-groups.png) | ![Search confirmation with GitHub and Stack Overflow selected](docs/images/search-sites.png) |

New browser extension installs use **Bing online suggestions** by default. Keywords you are typing are sent to Bing; pressing Enter still searches with the engine you selected. For suggestions generated only on this device, choose **Settings → Basic search → Suggestion source → Local only**. Turning off search suggestions still leaves local bookmark search available. [Search panel and shortcuts](docs/user-guide.md#搜索面板)

## Plugins you choose

![The eight plugins in Plugin manager](docs/images/plugins.png)

New Full installs enable all eight plugins by default. Reading browser bookmarks and discovering local wallpapers each request permission separately. Existing settings are preserved.

**When a site has no icon**, open **Settings → Bookmark manager → Fill missing icons in bulk** and choose the current site source. Standard filling tries to request the icon from the site. Edge and Chrome Full can also temporarily allow reading icons declared by web pages; third-party lookup is off by default. [Icon fetching, privacy, and offline cache](docs/user-guide.md#网站图标)

| What you want to do | How |
| --- | --- |
| Stop using a feature for now | Turn it off in **Plugin manager**; its settings are kept |
| Stop loading a plugin | Click **⋯ → Remove plugin**. You can restore it later from **Removed**. It returns disabled; click **Enable and open** to use it |
| Delete plugin files for real | Deselect it in the local manager and apply, then reload the extension. Choose **Core only** to remove every plugin |

The **Wallpaper library** provides an online gallery and Bing's daily image. **Wallpaper Engine** is a separate plugin included with Full. On Edge and Chrome for Windows and macOS, Tablay can list local wallpapers automatically after you grant permission: Windows finds Steam libraries, while macOS finds the default Wallpaper Machine library. Click a thumbnail to switch wallpapers. You can favorite wallpapers for rotation and adjust the audio volume of each wallpaper separately. Videos are read on demand.

Only the regular desktop space in the desktop extension can render compatible scenes live with the bundled [WebWallGL](https://github.com/oneincase/webwallgl). Under **Adjust wallpaper**, you can configure day/night changes, mouse interaction, and music response for compatible scenes. Web pages, apps, and incompatible scenes can use the project cover. [Playback scope and folder management](docs/wallpaper-engine.md)

<details>
<summary><strong>More settings screenshots</strong> · Appearance, clocks, site sources, and search presets</summary>

| Tablay interface style | Windows interface style |
| --- | --- |
| ![Qinglan listed first over a light wallpaper](docs/images/appearance.png) | ![The same appearance settings in Windows style](docs/images/appearance-windows.png) |
| **Unify clock size and font** | **Switch tile site sources independently** |
| ![Unified clock style and preview](docs/images/clock.png) | ![Site source and check-for-updates controls at the top of the tile desktop](docs/images/tile-source.png) |

Choose **Interface style** and **Accent color** in **Settings → Appearance**. Tablay uses solid panels; Windows lets a softened version of the wallpaper show through. Both styles share the same layout. The accent color can follow your browser or wallpaper, or you can choose it yourself. It highlights tile group accents, selection markers, selection rectangles, switches, and primary actions; regular text stays neutral.

![Search groups and the add action in the OmniSearch preset center](docs/images/omnisearch.png)

</details>

<details>
<summary><strong>See the Via Android home page</strong> · Desktops, widgets, and navigation</summary>

| Desktop | Widget gallery | Web navigation |
| --- | --- | --- |
| ![Four columns of icons on the Via home page](docs/images/via-home.png) | ![The Via widget picker](docs/images/via-widgets.png) | ![Categorized lists in Via navigation](docs/images/via-navigation.png) |

These are previews of the single-file Via home page at a 390px-wide touch viewport.

</details>

## More documentation

- [User manual](docs/user-guide.md) · [Local plugin manager](docs/local-plugin-manager.md) · [Local wallpaper projects](docs/wallpaper-engine.md)
- [Data, permissions, and backup scope](docs/user-guide.md#数据和权限) · [Via for Android](via/README.md)
- [Local build and tests](docs/development.md) · [Plugin development guide](docs/plugin-development.md) · [Icon and asset credits](docs/development.md#资源与历史记录)

UI screenshots come from isolated demo profiles in preview builds v0.7.0, v0.7.1, v0.7.21, v0.7.22, v0.7.26, and v0.7.28. Site icons and brand marks belong to their respective owners.
