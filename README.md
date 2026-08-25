# AI Job Application Autofill - Chrome Extension

## Development

### Generate Icons
```
npm install
node generate-icons.js
```

### Load Extension
1. Open Chrome and go to `chrome://extensions/`
2. Enable "Developer mode" (top right toggle)
3. Click "Load unpacked"
4. Select the `AI_autofill` directory
5. The extension icon should appear in your toolbar

### Prerequisites
- **Ollama** must be running locally on `http://localhost:11434`
- Pull the models: `ollama pull deepseek-r1:1.5b` and/or `ollama pull deepseek-r1:8b`

### Usage
1. Click the extension icon → "Open Side Panel"
2. **Profile Tab**: Drop your `profile.md` or PDF resume
3. **GitHub Tab**: Enter your GitHub username and click "Fetch & Analyze"
4. **Projects Tab**: Add local project folders for AI analysis
5. Navigate to any job application page
6. Click "Start Autofill" from the popup
7. Review each field in the side panel (✓ approve / ✗ reject / ✏️ edit)
8. Run the Audit tab to verify all gathered data

### File Structure
```
AI_autofill/
├── manifest.json              # Extension configuration
├── background/
│   └── service-worker.js      # Central orchestrator
├── content/
│   ├── content.js             # Form detection & filling
│   └── content.css            # Field highlight styles
├── sidepanel/
│   ├── sidepanel.html         # Main persistent UI
│   ├── sidepanel.js           # Side panel logic
│   └── sidepanel.css          # Dark theme styling
├── popup/
│   ├── popup.html             # Toast notifications
│   ├── popup.js               # Quick status & actions
│   └── popup.css              # Popup styling
├── options/
│   ├── options.html           # Settings page
│   ├── options.js             # Settings logic
│   └── options.css            # Settings styling
├── lib/
│   ├── ollama-client.js       # Ollama API client
│   ├── github-client.js       # GitHub API wrapper
│   ├── md-parser.js           # Markdown parser
│   ├── pdf-parser.js          # PDF text extraction
│   ├── memory-manager.js      # Dual-memory system
│   ├── temp-session.js        # Autofill session manager
│   ├── field-detector.js      # Generic field detection
│   ├── context-builder.js     # LLM context assembly
│   ├── ai-summarizer.js       # AI research summarizer
│   ├── audit-engine.js        # Dual-mode auditor
│   ├── pdf.mjs                # PDF.js library
│   └── pdf.worker.mjs         # PDF.js worker
└── icons/
    ├── icon.svg               # Source icon
    ├── icon16.png             # 16x16 icon
    ├── icon48.png             # 48x48 icon
    └── icon128.png            # 128x128 icon
```
