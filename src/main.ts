import { App, Plugin, PluginSettingTab, Setting } from "obsidian";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { franc } from "franc-min";

interface Settings { germanColor: string; englishColor: string; minimumLength: number; }
const DEFAULT: Settings = { germanColor: "#63A9E8", englishColor: "#D6A45E", minimumLength: 24 };
const SENTENCE = /[^.!?。！？]+[.!?。！？]+|[^.!?。！？]+$/gu;

function detect(text: string, minimum: number): "de" | "en" | null {
  const s = text.trim();
  if (s.length < minimum) return null;
  const words = ` ${s.toLowerCase().replace(/[^\p{L}\s]/gu, " ")} `;
  const deWords = ["der","die","das","und","ist","sind","ein","eine","nicht","mit","für","auf","wird","werden","dass","ich","du","wir","sie","aber","auch","bei","von","zu","im","in","den","dem","des","als","oder","man","es","einer","einem","einen","sich","hat","haben","kann","muss","soll"];
  const enWords = ["the","and","is","are","a","an","not","with","for","on","will","that","i","you","we","they","but","also","at","from","to","in","of","as","or","it","this","these","those","be","been","was","were","have","has","which","what","can","should","must","combines","advantages","disadvantages","testing","varying","degrees"];
  const count = (list: string[]) => list.reduce((n, w) => n + (words.match(new RegExp(`\\\\b${w}\\\\b`, "g")) ?? []).length, 0);
  const de = count(deWords), en = count(enWords);
  if (de >= en + 2) return "de";
  if (en >= de + 2) return "en";
  try {
    const code = franc(s, { minLength: 10 });
    if (code === "deu") return "de";
    if (code === "eng") return "en";
  } catch {}
  return null;
}

function rangesFor(text: string, minimum: number) {
  const result: Array<{from:number; to:number; lang:"de"|"en"}> = [];
  SENTENCE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SENTENCE.exec(text)) !== null) {
    const lang = detect(m[0], minimum);
    if (lang) result.push({from:m.index, to:m.index + m[0].length, lang});
  }
  return result;
}

export default class AutoLanguageColors extends Plugin {
  settings: Settings;

  async onload() {
    await this.loadSettings();
    this.addSettingTab(new SettingsTab(this.app, this));

    this.registerMarkdownPostProcessor(el => this.processRendered(el));

    const plugin = this;
    this.registerEditorExtension(ViewPlugin.fromClass(class {
      decorations: DecorationSet;
      constructor(view: EditorView) { this.decorations = this.build(view); }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) this.decorations = this.build(update.view);
      }
      build(view: EditorView): DecorationSet {
        const out: any[] = [];
        const first = view.state.doc.lineAt(view.viewport.from).number;
        const last = view.state.doc.lineAt(view.viewport.to).number;
        let fenced = false;
        for (let n = 1; n <= last; n++) {
          const line = view.state.doc.line(n), t = line.text.trim();
          if (/^(```|~~~)/.test(t)) { fenced = !fenced; continue; }
          if (fenced || n < first || !t || /^(#{1,6}\s*|>\s*|[-*+]\s+|\d+[.)]\s+)/.test(line.text)) continue;
          for (const r of rangesFor(line.text, plugin.settings.minimumLength)) {
            out.push(Decoration.mark({class:`lang-color lang-color-${r.lang}`}).range(line.from+r.from, line.from+r.to));
          }
        }
        return Decoration.set(out, true);
      }
    }, {decorations: v => v.decorations}));
  }

  onunload() {
    document.body.style.removeProperty("--alc-german-color");
    document.body.style.removeProperty("--alc-english-color");
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT, await this.loadData());
    this.applyColors();
  }
  async saveSettings() {
    await this.saveData(this.settings);
    this.applyColors();
    this.app.workspace.trigger("css-change");
  }
  applyColors() {
    document.body.style.setProperty("--alc-german-color", this.settings.germanColor);
    document.body.style.setProperty("--alc-english-color", this.settings.englishColor);
  }

  processRendered(root: HTMLElement) {
    // Process paragraph-like leaf blocks. List items with a nested paragraph are
    // handled by that paragraph; bare list items are handled directly.
    const selector = "p, li, blockquote, td, th, h1, h2, h3, h4, h5, h6";
    const blocks = Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(b => {
      if (b.closest("pre, code, .math, .katex, .frontmatter")) return false;
      if (b.tagName === "LI" && b.querySelector("p")) return false;
      if (b.querySelector(".lang-color")) return false;
      return true;
    });
    if (root.matches(selector) &&
        !root.closest("pre, code, .math, .katex, .frontmatter") &&
        !(root.tagName === "LI" && root.querySelector("p")) &&
        !root.querySelector(".lang-color")) blocks.unshift(root);

    for (const block of blocks) this.processBlock(block);
  }

  processBlock(block: HTMLElement) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
      acceptNode: node => {
        const p = node.parentElement;
        if (!node.nodeValue?.trim() || !p) return NodeFilter.FILTER_REJECT;
        if (p.closest("code, pre, a, .math, .katex, .frontmatter, .lang-color")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const nodes: Array<{node:Text; start:number; end:number; value:string}> = [];
    let all = "", current: Node | null;
    while ((current = walker.nextNode())) {
      const node = current as Text, value = node.nodeValue ?? "";
      nodes.push({node, start:all.length, end:all.length+value.length, value});
      all += value;
    }

    const ranges = rangesFor(all, this.settings.minimumLength);
    if (!ranges.length) return;

    for (const item of nodes.reverse()) {
      const overlaps = ranges.filter(r => r.from < item.end && r.to > item.start);
      if (!overlaps.length || !item.node.parentNode) continue;
      const frag = document.createDocumentFragment();
      let cursor = 0;
      for (const r of overlaps) {
        const a = Math.max(0, r.from-item.start), b = Math.min(item.value.length, r.to-item.start);
        if (a > cursor) frag.append(document.createTextNode(item.value.slice(cursor,a)));
        if (b > a) {
          const span = document.createElement("span");
          span.className = `lang-color lang-color-${r.lang}`;
          span.textContent = item.value.slice(a,b);
          frag.append(span);
        }
        cursor = Math.max(cursor,b);
      }
      if (cursor < item.value.length) frag.append(document.createTextNode(item.value.slice(cursor)));
      item.node.parentNode.replaceChild(frag,item.node);
    }
  }
}

class SettingsTab extends PluginSettingTab {
  plugin: AutoLanguageColors;
  constructor(app:App, plugin:AutoLanguageColors) { super(app,plugin); this.plugin=plugin; }
  display() {
    const c=this.containerEl; c.empty(); c.createEl("h2",{text:"Auto Language Colors"});
    new Setting(c).setName("German color").addText(t=>t.setValue(this.plugin.settings.germanColor).onChange(async v=>{this.plugin.settings.germanColor=v;await this.plugin.saveSettings();}));
    new Setting(c).setName("English color").addText(t=>t.setValue(this.plugin.settings.englishColor).onChange(async v=>{this.plugin.settings.englishColor=v;await this.plugin.saveSettings();}));
    new Setting(c).setName("Minimum sentence length").setDesc("Short sentences are ambiguous; lower this to color shorter sentences.").addSlider(s=>s.setLimits(8,80,1).setValue(this.plugin.settings.minimumLength).setDynamicTooltip().onChange(async v=>{this.plugin.settings.minimumLength=v;await this.plugin.saveSettings();}));
  }
}
