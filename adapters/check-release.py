"""Inspect the pinned Apple Silicon tarball in memory. No extraction or launch."""
import hashlib
import io
import plistlib
import tarfile
import urllib.request

URL = "https://github.com/savrion-app/savrion/releases/download/v0.2.0/Savrion-macos-arm64.tar.gz"
SIZE = 16536055
SHA = "8ededdda209a9bc5e509db9c512391bbc3557a6749a40fd1ec01b8992b0b1a37"
MAIN = "d1f6ed49cadd63dd9805ee93e05ac9fe15188a71f10fdba2dce67a2decd7eda0"
EXPECTED = {
    "CFBundleName": "Savrion", "CFBundleIdentifier": "dev.savrion.desktop",
    "CFBundleExecutable": "savrion", "CFBundlePackageType": "APPL",
    "CFBundleVersion": "0.2.0", "CFBundleShortVersionString": "0.2.0",
}


def inspect_release(data):
    if len(data) != SIZE or hashlib.sha256(data).hexdigest() != SHA:
        raise ValueError("Unexpected archive")
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
        def read(name):
            entry = archive.getmember("Savrion.app/Contents/" + name)
            if not entry.isfile():
                raise ValueError("Expected regular file")
            return archive.extractfile(entry).read()

        info = plistlib.loads(read("Info.plist"))
        if any(info.get(k) != v for k, v in EXPECTED.items()):
            raise ValueError("Unexpected bundle metadata")
        exe = read("MacOS/savrion")
        if exe[:8].hex() != "cffaedfe0c000001" or hashlib.sha256(exe).hexdigest() != MAIN:
            raise ValueError("Unexpected arm64 executable")
        return MAIN


if __name__ == "__main__":
    with urllib.request.urlopen(URL, timeout=30) as response:
        payload = response.read(SIZE + 1)
    print("Savrion 0.2.0 arm64 archive verified. Main executable SHA-256", inspect_release(payload))
