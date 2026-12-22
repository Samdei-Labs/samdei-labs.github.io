# Third-party notices

- Samdei Type Mini v4.0 model graphs, vocabulary, rerank configuration, and word language model are Apache-2.0. Their pinned upstream commit and data attribution are recorded in `public/model/NOTICE`; the corresponding license is `public/model/LICENSE`.
- `onnxruntime-web` 1.31.1 is distributed under the MIT License. The original [LICENSE](https://github.com/microsoft/onnxruntime/blob/v1.31.1/LICENSE) and [ThirdPartyNotices.txt](https://github.com/microsoft/onnxruntime/blob/v1.31.1/ThirdPartyNotices.txt) for the fixed upstream version are retained in `public/ort/` and copied to `dist/ort/` with the redistributable WASM runtime.
- Vite, TypeScript, Vitest, and Apache-2.0 Playwright Core are development-only dependencies and retain their own licenses in `node_modules`.

The browser word-LM prototype uses the JavaScript platform's `Intl.Segmenter` for Khmer token boundaries. It does not copy KhmerCut code or data. This is intentionally disclosed because it can rerank candidates differently from the Python 0.1.5 package, which uses KhmerCut.
