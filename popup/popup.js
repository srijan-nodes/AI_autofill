document.addEventListener('DOMContentLoaded', async () => {
    // Elements
    const ollamaStatusEl = document.getElementById('ollama-status');
    const activeModelEl = document.getElementById('active-model');
    const sessionInfoEl = document.getElementById('session-info');
    const pendingFieldsEl = document.getElementById('pending-fields');
    const notificationsListEl = document.getElementById('notifications-list');
    const btnOpenPanel = document.getElementById('btn-open-panel');
    const btnStartAutofill = document.getElementById('btn-start-autofill');
    const linkOptions = document.getElementById('link-options');

    // Init display
    await loadSettings();
    await checkOllamaStatus();
    await checkSession();
    await loadNotifications();

    // Event Listeners
    btnOpenPanel.addEventListener('click', async () => {
        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (tab) {
                chrome.sidePanel.open({ tabId: tab.id });
                window.close();
            }
        } catch (error) {
            console.error('Failed to open side panel:', error);
        }
    });

    btnStartAutofill.addEventListener('click', async () => {
        try {
            // Update button state
            btnStartAutofill.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="spin"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg> Starting...';
            btnStartAutofill.disabled = true;

            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (tab) {
                // Open side panel FIRST to consume the user gesture immediately
                await chrome.sidePanel.open({ tabId: tab.id });
                // Send START_AUTOFILL to background
                chrome.runtime.sendMessage({ action: 'START_AUTOFILL', tabId: tab.id });
                // Close popup
                window.close();
            }
        } catch (error) {
            console.error('Failed to start autofill:', error);
            btnStartAutofill.innerHTML = 'Error';
            setTimeout(() => {
                btnStartAutofill.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg> Start Autofill';
                btnStartAutofill.disabled = false;
            }, 2000);
        }
    });

    linkOptions.addEventListener('click', (e) => {
        e.preventDefault();
        chrome.runtime.openOptionsPage();
    });

    // Listen for incoming messages
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        const action = message.action || message.type;
        if (action === 'NOTIFICATION') {
            addNotification(message.payload);
        } else if (action === 'OLLAMA_STATUS') {
            updateOllamaUI(message.available ? 'connected' : 'disconnected');
        } else if (action === 'SESSION_UPDATE') {
            updateSessionUI(message.payload);
        }
    });

    // Functions
    async function loadSettings() {
        const { settings } = await chrome.storage.local.get('settings');
        if (settings && settings.ollama && settings.ollama.defaultModel) {
            activeModelEl.textContent = settings.ollama.defaultModel;
        } else {
            activeModelEl.textContent = 'Not configured';
        }
    }

    async function checkOllamaStatus() {
        try {
            const response = await chrome.runtime.sendMessage({ action: 'CHECK_OLLAMA' });
            if (response && (response.connected || response.available || response.status === 'ok')) {
                updateOllamaUI('connected');
            } else if (response) {
                updateOllamaUI('disconnected');
            }
        } catch (error) {
            console.warn('Ollama status check warning:', error);
            // Do not force 'disconnected' here. If the broadcast arrives later, it will set it to 'connected'.
        }
    }

    function updateOllamaUI(status) {
        if (status === 'connected') {
            ollamaStatusEl.innerHTML = '<div class="dot green"></div><span>Connected</span>';
        } else {
            ollamaStatusEl.innerHTML = '<div class="dot red"></div><span>Disconnected</span>';
        }
    }

    async function checkSession() {
        if (chrome.storage.session) {
            const { activeSession } = await chrome.storage.session.get('activeSession');
            updateSessionUI(activeSession);
        }
    }

    function updateSessionUI(session) {
        if (session && session.pendingCount > 0) {
            sessionInfoEl.classList.remove('hidden');
            pendingFieldsEl.textContent = `${session.pendingCount} fields pending review`;
        } else {
            sessionInfoEl.classList.add('hidden');
        }
    }

    async function loadNotifications() {
        if (chrome.storage.session) {
            const { notifications } = await chrome.storage.session.get('notifications');
            renderNotifications(notifications || []);
        }
    }

    async function addNotification(notification) {
        let notifications = [];
        if (chrome.storage.session) {
            const data = await chrome.storage.session.get('notifications');
            notifications = data.notifications || [];
        }
        
        notification.timestamp = Date.now();
        notifications.unshift(notification);
        
        // Keep only last 5
        if (notifications.length > 5) {
            notifications = notifications.slice(0, 5);
        }
        
        if (chrome.storage.session) {
            await chrome.storage.session.set({ notifications });
        }
        
        renderNotifications(notifications);
    }

    function renderNotifications(notifications) {
        if (!notifications || notifications.length === 0) {
            notificationsListEl.innerHTML = '<div class="empty-state">No recent activity</div>';
            return;
        }

        // Display only last 3
        const displayNotifs = notifications.slice(0, 3);
        
        notificationsListEl.innerHTML = displayNotifs.map(n => {
            const timeStr = new Date(n.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
            let iconSvg = '';
            
            if (n.type === 'success') {
                iconSvg = '<svg class="notification-icon success" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>';
            } else if (n.type === 'warning') {
                iconSvg = '<svg class="notification-icon warning" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>';
            } else {
                iconSvg = '<svg class="notification-icon info" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>';
            }

            return `
                <div class="notification-item">
                    ${iconSvg}
                    <div class="notification-content">
                        <div>${n.message}</div>
                        <div class="notification-time">${timeStr}</div>
                    </div>
                </div>
            `;
        }).join('');
    }
});
