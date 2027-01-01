"""Create the local manager kit and standalone distributions from an empty, audited tree."""
from pathlib import Path, PurePosixPath
import argparse
import hashlib
import json
import os
import re
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
BROWSERS = ("edge", "chrome", "firefox")


def inputs():
    # A project checkout may contain signing keys, local backups and browser profiles.
    # Include only the source files reviewed for the public kit.
    seen = set()
    for line in (ROOT / "tools/kit-inputs.txt").read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        folder, *names = line.split()
        for name in names:
            rel = PurePosixPath(folder, name)
            if (rel.is_absolute() or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_./-]*", str(rel))
                    or any(part.startswith(".") for part in rel.parts)
                    or rel.parts[0] in ("dist", "tests", "node_modules")
                    or str(rel).lower() in seen):
                raise ValueError(f"Unexpected path: {rel}")
            seen.add(str(rel).lower())
            src = ROOT / rel
            if src.resolve(strict=True) != src or not src.is_file() or src.stat().st_nlink != 1:
                raise ValueError(f"Untrusted file: {rel}")
            yield src, str(rel)


def archive(dest, files):
    with zipfile.ZipFile(dest, "x", zipfile.ZIP_DEFLATED) as z:
        for src, name in sorted(files, key=lambda pair: pair[1]):
            info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, src.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    with zipfile.ZipFile(dest) as z:
        bad = z.testzip()
        if bad:
            raise ValueError(f"Invalid archive member: {bad}")


def run(root, *args):
    subprocess.run(["node", *args], cwd=root, check=True, stdout=subprocess.DEVNULL)


def check_manager(root):
    # Exercise the actual extracted kit so missing or undeclared source inputs fail a release.
    folder = root / "dist/installed/edge"
    manager = "tools/plugin-manager.cjs"
    run(root, manager, "core")
    baseline = {f.name: f.read_bytes() for f in folder.iterdir()}
    run(root, manager, "all")
    plugins = json.loads((folder / "plugin-catalog.json").read_bytes())["plugins"]
    expected = set(json.loads((root/'plugins/builtins.json').read_bytes())) | {'tiles'}
    if {p['id'] for p in plugins} != expected or len(plugins) != len(expected):
        raise ValueError("Missing bundled plugins")
    run(root, manager, "uninstall", "omni")
    manifest = json.loads((folder / "manifest.json").read_bytes())
    media_worker = folder / "wallpaper-worker.js"
    # Only the local engine owns the remaining video range handler.
    if (manifest.get("background") != {"service_worker": media_worker.name}
            or media_worker.read_bytes() != (root / "plugins/wallengine/stream-worker.js").read_bytes() + b"\n" + (root / "kernel/return-tab.js").read_bytes()
            or "scripting" in manifest["permissions"] or "web_accessible_resources" in manifest
            or (folder / "omni").exists() or (folder / "plugins/omni").exists()):
        raise ValueError("Sidebar removal left files or permissions")
    run(root, manager, "uninstall", "wallpaper")
    manifest = json.loads((folder / "manifest.json").read_bytes())
    if ((folder / "plugins/wallpaper").exists() or not media_worker.exists()
            or "file:///*" not in manifest.get("optional_host_permissions", [])
            or not (folder / "plugins/wallengine/library.js").exists()):
        raise ValueError("Online library removal affected the local engine")
    run(root, manager, "install", "wallpaper")
    run(root, manager, "uninstall", "wallengine")
    manifest = json.loads((folder / "manifest.json").read_bytes())
    if (manifest.get("background") != {"service_worker": "return-tab.js"} or media_worker.exists() or (folder / "plugins/wallengine").exists()
            or not (folder / "plugins/wallpaper/wallpaper.js").exists()
            or "file:///*" in manifest.get("optional_host_permissions", [])):
        raise ValueError("Local engine removal left a worker, plugin files or local file access")
    run(root, manager, "install", "omni")
    manifest = json.loads((folder / "manifest.json").read_bytes())
    if (manifest.get("background") != {"service_worker": "omni/worker.js"}
            or media_worker.exists() or "file:///*" in manifest.get("optional_host_permissions", [])):
        raise ValueError("The sidebar requires an independent worker")
    run(root, manager, "core")
    if baseline != {f.name: f.read_bytes() for f in folder.iterdir()}:
        raise ValueError("Uninstall did not restore a clean kernel")


def kit_files():
    for src, rel in inputs():
        yield src, "Tablay/" + rel
        # Keep the offline startup guide in the kit, without bundling the web gallery.
        if rel == "tools/README.md":
            yield src, "Tablay/README.md"


