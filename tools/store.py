"""Pack the complete MV3 extension. The optional developer key always stays outside the build tree."""
from pathlib import Path
from io import BytesIO
import hashlib
import json
import shutil
import struct
import subprocess
import tempfile
import zipfile


def messages(raw):
    """Read the length-delimited fields in Chromium's CRX3 header and RSA proof."""
    cursor = 0

    def varint():
        nonlocal cursor
        value = 0
        for shift in range(0, 64, 7):
            if cursor >= len(raw):
                break
            byte = raw[cursor]
            cursor += 1
            value |= (byte & 127) << shift
            if not byte & 128:
                return value
        raise ValueError("Invalid CRX header")

    while cursor < len(raw):
        tag, size = varint(), varint()
        if tag & 7 != 2 or not tag >> 3 or size > len(raw) - cursor:
            raise ValueError("Invalid CRX field")
        yield tag >> 3, raw[cursor:cursor + size]
        cursor += size


def verify_crx(path, upload=None):
    """Verify a locally packed RSA CRX3 and compare every file to the upload ZIP."""
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding, rsa
    crx = Path(path).read_bytes()
    magic, version, length = struct.unpack_from("<4sII", crx)
    if magic != b"Cr24" or version != 3 or not 0 < length < len(crx)-12:
        raise ValueError("Expected a signed CRX3")
    header = dict(messages(crx[12:12 + length]))
    signed, proof = header[10000], dict(messages(header[2]))
    key = serialization.load_der_public_key(proof[1])
    identity = hashlib.sha256(proof[1]).digest()[:16]
    if not isinstance(key, rsa.RSAPublicKey) or dict(messages(signed))[1] != identity:
        raise ValueError("CRX identity mismatch")
    payload = crx[12 + length:]
    key.verify(proof[2], b"CRX3 SignedData\0"+struct.pack("<I",len(signed))+signed+payload,
               padding.PKCS1v15(), hashes.SHA256())
    if upload:
        with zipfile.ZipFile(BytesIO(payload)) as z, zipfile.ZipFile(upload) as expected:
            files = [f.filename for f in z.infolist() if not f.is_dir()]
            if sorted(files) != sorted(expected.namelist()) or any(
                    z.read(name) != expected.read(name) for name in files):
                raise ValueError("CRX and upload ZIP differ")
    return "".join(chr(ord('a')+int(c,16)) for c in identity.hex())


def package(root, output, version, archive, browser=None, key=None):
    subprocess.run(["node", "build.cjs", "--store"], check=True, cwd=root)
    ids = set(json.loads((root/"plugins/builtins.json").read_bytes())) | {"tiles"}
    for target in ("edge", "chrome"):
        src = root/"dist/store"/target
        files = {p.relative_to(src).as_posix():p for p in src.rglob("*") if p.is_file()}
        manifest = json.loads(files["manifest.json"].read_bytes())
        catalog = json.loads(files["plugin-catalog.json"].read_bytes())
        if (manifest["version"] != version or catalog["version"] != version or "key" in manifest
                or {m["id"] for m in catalog["plugins"]} != ids or len(catalog["plugins"]) != len(ids)
                or '"storeEdition":true' not in files['plugins.js'].read_text(encoding="utf-8")
                or set(manifest.get("permissions", [])) != {"search", "favicon", "storage", "scripting"}
                or manifest.get("optional_permissions") != ["bookmarks"]
                or "file:///*" not in manifest["optional_host_permissions"]
                or "file:///*" in manifest.get("host_permissions", [])
                or manifest["sandbox"]["pages"] != ["plugins/wallengine/scene.html"]):
            raise ValueError("Store builds must include all features")
        for name in ("index.html","wallpaper-worker.js","plugins/wallengine/vendor/webwallgl.global.min.js",
                     "plugins/wallengine/vendor/webwallgl-license.txt"):
            if name not in files:
                raise ValueError(f"Missing asset: {name}")
        for name, file in files.items():
            if (file.suffix.lower() in {".exe",".cmd",".bat",".ps1",".dll",".pem",".key",".pfx",".zip",".crx"}
                    or any(part.startswith(".") for part in Path(name).parts)):
                raise ValueError(f"Unexpected file: {name}")
        zip_path = output/f"Tablay-Store-Full-{version}-{target}.zip"
        archive(zip_path, ((file, name) for name,file in files.items()))
        if not key:
            continue
        with tempfile.TemporaryDirectory(prefix="tablay-sign-") as profile:
            subprocess.run([str(browser), "--no-first-run", "--no-default-browser-check",
                            "--user-data-dir="+profile,"--pack-extension="+str(src),
                            "--pack-extension-key="+str(key)],
                           cwd=root, check=True, timeout=90, creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
        packed = src.with_suffix(".crx")
        print(target,"CRX3 verified",verify_crx(packed,zip_path))
        shutil.copyfile(packed,zip_path.with_suffix(".crx"))
