"""Build a private, relocatable desktop video environment: a folder, or a .tar.gz the app downloads."""
from pathlib import Path
import hashlib
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request

platform, arch, output = sys.argv[1:]
target = Path(output).resolve()
cache = Path(".video-runtime").resolve() / f"{platform}-{arch}"
cache.mkdir(parents=True, exist_ok=True)
intel_mac = platform == "darwin" and arch == "x64"
windows_x64 = platform == "win32" and arch == "x64"
python_version = "3.14.11" if windows_x64 else "3.11.18"
numpy_version = "2.5.2" if windows_x64 else "1.26.4"
cffi_version = "2.1.1" if windows_x64 else "1.17.1"
probe_version = {"win32": "5.1.0", "linux": "5.2.0", "darwin": "5.1.0" if intel_mac else "5.0.1"}[platform]
probe_package = f"@ffprobe-installer/{platform}-{arch}"
probe = "ffprobe.exe" if platform == "win32" else "ffprobe"

# Headless OpenCV supplies cv2 without requiring Qt or a system OpenGL install.
packages = [
    f"numpy=={numpy_version}", "opencv-python-headless==4.11.0.86", "uharfbuzz==0.57.0",
    "fonttools==4.60.1", "absl-py==2.3.1", "flatbuffers==25.12.19",
    "certifi==2026.2.25", "sounddevice==0.5.3", f"cffi=={cffi_version}", "pycparser==2.22",
    "matplotlib==3.10.7", "contourpy==1.3.3", "cycler==0.12.1", "kiwisolver==1.5.0",
    "packaging==25.0", "pillow==11.3.0", "pyparsing==3.2.5", "python-dateutil==2.9.0.post0", "six==1.17.0",
]
# Intel macOS needs the last universal2 Tasks wheel.
packages += ["mediapipe==0.10.21", "protobuf==4.25.8", "attrs==25.4.0"] if intel_mac else ["mediapipe==1.4.0"]
model_url = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
model_hash = "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff"


def run(*args, **kwargs):
    subprocess.run(args, check=True, **kwargs)


def prepare(folder):
    tools = cache / "tools"
    run(sys.executable, "-m", "pip", "install", "--target", tools, "--no-compile",
        "pbs-installer[all]==2026.12.15")
    sys.path.insert(0, str(tools))
    import pbs_installer
    home = folder / "python"
    pbs_installer.install(python_version, home, arch="aarch64" if arch == "arm64" else "x86_64",
                          platform={"darwin":"macos", "win32":"windows", "linux":"linux"}[platform])
    python = home / ("python.exe" if platform == "win32" else "bin/python3.11")
    run(python, "-I", "-B", "-m", "pip", "install", "--only-binary=:all:", "--no-compile",
        "--no-deps", "--no-warn-script-location", *packages)
    model = folder / "face_landmarker.task"
    urllib.request.urlretrieve(model_url, model)
    if hashlib.sha256(model.read_bytes()).hexdigest() != model_hash:
        raise ValueError("Face model checksum mismatch")
    npm = shutil.which("npm.cmd" if platform == "win32" else "npm")
    run(npm, "install", "--no-audit", "--no-fund", "--ignore-scripts", "--prefix", cache,
        # The Intel ffprobe binary is copied, never executed by npm on the ARM host.
        *(["--force"] if intel_mac else []), f"--cpu={arch}", f"{probe_package}@{probe_version}")
    if platform == "linux":
        # MediaPipe links against EGL and GLES even when using CPU inference.
        libs = folder / "lib"
        libs.mkdir()
        for name in ("libEGL.so.1", "libGLESv2.so.2", "libGLdispatch.so.0"):
            shutil.copyfile(Path("/usr/lib/x86_64-linux-gnu") / name, libs / name)
        shutil.copyfile("/usr/share/doc/libglvnd0/copyright", libs / "COPYRIGHT")
    shutil.copyfile(cache / "node_modules" / probe_package / probe, folder / probe)
    (folder / probe).chmod(0o755)
    (folder / "SOURCES.txt").write_text(
        f"Python {python_version} via python-build-standalone\n{model_url}\n{probe_package}@{probe_version} (GPL-3.0)\n"
        + "\n".join(packages), encoding="utf8")


key = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()[:16]
built = cache / key
if not built.exists():
    with tempfile.TemporaryDirectory(dir=cache) as temp:
        stage = Path(temp) / "runtime"
        stage.mkdir()
        prepare(stage)
        stage.rename(built)
skip = shutil.ignore_patterns("__pycache__", "*.pyc")
if target.name.endswith(".tar.gz"):
    # The desktop app downloads this archive on first use (scripts/video-runtime.cjs).
    def keep(info):
        name = Path(info.name).name
        return None if name == "__pycache__" or name.endswith(".pyc") else info
    target.parent.mkdir(parents=True, exist_ok=True)
    with tarfile.open(target, "w:gz", compresslevel=6) as archive:
        for child in sorted(built.iterdir()):
            archive.add(child, arcname=child.name, filter=keep)
else:
    shutil.copytree(built, target, symlinks=True, ignore=skip)
