// Each key replaces one original stylesheet link. Order within a group is significant.
// A missing condition loads the common rules. A supplied condition belongs to the named feature.
module.exports = {
  'style.css': [
    {file:'src/style.css'},
    {file:'src/workspace.css', when:'workspace'},
    {file:'src/desktop-layout.css', when:'desktops'},
    {file:'src/folders.css', when:'folders'},
    {file:'plugins/full/phone-grid.css', when:'full'},
    {file:'plugins/directory/navigation.css', when:'directory'},
    {file:'plugins/bookmarks/library.css', when:'bookmarks'},
    {file:'plugins/bookmarks/live-toolbar.css', when:'bar'},
    {file:'plugins/omni/desktop-search.css', when:'omni'},
    {file:'src/community-desktop.css', when:'community'},
    {file:'plugins/community/tiles/start-button.css', when:'tiles'},
    {file:'plugins/music/player-menu.css', when:'music'},
    {file:'plugins/clock/desktop-time.css', when:'clock'},
  ],
  'studio.css': [
    {file:'kernel/studio.css'},
    {file:'src/studio.css'},
    {file:'src/workspace-settings.css', when:'desktops'},
    {file:'src/folder-settings.css', when:'folders'},
    {file:'plugins/full/phone-settings.css', when:'full'},
    {file:'plugins/directory/navigation-settings.css', when:'directory'},
    {file:'plugins/bookmarks/library-settings.css', when:'bookmarks'},
    {file:'plugins/bookmarks/live-toolbar-settings.css', when:'bar'},
    {file:'plugins/clock/clock-settings.css', when:'clock'},
    {file:'plugins/community/tiles/start-settings.css', when:'tiles'},
    {file:'plugins/omni/omni-settings.css', when:'omni'},
  ],
  'minimal.css': [
    {file:'src/minimal.css'},
    {file:'plugins/full/phone-widgets.css', when:'full'},
    {file:'plugins/clock/clock-face.css', when:'clock'},
    {file:'plugins/music/player-widget.css', when:'music'},
  ],
  'suggestions.css': [
    {file:'src/suggestions.css'},
    {file:'src/local-results.css', when:'workspace'},
    {file:'plugins/omni/group-results.css', when:'omni'},
  ],
}
