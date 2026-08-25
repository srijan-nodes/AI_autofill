// Default settings schema
const DEFAULT_SETTINGS = {
    ollama: {
        host: 'http://localhost:11434',
        defaultModel: 'gemma4-autofill',
        temperature: 0.3
    },
    modelRouting: {
        simple: 'gemma4-autofill',
        complex: 'gemma4-autofill',
        custom: 'gemma4-autofill'
    },
    github: {
        username: '',
        token: ''
    },
    fieldPreferences: {
        workAuthorization: '',
        relocation: '',
        salary: '',
        noticePeriod: '',
        custom: {}
    }
};

let currentSettings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
let saveTimeout = null;
let availableModels = [];

document.addEventListener('DOMContentLoaded', async () => {
    await initSettings();
    attachEventListeners();
    fetchOllamaModels();
});

async function initSettings() {
    const data = await chrome.storage.local.get('settings');
    if (data.settings) {
        // Merge to handle potentially missing keys in old saved settings
        currentSettings = { ...DEFAULT_SETTINGS, ...data.settings };
        // Deep merge for nested objects
        currentSettings.ollama = { ...DEFAULT_SETTINGS.ollama, ...data.settings.ollama };
        currentSettings.modelRouting = { ...DEFAULT_SETTINGS.modelRouting, ...data.settings.modelRouting };
        currentSettings.github = { ...DEFAULT_SETTINGS.github, ...data.settings.github };
        currentSettings.fieldPreferences = { ...DEFAULT_SETTINGS.fieldPreferences, ...data.settings.fieldPreferences };
        if(!currentSettings.fieldPreferences.custom) currentSettings.fieldPreferences.custom = {};
    }
    populateUI();
}

function populateUI() {
    // Ollama
    document.getElementById('ollama-host').value = currentSettings.ollama.host;
    document.getElementById('ollama-model').value = currentSettings.ollama.defaultModel;
    document.getElementById('ollama-temp').value = currentSettings.ollama.temperature;
    document.getElementById('temp-value').textContent = currentSettings.ollama.temperature;

    // Model Routing
    populateModelSelects();

    // GitHub
    document.getElementById('github-user').value = currentSettings.github.username;
    document.getElementById('github-token').value = currentSettings.github.token;

    // Field Preferences
    document.getElementById('pref-workAuth').value = currentSettings.fieldPreferences.workAuthorization;
    document.getElementById('pref-relocation').value = currentSettings.fieldPreferences.relocation;
    document.getElementById('pref-salary').value = currentSettings.fieldPreferences.salary;
    document.getElementById('pref-notice').value = currentSettings.fieldPreferences.noticePeriod;

    // Custom Preferences
    renderCustomPrefs();
}

function populateModelSelects() {
    const selects = ['route-simple', 'route-complex', 'route-custom'];
    const keys = ['simple', 'complex', 'custom'];
    
    // Default fallback options if fetch fails
    let options = availableModels.length > 0 ? availableModels : ['deepseek-r1:1.5b', 'deepseek-r1:8b'];

    selects.forEach((id, index) => {
        const el = document.getElementById(id);
        const currentVal = currentSettings.modelRouting[keys[index]];
        
        el.innerHTML = '';
        options.forEach(opt => {
            const option = document.createElement('option');
            option.value = opt;
            option.textContent = opt;
            el.appendChild(option);
        });
        
        if (options.includes(currentVal)) {
            el.value = currentVal;
        }
    });

    // Also update main ollama model dropdown
    const mainSelect = document.getElementById('ollama-model');
    const mainVal = currentSettings.ollama.defaultModel;
    mainSelect.innerHTML = '';
    options.forEach(opt => {
        const option = document.createElement('option');
        option.value = opt;
        option.textContent = opt;
        mainSelect.appendChild(option);
    });
    if (options.includes(mainVal)) {
        mainSelect.value = mainVal;
    }
}

function renderCustomPrefs() {
    const container = document.getElementById('custom-prefs-list');
    container.innerHTML = '';
    
    for (const [key, value] of Object.entries(currentSettings.fieldPreferences.custom)) {
        addCustomPrefRow(key, value);
    }
}