def desktop_files(root, src, target):
    """Place the loadable extension and its browser-specific guide at the ZIP root."""
    instructions = root / "dist" / f"guide-{target}.txt"
    load = ("在 about:debugging#/runtime/this-firefox 临时加载本目录中的 manifest.json。重启后需重新加载。"
            if target == "firefox" else f"打开 {target}://extensions/，开启开发者模式，点「加载解压缩的扩展」，选择本目录。")
    discover = ("" if target == "firefox" else
                "Windows 或 macOS 中可点「自动查找壁纸」并授权。若提示打开扩展详情，先开启「允许访问文件 URL」。\n"
                "Windows 上只查找 Steam 库配置和壁纸项目；macOS 上只读取 /Users 下的目录名，查找 Wallpaper Machine 默认库。\n"
                "有多个候选用户目录或壁纸库已搬迁时，请手动选择 Library 文件夹。可以通过「管理目录 → 关闭自动查找」撤销。\n")
    instructions.write_text(
        "Tablay Full  ·  " + target.title() + "\n\n"
        "将 ZIP 完整解压到固定目录。在这里就能看到 manifest.json。\n" + load + "\n"
        "升级时先导出备份，用本目录的内容完整替换原扩展目录中的旧版本文件，再重新加载扩展。\n"
        "从 0.7.1 升级时，原扩展目录通常是原来的 Tablay 子文件夹。保持 manifest.json 的路径不变。\n\n"
        "找书签\n"
        "打开「设置 → 书签管理」。导入收藏夹栏时选择目标桌面。想让副本自动更新，选「跟随浏览器更新」。\n"
        "想自己决定何时更新，选「手动副本」。整理副本不会改浏览器原件。在桌面的「网站来源」可切回本地网站。\n"
        "收到书签文件时选「导入文件」。只想搜索，点「加入所有主页搜索」，试试输入文件夹名和网站名。\n"
        "想把部分网站放到桌面，勾选后点「复制所选」，选择目标再点「复制并切换」。仍可在书签库里找到原件。\n"
        "新安装默认将输入的关键词发给 Bing 获取联想。只想本地联想，在「设置 → 基础搜索 → 联想词来源」选「仅本地」。\n\n"
        "浏览器在前台时按 Alt + S 返回已打开的 Tablay，没有时新建一个。若按键冲突，请在扩展快捷键页重新指定。\n\n"
        "用磁贴\n"
        "左栏点「新建页面」，右键页名可改名。右键分组标题，选「移到页面」。全部网站仍可查看完整列表。\n"
        "直接拖动整理，右键磁贴编辑。触屏可长按当前页名选「触控整理」。左下角「更多工具」可打开工坊和批量操作。\n"
        "在「设置 → 磁贴桌面 → 磁贴背景」可单独选择纯色背景或显示壁纸。\n"
        "打开新标签页，点左下角开始图标或按 Ctrl + Win 进入磁贴，再按一次返回。\n"
        "每次都想看到磁贴，在「设置 → 主页外观 → 新标签页打开」选择「磁贴桌面」。\n"
        "右键组名切换网站布局，右键网站编辑描述。想加一块画面，把图片、动图或视频拖进分组，链接选填。\n"
        "想让整组网站在闲置时拼成一幅画，在「设置 → 磁贴桌面」选择分组，点「分组闲置画面」。移入分组就能重新看到入口。\n\n"
        "换设备\n"
        "先在「设置 → 数据与备份」导出配置，再点「前往本机书签库」，打开书签库后点「… → 导出 HTML」。另存壁纸和媒体原文件。\n"
        "如需 WebDAV 同步，在「云同步」连接自己的网盘。首台设备选「上传到云端」，新设备选「从云端恢复」。\n"
        "恢复会替换本机对应内容。网盘可读取上传的书签和媒体，请使用私人目录。自动同步默认关闭。\n\n"
        "壁纸引擎 · 打开「设置 → 壁纸引擎」。\n" + discover +
        "也可选择 Steam 库、431960 或单个项目目录。通过「管理目录」可移除已添加的目录。\n"
        "可直接播放浏览器支持的图片、视频和兼容场景。网页、应用及其他不兼容项目仅显示可用封面。\n",
        encoding="utf-8-sig")
    yield instructions, "使用说明.txt"
    for path in src.rglob("*"):
        if path.is_file():
            yield path, path.relative_to(src).as_posix()


