document.addEventListener('DOMContentLoaded', () => {
  // Initialization
  initTabs();
  checkOllamaStatus();
  initProfileTab();
  initMemoryTab();
  initGitHubTab();
  initProjectsTab();
  initAuditTab();
  initAutofillSession();
  initJobTab();
});

// Global Toast Banner Helper
function showToast(message, type = 'info', duration = 4000) {
  const banner = document.getElementById('toast-banner');
  const icon = document.getElementById('toast-icon');
  const text = document.getElementById('toast-text');
  if (!banner || !text) return;

  banner.className = `toast-banner ${type}`;
  text.textContent = message;

  if (type === 'success') icon.textContent = '✅';
  else if (type === 'error') icon.textContent = '❌';
  else if (type === 'warning') icon.textContent = '⚠️';
  else icon.textContent = 'ℹ️';

  banner.classList.remove('hidden');

  clearTimeout(window.toastTimer);
  window.toastTimer = setTimeout(() => {
    banner.classList.add('hidden');
  }, duration);
}

// --- Tab Management ---
function initTabs() {
  const tabs = document.querySelectorAll('.tab-btn');
  const contents = document.querySelectorAll('.tab-content');

  const savedTab = sessionStorage.getItem('activeTab') || 'profile';

  const activateTab = (tabId) => {
    tabs.forEach(t => t.classList.remove('active'));
    contents.forEach(c => c.classList.remove('active'));

    const activeBtn = document.querySelector(`.tab-btn[data-tab="${tabId}"]`);
    const activeContent = document.getElementById(`tab-${tabId}`);

    if (activeBtn) activeBtn.classList.add('active');
    if (activeContent) activeContent.classList.add('active');

    sessionStorage.setItem('activeTab', tabId);

    // Tab specific load actions
    if (tabId === 'memory') loadMemory();
  };

  activateTab(savedTab);

  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      activateTab(tab.dataset.tab);
    });
  });

  // Accordion Logic
  document.querySelectorAll('.accordion-header').forEach(header => {
    header.addEventListener('click', () => {
      const content = header.nextElementSibling;
      content.classList.toggle('open');
      const chevron = header.querySelector('.chevron');
      if (chevron) chevron.textContent = content.classList.contains('open') ? '▲' : '▼';
    });
  });
}

// --- Ollama Status ---
function checkOllamaStatus() {
  const statusDot = document.getElementById('ollama-status');
  if (!statusDot) return;
  chrome.runtime.sendMessage({ action: 'CHECK_OLLAMA' }, (response) => {
    if (chrome.runtime.lastError) {
      statusDot.classList.remove('connected');
    } else if (response && (response.connected || response.available)) {
      statusDot.classList.add('connected');
    } else {
      statusDot.classList.remove('connected');
    }
  });
}

