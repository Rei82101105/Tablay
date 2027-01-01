"""Run browser regressions serially, outside the timed performance comparison."""
import argparse
from pathlib import Path
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]

# A suite is a list of existing standalone tests and their supported targets.
# The default build includes Full and Lite. Via/Firefox are separate profiles.
SUITES = {
    "storage": (
        "config_database",
        "config_quota",
        "store_recovery edge chrome lite-edge lite-chrome",
        "partition_start_guards",
        "partition_startup_race dist --targets edge extension",
        "partition_sync_recovery extension lite-extension",
        "partition_transactions",
        "partition_libraries",
        "partition_media_recovery",
        "privacy_partition",
        "partition_private_bookmarks",
        "portable_compat",
        "restore_config edge chrome",
        "tile_visibility edge chrome",
        "bookmark_journeys edge",
        "dav_dialog --target edge",
        "dav_browser --target chrome",
        "dav_browser --target edge --standard",
        "dav_auto --target chrome",
        "dav_large",
    ),
    "materials": (
        "theme edge extension lite-edge",
        "tile_materials edge extension",
        "tile_glass edge extension",
        "tile_virtual_cards edge extension",
        "icon_raster edge extension",
        "icon_bulk edge 512",
    ),
    "residency": (
        "popup_retention edge lite-edge extension",
        "directory_lifecycle edge extension",
        "book_cache_lifecycle edge extension",
        "bookmark_review edge chrome",
        "catalog_raster edge extension",
        "tile_standby edge extension",
        "desktop_icon_continuity edge extension",
        "desktop_edit_race edge extension",
        "tile_merge_continuity edge extension",
        "tile_icon_continuity edge extension",
        "tile_grid_tracks edge extension",
        "wallpaper_standby edge lite-edge chrome",
    ),
    "interaction": (
        "setting_journeys",
        "setting_switch_race",
        "plugin_resume",
        "fresh_desktop",
        "settings_tasks",
        "suggestion_privacy",
        "surface_navigation edge extension",
        "tile_settings_actions edge extension",
        "phone_folder_edit edge chrome",
        "folder_reorder edge extension",
        "ui_origin edge extension lite-edge",
        "ui_motion edge extension lite-edge",
        "studio_continuity edge lite-edge extension",
        "field_gestures edge lite-edge extension",
        "desktop_feedback edge extension",
        "search_feedback edge extension lite-edge",
        "library_motion edge extension",
        "tile_menu_motion edge extension",
        "tile_gesture_motion edge extension",
        "tile_editor_gestures edge extension",
        "local_navigation chrome",
        "live_tile_groups edge extension",
        "tile_media edge extension",
        "tile_editor_loading edge extension",
        "wallpaper_preview edge extension lite-edge",
        "wallpaper_feedback edge extension",
        "wallpaper_thumbnails edge extension",
    ),
}


def run(suites):
    failures = []
    start = time.monotonic()
    for suite in suites:
        for case in SUITES[suite]:
            name, *args = case.split()
            print(f"[{suite}] {case}", flush=True)
            status = subprocess.run(
                [sys.executable, "-B", "-X", "utf8", f"tests/{name}.py", *args],
                cwd=ROOT,
            )
            if status.returncode:
                failures.append(case)
    print(f"{sum(len(SUITES[s]) for s in suites)} browser checks in {time.monotonic()-start:.1f}s",
          flush=True)
    if failures:
        raise SystemExit("Failed checks\n  " + "\n  ".join(failures))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("suites", nargs="+", choices=SUITES)
    run(parser.parse_args().suites)