function addCustomPrefRow(key = '', value = '') {
    const container = document.getElementById('custom-prefs-list');
    const row = document.createElement('div');
    row.className = 'custom-pref-row';
    
    row.innerHTML = `
        <input type="text" class="form-control pref-key" placeholder="Field Name (e.g. LinkedIn)" value="${key}">
        <input type="text" class="form-control pref-value" placeholder="Value" value="${value}">
        <button class="btn-icon btn-remove-pref" title="Remove">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--error-red)" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
        </button>
    `;
    
    row.querySelector('.btn-remove-pref').addEventListener('click', () => {
        row.remove();
        triggerAutosave();
    });
    
    row.querySelectorAll('input').forEach(input => {
        input.addEventListener('input', triggerAutosave);
    });
    
    container.appendChild(row);
}

function attachEventListeners() {
    // Sliders
    document.getElementById('ollama-temp').addEventListener('input', (e) => {
        document.getElementById('temp-value').textContent = e.target.value;
        triggerAutosave();
    });

    // Password Toggle
    document.getElementById('toggle-password').addEventListener('click', (e) => {
        const input = document.getElementById('github-token');
        const isPassword = input.type === 'password';
        input.type = isPassword ? 'text' : 'password';
        e.currentTarget.innerHTML = isPassword 
            ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>'
            : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
    });

    // Custom Pref Add
    document.getElementById('btn-add-pref').addEventListener('click', () => {
        addCustomPrefRow();
    });

    // Form inputs auto-save
    const inputs = document.querySelectorAll('input, select');
    inputs.forEach(input => {
        if (input.id !== 'file-import' && !input.classList.contains('pref-key') && !input.classList.contains('pref-value')) {
            input.addEventListener('input', triggerAutosave);
            input.addEventListener('change', triggerAutosave);
        }
    });

    // Buttons
    document.getElementById('btn-test-ollama').addEventListener('click', testOllamaConnection);
    document.getElementById('btn-test-github').addEventListener('click', testGithubConnection);
    document.getElementById('btn-save').addEventListener('click', saveSettings);
    document.getElementById('btn-reset').addEventListener('click', resetSettings);
    document.getElementById('btn-export').addEventListener('click', exportSettings);
    document.getElementById('file-import').addEventListener('change', importSettings);
    document.getElementById('btn-clear-memory').addEventListener('click', () => confirmAction('Clear AI Memory', 'This will delete all learned form fields and context. Cannot be undone.', clearAIMemory));
    document.getElementById('btn-clear-all').addEventListener('click', () => confirmAction('Clear All Data', 'This will reset ALL settings and data to factory defaults. Cannot be undone.', clearAllData));

    // Modal
    document.getElementById('btn-modal-cancel').addEventListener('click', hideModal);
}

function gatherSettingsFromUI() {
    const settings = JSON.parse(JSON.stringify(currentSettings));
    
    settings.ollama.host = document.getElementById('ollama-host').value.trim();
    settings.ollama.defaultModel = document.getElementById('ollama-model').value;
    settings.ollama.temperature = parseFloat(document.getElementById('ollama-temp').value);

    settings.modelRouting.simple = document.getElementById('route-simple').value;
    settings.modelRouting.complex = document.getElementById('route-complex').value;
    settings.modelRouting.custom = document.getElementById('route-custom').value;

    settings.github.username = document.getElementById('github-user').value.trim();
    settings.github.token = document.getElementById('github-token').value.trim();

    settings.fieldPreferences.workAuthorization = document.getElementById('pref-workAuth').value;
    settings.fieldPreferences.relocation = document.getElementById('pref-relocation').value;
    settings.fieldPreferences.salary = document.getElementById('pref-salary').value;
    settings.fieldPreferences.noticePeriod = document.getElementById('pref-notice').value;

    // Custom prefs
    settings.fieldPreferences.custom = {};
    const rows = document.querySelectorAll('.custom-pref-row');
    rows.forEach(row => {
        const key = row.querySelector('.pref-key').value.trim();
        const val = row.querySelector('.pref-value').value.trim();
        if (key) {
            settings.fieldPreferences.custom[key] = val;
        }
    });

    return settings;
}

function triggerAutosave() {
    clearTimeout(saveTimeout);
    saveTimeout = setTimeout(() => {
        currentSettings = gatherSettingsFromUI();
        chrome.storage.local.set({ settings: currentSettings });
    }, 1000);
}

async function saveSettings() {
    const btn = document.getElementById('btn-save');
    const originalText = btn.textContent;
    btn.textContent = 'Saving...';
    btn.disabled = true;

    currentSettings = gatherSettingsFromUI();
    await chrome.storage.local.set({ settings: currentSettings });
    
    setTimeout(() => {
        btn.textContent = originalText;
        btn.disabled = false;
        showToast('Settings saved successfully');
    }, 500);
}

