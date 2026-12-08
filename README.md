# Auto Language Colors 1.3.0

This release improves Reading View handling for list items and paragraphs, and adds stronger English word signals (including words in the reported example).

Build with Node.js:
```bash
npm install
npm run build
```

Replace `main.js`, `manifest.json`, and `styles.css` in `.obsidian/plugins/auto-language-colors/`, then reload the plugin.

Detection remains heuristic and can misclassify mixed-language or short text. The minimum sentence length can be lowered in plugin settings.