// --- Profile Tab (MD & PDF handling with live progress) ---
function initProfileTab() {
  const dropZone = document.getElementById('profile-drop-zone');
  const fileInput = document.getElementById('profile-file-input');
  const btnPicker = document.getElementById('btn-file-picker');
  const textarea = document.getElementById('profile-content');
  const btnExport = document.getElementById('btn-export-profile');

  const progressCard = document.getElementById('profile-progress-card');
  const statusTitle = document.getElementById('profile-status-title');
  const statusDetail = document.getElementById('profile-status-detail');
  const progressBar = document.getElementById('profile-progress-bar');

  let debounceTimer;

  // Load initial profile
  chrome.runtime.sendMessage({ action: 'LOAD_PROFILE' });

  // Drag and Drop
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
  });
  dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('dragover');
  });
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    if (e.dataTransfer.files.length) {
      handleProfileFile(e.dataTransfer.files[0]);
    }
  });

  btnPicker.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    if (e.target.files.length) {
      handleProfileFile(e.target.files[0]);
    }
  });

  const btnSave = document.getElementById('btn-save-profile');
  if (btnSave) {
    btnSave.addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: 'SAVE_PROFILE', content: textarea.value });
      showToast('Profile saved & synced to Memory!', 'success');
    });
  }

  textarea.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      chrome.runtime.sendMessage({ action: 'SAVE_PROFILE', content: textarea.value });
      showToast('Profile saved!', 'info', 2000);
    }, 600);
  });

  btnExport.addEventListener('click', () => {
    // Force save to memory before export
    chrome.runtime.sendMessage({ action: 'SAVE_PROFILE', content: textarea.value });
    const blob = new Blob([textarea.value], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'profile.md';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Saved to memory & exported profile.md!', 'success');
  });

  async function handleProfileFile(file) {
    if (file.name.endsWith('.md')) {
      progressCard.classList.remove('hidden');
      statusTitle.textContent = `Reading ${file.name}...`;
      statusDetail.textContent = 'Parsing Markdown text...';
      progressBar.style.width = '50%';

      const reader = new FileReader();
      reader.onload = (e) => {
        textarea.value = e.target.result;
        chrome.runtime.sendMessage({ action: 'SAVE_PROFILE', content: textarea.value });
        progressBar.style.width = '100%';
        statusTitle.textContent = '✅ Profile Loaded!';
        statusDetail.textContent = `Successfully loaded ${file.name}`;
        showToast(`Loaded ${file.name} into Memory!`, 'success');
        setTimeout(() => progressCard.classList.add('hidden'), 1500);
      };
      reader.readAsText(file);
    } else if (file.name.endsWith('.pdf')) {
      await processPDFFile(file);
    } else {
      showToast('Please upload a .md or .pdf file', 'warning');
    }
  }

  async function processPDFFile(file) {
    progressCard.classList.remove('hidden');
    statusTitle.textContent = `Reading ${file.name}...`;
    statusDetail.textContent = 'Reading PDF binary buffer...';
    progressBar.style.width = '15%';

    try {
      const arrayBuffer = await file.arrayBuffer();
      statusDetail.textContent = 'Loading PDF.js extraction engine...';
      progressBar.style.width = '35%';

      // Dynamically import PDF.js module
      const pdfjsLib = await import(chrome.runtime.getURL('lib/pdf.mjs'));
      pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('lib/pdf.worker.mjs');

      statusDetail.textContent = 'Extracting PDF pages & text...';
      progressBar.style.width = '55%';

      const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
      const pdf = await loadingTask.promise;
      const numPages = pdf.numPages;
      let extractedMarkdown = `# ${file.name.replace(/\.pdf$/i, '')}\n\n`;

      for (let i = 1; i <= numPages; i++) {
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();
        const pageText = textContent.items.map(item => item.str).join(' ');
        extractedMarkdown += `## Page ${i}\n\n${pageText}\n\n`;

        const pct = 55 + Math.round((i / numPages) * 35);
        statusDetail.textContent = `Extracted page ${i} of ${numPages}...`;
        progressBar.style.width = `${pct}%`;
      }

      statusDetail.textContent = 'Saving extracted profile to memory...';
      progressBar.style.width = '95%';

      textarea.value = extractedMarkdown.trim();
      chrome.runtime.sendMessage({ action: 'SAVE_PROFILE', content: textarea.value });

      progressBar.style.width = '100%';
      statusTitle.textContent = '✅ PDF Resume Processed!';
      const wordCount = extractedMarkdown.split(/\s+/).length;
      statusDetail.textContent = `Extracted ${wordCount} words from ${numPages} page(s).`;
      showToast(`Extracted & saved resume from ${file.name} to Memory!`, 'success');

      setTimeout(() => progressCard.classList.add('hidden'), 2500);
    } catch (err) {
      console.error('PDF parsing error:', err);
      statusTitle.textContent = '❌ Failed to Parse PDF';
      statusDetail.textContent = err.message || 'Error processing PDF file';
      showToast(`Failed to parse ${file.name}`, 'error');
    }
  }
}

// --- AI Memory Tab ---
function initMemoryTab() {
  document.getElementById('btn-refresh-all').addEventListener('click', () => {
    showToast('Clearing AI Memory cache...', 'info');
    chrome.runtime.sendMessage({ action: 'FORCE_REFRESH', entryType: 'all' });
  });

  document.getElementById('btn-export-memory').addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: 'EXPORT_MEMORY' }, (response) => {
      const profile = response?.profile || document.getElementById('profile-content')?.value || '';
      const memory = response?.memory || '# AI Memory\n';
      const fullContent = `# DUAL MEMORY EXPORT\n\n## 📄 User Profile (profile.md)\n${profile}\n\n${memory}`;
      const blob = new Blob([fullContent], { type: 'text/markdown' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'full_ai_memory.md';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Exported full_ai_memory.md', 'success');
    });
  });
}

function loadMemory() {
  chrome.runtime.sendMessage({ action: 'LOAD_PROFILE' });
  chrome.runtime.sendMessage({ action: 'LOAD_MEMORY' });
}