function resetSettings() {
    if (confirm('Are you sure you want to reset all settings to defaults?')) {
        currentSettings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
        populateUI();
        saveSettings();
    }
}

async function testOllamaConnection() {
    const badge = document.getElementById('ollama-status-badge');
    const btn = document.getElementById('btn-test-ollama');
    const host = document.getElementById('ollama-host').value.trim();
    
    badge.className = 'badge';
    badge.textContent = 'Testing...';
    btn.disabled = true;

    try {
        const response = await fetch(`${host}/api/tags`, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' }
        });
        
        if (response.ok) {
            const data = await response.json();
            badge.className = 'badge success';
            badge.textContent = 'Connected';
            
            // Update available models
            if (data.models && data.models.length > 0) {
                availableModels = data.models.map(m => m.name);
                populateModelSelects();
            }
        } else {
            throw new Error('Bad response');
        }
    } catch (error) {
        badge.className = 'badge error';
        badge.textContent = 'Connection Failed';
        showToast('Could not connect to Ollama. Check host URL and ensure it is running.', true);
    } finally {
        btn.disabled = false;
    }
}

async function fetchOllamaModels() {
    try {
        const host = currentSettings.ollama.host || 'http://localhost:11434';
        const response = await fetch(`${host}/api/tags`);
        if (response.ok) {
            const data = await response.json();
            if (data.models) {
                availableModels = data.models.map(m => m.name);
                populateModelSelects();
                document.getElementById('ollama-status-badge').className = 'badge success';
                document.getElementById('ollama-status-badge').textContent = 'Connected';
            }
        }
    } catch (e) {
        // Silent fail on auto-fetch
    }
}

async function testGithubConnection() {
    const badge = document.getElementById('github-status-badge');
    const btn = document.getElementById('btn-test-github');
    const user = document.getElementById('github-user').value.trim();
    const token = document.getElementById('github-token').value.trim();
    
    if (!user) {
        showToast('Please enter a GitHub username', true);
        return;
    }

    badge.className = 'badge';
    badge.textContent = 'Testing...';
    btn.disabled = true;

    try {
        const headers = { 'Accept': 'application/vnd.github.v3+json' };
        if (token) {
            headers['Authorization'] = `token ${token}`;
        }
        
        const response = await fetch(`https://api.github.com/users/${user}`, { headers });
        
        if (response.ok) {
            badge.className = 'badge success';
            badge.textContent = 'Verified';
            showToast('GitHub connection successful');
        } else {
            throw new Error(`Status ${response.status}`);
        }
    } catch (error) {
        badge.className = 'badge error';
        badge.textContent = 'Failed';
        showToast(`GitHub connection failed: ${error.message}`, true);
    } finally {
        btn.disabled = false;
    }
}

function exportSettings() {
    const settingsStr = JSON.stringify(currentSettings, null, 2);
    const blob = new Blob([settingsStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = `ai-autofill-settings-${new Date().toISOString().slice(0,10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function importSettings(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
        try {
            const imported = JSON.parse(event.target.result);
            if (imported.ollama && imported.modelRouting) {
                currentSettings = { ...DEFAULT_SETTINGS, ...imported };
                populateUI();
                await saveSettings();
                showToast('Settings imported successfully');
            } else {
                throw new Error('Invalid schema');
            }
        } catch (error) {
            showToast('Invalid settings file', true);
        }
        e.target.value = ''; // Reset file input
    };
    reader.readAsText(file);
}

// Modal & Actions
let currentConfirmAction = null;

function confirmAction(title, desc, actionFn) {
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-desc').textContent = desc;
    currentConfirmAction = actionFn;
    
    const overlay = document.getElementById('modal-overlay');
    overlay.classList.remove('hidden');
    
    document.getElementById('btn-modal-confirm').onclick = () => {
        if (currentConfirmAction) currentConfirmAction();
        hideModal();
    };
}

function hideModal() {
    document.getElementById('modal-overlay').classList.add('hidden');
    currentConfirmAction = null;
}

async function clearAIMemory() {
    await chrome.runtime.sendMessage({ type: 'CLEAR_MEMORY' });
    showToast('AI memory cleared');
}

async function clearAllData() {
    await chrome.storage.local.clear();
    await chrome.storage.session.clear();
    currentSettings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    populateUI();
    showToast('All data cleared');
}

function showToast(message, isError = false) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = `toast ${isError ? 'error' : ''}`;
    
    setTimeout(() => {
        toast.classList.add('hidden');
    }, 3000);
}
