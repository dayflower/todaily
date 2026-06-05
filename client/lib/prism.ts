// Prism grammars passed to the Markdown editor's code-highlighting plugin.
// Importing the language components registers them on the shared Prism object
// as a side effect; we then expose the curated subset the editor highlights.
import Prism from "prismjs";
import "prismjs/components/prism-clike";
import "prismjs/components/prism-javascript";
import "prismjs/components/prism-typescript";
import "prismjs/components/prism-jsx";
import "prismjs/components/prism-tsx";
import "prismjs/components/prism-css";
import "prismjs/components/prism-json";
import "prismjs/components/prism-bash";
import "prismjs/components/prism-python";
import "prismjs/components/prism-markup";

export const PRISM_LANGUAGES = {
  javascript: Prism.languages.javascript,
  typescript: Prism.languages.typescript,
  jsx: Prism.languages.jsx,
  tsx: Prism.languages.tsx,
  css: Prism.languages.css,
  json: Prism.languages.json,
  bash: Prism.languages.bash,
  python: Prism.languages.python,
  markup: Prism.languages.markup,
};