function renderMemoryContent(memoryText) {
  const stats = document.getElementById('memory-stats');
  const userProfContainer = document.getElementById('memory-user-profile');
  const ghContainer = document.getElementById('memory-github');
  const localContainer = document.getElementById('memory-local');
  const auditContainer = document.getElementById('memory-audit');

  const profileText = document.getElementById('profile-content')?.value || '';
  const totalBytes = new Blob([memoryText + profileText]).size;
  const kbSize = (totalBytes / 1024).toFixed(1);
  stats.textContent = `Memory Size: ${kbSize} KB | Synced: ${new Date().toLocaleTimeString()}`;

  if (userProfContainer) {
    userProfContainer.innerHTML = profileText
      ? `<pre style="padding:12px;font-size:0.78rem;white-space:pre-wrap;color:var(--text-secondary);font-family:inherit;">${escapeHtml(profileText)}</pre>`
      : '<div style="padding:12px;color:var(--text-secondary);">No user profile saved yet. Add a profile in the Profile tab.</div>';
  }

  if (ghContainer) {
    const ghMatch = memoryText.match(/## GitHub Projects[\s\S]*?(?=## Local Projects|## Audit Findings|$)/i);
    ghContainer.innerHTML = ghMatch && ghMatch[0]
      ? `<pre style="padding:12px;font-size:0.78rem;white-space:pre-wrap;color:var(--text-secondary);font-family:inherit;">${escapeHtml(ghMatch[0])}</pre>`
      : '<div style="padding:12px;color:var(--text-secondary);">No GitHub repos cached yet. Use the GitHub tab to fetch repos.</div>';
  }

  if (localContainer) {
    const localMatch = memoryText.match(/## Local Projects[\s\S]*?(?=## Audit Findings|$)/i);
    localContainer.innerHTML = localMatch && localMatch[0]
      ? `<pre style="padding:12px;font-size:0.78rem;white-space:pre-wrap;color:var(--text-secondary);font-family:inherit;">${escapeHtml(localMatch[0])}</pre>`
      : '<div style="padding:12px;color:var(--text-secondary);">No local projects scanned yet. Use the Projects tab to add local folders.</div>';
  }

  if (auditContainer) {
    const auditMatch = memoryText.match(/## Audit Findings[\s\S]*/i);
    auditContainer.innerHTML = auditMatch && auditMatch[0]
      ? `<pre style="padding:12px;font-size:0.78rem;white-space:pre-wrap;color:var(--text-secondary);font-family:inherit;">${escapeHtml(auditMatch[0])}</pre>`
      : '<div style="padding:12px;color:var(--text-secondary);">No audit findings log yet.</div>';
  }
}

// --- GitHub Tab ---
function initGitHubTab() {
  const userIn = document.getElementById('github-username');
  const tokenIn = document.getElementById('github-token');
  const btnSave = document.getElementById('btn-save-github');
  const btnFetch = document.getElementById('btn-fetch-github');
  const progContainer = document.getElementById('github-progress-container');
  const progBar = document.getElementById('github-progress');
  const statusTitle = document.getElementById('github-status-title');
  const statusDetail = document.getElementById('github-status-detail');
  const repoContainer = document.getElementById('github-repos-container');

  chrome.storage.local.get(['gh_user', 'gh_token'], (res) => {
    if (res.gh_user) userIn.value = res.gh_user;
    if (res.gh_token) tokenIn.value = res.gh_token;
  });

  btnSave.addEventListener('click', () => {
    chrome.storage.local.set({
      gh_user: userIn.value.trim(),
      gh_token: tokenIn.value.trim()
    });
    showToast('Saved GitHub credentials!', 'success');
  });

  btnFetch.addEventListener('click', () => {
    const username = userIn.value.trim();
    if (!username) {
      showToast('Please enter a GitHub username', 'warning');
      return;
    }

    progContainer.classList.remove('hidden');
    statusTitle.textContent = `Fetching repos for @${username}...`;
    statusDetail.textContent = 'Connecting to GitHub API...';
    progBar.style.width = '10%';
    repoContainer.innerHTML = '';
    btnFetch.disabled = true;

    chrome.runtime.sendMessage({
      action: 'FETCH_GITHUB',
      username,
      token: tokenIn.value.trim()
    });
    showToast(`Started GitHub fetch for @${username}...`, 'info');
  });
}

// --- Projects Tab (Local Folders — recursive scanning) ---
function initProjectsTab() {
  const btnAdd = document.getElementById('btn-add-project');
  const progContainer = document.getElementById('projects-progress-container');
  const statusTitle = document.getElementById('projects-status-title');
  const statusDetail = document.getElementById('projects-status-detail');
  const progressBar = document.getElementById('projects-progress');
  const container = document.getElementById('projects-container');

  btnAdd.addEventListener('click', async () => {
    if (!window.showDirectoryPicker) {
      showToast('Directory picker API is not supported in this browser environment.', 'error');
      return;
    }

    try {
      const dirHandle = await window.showDirectoryPicker();
      progContainer.classList.remove('hidden');
      statusTitle.textContent = `Scanning: ${dirHandle.name}`;
      statusDetail.textContent = 'Detecting project structure...';
      progressBar.style.width = '10%';

      // Detect if this is a single project or a parent with sub-projects
      const topEntries = [];
      const subDirs = [];
      for await (const entry of dirHandle.values()) {
        topEntries.push(entry);
        if (entry.kind === 'directory') {
          subDirs.push(entry);
        }
      }

      // Check if top-level looks like a project itself (has package.json, README, etc.)
      const topLevelProjectFiles = topEntries
        .filter(e => e.kind === 'file')
        .map(e => e.name.toLowerCase());

      const isTopLevelProject = topLevelProjectFiles.some(f =>
        ['package.json', 'cargo.toml', 'go.mod', 'requirements.txt', 'pom.xml',
         'build.gradle', 'cmakeLists.txt', 'setup.py', 'pyproject.toml',
         'gemfile', 'makefile', '.sln'].includes(f)
      );

      let projectsToScan = [];

      if (isTopLevelProject) {
        // This folder IS a project — scan it directly
        projectsToScan.push({ handle: dirHandle, name: dirHandle.name });
      } else if (subDirs.length > 0) {
        // This is a parent folder — scan each subfolder as a separate project
        for (const sd of subDirs) {
          if (!sd.name.startsWith('.') && sd.name !== 'node_modules') {
            projectsToScan.push({ handle: sd, name: sd.name });
          }
        }
      } else {
        // No sub-dirs and no project markers — scan it as-is
        projectsToScan.push({ handle: dirHandle, name: dirHandle.name });
      }

      const totalProjects = projectsToScan.length;
      statusDetail.textContent = `Found ${totalProjects} project(s) to scan...`;
      progressBar.style.width = '20%';

      for (let i = 0; i < projectsToScan.length; i++) {
        const proj = projectsToScan[i];
        const pct = 20 + Math.round(((i + 1) / totalProjects) * 60);
        progressBar.style.width = `${pct}%`;
        statusTitle.textContent = `Scanning: ${proj.name} (${i + 1}/${totalProjects})`;
        statusDetail.textContent = `Reading files in ${proj.name}...`;

        const projectData = await extractProjectData(proj.handle, proj.name);

        statusDetail.textContent = `Sending ${proj.name} to Ollama for AI summarization...`;
        chrome.runtime.sendMessage({ action: 'SCAN_LOCAL', projectData });
      }

      progressBar.style.width = '95%';
      statusTitle.textContent = `✅ Scanned ${totalProjects} project(s)!`;
      statusDetail.textContent = 'AI summaries are being generated in the background...';
      showToast(`Queued ${totalProjects} project(s) for AI summarization!`, 'success');
      setTimeout(() => progContainer.classList.add('hidden'), 2500);
    } catch (err) {
      if (err.name !== 'AbortError') {
        console.error('Folder picker error:', err);
        showToast(`Folder selection error: ${err.message}`, 'error');
        progContainer.classList.add('hidden');
      }
    }
  });

  async function extractProjectData(dirHandle, name) {
    const data = { name, files: [], readmeContent: '', dependencies: null, sourceCode: '' };
    
    // Extensions we want to actually read for code review
    const CODE_EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '.py', '.java', '.c', '.cpp', '.h', '.hpp', '.cs', '.go', '.rs', '.php', '.rb', '.html', '.css'];
    
    let totalCodeChars = 0;
    const MAX_CODE_CHARS = 40000; // ~10k tokens max to avoid context explosion

    try {
      for await (const entry of dirHandle.values()) {
        if (entry.kind === 'file') {
          data.files.push(entry.name);
          const lowerName = entry.name.toLowerCase();

          if (lowerName === 'readme.md' || lowerName === 'readme.txt' || lowerName === 'readme') {
            try {
              const file = await entry.getFile();
              data.readmeContent = await file.text();
            } catch (e) {}
          } else if (lowerName === 'package.json') {
            try {
              const file = await entry.getFile();
              const text = await file.text();
              const pkg = JSON.parse(text);
              data.dependencies = {
                ...(pkg.dependencies || {}),
                ...(pkg.devDependencies || {})
              };
            } catch (e) {}
          } else if (totalCodeChars < MAX_CODE_CHARS) {
            // Check if it's a code file
            const isCodeFile = CODE_EXTENSIONS.some(ext => lowerName.endsWith(ext));
            // Skip minified or giant files
            if (isCodeFile && !lowerName.includes('.min.') && !lowerName.includes('-min.')) {
              try {
                const file = await entry.getFile();
                // Only read if it's smaller than 50KB to avoid massive files freezing the UI
                if (file.size < 50000) {
                  const text = await file.text();
                  if (text && text.trim().length > 0) {
                    const snippet = `\n--- File: ${entry.name} ---\n${text.substring(0, 5000)}\n`;
                    if (totalCodeChars + snippet.length <= MAX_CODE_CHARS) {
                      data.sourceCode += snippet;
                      totalCodeChars += snippet.length;
                    }
                  }
                }
              } catch (e) {}
            }
          }
        }
      }
    } catch (e) {
      console.warn(`Error reading directory ${name}:`, e);
    }
    return data;
  }
}

// --- Audit Tab ---
function initAuditTab() {
  const btnAudit = document.getElementById('btn-run-audit');
  const progContainer = document.getElementById('audit-progress-container');
  const statusTitle = document.getElementById('audit-status-title');
  const statusDetail = document.getElementById('audit-status-detail');
  const progressBar = document.getElementById('audit-progress');

  btnAudit.addEventListener('click', () => {
    progContainer.classList.remove('hidden');
    statusTitle.textContent = 'Running Full Audit...';
    statusDetail.textContent = 'Cross-referencing claims against GitHub repos & local projects...';
    progressBar.style.width = '30%';
    btnAudit.disabled = true;

    chrome.runtime.sendMessage({ action: 'RUN_AUDIT' });
    showToast('Started audit verification...', 'info');
  });
}



function initAutofillSession() {
  const sessionEl = document.getElementById('autofill-session');
  const container = document.getElementById('field-cards-container');
  const progBar = document.getElementById('session-progress');
  const statusText = document.getElementById('session-status-text');

  const btnApproveAll = document.getElementById('btn-approve-all');
  const btnCancel = document.getElementById('btn-cancel-session');
  const btnStartSidepanel = document.getElementById('btn-start-autofill-sidepanel');

  let fields = {};
  let currentSessionId = null;
  let totalFields = 0;
  let filledFields = 0;

  if (btnStartSidepanel) {
    btnStartSidepanel.addEventListener('click', async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab) {
        chrome.runtime.sendMessage({ action: 'START_AUTOFILL', tabId: tab.id });
        btnStartSidepanel.textContent = '⏳ Scanning...';
        setTimeout(() => { btnStartSidepanel.textContent = '🚀 Start Autofill on Current Page'; }, 3000);
      }
    });
  }

  btnCancel.addEventListener('click', () => {
    sessionEl.classList.add('hidden');
    const emptyState = document.getElementById('autofill-empty-state');
    if (emptyState) emptyState.classList.remove('hidden');
    fields = {};
    currentSessionId = null;
    container.innerHTML = '';
    showToast('Autofill session cancelled', 'info');
  });

  btnApproveAll.addEventListener('click', () => {
    let approvedCount = 0;
    Object.keys(fields).forEach(fieldId => {
      const item = fields[fieldId];
      if (item.auditStatus === 'verified' && !item.committed) {
        const val = item.element.querySelector('.field-value').value;
        chrome.runtime.sendMessage({ action: 'APPROVE_FIELD', sessionId: currentSessionId, fieldId, value: val });
        markFieldStatus(item.element, 'approved');
        item.committed = true;
        approvedCount++;
      }
    });
    if (approvedCount > 0) {
      showToast(`Approved ${approvedCount} verified field(s)!`, 'success');
    } else {
      showToast('No uncommitted verified fields to approve', 'warning');
    }
  });

  // Global Message Router for Background → Side Panel Messages
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'OLLAMA_STATUS') {
      const statusDot = document.getElementById('ollama-status');
      if (statusDot) {
        if (msg.available || msg.connected) {
          statusDot.classList.add('connected');
        } else {
          statusDot.classList.remove('connected');
        }
      }
    }

    if (msg.action === 'PROFILE_LOADED') {
      const textarea = document.getElementById('profile-content');
      if (textarea && msg.content) {
        textarea.value = msg.content;
      }
    }

    if (msg.action === 'MEMORY_LOADED') {
      renderMemoryContent(msg.content);
    }

    if (msg.action === 'SESSION_STARTED') {
      const emptyState = document.getElementById('autofill-empty-state');
      if (emptyState) emptyState.classList.add('hidden');

      const autofillTabBtn = document.querySelector('.tab-btn[data-tab="autofill"]');
      if (autofillTabBtn && !autofillTabBtn.classList.contains('active')) {
        autofillTabBtn.click();
      }

      sessionEl.classList.remove('hidden');
      currentSessionId = msg.session.sessionId;
      totalFields = msg.session.fields.length;
      filledFields = 0;
      
      container.innerHTML = '';
      fields = {};
      
      msg.session.fields.forEach(f => {
        createFieldCard(f, msg.session.sessionId);
      });
      
      updateProgress();
    }

    if (msg.action === 'FIELD_READY') {
      const emptyState = document.getElementById('autofill-empty-state');
      if (emptyState) emptyState.classList.add('hidden');

      const autofillTabBtn = document.querySelector('.tab-btn[data-tab="autofill"]');
      if (autofillTabBtn && !autofillTabBtn.classList.contains('active')) {
        autofillTabBtn.click();
      }

      sessionEl.classList.remove('hidden');
      currentSessionId = msg.sessionId;

      const f = msg.field;
      if (f && !fields[f.fieldId]) {
        totalFields++;
        createFieldCard(f, msg.sessionId);
      } else if (f && fields[f.fieldId]) {
        const cardVal = fields[f.fieldId].element.querySelector('.field-value');
        if (cardVal && f.generatedValue) {
          cardVal.value = f.generatedValue;
          // Dynamically adjust height for long content
          cardVal.style.height = 'auto';
          cardVal.style.height = Math.min(cardVal.scrollHeight, 400) + 'px';
        }
      }
      filledFields++;
      updateProgress();
    }

    if (msg.action === 'AUDIT_READY') {
      const item = fields[msg.fieldId];
      if (item) {
        item.auditStatus = msg.auditStatus;
        item.element.dataset.status = msg.auditStatus;
        const badge = item.element.querySelector('.audit-badge');
        const note = item.element.querySelector('.field-audit-note');
        if (badge) badge.textContent = msg.auditStatus;
        if (note) note.textContent = msg.auditNote || '';
      }
    }

    if (msg.action === 'FIELD_COMMITTED') {
      const item = fields[msg.fieldId];
      if (item) {
        item.committed = true;
        markFieldStatus(item.element, 'approved');
      }
    }

    if (msg.action === 'GITHUB_PROGRESS') {
      const pContainer = document.getElementById('github-progress-container');
      const pBar = document.getElementById('github-progress');
      const title = document.getElementById('github-status-title');
      const detail = document.getElementById('github-status-detail');

      if (pContainer) pContainer.classList.remove('hidden');
      const pct = Math.round((msg.current / msg.total) * 100);
      if (pBar) pBar.style.width = `${pct}%`;
      if (title) title.textContent = `Analyzing repo ${msg.current} of ${msg.total}...`;
      if (detail) detail.textContent = `Summarizing repository: ${msg.repoName || ''}`;
    }

    if (msg.action === 'GITHUB_COMPLETE') {
      const pContainer = document.getElementById('github-progress-container');
      const rContainer = document.getElementById('github-repos-container');
      const btnFetch = document.getElementById('btn-fetch-github');

      if (btnFetch) btnFetch.disabled = false;
      if (pContainer) {
        const pBar = document.getElementById('github-progress');
        if (pBar) pBar.style.width = '100%';
        setTimeout(() => pContainer.classList.add('hidden'), 1500);
      }

      if (rContainer && msg.repos) {
        rContainer.innerHTML = msg.repos.map(r => `
          <div class="glass-card">
            <h4><a href="${r.url || '#'}" target="_blank" style="color:var(--accent-cyan);text-decoration:none;">${r.name}</a></h4>
            <p style="font-size:0.8rem;color:var(--text-secondary);margin:4px 0;">${r.description || 'No description'}</p>
            <div style="font-size:0.75rem;color:var(--accent-purple);">${r.language ? `Primary: ${r.language}` : ''}</div>
          </div>
        `).join('');
      }
      showToast(`GitHub fetch complete! Analyzed ${msg.repos ? msg.repos.length : 0} repos.`, 'success');
    }

    if (msg.action === 'SCAN_PROGRESS') {
      const pContainer = document.getElementById('projects-progress-container');
      const title = document.getElementById('projects-status-title');
      const detail = document.getElementById('projects-status-detail');
      const pBar = document.getElementById('projects-progress');

      if (pContainer) pContainer.classList.remove('hidden');

      const stepIcons = {
        'hashing': '🔍',
        'ai_summarizing': '🤖',
        'saving': '💾',
        'cached': '⚡'
      };
      const icon = stepIcons[msg.step] || '⏳';

      if (title) title.textContent = `${icon} ${msg.projectName}`;
      if (detail) detail.textContent = msg.detail || '';

      if (pBar) {
        if (msg.step === 'hashing') pBar.style.width = '30%';
        else if (msg.step === 'ai_summarizing') pBar.style.width = '50%';
        else if (msg.step === 'saving') pBar.style.width = '85%';
        else if (msg.step === 'cached') pBar.style.width = '100%';
      }
    }

    if (msg.action === 'SCAN_COMPLETE') {
      const pContainer = document.getElementById('projects-progress-container');
      const projContainer = document.getElementById('projects-container');

      if (pContainer) {
        const pBar = document.getElementById('projects-progress');
        const title = document.getElementById('projects-status-title');
        if (pBar) pBar.style.width = '100%';
        if (title) title.textContent = `✅ ${msg.project ? msg.project.name : 'Project'} done!`;
        setTimeout(() => pContainer.classList.add('hidden'), 2000);
      }

      if (projContainer && msg.project) {
        const card = document.createElement('div');
        card.className = 'glass-card';
        const fileCount = msg.project.files ? msg.project.files.length : 0;
        const hasReadme = msg.project.readmeContent ? '✅ README' : '❌ No README';
        const hasDeps = msg.project.dependencies ? '✅ Dependencies' : '';
        card.innerHTML = `
          <h4>📁 ${escapeHtml(msg.project.name)}</h4>
          <p style="font-size:0.8rem;color:var(--text-secondary);margin:4px 0;">${fileCount} files detected | ${hasReadme}${hasDeps ? ' | ' + hasDeps : ''}</p>
          <p style="font-size:0.75rem;color:var(--accent-cyan);">AI summary saved to memory ✓</p>
        `;
        projContainer.appendChild(card);
      }
      showToast(`✅ ${msg.project ? msg.project.name : 'Project'} analyzed & saved to AI Memory!`, 'success');
    }

    if (msg.action === 'AUDIT_COMPLETE') {
      const btnAudit = document.getElementById('btn-run-audit');
      const pContainer = document.getElementById('audit-progress-container');

      if (btnAudit) {
        btnAudit.textContent = 'Run Full Audit';
        btnAudit.disabled = false;
      }
      if (pContainer) {
        const pBar = document.getElementById('audit-progress');
        if (pBar) pBar.style.width = '100%';
        setTimeout(() => pContainer.classList.add('hidden'), 1500);
      }

      const factualEl = document.getElementById('audit-factual');
      const exagEl = document.getElementById('audit-exaggeration');

      if (factualEl && exagEl) {
        const findings = msg.findings || [];
        const verified = findings.filter(f => f.status === 'verified' || !f.status);
        const warnings = findings.filter(f => f.status === 'warning' || f.status === 'error');

        factualEl.innerHTML = verified.length > 0
          ? verified.map(f => `<div class="glass-card"><p>✅ ${escapeHtml(f.claim || f.note || JSON.stringify(f))}</p></div>`).join('')
          : '<div class="glass-card"><p>✅ All claims cross-referenced with GitHub & local files.</p></div>';

        exagEl.innerHTML = warnings.length > 0
          ? warnings.map(f => `<div class="glass-card" style="border-left:3px solid var(--warning-amber);"><p>⚠️ ${escapeHtml(f.claim || f.note || JSON.stringify(f))}</p></div>`).join('')
          : '<div class="glass-card"><p>✅ No exaggerations detected.</p></div>';
      }
      showToast('Full Audit complete!', 'success');
    }

    if (msg.action === 'ERROR') {
      showToast(msg.message || 'An error occurred', 'error');
    }
  });

  function createFieldCard(f, sessionId) {
    const fieldId = f.fieldId;
    const card = document.createElement('div');
    card.className = 'field-card';
    card.dataset.status = f.auditStatus || 'pending';
    card.innerHTML = `
      <div class="field-header">
        <span>📝 ${escapeHtml(f.label || fieldId)}</span>
        <span class="audit-badge">${f.auditStatus || 'pending'}</span>
      </div>
      <textarea class="field-value" readonly>${escapeHtml(f.generatedValue || '')}</textarea>
      <div class="field-audit-note">${escapeHtml(f.auditNote || (f.generatedValue ? 'Auditing...' : 'Generating AI response...'))}</div>
      <div class="field-actions">
        <button class="btn-approve" title="Approve & Fill Field">✓ Fill</button>
        <button class="btn-reject" title="Skip Field (Don't Fill)">🚫 Skip</button>
        <button class="btn-edit" title="Edit Answer">✏️</button>
        <button class="btn-refine" title="Give Feedback & Refine">💬</button>
        <button class="btn-ignore" title="Invalid Field (Ignore Forever)" style="background:var(--error-red);border:none;margin-left:auto;">🗑️ Ignore</button>
      </div>
      <div class="field-refine-container hidden">
        <input type="text" class="refine-input" placeholder="E.g. Make it shorter, focus on X..." />
        <button class="btn-submit-refine">Submit</button>
      </div>
    `;

    const btnApprove = card.querySelector('.btn-approve');
    const btnReject = card.querySelector('.btn-reject');
    const btnEdit = card.querySelector('.btn-edit');
    const btnRefine = card.querySelector('.btn-refine');
    const btnIgnore = card.querySelector('.btn-ignore');
    const textarea = card.querySelector('.field-value');
    const refineContainer = card.querySelector('.field-refine-container');
    const refineInput = card.querySelector('.refine-input');
    const btnSubmitRefine = card.querySelector('.btn-submit-refine');

    // Auto-resize on initial render if there's text
    if (textarea.value) {
      setTimeout(() => {
        textarea.style.height = 'auto';
        textarea.style.height = Math.min(textarea.scrollHeight, 400) + 'px';
      }, 0);
    }

    btnApprove.addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: 'APPROVE_FIELD', sessionId, fieldId, value: textarea.value });
      markFieldStatus(card, 'approved');
      if (fields[fieldId]) fields[fieldId].committed = true;
      showToast(`Filled field: ${f.label || fieldId}`, 'success');
    });

    btnReject.addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: 'REJECT_FIELD', sessionId, fieldId });
      markFieldStatus(card, 'rejected');
      showToast(`Skipped field: ${f.label || fieldId}`, 'info');
    });

    btnIgnore.addEventListener('click', () => {
      // Send IGNORE message using the field's domSelector
      chrome.runtime.sendMessage({ action: 'IGNORE_FIELD', selector: f.domSelector || fieldId });
      // Remove from UI
      card.remove();
      delete fields[fieldId];
      filledFields = Math.max(0, filledFields - 1);
      totalFields = Math.max(0, totalFields - 1);
      updateProgress();
      showToast(`Field will be ignored in future scans!`, 'info');
    });

    btnEdit.addEventListener('click', () => {
      if (textarea.hasAttribute('readonly')) {
        textarea.removeAttribute('readonly');
        textarea.focus();
        btnEdit.textContent = '💾';
      } else {
        textarea.setAttribute('readonly', 'true');
        btnEdit.textContent = '✏️';
        chrome.runtime.sendMessage({ action: 'EDIT_FIELD', sessionId, fieldId, newValue: textarea.value });
        showToast('Updated field answer & queued re-audit', 'info');
      }
    });

    btnRefine.addEventListener('click', () => {
      refineContainer.classList.toggle('hidden');
      if (!refineContainer.classList.contains('hidden')) {
        refineInput.focus();
      }
    });

    btnSubmitRefine.addEventListener('click', () => {
      const feedback = refineInput.value.trim();
      if (!feedback) return;
      refineContainer.classList.add('hidden');
      card.querySelector('.field-audit-note').textContent = 'Refining answer with feedback...';
      chrome.runtime.sendMessage({ action: 'REFINE_FIELD', sessionId, fieldId, feedback });
    });


    container.appendChild(card);
    fields[fieldId] = { element: card, auditStatus: f.auditStatus || 'pending', committed: false };
  }

  function markFieldStatus(card, statusClass) {
    card.classList.add(statusClass);
    const actions = card.querySelector('.field-actions');
    if (actions) actions.style.display = 'none';
  }

  function updateProgress() {
    progBar.style.width = `${Math.min(100, (filledFields / Math.max(1, totalFields)) * 100)}%`;
    statusText.textContent = `Generated ${filledFields}/${totalFields} field(s)`;
  }
}