def full_packages(root, output, version):
    run(root, "build.cjs", "--full")
    run(root, "via-build.cjs")
    for target in (*BROWSERS, "via"):
        src = root / "dist" / target
        if target == "via":
            name = f"Tablay-Via-{version}.zip"
            if not all((src / f).is_file() for f in ("README.md", "Tablay.html", "Tablay.user.js")):
                raise ValueError("Incomplete Via build")
        else:
            name = f"Tablay-Full-{version}-{target}.zip"
            manifest = json.loads((src / "manifest.json").read_bytes())
            catalog = json.loads((src / "plugin-catalog.json").read_bytes())
            ids = set(json.loads((root / "plugins/builtins.json").read_bytes())) | {"tiles"}
            if (manifest["version"] != version or catalog["version"] != version
                    or "key" in manifest or {p["id"] for p in catalog["plugins"]} != ids):
                raise ValueError(f"Unexpected {target} build")
            archive(output / name, desktop_files(root, src, target))
            continue
        archive(output / name, ((p, p.relative_to(src).as_posix())
                                for p in src.rglob("*") if p.is_file()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--release", action="store_true", help="also build all end-user packages in a clean tree")
    mode.add_argument("--store", action="store_true", help="build complete Edge and Chrome upload ZIPs only")
    parser.add_argument("--sign-key", type=Path, help="existing developer PEM for locally signed CRX3 copies")
    parser.add_argument("--pack-with", type=Path, help="installed Chrome or Edge binary for CRX packing")
    args = parser.parse_args()
    release = args.release
    if bool(args.sign_key) != bool(args.pack_with) or (args.sign_key and not args.store):
        parser.error("Use --store with both --pack-with and --sign-key, or neither")
    if args.sign_key:
        args.sign_key = args.sign_key.resolve(strict=True)
        args.pack_with = args.pack_with.resolve(strict=True)
        if not args.sign_key.is_file() or args.sign_key.suffix.lower() != ".pem" or not args.pack_with.is_file():
            parser.error("Expected an installed browser and an existing PEM")
    version = json.loads((ROOT / "package.json").read_bytes())["version"]
    if not re.fullmatch(r"\d+(?:\.\d+){0,3}", version):
        raise ValueError("Invalid version")
    DIST.mkdir(exist_ok=True)
    if DIST.resolve() != DIST:
        raise ValueError("Refusing a linked output directory")
    destination = DIST / f"store-v{version}" if args.store else DIST / f"release-v{version}" if release else DIST
    destination.mkdir(exist_ok=True)
    if destination.resolve() != destination:
        raise ValueError("Refusing a linked release directory")
    with tempfile.TemporaryDirectory(prefix="tablay-package-") as scratch, \
            tempfile.TemporaryDirectory(dir=DIST, prefix=".kit-") as output:
        tmp = Path(output)
        kit = tmp / f"Tablay-Local-Kit-{version}.zip"
        archive(kit, kit_files())
        with zipfile.ZipFile(kit) as z:
            z.extractall(scratch)
        root = Path(scratch) / "Tablay"
        if args.store:
            from store import package
            kit.unlink()
            package(root, tmp, version, archive, args.pack_with, args.sign_key)
            publish(tmp, destination, version, complete=True)
            return
        check_manager(root)
        run(root, "build.cjs", "--lite")
        run(root, "via-build.cjs", "--core")
        for target in (*BROWSERS, "via"):
            src = root / "dist" / ("via-core" if target == "via" else "lite/" + target)
            if target != "via":
                manifest = json.loads((src / "manifest.json").read_bytes())
                shortcut = {"scripts": ["return-tab.js"]} if target == "firefox" else {"service_worker": "return-tab.js"}
                if manifest["permissions"] != ["search"] or manifest.get("background") != shortcut:
                    raise ValueError("Unexpected permissions")
            edition = "Lite" if release and target != "via" else "Core"
            archive(tmp / f"Tablay-{edition}-{version}-{target}.zip", ((p, p.name) for p in src.iterdir()))
        if release:
            full_packages(root, tmp, version)
        publish(tmp, destination, version, complete=release)


def publish(tmp, destination, version, complete):
    artifacts = sorted([*tmp.glob("*.zip"), *tmp.glob("*.crx")])
    sums = tmp / ("SHA256SUMS.txt" if complete else f"Tablay-Local-Kit-{version}.sha256")
    sums.write_bytes("".join(f"{hashlib.sha256(f.read_bytes()).hexdigest()}  {f.name}\n"
                             for f in artifacts).encode("ascii"))
    for file in [*artifacts, sums]:
        dest = destination / file.name
        if dest.is_symlink() or (dest.exists() and not dest.is_file()):
            raise ValueError(f"Unexpected output path: {dest}")
        os.replace(file, dest)
        print(dest.name, dest.stat().st_size)


if __name__ == "__main__":
    main()
