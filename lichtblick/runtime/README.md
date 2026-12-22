# Chrome H.265 runtime bundles

`install-chrome-h265.sh` looks for a bundle named after the target Ubuntu
release and architecture:

```text
runtime/
├── ubuntu-20.04-amd64/
├── ubuntu-22.04-amd64/
└── ubuntu-24.04-amd64/
```

Each bundle contains a private `libva` + Intel `media-driver` stack under
`lib/x86_64-linux-gnu/`. The installer copies the bundles to
`~/.local/share/lichtblick/chrome-h265-runtime` and starts Chrome with
`LD_LIBRARY_PATH`, `LIBVA_DRIVERS_PATH`, and `LIBVA_DRIVER_NAME`; it does not
write libraries into `/usr` or alter the system package database.

## Recommended: install and fetch the matching packages

The normal path does not compile anything. On the target machine, run:

```bash
bash scripts/install-chrome-h265.sh --install
```

The installer detects Ubuntu 20.04, 22.04, or 24.04 and amd64 automatically.
Ubuntu 20.04 and 22.04 use a configurable prebuilt VAAPI backport because the
matching Ubuntu archive packages currently expose VA-API 1.14, while current
Chrome requires at least VA-API 1.17 for its Linux GPU process. Ubuntu 24.04
uses packages from the matching Ubuntu archive. The `.deb` files are
downloaded, checked against the SHA256 values in the package index, and
extracted with `dpkg-deb -x`; `apt`, package installation, and system library
changes are never performed. The default backport repository can be changed
with `LICHTBLICK_MODERN_VAAPI_REPOSITORY`; by default it is the
`savoury1/multimedia` Launchpad package source, which is queried directly and
is never added to the system's apt configuration.

To create a distributable bundle for offline deployment, build it on the Ubuntu
release that will receive it. This does not modify the target machine's system
libraries:

```bash
bash scripts/build-chrome-h265-runtime.sh --output-dir="$PWD/runtime"
```

The package versions, sources, and checksums are recorded in each bundle's
`manifest.txt`; installed files are listed in `SHA256SUMS`.

`install-chrome-h265.sh --install` validates the manifest against the target
Ubuntu release and architecture. If the package contains only another
release's bundle, the installer fetches the matching one with its built-in
download logic; it never silently loads a 20.04/22.04/24.04 mismatch.

## Fallback: source build

`scripts/build-chrome-h265-runtime.sh` remains available only when a package
source is unreachable or a locally patched driver is required. It must be run
on the Ubuntu release that will receive the resulting bundle. It intentionally
does not run `apt`:

```bash
sudo apt update
sudo apt install build-essential git cmake pkg-config autoconf automake libtool \
  libdrm-dev libpciaccess-dev libx11-dev libxext-dev libxfixes-dev
bash scripts/build-chrome-h265-runtime.sh --output-dir="$PWD/runtime"
```

The builder uses libva 2.23.0 so its output also satisfies Chrome's VA-API
1.17 minimum. On GCC 13+, it demotes the known `media-driver 22.3.1`
`alloc-size-larger-than` diagnostic to a warning; other compiler errors remain
fatal.

The VAAPI runtime is display-server independent: X11 and Wayland use the same
DRM/VAAPI bundle while the launcher supplies different Chrome Ozone/GPU
arguments. The bundle contains libva's DRM and X11 backends; Wayland is handled
by Chrome's Ozone path and does not need a separate system-wide Wayland VAAPI
driver. If no matching bundle is present and the network is available, the
installer downloads it automatically; otherwise the launcher falls back to the
system VAAPI stack and reports the failure through `--check`.

For a custom deployment, `LICHTBLICK_H265_RUNTIME_DIR` may point either to
this parent directory or directly to one `ubuntu-*-amd64` bundle.

## Electron development and packaging

`yarn desktop:start` selects the matching Intel bundle before Electron starts,
so the Chromium GPU process inherits the private `libva`/`iHD` loader paths.
`yarn package:ubuntu` copies a verified matching bundle into the packaged
application under `resources/vaapi/` when one is available on the build host;
this bundle is an offline/fast-start fallback, not a build requirement. The deb
`postinst` script downloads the target Ubuntu bundle into the same location when
the package is installed, and the generated `dviz` launcher selects it before
starting the real Electron binary. No separate runtime script is needed when
launching the packaged client.
