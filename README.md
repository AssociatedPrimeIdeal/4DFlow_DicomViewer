<div align="center">

<img src="assets/penguin.png" alt="Penguin with a magnifying glass" width="96">

# 4D Flow Viewer

Explore 4D flow MRI, trace streamlines and measure flow in your browser.

**[Try it online](https://associatedprimeideal.github.io/4DFlow_DicomViewer/)**

<a href="https://associatedprimeideal.github.io/4DFlow_DicomViewer/4D-Flow-Viewer.mp4"><img src="assets/cover.png" alt="Watch the 10-second 4D Flow Viewer demo" width="680"></a>

</div>

## Getting started

Drop **one or more DICOM folders** or **one H5 file** into the viewer. Check the suggested series and signs in **Orientation**.

- **4D Flow** — 2D and 3D streamlines are on by default. Drag to rotate, press Space to play and switch between Native, TRA, COR and SAG.
- **Measurements** — Move the cyan center and drag an orange tip to tilt the plane. Draw one contour and review the tracked phases. Export flow rate, net flow, peak flow and peak velocity as CSV.

Click to position. Scroll to change slices. Use Ctrl + scroll to zoom, Shift + drag to pan and middle drag to adjust window and level.

Files stay on your device. For research use only.

## Local setup

Clone the repository with Git. From its root, run these commands with Node.js 22 or later and Python 3.

```sh
git submodule update --init
node build.cjs
python -m http.server 8080 --bind 127.0.0.1 --directory web
```

Open [localhost:8080](http://127.0.0.1:8080/). The viewer processes DICOM and H5 files in your browser.

## License

[MIT](LICENSE)