// --- Job Context & Targeted Resume Tab ---
function initJobTab() {
  const btnMarkJob = document.getElementById('btn-mark-job');
  const btnSaveJob = document.getElementById('btn-save-job');
  const btnClearJob = document.getElementById('btn-clear-job');
  const jobContextText = document.getElementById('job-context-text');
  const btnGenerateResume = document.getElementById('btn-generate-resume');
  const btnExportResume = document.getElementById('btn-export-resume');
  const generatedResumeText = document.getElementById('generated-resume-text');
  const resumeProgContainer = document.getElementById('resume-progress-container');
  
  // Load existing context
  chrome.storage.local.get(['activeJobContext'], (res) => {
    if (res.activeJobContext) {
      jobContextText.value = res.activeJobContext;
    }
  });

  // Listen for auto-updates from START_AUTOFILL
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.activeJobContext) {
      jobContextText.value = changes.activeJobContext.newValue || '';
    }
  });

  btnMarkJob.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) return;
      
      // Inject fallback if not present, then send EXTRACT_PAGE_TEXT
      chrome.tabs.sendMessage(tab.id, { action: 'PING' }, (response) => {
        if (chrome.runtime.lastError || !response) {
          chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ['content/content.js']
          }).then(() => requestExtraction(tab.id));
        } else {
          requestExtraction(tab.id);
        }
      });
    } catch (e) {
      showToast('Error extracting page text', 'error');
    }
  });

  function requestExtraction(tabId) {
    chrome.tabs.sendMessage(tabId, { action: 'EXTRACT_PAGE_TEXT' }, (res) => {
      if (res && res.text) {
        jobContextText.value = res.text;
        chrome.storage.local.set({ activeJobContext: res.text });
        showToast('Job context extracted and saved!', 'success');
      } else {
        showToast('Could not extract text from page', 'warning');
      }
    });
  }

  btnSaveJob.addEventListener('click', () => {
    chrome.storage.local.set({ activeJobContext: jobContextText.value });
    showToast('Job context manually saved!', 'success');
  });

  btnClearJob.addEventListener('click', () => {
    jobContextText.value = '';
    chrome.storage.local.remove('activeJobContext');
    showToast('Job context cleared', 'info');
  });

  btnGenerateResume.addEventListener('click', () => {
    const jobText = jobContextText.value.trim();
    if (!jobText) {
      showToast('Please extract or paste a job description first', 'warning');
      return;
    }

    resumeProgContainer.classList.remove('hidden');
    generatedResumeText.value = '';
    btnGenerateResume.disabled = true;
    
    chrome.runtime.sendMessage({ action: 'GENERATE_RESUME', jobContext: jobText }, (res) => {
      btnGenerateResume.disabled = false;
      resumeProgContainer.classList.add('hidden');
      if (chrome.runtime.lastError || !res || res.error) {
        showToast(res?.error || chrome.runtime.lastError?.message || 'Error generating resume', 'error');
      } else {
        generatedResumeText.value = res.resume;
        showToast('Targeted resume generated!', 'success');
      }
    });
  });

  btnExportResume.addEventListener('click', () => {
    const text = generatedResumeText.value;
    if (!text) {
      showToast('Nothing to export', 'warning');
      return;
    }
    const blob = new Blob([text], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Targeted_Resume.md';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported Targeted_Resume.md', 'success');
  });
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
